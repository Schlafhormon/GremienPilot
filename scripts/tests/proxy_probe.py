"""Run with unshare -Urn sh -c 'ip link set lo up; python3 scripts/tests/proxy_probe.py'.

Requires Linux, nginx and PyYAML. Uses the real proxy configs, a pod DNS
fixture and an HTTP double for the API, all inside a private network namespace.
"""
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import socket
from socketserver import BaseRequestHandler, UDPServer
import struct
import subprocess
import tempfile
import threading
import time

import yaml


ROOT = Path(__file__).resolve().parents[2]
LIMIT = 4096
OVERHEAD = 1024 * 1024


class DNS(BaseRequestHandler):
    def handle(self):
        query, udp = self.request
        end = query.index(b"\0", 12)
        name, pos = [], 12
        while pos < end:
            size = query[pos]
            name.append(query[pos + 1:pos + 1 + size].decode())
            pos += size + 1
        domain = ".".join(name)
        self.server.names.add(domain)
        kind = struct.unpack_from("!H", query, end + 1)[0]
        ip = self.server.records.get(domain)
        answer = b""
        if ip and kind == 1:
            answer = struct.pack("!HHHIH4s", 0xc00c, 1, 1, 5, 4, socket.inet_aton(ip))
        flags = 0x8180 if ip else 0x8183
        udp.sendto(query[:2] + struct.pack("!HHHHH", flags, 1, bool(answer), 0, 0)
                   + query[12:end + 5] + answer, self.client_address)


class API(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200 if self.path in ["/health", "/api/llm/diagnostics"] else 404)
        self.end_headers()
        self.wfile.write(b"api-probe")

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        parts = [part.split(b"\r\n\r\n", 1)[1][:-2] for part in body.split(b"--boundary")[1:-1]
                 if b"filename=" in part]
        if len(body) > 2 * LIMIT + OVERHEAD:
            result = b"combined"
        elif any(len(p) > LIMIT for p in parts):
            result = b"individual"
        else:
            result = b"accepted"
        self.send_response(200 if result == b"accepted" else 413)
        self.end_headers()
        self.wfile.write(result)


def request(ip, path, body=None):
    conn = http.client.HTTPConnection(ip, 80, timeout=5)
    conn.request("GET" if body is None else "POST", path, body,
                 {"Content-Type": "multipart/form-data; boundary=boundary"})
    response = conn.getresponse()
    value = response.status, response.read()
    conn.close()
    return value


def multipart(sizes, overhead):
    head = b'--boundary\r\nContent-Disposition: form-data; name="'
    body = head + b'audio"; filename="x.wav"\r\nContent-Type: audio/wav\r\n\r\n' + b"x" * sizes[0] + b"\r\n"
    if len(sizes) > 1:
        body += head + b'pdf"; filename="x.pdf"\r\nContent-Type: application/pdf\r\n\r\n' + b"x" * sizes[1] + b"\r\n"
    end = b"--boundary--\r\n"
    if overhead is not None:
        field = head + b'padding"\r\n\r\n'
        extra = sum(sizes) + overhead - len(body) - len(end) - len(field) - 2
        body += field + b"a" * extra + b"\r\n"
    return body + end


def probe(domain, folder, dns, *, mismatched=False):
    suffix = "demo.svc." + domain
    expected = "backend." + suffix
    dns.records = {expected: "127.0.0.1", "web": "127.0.0.2", "backend": "127.0.0.1"}
    dns.names = set()
    (folder / "resolv.conf").write_text(f"search {suffix} svc.{domain} {domain}\nnameserver 127.0.0.11\n")
    pod = yaml.safe_load((ROOT / "k8s/frontend/deployment.yaml").read_text())
    code = pod["spec"]["template"]["spec"]["containers"][0]["args"][0]
    script = code.split("exec /docker-entrypoint.sh", 1)[0].replace("/etc/resolv.conf", "resolv.conf")
    values = subprocess.check_output(["sh", "-ec", script + 'echo "$NGINX_RESOLVER $NGINX_BACKEND"'],
                                      text=True, cwd=folder).split()
    assert values == ["127.0.0.11", expected + ":8010"]
    if mismatched:
        values[1] = "backend.demo.svc.cluster.local:8010"
    frontend = (ROOT / "app/frontend/nginx.conf").read_text()
    frontend = frontend.replace("${NGINX_RESOLVER}", values[0]).replace("${NGINX_BACKEND}", values[1])
    frontend = frontend.replace("listen 80;", "listen 127.0.0.2:80;")
    gateway = (ROOT / "scripts/gateway/nginx.conf").read_text()
    gateway = gateway.replace("listen 80;", "listen 127.0.0.1:80;").replace("worker_processes auto;", "worker_processes 1;")
    config = gateway.replace("include /etc/nginx/mime.types;", frontend + """
        access_log off;
        client_body_temp_path body;
        proxy_temp_path proxy;
        fastcgi_temp_path fastcgi;
        uwsgi_temp_path uwsgi;
        scgi_temp_path scgi;""")
    # Only uid 0 inside the unprivileged user namespace is mapped.
    (folder / "probe.conf").write_text("user root; error_log stderr; pid server.pid; master_process off; daemon off;\n" + config)
    server = subprocess.Popen([os.environ.get("NGINX_BINARY", "nginx"), "-p", str(folder), "-c", "probe.conf"],
                              cwd=folder)
    try:
        for _ in range(50):
            if server.poll() is not None:
                raise RuntimeError("nginx failed to start")
            try:
                response = request("127.0.0.2", "/health")
                if mismatched:
                    assert response[0] == 502
                    print("PASS wrong DNS suffix without alias returns 502")
                    return
                assert response == (200, b"api-probe")
                break
            except ConnectionRefusedError:
                time.sleep(0.05)
        else:
            raise RuntimeError("nginx did not become ready")
        for ip in ["127.0.0.1", "127.0.0.2"]:
            assert request(ip, "/api/llm/diagnostics") == (200, b"api-probe")
            for sizes, overhead, result in [
                ([LIMIT], None, b"accepted"), ([LIMIT, LIMIT], OVERHEAD, b"accepted"),
                ([LIMIT + 1], None, b"individual"), ([LIMIT, LIMIT], OVERHEAD + 1, b"combined"),
            ]:
                body = multipart(sizes, overhead)
                assert request(ip, "/api/pipeline/start", body) == (200 if result == b"accepted" else 413, result)
        assert dns.names == {"backend", expected}, dns.names
        print(f"PASS {domain} via {expected}: health, diagnostics, 8 upload probes")
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    if {name for _, name in socket.if_nameindex()} != {"lo"}:
        raise SystemExit("Use an isolated network namespace with loopback only")
    with UDPServer(("127.0.0.11", 53), DNS) as dns, ThreadingHTTPServer(("127.0.0.1", 8010), API) as api:
        for service in (dns, api):
            threading.Thread(target=service.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as temp:
            probe("site.example", Path(temp), dns, mismatched=True)
        for domain in ("cluster.local", "site.example"):
            with tempfile.TemporaryDirectory() as temp:
                probe(domain, Path(temp), dns)
