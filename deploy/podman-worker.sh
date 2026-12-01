#!/bin/sh
set -eu
exec sh "$(dirname "$0")/../src/podman-worker.sh" "$@"
