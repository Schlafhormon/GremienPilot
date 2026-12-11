FROM docker:29-cli@sha256:eade43d42d61395f3378ab33afb671f8f31cdc1429a525341911346348173c35
RUN --mount=type=bind,source=.certs,target=/tmp/project-certs \
    if [ -s /tmp/project-certs/custom-ca.crt ]; then \
      cp /tmp/project-certs/custom-ca.crt /usr/local/share/ca-certificates/gremienpilot.crt && update-ca-certificates; \
    fi && apk add --no-cache python3
COPY scripts/updater/supervisor.py /opt/updater/supervisor.py
ENV PYTHONDONTWRITEBYTECODE=1 GIT_TERMINAL_PROMPT=0
ENTRYPOINT ["python3", "-I", "-u", "/opt/updater/supervisor.py"]
