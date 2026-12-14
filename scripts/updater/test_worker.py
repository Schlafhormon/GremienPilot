import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import MagicMock, Mock, patch

import supervisor
import worker

Installation = worker.Installation


def git(directory, *args):
    return subprocess.check_output(["git", "-c", "user.name=Update Test", "-c", "user.email=test@example.invalid",
                                    "-c", "commit.gpgSign=false", "-C", str(directory), *args],
                                   text=True, stderr=subprocess.PIPE).strip()


class WorkerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.origin, self.repo, self.state = root / "origin", root / "checkout", root / "state"
        self.state.mkdir()
        self.origin.mkdir()
        git(self.origin, "init", "-b", "stable")
        (self.origin / "version").write_text("one")
        git(self.origin, "add", "version")
        git(self.origin, "commit", "-m", "one")
        self.old = git(self.origin, "rev-parse", "HEAD")
        git(root, "clone", str(self.origin), str(self.repo))
        url = "https://github.com/TestOrg/Example.git"
        git(self.repo, "remote", "set-url", "origin", url)
        git(self.repo, "config", f"url.{self.origin.as_uri()}.insteadOf", url)
        self.new = self.advance()
        self.journal = root / "journal.json"
        locations = patch.multiple(worker, STATE=self.state, REPO=self.repo, JOURNAL=self.journal)
        locations.start()
        self.addCleanup(locations.stop)
        self.install = Mock(windows=False, project="test")
        self.install.container.return_value = {"Config": {"Labels": {worker.REVISION: self.old}}}
        self.install.snapshot.return_value = {
            "config": {"rollback": True},
            "overrides": {"backend": {"environment": {}, "blackwell": False, "gpu": True}},
        }
        self.install.config.side_effect = lambda: {"services": {name: {"image": "test"} for name in worker.SERVICES}}
        installer = patch.object(worker, "Installation", return_value=self.install)
        installer.start()
        self.addCleanup(installer.stop)

    def advance(self):
        version = self.origin / "version"
        version.write_text(version.read_text() + " two")
        git(self.origin, "add", "version")
        git(self.origin, "commit", "-m", "advance")
        return git(self.origin, "rev-parse", "HEAD")

    def run_request(self, action, target=None):
        worker.handle({"action": action, "target": target, "id": "test"})
        result = json.loads((self.state / "result.json").read_text(encoding="utf-8"))
        self.assertFalse((self.state / "maintenance").exists())
        return result

    def test_check_and_changed_target(self):
        result = self.run_request("check")
        self.assertEqual((result["phase"], result["current"], result["target"]), ("available", self.old, self.new))
        self.advance()
        self.assertEqual(self.run_request("apply", self.new)["phase"], "failed")
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.old)
        self.install.snapshot.assert_not_called()

    def test_dirty_and_detached_and_diverged(self):
        (self.repo / "local-note").write_text("local")
        self.assertIn("lokale Änderungen", self.run_request("check")["message"])
        (self.repo / "local-note").unlink()
        git(self.repo, "checkout", "--detach")
        self.assertIn("keinen lokalen Branch", self.run_request("check")["message"])
        git(self.repo, "checkout", "stable")
        git(self.repo, "commit", "--allow-empty", "-m", "local commit")
        self.assertIn("Fast-Forward", self.run_request("check")["message"])

    def test_origin_and_tracking(self):
        git(self.repo, "remote", "set-url", "origin", self.origin.as_uri())
        self.assertIn("GitHub-Repository", self.run_request("check")["message"])
        git(self.repo, "branch", "--unset-upstream")
        self.assertIn("Tracking-Branch", self.run_request("check")["message"])

    def test_failed_rollout_restores_images_and_retry_survives_advanced_head(self):
        first_config = []

        def start(cfg):
            self.assertTrue((self.state / "maintenance").exists())
            first_config.append(cfg)
            if len(first_config) == 1:
                raise worker.UpdateError("Start fehlgeschlagen.")
            if len(first_config) == 3:
                self.install.container.return_value["Config"]["Labels"][worker.REVISION] = self.new

        self.install.start.side_effect = start
        with patch.object(worker, "image_for", side_effect=["web:v2", "backend:v2"] * 2) as build:
            result = self.run_request("apply", self.new)
            self.assertEqual((result["phase"], result["current"]), ("failed", self.old))
            self.assertEqual(first_config[1], {"rollback": True})
            self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.new)
            self.assertTrue(self.journal.exists())
            check = self.run_request("check")
            self.assertEqual((check["phase"], check["current"], check["target"]), ("available", self.old, self.new))
            self.assertEqual(self.run_request("apply", self.new)["phase"], "succeeded")
            self.assertEqual(build.call_args_list[-1].args[:4], ("backend", "gpu", self.new, "testorg/example"))
            self.assertFalse(self.journal.exists())
            self.assertEqual(self.run_request("check")["phase"], "current")
        self.install.snapshot.assert_called_once()

    def test_git_will_not_overwrite_ignored_local_files(self):
        ignored = self.repo / "keep"
        ignored.write_text("installation-specific")
        with (self.repo / ".git/info/exclude").open("a") as out:
            out.write("\nkeep\n")
        (self.origin / "keep").write_text("new upstream")
        git(self.origin, "add", "keep")
        git(self.origin, "commit", "-m", "track keep")
        target = git(self.origin, "rev-parse", "HEAD")
        self.assertEqual(self.run_request("apply", target)["phase"], "failed")
        self.assertEqual(ignored.read_text(), "installation-specific")
        self.assertEqual(git(self.repo, "rev-parse", "HEAD"), self.old)

    def test_interrupted_replacement_rolls_back_before_network_checks(self):
        snapshot = self.install.snapshot()
        self.journal.write_text(json.dumps({**snapshot, "previous": self.old, "branch": "stable",
                                            "project": "test", "replacing": True}))
        with patch.object(worker, "revisions", side_effect=worker.UpdateError("GitHub ist offline.")):
            self.assertEqual(self.run_request("apply", self.new)["phase"], "failed")
        self.install.start.assert_called_once_with(snapshot["config"])
        self.assertFalse(json.loads(self.journal.read_text())["replacing"])

    def test_manual_git_pull_without_deployment_still_offers_update(self):
        git(self.repo, "pull", "--ff-only")
        self.install.container.side_effect = lambda name: {"Config": {"Labels": {
            worker.REVISION: self.new if name == "backend" else self.old}}}
        result = self.run_request("check")
        self.assertEqual((result["phase"], result["current"], result["target"]), ("available", None, self.new))

    def test_only_matching_full_image_labels_prove_current_revision(self):
        git(self.repo, "pull", "--ff-only")
        for backend, web, expected in [(None, None, None), (self.new, None, None),
                ("bad", self.new, None), (self.old, self.new, None),
                (self.old, self.old, self.old), (self.new, self.new, self.new)]:
            with self.subTest(backend=backend, web=web):
                def container(name):
                    sha = backend if name == "backend" else web
                    return {"Config": {"Labels": {worker.REVISION: sha} if sha else {}}}
                self.install.container.side_effect = container
                result = self.run_request("check")
                phase = "current" if expected == self.new else "available"
                self.assertEqual((result["phase"], result["current"]), (phase, expected))
                self.assertIn("Gateway", result["message"])
                self.assertIn("Updater", result["message"])

    def test_mismatched_labels_after_start_trigger_rollback(self):
        with patch.object(worker, "image_for", side_effect=["web:v2", "backend:v2"]):
            self.assertEqual(self.run_request("apply", self.new)["phase"], "failed")
        self.assertEqual(self.install.start.call_args.args[0], {"rollback": True})
        self.assertFalse(json.loads(self.journal.read_text())["replacing"])

    def test_startup_script_is_bound_to_rollback_image_across_checkout_and_retry(self):
        # The real fast-forward replaces A with incompatible B. Run the exact
        # shell argument from the rollback journal in the isolated checkout.
        shell = (str(Path(os.environ["ProgramFiles"]) / "Git/bin/bash.exe")
                 if os.name == 'nt' else shutil.which('sh'))
        if not shell or not Path(shell).exists():
            self.skipTest("Requires sh or Git Bash")
        old_script = 'test "$GENERATION" = A && echo old-ok'
        (self.origin / "version").write_text('exit 47')
        git(self.origin, "commit", "-am", "incompatible entrypoint")
        target = git(self.origin, "rev-parse", "HEAD")
        def config():
            services = {name: {"image": "test"} for name in worker.SERVICES}
            services['llama'].update(
                volumes=[dict(type='bind', source=str(self.repo / 'version'), target='/llama-entrypoint.sh'),
                         dict(type='bind', source='/models', target='/models')],
                entrypoint=['/bin/sh', '-c', 'sed "s/x/x/" /llama-entrypoint.sh > /tmp/entrypoint.sh && /bin/sh /tmp/entrypoint.sh'])
            return {"services": services}
        self.install.config.side_effect = config
        self.install.snapshot.side_effect = lambda: Installation.snapshot(self.install)
        self.install.restore_settings.side_effect = Installation.restore_settings
        live = {"Image": "sha256:" + self.old, "Id": "test-llama", "HostConfig": {},
                "Config": {"Labels": {worker.REVISION: self.old}, "Image": "test", "Env": []}}
        self.install.container.return_value = live
        command = worker.command
        def docker(args, *rest, **kwargs):
            if args[0] == "git":
                return command(args, *rest, **kwargs)
            if args[:2] == ["docker", "exec"]:
                self.assertEqual(args[-1], "/tmp/entrypoint.sh")
                self.assertEqual(args[-2], "base64")
                return base64.b64encode(old_script.encode()).decode()
            self.assertEqual(args[:3], ["docker", "image", "tag"])
            return ""
        outcomes = []
        def start(cfg):
            spec = cfg["services"]["llama"]
            if spec["image"].startswith("gremienpilot-rollback/"):
                self.assertEqual([m["target"] for m in spec["volumes"]], ["/models"])
                argv = [arg.replace("/tmp/entrypoint.sh", "./saved-entrypoint.sh") for arg in spec["entrypoint"]]
                result = subprocess.run([shell, *argv[1:]], cwd=self.repo, capture_output=True, text=True,
                                        env={**os.environ, "GENERATION": "A"})
                self.assertEqual((result.returncode, result.stdout.strip()), (0, "old-ok"))
                (self.repo / "saved-entrypoint.sh").unlink()
                outcomes.append("A")
            elif not outcomes:
                self.assertEqual(subprocess.run([shell, "version"], cwd=self.repo).returncode, 47)
                outcomes.append("B-failed")
                raise worker.UpdateError("Start B fehlgeschlagen")
            else:
                live["Config"]["Labels"][worker.REVISION] = target
                outcomes.append("B-retried")
        self.install.start.side_effect = start
        with patch.object(worker, "command", side_effect=docker), patch.object(worker, "image_for", return_value="new"):
            self.assertEqual(self.run_request("apply", target)["phase"], "failed")
            self.assertEqual(outcomes, ["B-failed", "A"])
            self.assertTrue(self.journal.exists())
            self.assertEqual(self.run_request("apply", target)["phase"], "succeeded")
            self.assertFalse(self.journal.exists())
        self.assertEqual(outcomes, ["B-failed", "A", "B-retried"])

    def test_disable_finalizes_interrupted_request_and_keeps_recovery_journal(self):
        self.journal.write_text("pending")
        for marker in ("heartbeat", "maintenance"):
            (self.state / marker).touch()
        (self.state / "request.json").write_text(json.dumps({"id": "test", "action": "apply", "target": self.new}))
        (self.state / "result.json").write_text(json.dumps({"id": "test", "phase": "updating"}))
        with patch.multiple(supervisor, STATE=self.state, PRIVATE=self.journal.parent):
            supervisor.disable()
        result = json.loads((self.state / "result.json").read_text())
        self.assertEqual((result["id"], result["phase"]), ("test", "failed"))
        self.assertFalse((self.state / "heartbeat").exists())
        self.assertFalse((self.state / "maintenance").exists())
        self.assertTrue(self.journal.exists())


