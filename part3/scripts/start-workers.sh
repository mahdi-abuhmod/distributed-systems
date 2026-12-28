#!/usr/bin/env bash
set -eu
if [[ $# -eq 0 || ! $1 =~ ^[1-9][0-9]*$ ]]; then
  echo "Usage: $0 COUNT [worker flags]" >&2
  exit 2
fi
count=$1
shift
cd "$(dirname "$0")/.."
pids=()
cleanup() {
  trap - EXIT INT TERM
  for pid in "${pids[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  wait || true
}
trap cleanup EXIT
trap 'exit 0' INT TERM
for ((i=1; i<=count; i++)); do
  ./bin/worker -id "w$i" "$@" &
  pids+=("$!")
done
wait
