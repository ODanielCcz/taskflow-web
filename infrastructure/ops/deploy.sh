#!/usr/bin/env bash
set -euo pipefail
: "${TASKFLOW_IMAGE:?Configura la imagen por digest}"
: "${TASKFLOW_HEALTH_URL:?Configura la URL HTTPS pública de salud en el runner}"
[[ "$TASKFLOW_HEALTH_URL" == https://* && "$TASKFLOW_IMAGE" == ghcr.io/*@sha256:* ]]
cd "$(dirname "$0")/../.."
install -d -m 750 /opt/taskflow/infrastructure/ops
cp compose.stack.yaml /opt/taskflow/
cp -R infrastructure/ops/. /opt/taskflow/infrastructure/ops/
cd /opt/taskflow
stack=(docker compose --env-file /etc/taskflow/production.env -f compose.stack.yaml)
"${stack[@]}" config --quiet
"${stack[@]}" pull api
"${stack[@]}" up -d --no-build
curl --fail --retry 15 --retry-delay 4 --retry-all-errors --max-time 10 "$TASKFLOW_HEALTH_URL"
printf '%s\n' "$TASKFLOW_IMAGE" > deployed-image.txt
