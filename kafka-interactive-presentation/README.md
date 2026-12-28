# Apache Kafka Interactive Presentation

A ten-slide web presentation for Advanced Distributed Systems. It uses interactive visual simulations to explain concepts such as partitions, consumer groups, replication, acknowledgments, delivery semantics and the KRaft metadata quorum.

This is an educational simulation, separate from the live Kafka demo. It does not connect to a Kafka cluster.

## Run

Use Node.js and run from this folder:

```bash
npm start
```

Open http://127.0.0.1:3000/ in a browser. Use the navigation controls, change the theme, adjust the animation speed or reset the simulation.

The JavaScript files passed syntax checks, and the local server and assets were checked. The browser interactions have not been independently retested in this review environment.
