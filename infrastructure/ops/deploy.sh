#!/usr/bin/env bash
set -euo pipefail
umask 027
: "${TASKFLOW_IMAGE:?Falta la referencia de la API}"
: "${TASKFLOW_NOTIFICATIONS_IMAGE:?Falta la referencia de notificaciones}"
: "${TASKFLOW_HEALTH_URL:?Configura la URL HTTPS pública de salud en el runner}"
cd "$(dirname "$0")/../.."
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Se requiere Node 24")'
export COMPOSE_PROJECT_NAME=taskflow-stack
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_ENV_FILES
# Use production.env even when the runner shell has local development settings.
unset TASKFLOW_DB_PASSWORD TASKFLOW_NOTIFICATIONS_DB_PASSWORD TASKFLOW_JWT_SECRET TASKFLOW_MAIL_FROM
unset TASKFLOW_RABBIT_PASSWORD TASKFLOW_SERVICE_KEY GRAFANA_PASSWORD GRAFANA_PORT HTTPS_BIND TLS_DIR
unset TASKFLOW_RABBIT_PUBLISHER_PASSWORD TASKFLOW_RABBIT_CONSUMER_PASSWORD
unset TASKFLOW_PREVIOUS_SERVICE_KEY
export TASKFLOW_SECURITY_DIR=/opt/taskflow/.local/security
unset TASKFLOW_OTLP_ENDPOINT TASKFLOW_TRACE_SAMPLE_RATE
unset SMTP_HOST SMTP_PORT SMTP_AUTH SMTP_TLS SMTP_USER SMTP_PASSWORD
settings=/etc/taskflow/production.env
node infrastructure/ops/internal-tls.mjs --check /etc/taskflow/internal
stack=(docker compose -p "$COMPOSE_PROJECT_NAME" --env-file "$settings" -f compose.stack.yaml)
probe_host=$("${stack[@]}" config --format json | node infrastructure/ops/validate-production.mjs --probe-host)
"${stack[@]}" pull api notifications
# Resolve every support image before migrating either database or replacing a JVM.
"${stack[@]}" pull --policy missing db notifications-db broker proxy otel-collector loki tempo prometheus blackbox grafana
"${stack[@]}" up -d --no-build --wait --wait-timeout 120 db notifications-db
# V12 requires a verified backup and a manual maintenance window with the writers stopped.
node infrastructure/dev/transfer.mjs --stack "$settings"

install -d -m 750 /opt/taskflow/infrastructure/ops
install -m 640 compose.stack.yaml /opt/taskflow/compose.stack.yaml
cp -R infrastructure/ops/. /opt/taskflow/infrastructure/ops/
cd /opt/taskflow
# Only the validated DNS name is used for SNI and Host. Trust the exporter's system roots.
install -d -m 700 .local
"${stack[@]}" config --format json | node infrastructure/ops/internal-tls.mjs --compose /etc/taskflow/internal .local/security
sed "s/\"localhost\"/\"$probe_host\"/g" infrastructure/ops/observability/blackbox.yaml |
    install -m 644 /dev/stdin .local/blackbox.yaml
chmod -R a+rX infrastructure/ops/broker infrastructure/ops/grafana infrastructure/ops/dashboards infrastructure/ops/prometheus.yml \
    infrastructure/ops/alerts infrastructure/ops/observability
# Reopen individual bind mounts on a coordinated change of credentials or certificates.
"${stack[@]}" up -d --no-build --no-deps --force-recreate --wait --wait-timeout 120 broker
# Compose starts notifications only once its API, database and broker are ready.
"${stack[@]}" up -d --no-build --wait --wait-timeout 300 --force-recreate api notifications
# Reload files mounted from the checkout even when the supporting images did not change.
"${stack[@]}" up -d --no-build --no-deps --force-recreate --wait --wait-timeout 120 proxy
"${stack[@]}" up -d --no-build --force-recreate --wait --wait-timeout 120 \
    otel-collector loki tempo prometheus blackbox grafana
curl --fail --silent --show-error --retry 15 --retry-delay 4 --retry-all-errors --max-time 10 \
    "$TASKFLOW_HEALTH_URL" | node -e '
    const body = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    if (body.status !== "UP") process.exit(1)
'
printf '%s\n%s\n' "$TASKFLOW_IMAGE" "$TASKFLOW_NOTIFICATIONS_IMAGE" > deployed-image.txt
