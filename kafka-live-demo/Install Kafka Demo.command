#!/bin/bash
set -e
cd "$(dirname "$0")"
export PATH="/Applications/Docker.app/Contents/Resources/bin:/usr/local/bin:$HOME/.docker/bin:$PATH"
export COMPOSE_PROJECT_NAME=kafka-demo
fail(){ echo "$1" >&2; exit 1; }
trap 'echo "Installation interrupted. Check Docker Desktop and the message above, then retry."' ERR
mac=false
if [ "$(uname)" = Darwin ]; then mac=true; fi
command -v docker >/dev/null || fail "Install Docker Desktop for Intel Mac first."
echo "1/4   Waiting for Docker Desktop..."
if $mac && ! docker info >/dev/null 2>&1; then open -a Docker; fi
for i in {1..90}; do docker info >/dev/null 2>&1 && break; sleep 2; done
docker info >/dev/null 2>&1 || fail "Open Docker Desktop and finish its setup first."
docker compose version
endpoint=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
case "$endpoint" in unix://*) ;; *) fail "Select the local Docker Desktop context first.";; esac
for id in $(docker ps -aq --filter label=com.docker.compose.project=kafka-demo); do
 [ "$(docker inspect -f '{{index .Config.Labels "edu.birzeit.cafe"}}' "$id")" = "43" ] || fail "Another project uses kafka-demo. No changes made."
done
for vol in data1 data2 data3 signals; do
 if docker volume inspect "kafka-demo_$vol" >/dev/null 2>&1; then
  [ "$(docker volume inspect -f '{{index .Labels "edu.birzeit.cafe"}}' "kafka-demo_$vol")" = "43" ] || fail "Existing unrelated volume kafka-demo_$vol. No changes made."
 fi
done
echo "2/4   Checking the Kafka image..."
base=apache/kafka:4.3.0
docker image inspect "$base" >/dev/null 2>&1 || docker pull --platform linux/amd64 "$base"
[ "$(docker image inspect -f '{{.Os}}/{{.Architecture}}' "$base")" = linux/amd64 ] || fail "Expected Linux x86-64 Kafka image."
port=$(sed -n 's/^CAFE_PORT=//p' .env 2>/dev/null || true)
case "$port" in 878[7-9]|879[0-9]) ;; *) port=8787;; esac
while ! docker compose ps -q dashboard | grep -q .; do
 if ! lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1 && ! docker ps -q --filter publish="$port" | grep -q .; then break; fi
 port=$((port+1))
 [ "$port" -le 8799 ] || fail "No free local port from 8787 to 8799."
done
printf 'CAFE_PORT=%s\n' "$port" >.env
export CAFE_PORT="$port"
echo "3/4   Packaging the dashboard and three Kafka nodes..."
docker build --platform linux/amd64 --build-arg BASE="$base" -t kafka-demo-local:4.3.0 .
docker compose up -d --no-build --pull never
url="http://127.0.0.1:$port/"
echo "4/4   Checking the controller, topics and all replicas at $url"
for i in {1..120}; do
 if [ "$(curl -fs --max-time 2 "${url}ready" || true)" = CAFE43_READY ]; then
  echo "Ready! Next time start kafka-demo from Docker Desktop and open $url"
  if $mac; then open "$url"; fi
  exit 0
 fi
 printf '.'
 sleep 2
done
docker compose ps
fail "Still waiting. Check $url and Docker Desktop logs for kafka-demo."
