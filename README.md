# Distributed Systems Projects

Academic coursework for **Advanced Distributed Systems (ENCS5324)** at Birzeit University. This repository contains two related exercises from a single assignment: a gRPC live log viewer and a distributed proof-of-work search service. The focus is learning distributed communication, concurrency, failure handling and basic service monitoring.

## Projects

| Project | Main ideas | Source |
| --- | --- | --- |
| Live Log Viewer | Unary, server-streaming and bidirectional gRPC; input validation and warning/error notifications | [part2](part2/) |
| Distributed Proof-of-Work | REST job API, gRPC coordinator/worker communication, SHA-256 search, heartbeats, task reassignment and live progress | [part3](part3/) |

## Architecture

```text
Log viewer:  Client <--- gRPC ---> Log server

Proof-of-work:
 Browser / REST client <--- HTTP + SSE ---> Coordinator
                                             |  gRPC
                                             +-- Worker 1
                                             +-- Worker 2
                                             +-- ...
```

## Testing and learning outcomes

- The original coursework documents concurrent jobs, cancellation, worker interruption and reassignment, and invalid-request handling.
- The original report records a median search time of about **49.3 ms with one worker** and **23.8 ms with four local workers** for its difficulty-5 test (about 2.07× speedup). These are coursework measurements, not a general performance guarantee.
- The browser-client test suite passed **5/5 tests** during portfolio preparation. These are simulated client-state tests, not an end-to-end backend validation.
- Go unit tests and a process-level integration test are included. They were not rerun during the latest review because the required Go toolchain was not installed in that review environment.

## Scope and limitations

This is an educational project, not a production security system or a deployed SOC platform. It uses local test services and unencrypted gRPC connections; run it only in a trusted local environment. The log stream uses sample events, not real-world security telemetry. The original source and its module structure have been preserved; this overview was added to make the coursework easier to understand and reproduce.

## Coursework report

[Original assignment report (PDF)](docs/assignment-report.pdf) — diagrams, experiments, screenshots and measured results. This unedited copy contains personal information and is retained for private review; review it before making this repository public.

## Getting started

Run the commands below from the extracted directory, using Go 1.27.4. The two Go modules are independent. The first build downloads the dependencies listed in their module files, unless your Go module cache already contains them. The generated Protocol Buffers bindings are included.

## Part 2 — Live Log Viewer

In terminal 1:

```sh
cd part2
go build ./...
go test ./...
go run ./server -port 50051
```

In terminal 2:

```sh
cd part2
go run ./client -addr 127.0.0.1:50051
```

The client runs the unary, server-streaming and bidirectional demonstrations and then exits. Press Ctrl-C to stop the server.

## Part 3 — Distributed proof-of-work search

In terminal 1:

```sh
cd part3
go build ./...
go test ./...
mkdir -p bin
go build -o bin/coordinator ./cmd/coordinator
go build -o bin/worker ./cmd/worker
./bin/coordinator -http 127.0.0.1:18080 -grpc 127.0.0.1:18061 -range-size 100000
```

In terminal 2, start four workers. Change the count to run the scalability experiment. Press Ctrl-C to stop the group.

```sh
cd part3
bash scripts/start-workers.sh 4 -coordinator 127.0.0.1:18061 -heartbeat 1s -progress 50ms
```

Open http://127.0.0.1:18080/ in a browser, or use terminal 3:

```sh
base=http://127.0.0.1:18080
curl -sS "$base/workers"
curl -i -X POST "$base/jobs" -H 'Content-Type: application/json' -d '{"data":"hello","difficulty":5}'
# Replace the text between the quotes with the returned job_id.
job='YOUR_JOB_ID'
curl -N "$base/jobs/$job/events"
curl -sS "$base/jobs/$job"
curl -sS "$base/jobs"
# To cancel a running job, substitute its ID and run this in another terminal.
curl -i -X DELETE "$base/jobs/$job"
```

After building the two binaries, run the process-level and web client tests from part3. These commands use Python 3 on a POSIX system and Node.js with the built-in test runner.

```sh
python3 scripts/test-system.py
node --test scripts/test-console.cjs
```

## Apache Kafka coursework

- [Kafka Live Demo](kafka-live-demo/) — eight interactive scenes using a local three-broker Kafka cluster, Docker Compose and a Java backend.
- [Kafka Interactive Presentation](kafka-interactive-presentation/) — ten educational slides with browser-based simulations of distributed messaging concepts.

These demos are part of ongoing coursework; they have not yet been presented in class.
