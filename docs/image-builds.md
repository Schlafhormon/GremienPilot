# Python-Pakete in den Backend-Images

Alle drei Dockerfiles verwenden `uv 0.13.15` und Python 3.11. Das Backend läuft
aus `/opt/backend`. Das Basisimage und das Installationswerkzeug liegen außerhalb
dieser virtuellen Umgebung. Der Build synchronisiert die Pakete mit
`uv pip sync --require-hashes --strict`, prüft die Abhängigkeiten mit
`uv pip check` und vergleicht alle tatsächlich installierten Paketnamen und
Versionen mit der Liste für das Ziel. Bei Abweichungen bricht er ab.
Im fertigen Image enthält `/app/image-inventory.txt` das geprüfte Inventar.

Die GPU-Basisimages verwenden Ubuntu 22.04. Dessen System-Python installiert
nur `uv`. Der GPU-Build bezieht zusätzlich CPython 3.11.18 über `uv python
install` von Astral und legt es unter `/opt/python` ab. Beim lokalen Build
muss diese Downloadquelle über die konfigurierte Zertifikatskette erreichbar
sein. Der CUDA-Bibliothekspfad zeigt auf die Umgebung unter `/opt/backend`.
Mit Python 3.10 blieb die Linux-Auflösung bei filelock 4.1.0 und Pillow
12.3.0. Der Wechsel ermöglicht filelock 4.5.3 und Pillow 13.0.0. Das Lock
aktualisiert außerdem semver von 3.0.4 auf 3.2.1.

| Ziel | Linux-Architektur | Quelle |
|---|---|---|
| CPU | x86_64 und aarch64 | `uv.lock`, ausgewertet je Plattform |
| GPU | x86_64 | `uv.lock` einschließlich CUDA-Abhängigkeiten von PyTorch |
| Blackwell | x86_64 | `uv.lock`, dazu `requirements-cu128.txt` für Torch, Torchaudio und die NVIDIA-Pakete |

Die CPU-Variante verwendet wie bisher die PyPI-Pakete. Auch dort zählen die auf
x86_64 mitinstallierten NVIDIA-Pakete zum geprüften Umfang. Bei Blackwell
kommen die Torch-Wheels vom CUDA-12.8-Index. Die Ergänzung ersetzt nur die
genannten Pakete. Sowohl deren Prüfsummen als auch die lokale Versionskennung
`+cu128` gehören zur Buildprüfung.

## Prüfungen

Die folgenden Aufrufe laufen in `app/backend` mit `uv` im Suchpfad und dem
Python-Paket `packaging`. Der Modus `audit` vergleicht vor der Ausgabe das
Zielinventar aus dem Export mit dem Installationsplan des Resolvers.

```bash
uv lock --check
python image_dependencies.py export test > test-requirements.txt
python image_dependencies.py audit blackwell --arch x86_64 > image-requirements.txt
python -m pytest tests/test_image_dependencies.py
```

Die [CI](../.github/workflows/docker-publish.yml) prüft alle vier Kombinationen
mit `pip-audit`. Für die Abfrage bei PyPI verwendet sie die öffentliche
Torch-/Torchaudio-Version ohne `+cu128`. Der Vergleich im Image bleibt exakt.
Die Tests unter Python 3.10 und 3.11 nutzen die Testextras aus demselben Lock.
Für die Tests mit simulierten Modellen entfallen WhisperX, Torch, Torchaudio
und Hugging Face Hub samt den nur dafür nötigen Paketen.

Die 16 im Workflow einzeln benannten PYSEC-Ausnahmen gelten für jedes
Ziel, da alle vier Inventare Torch 2.7.1 und Transformers 4.57.6 voraussetzen.
Die bisherige Begrenzung auf Torch unter 2.8 und Transformers 4.x erhält die
Kompatibilität mit dem WhisperX-/Pyannote-Stack. Der Betrieb setzt
vertrauenswürdige Modellquellen und Inferenz ohne Training voraus.
Ein manipuliertes Modell oder ein geänderter Ladepfad kann diese Annahme
verletzen. Beim Wechsel einer der beiden Paketversionen bricht der Auditexport
ab. Dann die Kompatibilität, die noch zutreffenden Ausnahmen und den
Versionsvergleich in `audit_inventory` gemeinsam überprüfen. Betriebssystem,
Treiber, Modellinhalte und die Funktionsfähigkeit der GPU erfordern eigene
Prüfungen.

## CUDA-12.8-Ergänzung aktualisieren

Nach Änderungen an Torch oder dessen CUDA-Abhängigkeiten in `uv.lock` die
Ergänzung neu auflösen. Das Beispiel verwendet die aktuelle öffentliche
Version 2.7.1. Die Dateien in der temporären Ablage enthalten den unveränderten
gemeinsamen Teil als Versionsvorgabe sowie die neue Auflösung mit Prüfsummen.

```bash
set -euo pipefail
tmp=$(mktemp -d)
uv export --locked --no-dev --no-emit-project --no-header --no-annotate --no-hashes \
  | grep -Ev '^(torch|torchaudio|nvidia-[[:alnum:]_-]+)==' > "$tmp/common.txt"
printf 'torch==2.7.1+cu128\ntorchaudio==2.7.1+cu128\n' > "$tmp/torch.in"
uv pip compile "$tmp/torch.in" -c "$tmp/common.txt" --torch-backend cu128 \
  --python-version 3.11 --python-platform x86_64-manylinux_2_35 --no-build \
  --generate-hashes --no-annotate --no-header -o "$tmp/resolved.txt"
awk '/^[^ ]/ {keep=($0 ~ /^(torch|torchaudio|nvidia-[[:alnum:]_-]+)==/)} keep' \
  "$tmp/resolved.txt" > requirements-cu128.txt
python image_dependencies.py audit blackwell --arch x86_64
```

Anschließend den Diff der Ergänzung kontrollieren und den Blackwell-Build
mit dem Kontext `app/backend` prüfen. Für einen Build ohne Modell-Download
`--build-arg PRECACHE_MODELS=0` setzen. Bei aktivem Vorladen muss
`--secret id=hf_token,env=HF_TOKEN` einen nicht leeren Wert bereitstellen.