class ImageAndPathTests(unittest.TestCase):
    def test_local_backend_preload_requires_nonempty_secret_without_exposing_it(self):
        sha = "a" * 40
        token = "synthetic-hf-token"
        with tempfile.TemporaryDirectory() as root, patch.object(worker, "REPO", Path(root)), \
                patch.object(worker, "command", return_value="") as docker:
            ca = Path(root) / ".certs/custom-ca.crt"
            ca.parent.mkdir()
            ca.write_text("test-only")
            for flavor, name in (("cpu", "Dockerfile"), ("gpu", "Dockerfile.gpu"),
                                 ("blackwell", "Dockerfile.gpu-blackwell")):
                for mode, value in (("1", None), ("1", ""), ("1", " \t"), ("1", token), ("0", None)):
                    docker.reset_mock()
                    progress = Mock()
                    args = ("backend", flavor, sha, "test/project", progress, value)
                    with self.subTest(flavor=flavor, mode=mode, valid=value == token), \
                            patch.object(worker.os, "environ", {"PROTOKOLL_PRECACHE_MODELS": mode}):
                        if mode == "1" and value != token:
                            with self.assertRaisesRegex(worker.UpdateError, "HF_TOKEN"):
                                worker.image_for(*args)
                            self.assertFalse(any("build" in call.args[0] for call in docker.call_args_list))
                            continue
                        worker.image_for(*args)
                        command = docker.call_args.args[0]
                        self.assertEqual(command[:2], ["docker", "build"])
                        self.assertIn(str(Path(root) / "app/backend" / name), command)
                        self.assertIn(f"PRECACHE_MODELS={mode}", command)
                        self.assertIn(f"id=custom_ca,src={ca}", command)
                        self.assertNotIn(token, repr(command) + repr(progress.call_args_list))
                        self.assertEqual("id=hf_token,env=HF_TOKEN" in command, mode == "1")
                        if mode == "1":
                            self.assertEqual(docker.call_args.kwargs["env"]["HF_TOKEN"], token)

    def test_git_mutations_run_with_checkout_owner_on_linux(self):
        repo = MagicMock()
        metadata = repo.__truediv__.return_value
        metadata.stat.return_value = Mock(st_uid=1001, st_gid=1002)
        with patch.object(worker, "REPO", repo), patch.object(worker.os, "name", "posix"), \
             patch.object(worker.os, "geteuid", create=True, return_value=0), patch.object(worker, "command") as run:
            worker.git("fetch", "origin")
        self.assertEqual(run.call_args.kwargs["user"], 1001)
        self.assertEqual(run.call_args.kwargs["group"], 1002)
        self.assertEqual(run.call_args.kwargs["extra_groups"], [])

    def test_registry_requires_full_revision_and_gpu_dockerfile(self):
        sha = "a" * 40
        commands = []

        def run(args, *unused, **kwargs):
            commands.append(args)
            return "b" * 40 if "inspect" in args else ""

        with patch.object(worker, "command", side_effect=run):
            tag = worker.image_for("backend", "gpu", sha, "test/project", Mock())
        self.assertIn(["docker", "pull", "ghcr.io/test/project/backend:sha-aaaaaaa-gpu"], commands)
        self.assertIn(str(worker.REPO / "app/backend/Dockerfile.gpu"), commands[-1])
        self.assertEqual(tag, f"gremienpilot-update/backend:{sha}-gpu")

    def test_verified_registry_image_skips_build(self):
        sha = "c" * 40
        with patch.object(worker, "command", side_effect=["", "", sha, ""]) as docker:
            worker.image_for("frontend", "cpu", sha, "test/project", Mock())
        commands = [call.args[0] for call in docker.call_args_list]
        self.assertEqual(commands[-1][:2], ["docker", "tag"])
        self.assertTrue(all("build" not in args for args in commands))

    def test_pinned_runtime_uses_cached_image_offline_and_respects_never(self):
        image = "ghcr.io/ggml-org/llama.cpp:server-b11429"
        spec = {"image": image}
        with patch.object(worker, "command", side_effect=[worker.UpdateError("offline"), ""]) as docker:
            worker.refresh_runtime(spec, Mock())
            worker.refresh_runtime(spec, Mock())
        self.assertEqual([call.args[0] for call in docker.call_args_list],
                         [["docker", "pull", image], ["docker", "image", "inspect", image]])
        self.assertEqual(spec["pull_policy"], "never")

    def test_docker_desktop_paths_and_active_compose_files(self):
        self.assertEqual(worker.daemon_path(r"C:\My Project"), "/run/desktop/mnt/host/c/My Project")
        self.assertEqual(worker.daemon_path("/srv/My Project"), "/srv/My Project")
        with tempfile.TemporaryDirectory() as tmp, patch.object(worker, "REPO", Path(tmp)):
            (Path(tmp) / "compose.yml").touch()
            (Path(tmp) / "gpu.yml").touch()
            (Path(tmp) / "settings.env").touch()
            labels = {"com.docker.compose.project.working_dir": r"C:\My Project",
                      "com.docker.compose.project.config_files": r"C:\My Project\compose.yml,C:\My Project\gpu.yml",
                      "com.docker.compose.project.environment_file": "settings.env"}
            self.assertEqual(worker.project_files(labels, "com.docker.compose.project.config_files", "-f"),
                             ["-f", str(Path(tmp) / "compose.yml"), "-f", str(Path(tmp) / "gpu.yml")])
            self.assertEqual(worker.project_files(labels, "com.docker.compose.project.environment_file", "--env-file"),
                             ["--env-file", str(Path(tmp) / "settings.env")])
            labels["com.docker.compose.project.environment_file"] = r"C:\external\settings.env"
            with self.assertRaises(worker.UpdateError):
                worker.project_files(labels, "com.docker.compose.project.environment_file", "--env-file")


if __name__ == "__main__":
    unittest.main()
