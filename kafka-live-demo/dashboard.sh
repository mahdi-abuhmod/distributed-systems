#!/bin/bash
cd /opt/cafe || exit 1
while true; do
 java -XX:ActiveProcessorCount=2 -Xmx384m -cp 'classes:/opt/kafka/libs/*' Cafe &
 pid=$!
 trap 'kill "$pid"; wait "$pid"; exit 0' TERM INT
 wait "$pid"
 sleep 1
done
