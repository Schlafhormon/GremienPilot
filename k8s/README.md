# GremienPilot auf Kubernetes

## Profile und Zugriff

Die Basis in `base/` verbindet den Webserver mit einer Backend-Replik und einem
lokalen, beschreibbaren PVC. Das Backend nutzt eine NVIDIA-GPU und benötigt die
passende Geräteunterstützung im Cluster. Das Profil wählen Sie beim Rendern
und bei der Installation jeweils gleich.

| Profil | Lokal prüfen | Installation | Modell und Secret |
| --- | --- | --- | --- |
| Intern, Standard | `kubectl kustomize k8s` | `bash k8s/deploy.sh internal` | llama.cpp aus dem StatefulSet. Bei Bedarf lokales Secret. |
| Extern | `kubectl kustomize k8s/external` | `bash k8s/deploy.sh external` | Eigene OpenAI-kompatible API, kein internes Modell. Lokales Secret für den API-Schlüssel. |
| Standortspezifisch | `kubectl kustomize k8s/secrets` | `bash k8s/deploy.sh sealed` | Interner Modellserver, A30-Knoten mit Label `accelerator: a30`, RuntimeClass `nvidia`, ein SealedSecret. |

Sämtliche Services sind standardmäßig clusterintern erreichbar. Die Anwendung
hat keine eigene Benutzerverwaltung. Erlauben Sie über Netzregeln nur den
erforderlichen Verkehr zwischen den Diensten und von berechtigten Clients.
Verwenden Sie für lokalen Zugriff `kubectl port-forward -n tops svc/tops-frontend 3000:80`
und öffnen Sie <http://127.0.0.1:3000>. Eine Veröffentlichung erfordert TLS,
Authentifizierung und Zugangsbeschränkung vor der gesamten Anwendung
einschließlich `/api/`. Das optionale `frontend/ingress.example.yaml` enthält
nur die Weiterleitung und TLS-Platzhalter. Richten Sie vor dem Einsatz auch die
Authentifizierung und das TLS-Secret ein. Die API begrenzt Uploads je Datei und
für die gesamte Nachricht. Die Proxys leiten die Daten ohne Vorpufferung weiter.

## Vorbereitung

1. Kontrollieren Sie den gewählten Kontext und die gerenderten Imagepfade. Für
   lokale Tests die aus dem aktuellen Branch gebauten Images
   `gremienpilot-frontend:gemma4-lora` und `gremienpilot-backend:gpu-gemma4-lora`
   in die Testknoten importieren. Für die Auslieferung in den beiden
   Deployment-Dateien die vom Build erzeugten Registry-Referenzen mit
   `sha-<commit>` bzw. `sha-<commit>-gpu` verwenden. Der Veröffentlichungsworkflow
   aktualisiert diese bei einem Main-Build. Bei einem eigenen Branch die
   zugehörigen Referenzen einsetzen.
2. Prüfen Sie die StorageClass und den Platzbedarf. `tops-backend-data` enthält
   unter `/app/data/sessions.sqlite3` Sitzungen und Profile sowie unter
   `/app/uploads` Audio und PDF. SQLite benötigt lokales Dateisystemverhalten,
   insbesondere zuverlässige Sperren. Vor Änderungen beide Bereiche gemeinsam
   sichern. Hinweise zur [Wiederherstellung](../docs/installation.md#sicherung-und-wiederherstellung).
3. Für das interne Profil den Modellsatz mit `python scripts/prepare_gemma4.py --bootstrap`
   vorbereiten. Im Namespace `tops` das Volume `models-llama-0` für das
   StatefulSet vor dem Start mit `weights/`, `gemma-4-31b-protokoll-f16.gguf`
   und `checksums.sha256` aus `data/gemma4/` befüllen. Den Modellserver mit
   mindestens 24 GiB RAM einplanen und den tatsächlichen Bedarf messen.
   Der Start prüft die GGUF-Prüfsumme gegen `LLM_MODEL_REVISION` aus der
   Backend-ConfigMap sowie Projektor und Adapter gegen das Manifest.
4. Für den externen Dienst stattdessen in `external/kustomization.yaml`
   `LLM_BASE_URL`, `LLM_MODEL` und eine zum Modell gehörende, nachgewiesene
   `LLM_MODEL_REVISION` setzen. Ohne unveränderliche Revision ist der
   Wiederanlauf eines Modelljobs gesperrt. Der externe Dienst muss den
   Modelllistenaufruf und die erforderlichen strukturierten Antworten unterstützen.
   Das Profil verwendet `structured`. Bei einem Profilwechsel vorhandene
   StatefulSets und Volumes separat prüfen, da `apply` alte Ressourcen erhält.
5. Für ein manuelles Secret bei Bedarf `k8s/secrets/example-secret.yaml` nach
   `k8s/secrets/secret.yaml` kopieren. Tragen Sie `HF_TOKEN` für die
   Sprechererkennung ohne vorgeladene Modelle und gegebenenfalls `LLM_API_KEY`
   ein. Entfernen Sie unbenutzte Schlüssel. Das Skript wendet die lokale Datei
   an, wenn vorhanden. Keine Zugangsdaten einchecken. Das Profil `sealed` benötigt
   die installierte SealedSecrets-CRD, den Controller und ein mit dessen Schlüssel
   für `tops/tops-secret` verschlüsseltes Secret. Es lehnt ein zusätzliches
   lokales Secret ab.

## Bereitschaft prüfen

`deploy.sh` wartet auf die aktuellen Rollouts der gewählten Variante. Standard
sind vier Stunden pro Rollout, änderbar etwa mit `ROLLOUT_TIMEOUT=30m`. Erst
wenn die laufende Modellkonfiguration zum Profil passt und der Webserver
`/`, `/health` und `/api/llm/diagnostics` erfolgreich beantwortet, meldet das
Skript Bereitschaft. Die Diagnose prüft den konfigurierten Dienst und die
Modellkennung. Sie misst keine Inferenzqualität. Änderungen an ConfigMap oder
Secret erfordern nach Abschluss laufender Jobs einen Neustart der betroffenen
Workloads.

Der Frontend-Pod liest Nameserver und die Suchdomain für seinen Namespace aus
`/etc/resolv.conf`. nginx nutzt beide für den Backend-Aufruf. Bei fehlender
Suchdomain schlägt der Start sichtbar fehl. Zur Kontrolle in einem Testnamespace
den Namespace anpassen und beide Zugriffe aus dem Frontend-Pod prüfen.

```bash
kubectl -n tops get pods,svc,pvc
kubectl -n tops exec deployment/tops-frontend -- cat /etc/resolv.conf
kubectl -n tops exec deployment/tops-frontend -- wget -qO /dev/null http://127.0.0.1/health
kubectl -n tops exec deployment/tops-frontend -- wget -qO /dev/null http://127.0.0.1/api/llm/diagnostics
```

Der Standard in `backend/configmap.yaml` aktiviert die modellgestützte
TOP-Erkennung mit `AGENDA_DETECTION_USE_LLM=true`. Pro Auftrag können
`use_llm` oder `agenda_use_llm` den Standard überschreiben. Weitere
[Betriebsparameter](../docs/konfiguration.md) und
[Modellvorgaben](../docs/llm-configuration.md) gelten auch im Cluster.
