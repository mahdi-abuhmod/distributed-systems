#!/bin/bash
set -u
box=/opt/cafe/signals/b$KAFKA_NODE_ID
pid=""
stop_node(){
 if [ -n "$pid" ]; then
  kill -"$1" "$pid" 2>/dev/null || true
  for i in {1..12}; do
   kill -0 "$pid" 2>/dev/null || break
   sleep 1
  done
  if kill -0 "$pid" 2>/dev/null; then
   echo "Shutdown deadline reached. Kafka will recover its log on restart."
   kill -KILL "$pid" 2>/dev/null || true
  fi
  wait "$pid" 2>/dev/null || true
  pid=""
 fi
}
trap 'stop_node TERM; exit 0' TERM INT
start_node(){
 if [ -z "$pid" ]; then
  /etc/kafka/docker/run &
  pid=$!
 fi
}
echo idle > "$box.done"
start_node
while true; do
 if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then pid=""; fi
 if [ -f "$box.cmd" ]; then
  read -r ticket action < "$box.cmd" || true
  rm -f "$box.cmd"
  case "$action" in
   start) start_node;;
   stop) stop_node TERM;;
   fail) stop_node KILL;;
   clear) if [ -n "$pid" ]; then continue; fi
          rm -rf -- /var/lib/kafka/data/cafe43 || continue;;
   *) continue;;
  esac
  echo "$ticket" > "$box.done"
 fi
 if [ -n "$pid" ]; then echo running > "$box.state";else echo stopped > "$box.state";fi
 sleep 1
done
