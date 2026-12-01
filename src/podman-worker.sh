#!/bin/sh
# The image supplies its own named worker profile and Bell plugins.
set -eu

: "${DSH_MULTIUSER_WORKER_IMAGE:?set a locally provisioned worker image}"
: "${DSH_MULTIUSER_WORKER_NETWORK:?set a network with a deployment egress policy}"
: "${DSH_MULTIUSER_WORKSPACE:?missing workspace}"
: "${DSH_MULTIUSER_IPC:?missing IPC directory}"
: "${DSH_MULTIUSER_SOCKET:?missing socket}"
: "${DSH_HOME:?missing Harness Home}"

exec podman run --rm --init --pull=never --userns=keep-id \
  --cap-drop=all --security-opt=no-new-privileges --read-only \
  --pids-limit="${DSH_MULTIUSER_PIDS_LIMIT:-256}" \
  --memory="${DSH_MULTIUSER_WORKER_MEMORY:-2g}" \
  --cpus="${DSH_MULTIUSER_WORKER_CPUS:-2}" \
  --network="$DSH_MULTIUSER_WORKER_NETWORK" \
  --volume "$DSH_HOME:$DSH_HOME:rw" \
  --volume "$DSH_MULTIUSER_WORKSPACE:$DSH_MULTIUSER_WORKSPACE:rw" \
  --volume "$DSH_MULTIUSER_IPC:$DSH_MULTIUSER_IPC:rw" \
  --workdir "$DSH_MULTIUSER_WORKSPACE" \
  --tmpfs /tmp --env HOME="$DSH_HOME" --env DSH_HOME \
  --env DSH_MULTIUSER_SOCKET --env DSH_MULTIUSER_WORKSPACE \
  --env DEEPSEEK_API_KEY --env DEEPSEEK_BASE_URL \
  --env BELLAI_CLIENT_TARGET_URL --env BELLAI_DSH_CLIENT_ID --env BELLAI_DSH_SERVICE_KEY \
  --env A2A_CLIENT_KEYS --env DSH_A2A_PUBLIC_URL \
  "$DSH_MULTIUSER_WORKER_IMAGE" "$@"
