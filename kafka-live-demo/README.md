# Apache Kafka Live Demo

An eight-scene interactive demonstration for my Advanced Distributed Systems coursework. I worked on the demo with AI-assisted development tools. It uses a local three-broker Kafka 4.3.0 KRaft cluster running in Docker Compose, a Java HTTP backend, and a JavaScript dashboard.

## What the demo covers

- Cluster health, topics, message keys and partitions
- Replication, in-sync replicas (ISR), and producer acknowledgments
- Consumer groups, assignments and lag
- Broker failure, leader election, recovery, retention and replay
- Delivery semantics and a conceptual network-isolation simulation

The dashboard combines real Kafka operations and explanatory animations. The network-isolation animation is conceptual, not a real network partition.

## Run locally

The supplied setup targets an Intel Mac with Docker Desktop and uses Linux/amd64 containers. Run from this folder:

```bash
bash "Install Kafka Demo.command"
```

The installer builds the local image, starts three brokers and a dashboard, and waits for readiness. Open the reported local URL (normally http://127.0.0.1:8787/). Stop the containers rather than deleting their volumes if you want to keep the demo data.

The `classes/` files are the supplied compiled Java classes required by the original Dockerfile. The corresponding Java source is included in `src/`. The source-to-binary build has not been independently reproduced in this review.

The local demo has plaintext internal listeners. It is not intended for public or production deployment. The reset action and lifecycle test can erase demo data; use them only in an isolated demo cluster.

## Review status

The JavaScript and shell scripts passed syntax checks. Docker and the complete cluster were not run again in the current review environment.
