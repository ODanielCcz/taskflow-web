#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
node -e 'if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("Se requiere Node 24")'
if (( $# > 1 )); then echo 'Usa deploy, rollback o recover.' >&2; exit 2; fi
action=${1:-deploy}
case "$action" in
    deploy|rollback|recover) ;;
    *) echo 'Usa deploy, rollback o recover.' >&2; exit 2 ;;
esac
# The workflow and manual recovery share one lock on the production host.
mkdir -p /opt/taskflow
exec 9>/opt/taskflow/release.lock
flock -n 9 || { echo 'Hay otro cambio de versión en curso.' >&2; exit 1; }
exec node infrastructure/ops/release.mjs "$action"
