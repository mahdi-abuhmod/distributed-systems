window.KafkaDeck = window.KafkaDeck || {};

window.KafkaDeck.SLIDES = [
  /* ==================== COVER SLIDE ==================== */
  {
    id: 'presentation-cover',
    section: 'WELCOME',
    title: 'Apache Kafka',
    summary: 'Distributed event streaming · Architecture, concepts & interactive demonstrations',
    notes: `
      <p><strong>Opening:</strong> Welcome the audience and introduce the presentation.</p>
      <p><strong>Presented by:</strong> Wadee Owaise and Mahdi Abu Hmod.</p>
    `,
    render: () => `
      <section class="cover-slide" aria-label="Apache Kafka presentation title slide">
        <div class="cover-orbit cover-orbit-one"></div>
        <div class="cover-orbit cover-orbit-two"></div>
        <div class="cover-grid-glow"></div>
        <div class="cover-content">
          <div class="cover-eyebrow"><span class="cover-live-dot"></span> DISTRIBUTED EVENT STREAMING</div>
          <div class="cover-title-wrap">
            <div class="cover-kafka-mark" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
            <div>
              <h1 class="cover-title">APACHE <em>KAFKA</em></h1>
              <p class="cover-subtitle">The architecture behind real-time data streams</p>
            </div>
          </div>
          <div class="cover-rule"><span></span></div>
          <div class="cover-presented-label">PRESENTED BY</div>
          <div class="cover-presenters">
            <div class="cover-presenter"><span class="cover-presenter-index">01</span><span>Wadee Owaise</span></div>
            <div class="cover-presenter-divider"></div>
            <div class="cover-presenter"><span class="cover-presenter-index">02</span><span>Mahdi Abu Hmod</span></div>
          </div>
          <div class="cover-footer"><span>ARCHITECTURE</span><i></i><span>REPLICATION</span><i></i><span>STREAM PROCESSING</span></div>
        </div>
        <div class="cover-side-note">A DEEP DIVE INTO EVENT-DRIVEN SYSTEMS</div>
      </section>
    `
  },
  /* ==================== SLIDE 1 ==================== */
  {
    id: 'rpc-vs-kafka',
    section: '01 · MICROSERVICES',
    title: 'Direct RPC vs. Event-Driven Messaging',
    summary: 'Sync HTTP round-trips vs. Kafka append + independent consumer pulls',
    notes: `
      <p><strong>Before explaining:</strong> Briefly define a microservice, synchronous request/response, HTTP request versus HTTP response, and what it means for a downstream service to be unavailable. Then define producer (writes records), broker (stores records), and consumer (reads records). Clarify that a broker ACK confirms the configured Kafka publishing condition; it does not mean downstream services have processed the event.</p>
      <p><strong>Real-World Accuracy Note:</strong> Kafka does NOT "push" events into a special per-service buffer when a service crashes.</p>
      <ul>
        <li><strong>Left (Direct Sync RPC):</strong> Order Service sends synchronous HTTP/gRPC calls and blocks waiting for every downstream response (<code>200 OK</code>). When Email Service crashes, a <code>503 / Timeout</code> returns to Order Service and fails or stalls checkout.</li>
        <li><strong>Right (Kafka Log + Pull):</strong> Order Service appends once to <code>orders.created</code> (P0 Leader) and gets an immediate broker <code>ACK</code>—decoupled from all consumers.</li>
        <li><strong>Independent Fetch Timing:</strong> Use the three Fetch buttons. Click Inventory before producing an order: its FetchRequest reaches the leader at the current log end. The broker waits up to the consumer's <code>fetch.max.wait.ms</code> (default <code>500</code> ms) when the request has not met <code>fetch.min.bytes</code> (default <code>1</code> byte). If the wait expires with no record available, the broker returns a normal <code>FetchResponse</code> whose records field contains zero records—not a blank response body or a network error—and the consumer immediately retries the same offset. The simulation repeats that empty-response/retry loop until a record is appended. Click Payment after the append to see an existing record returned immediately. The numeric field below the diagram changes the wait for subsequent fetch requests.</li>
        <li><strong>Independent Offsets:</strong> Each group tracks its own progress and fetches independently. After a real record is returned, this teaching demo pauses that group's loop so you can click Fetch again for the next offset; real clients normally continue fetching as the application polls.</li>
        <li><strong>Recovery:</strong> Restarting Email makes its Fetch button available again. Click it repeatedly to catch up from its last position, one record per request in this simplified demo.</li>
      </ul>
    `,
    render: () => `
      <div class="slide-container s2-slide-container">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">01 · Microservices Communication</div>
            <h2 class="slide-title">Direct Sync RPC vs. Kafka Commit Log &amp; Pull Consumers</h2>
          </div>
        </div>

        <div class="control-bar">
          <button class="btn btn-cyan" id="s2SendOne">📦 Place 1 Order</button>
          <button class="btn btn-amber" id="s2Spike">🔥 Traffic Burst (4×)</button>
          <button class="btn btn-rose" id="s2ToggleCrash">💥 Crash Email Service</button>
          <span hidden id="s2StatusText">
            All services healthy. Try Fetch Inventory before placing an order, then Fetch Payment after the append.
          </span>
        </div>

        <div class="grid-2 s2-slide-grid">
          <!-- Left: Direct RPC -->
          <div class="panel">
            <div class="panel-title">
              <span>Direct Synchronous RPC (HTTP / gRPC)</span>
              <span class="badge badge-rose" id="s2RpcBadge">Sync Request ↔ Response</span>
            </div>
            <div class="sim-canvas s2-fixed-canvas">
              <svg id="s2RpcSvg" class="sim-svg" viewBox="0 0 560 270"></svg>
            </div>
          </div>

          <!-- Right: Kafka Broker -->
          <div class="panel panel-highlight">
            <div class="panel-title">
              <span>Apache Kafka (Append + Consumer Pull)</span>
              <span class="badge badge-emerald" id="s2KafkaBadge">orders.created · P0</span>
            </div>
            <div class="sim-canvas s2-fixed-canvas">
              <svg id="s2KafkaSvg" class="sim-svg" viewBox="0 0 560 245"></svg>
            </div>
            <div class="s2-fetch-panel">
              <div class="s2-fetch-config-row">
                <label for="s2FetchMaxWait">Consumer config <code>fetch.max.wait.ms</code></label>
                <input id="s2FetchMaxWait" type="number" min="0" max="60000" step="50" value="500" aria-label="fetch.max.wait.ms in milliseconds" />
                <span>ms · default 500</span>
              </div>
              <div class="s2-fetch-buttons">
                <button class="btn btn-cyan" id="s2FetchInv">⬇ Fetch Inventory</button>
                <button class="btn btn-emerald" id="s2FetchPay">⬇ Fetch Payment</button>
                <button class="btn btn-violet" id="s2FetchEmail">⬇ Fetch Email</button>
              </div>
              <p id="s2FetchHint" class="s2-fetch-hint" role="status">At the log end, the broker waits up to 500 ms; an empty FetchResponse triggers another request at the same offset.</p>
            </div>
          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 2 ==================== */
  {
    id: 'core-log',
    section: '02 · CORE LOG',
    title: 'The Core Abstraction: Append-Only Commit Log',
    summary: 'Append-only partition log, consumer Fetch requests, and independent group offsets vs. destructive queue',
    notes: `
      <p><strong>Before explaining:</strong> Define a topic as a named stream, a partition as an ordered log within that topic, an offset as a record position, and retention as the policy controlling how long records remain. Emphasize that a committed consumer offset is the <em>next</em> offset to read. Consumers can maintain independent positions over the same retained records.</p>
      <p><strong>Commit Log Semantics:</strong> Show the lifecycle of sequential partition offsets, independent consumer pulls, and group offset management. The Group Coordinator box is a conceptual broker-side role, not a separate dedicated server.</p>
      <ul>
        <li><strong>Initial position:</strong> The three visible records (offsets 0–2) are retained history already consumed by both groups. Both groups start caught up at next offset 3, so you can immediately demonstrate a fetch at the current tail.</li>
        <li><strong>Produce:</strong> Appends a new immutable record to the tail of the partition log in O(1) sequential time and returns <code>ACK</code>.</li>
        <li><strong>True Pull (FetchRequest):</strong> Each Fetch button sends <code>FetchRequest(offset=N)</code> from Consumer → Broker. At the log end, the broker waits up to <code>fetch.max.wait.ms</code> (default <code>500</code> ms) if the request has not met <code>fetch.min.bytes</code> (default <code>1</code> byte). When that wait expires with no data, Kafka returns a normal <code>FetchResponse</code> whose records field contains zero records; the response still has its normal protocol structure and it is not a failed request. The consumer then issues another <code>FetchRequest(offset=N)</code> at the same offset. This slide simulates that repeated empty-response/retry cycle until the producer appends N. If N already exists when a request arrives, it is returned immediately; the consumer processes it and commits <code>N+1</code> through its Group Coordinator. Adjust the <code>fetch.max.wait.ms</code> field above to change the maximum broker wait for subsequent fetches.</li>
        <li><strong>Group Coordinator:</strong> The coordinator manages committed offsets independently for each consumer group and partition. The coordinator abstraction manages each group's committed next offset independently for Billing and Analytics; it is a broker role, not a separate dedicated server.</li>
        <li><strong>Replayability:</strong> Clicking <strong>Seek Analytics → 0</strong> updates Analytics' pointer (<code>seekToBeginning</code>) without affecting Billing or mutating the log.</li>
        <li><strong>Compare with Traditional Queue:</strong> Switch to Queue mode to show destructive pop/ACK removal—once Billing consumes a message, it is gone forever for Analytics.</li>
      </ul>
    `,
    render: () => `
      <div class="slide-container">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">02 · Core Log</div>
            <h2 class="slide-title">Immutable Commit Log &amp; Group Coordinator</h2>
          </div>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-tab active" id="s3ModeKafka">Kafka Commit Log</button>
            <button class="btn btn-tab" id="s3ModeQueue">Traditional Queue (FIFO Pop)</button>
          </div>
        </div>

        <div class="control-bar">
          <button class="btn btn-cyan" id="s3Produce">➕ Produce at tail</button>
          <button class="btn btn-emerald" id="s3ReadA">⬇ Billing Fetch (or wait)</button>
          <button class="btn btn-violet" id="s3ReadB">⬇ Analytics Fetch (or wait)</button>
          <button class="btn btn-amber" id="s3RewindB">⏪ Seek Analytics → 0</button>
        </div>
        <div class="s3-fetch-settings">
          <label for="s3FetchMaxWait">Consumer config <code>fetch.max.wait.ms</code></label>
          <input id="s3FetchMaxWait" type="number" min="0" max="60000" step="50" value="500" aria-label="fetch.max.wait.ms in milliseconds" />
          <span>ms · default 500</span>
          <p id="s3TailHint" class="s3-tail-hint" role="status">At the log end, the broker waits up to 500 ms; an empty FetchResponse makes the consumer retry the same offset.</p>
        </div>

        <div class="panel panel-highlight" style="flex:1; min-height:0; justify-content:space-between; gap:12px;">
          <div class="panel-title">
            <span>Topic: <code style="color:var(--cyan)">orders.events</code> (Partition 0)</span>
          </div>

          <!-- Enlarged animated wire-protocol flow + Group Coordinator offset state -->
          <div class="sim-canvas s3-stage-lg">
            <svg id="s3Svg" class="sim-svg" viewBox="0 0 1160 325"></svg>
          </div>

          <!-- Retained partition records -->
          <div>
            <div class="s3-log-caption">Oldest retained offset: 0</div>
            <div id="s3LogStrip" class="log-strip"></div>
          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 3 ==================== */
  {
    id: 'partitions-keys',
    section: '03 · PARTITIONING',
    title: 'Partitions, Message Keys & Ordering',
    summary: 'Live murmur2(key) % N & Sticky Partitioner router with ordering guarantees',
    notes: `
      <p><strong>Before explaining:</strong> Explain why a topic is split into partitions: parallelism and distribution across brokers. Define a message key and partition routing. State the key guarantee up front: ordering is maintained within a partition, not globally across all partitions. Increasing the partition count can change the partition selected for a key.</p>
      <p><strong>Reference (Scaling Up — Partitions):</strong> A single topic log cannot exceed one disk/machine. Partitions split a topic horizontally across brokers.</p>
      <ul>
        <li><strong>Keyed Routing (Real Kafka Murmur2):</strong> Type any real text key (e.g., <code>user-A</code>, <code>order-9921</code>, or a customer email) and hit <strong>Enter</strong> or <strong>Send Event</strong>: Kafka computes <code>toPositive(murmur2(keyBytes)) % N</code>, so every record with that exact key lands in the same partition in strict chronological order.</li>
        <li><strong>Null Key (Sticky Partitioner, KIP-480 / KIP-794):</strong> Click <strong>Sticky (null key)</strong> (or leave the key box empty) to send unkeyed records. The demo simplifies null-key routing by rotating after three records. In classic sticky partitioning (KIP-480), the chosen partition is kept until a batch is completed / sent (including when linger.ms expires). The strictly uniform sticky partitioner (KIP-794) instead changes partitions after batch.size bytes have been produced for the current partition, regardless of when the batch is actually flushed. This demo models neither byte thresholds nor real batching.</li>
        <li><strong>Partition Count Pitfall:</strong> Toggle Partition Count from <strong>3 → 4</strong> to illustrate that existing records stay in their original partitions, while new records use the new <code>murmur2(key) % N</code> mapping. A key can therefore map to a different partition after expansion.</li>
      </ul>
      <p><strong>References:</strong> <a href="https://cwiki.apache.org/confluence/spaces/KAFKA/pages/120722025/KIP-480+Sticky+Partitioner" target="_blank" rel="noopener">KIP-480: Sticky Partitioner</a> · <a href="https://cwiki.apache.org/confluence/spaces/KAFKA/pages/191336857/KIP-794+Strictly+Uniform+Sticky+Partitioner" target="_blank" rel="noopener">KIP-794: Strictly Uniform Sticky Partitioner</a>.</p>
    `,
    render: () => `
      <div class="slide-container">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">03 · Partitioning &amp; Ordering</div>
            <h2 class="slide-title">Partitions &amp; Key-Based Routing</h2>
          </div>
        </div>

        <div class="control-bar">
          <label for="s4KeyInput" style="font-size:0.8rem; color:var(--text-muted); font-weight:600;">Key:</label>
          <input
            type="text"
            id="s4KeyInput"
            class="s4-key-input"
            value="user-A"
            placeholder="Type any key (empty = Sticky)..."
            autocomplete="off"
            spellcheck="false"
          />
          <button type="button" class="btn btn-tab" id="s4StickyBtn" aria-pressed="false" title="Toggle null key (Sticky Partitioner)">🧲 Sticky (null key)</button>
          <button type="button" class="btn btn-cyan" id="s4SendBtn">🚀 Send Event</button>
          <div style="margin-left:auto; display:flex; align-items:center; gap:8px;">
            <span style="font-size:0.78rem; color:var(--text-muted)">Partitions:</span>
            <button type="button" class="btn btn-tab active" id="s4P3">3</button>
            <button type="button" class="btn btn-tab" id="s4P4">4</button>
          </div>
        </div>

        <div class="grid-2" style="grid-template-columns: 0.92fr 1.08fr;">
          <div class="panel">
            <div class="panel-title">
              <span>Producer Partitioner Flow</span>
              <span class="badge badge-cyan" id="s4RouteNote">Ready</span>
            </div>
            <div class="sim-canvas" style="flex:1;">
              <svg id="s4Svg" class="sim-svg" viewBox="0 0 480 280"></svg>
            </div>
          </div>

          <div class="panel panel-highlight" style="justify-content:center;">
            <div class="panel-title">
              <span>Topic: <code style="color:var(--cyan)">user.activity</code></span>
              <span class="badge badge-emerald" id="s4TotalCount">0 messages</span>
            </div>
            <div id="s4PartitionsContainer" style="display:flex; flex-direction:column; gap:12px;"></div>
          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 4 ==================== */
  {
    id: 'consumer-groups',
    section: '04 · CONSUMER GROUPS',
    title: 'Consumer Groups & Rebalancing',
    summary: 'Interactive partition assignment, pull Fetch loops, idle consumers & Pub/Sub groups',
    notes: `
      <p><strong>Before explaining:</strong> Recap that a topic has partitions and that a consumer reads assigned partitions. Define <code>group.id</code>, partition assignment, and rebalancing. In a classic consumer group, each partition is assigned to at most one active consumer at a time; separate groups independently consume the same topic.</p>
      <p><strong>Reference (Scaling Consumers):</strong> Explain how Kafka unifies Queue (competing consumers inside 1 group) and Pub/Sub (multiple independent groups).</p>
      <ul>
        <li><strong>Pull Model:</strong> Each fetch cycle shows <code>FetchReq</code> travelling from the consumer to its partition leader, followed by <code>FetchResp</code> returning the record. The offset number in each moving bubble advances independently for each group and partition; brokers do not push records blindly.</li>
        <li><strong>Assignment demo:</strong> The animation uses a simplified modulo assignment, not Kafka's actual sticky assignor; treat the ownership changes as conceptual.</li><li><strong>Classic consumer-group parallelism:</strong> Click <strong>+ Add Consumer</strong> up to 4 (one active owner per partition in this classic group), then add a <strong>5th consumer</strong> to show it sitting <strong>IDLE</strong>. This one-consumer-per-partition limit applies to classic consumer groups, not Kafka share groups.</li><li><strong>Share Groups (Kafka 4.2+):</strong> Share groups are production-ready and allow multiple consumers in one share group to cooperatively process records from the same partition, with per-record acknowledgements and delivery-attempt tracking. Their consumer count can exceed the partition count; they trade strict per-partition ordering for more flexible record-level sharing. See the <a href="https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html" target="_blank" rel="noopener">Share Groups documentation</a> and <a href="https://kafka.apache.org/blog/2026/02/17/apache-kafka-4.2.0-release-announcement/" target="_blank" rel="noopener">Kafka 4.2 release notes</a>.</li>
        <li><strong>Rebalancing:</strong> This animation illustrates reassignment when membership changes; it is not a protocol-level simulation. In the classic protocol, <code>CooperativeStickyAssignor</code> supports incremental cooperative rebalancing. The newer KIP-848 consumer protocol moves assignment coordination server-side and uses its own assignor configuration.</li>
        <li><strong>Pub/Sub Groups:</strong> Toggle <strong>2nd Group</strong> to prove every consumer group gets a full independent copy of the stream.</li>
        <li><strong>Playback:</strong> <strong>Pause Animation</strong> freezes every in-flight FetchRequest/FetchResponse packet (including its offset label) and the next scheduled fetch cycle. Resume continues from the same positions. The global speed control also scales this slide's packet travel and cycle timing.</li>
      </ul>
    `,
    render: () => `
      <div class="slide-container">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">04 · Consumer Groups</div>
            <h2 class="slide-title">Consumer Groups &amp; Live Rebalancing</h2>
            <p class="slide-subtitle">In a <strong>classic consumer group</strong>, each partition is assigned to at most one consumer. Share groups support record-level sharing.</p>
          </div>
          <span class="badge badge-cyan" id="s5RebalanceBadge">Stable · 4 Partitions</span>
        </div>

        <div class="control-bar">
          <button class="btn btn-emerald" id="s5AddC">➕ Add Consumer</button>
          <button class="btn btn-rose" id="s5KillC">💀 Crash Last Consumer</button>
          <button class="btn btn-violet" id="s5ToggleGroup2">👥 Toggle 2nd Group (Pub/Sub)</button>
          <button class="btn btn-cyan" id="s5ToggleStream">⏸ Pause Animation</button>
          <span style="margin-left:auto; font-size:0.78rem; color:var(--amber)" id="s5RuleBanner">
            Classic group: max active consumers ≤ partitions (4)
          </span>
        </div>

        <div class="panel panel-highlight" style="flex:1;">
          <div class="sim-canvas" style="flex:1; min-height:310px;">
            <svg id="s5Svg" class="sim-svg" viewBox="0 0 1160 330"></svg>
          </div>
          <div class="metrics-row">
            <div class="metric-box">
              <div class="metric-label">Group A Active</div>
              <div class="metric-value" style="color:var(--emerald)" id="s5ActiveCount">2</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Group A Idle</div>
              <div class="metric-value" style="color:var(--amber)" id="s5IdleCount">0</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Rebalances</div>
              <div class="metric-value" style="color:var(--cyan)" id="s5RebalCount">0</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Events Fetched</div>
              <div class="metric-value" style="color:var(--violet)" id="s5Processed">0</div>
            </div>
          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 5 ==================== */
  {
    id: 'delivery-semantics',
    section: '05 · DELIVERY',
    title: 'Delivery Semantics: At-Most-Once vs. At-Least-Once',
    summary: 'Compare the two consumer offset-commit orders and see the trade-off between lost work and duplicate processing',
    notes: `
      <p><strong>Before explaining:</strong> Recap that consumers track positions using offsets and that processing a record and committing its offset are separate operations. Introduce a crash between those operations, then define idempotency: repeating an operation should not create an additional effect. Clarify that Kafka transactions do not automatically make arbitrary external database writes exactly-once.</p>
      <p><strong>Core idea:</strong> The order of processing and committing the consumer's next offset determines what can happen if the worker crashes.</p>
      <ul>
        <li><strong>At-most-once — commit first:</strong> After receiving <code>orders-0 @ offset 42</code>, the consumer commits next offset <code>43</code> before writing the payment result to the external <strong>Processed Payments database</strong>. If the worker crashes after the commit but before the database write, the replacement consumer resumes at 43 and skips record 42. The payment result is missing.</li>
        <li><strong>At-least-once — process first:</strong> The consumer writes the payment result to an external <strong>Processed Payments database</strong> before committing next offset <code>43</code>. If the worker crashes after the database write but before the commit, the group still stores offset 42. The replacement consumer reads record 42 again, so the same database side effect can happen twice unless the application makes the write idempotent (for example, with a unique payment/event ID).</li>
        <li><strong>Implementation:</strong> To control this order explicitly, disable automatic offset commits with <code>enable.auto.commit=false</code> and commit only at the point required by the chosen processing flow. The committed offset is the <em>next offset to read</em>, not the offset just processed.</li>
      </ul>
      <p><strong>Scope:</strong> The destination is an external database, not another Kafka topic. This makes the business side effect explicit: Kafka offset commits and database writes are not atomic together by default. A repeated write must be made safe by the application/database (for example, using a unique payment ID or idempotency key) if duplicates are unacceptable.</p>
      <p><strong>Playback:</strong> Use <em>Pause</em> to freeze in-flight packets; <em>Resume</em> continues from the same point. Use <em>Inject Crash</em> to expose the vulnerable window in each ordering.</p>
      <p><strong>References:</strong><br/>
        <a href="https://kafka.apache.org/44/design/design/" target="_blank" rel="noopener">Apache Kafka 4.4 — Design: Message Delivery Semantics</a><br/>
        <a href="https://kafka.apache.org/44/configuration/consumer-configs/" target="_blank" rel="noopener">Apache Kafka 4.4 — Consumer Configs</a>
      </p>
    `,
    render: () => `
      <div class="slide-container s9-slide">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">05 · Delivery Semantics</div>
            <h2 class="slide-title">At-Most-Once vs. At-Least-Once</h2>
            <p class="slide-subtitle">Both start with orders-0 @ offset 42. The difference is whether the consumer commits next offset 43 before or after processing.</p>
          </div>
        </div>

        <div class="control-bar s9-controls">
          <button class="btn btn-tab" id="s9AtMost">At-Most-Once · Commit First</button>
          <button class="btn btn-tab active" id="s9AtLeast">At-Least-Once · Process First</button>
          <span class="s9-control-spacer"></span>
          <button class="btn btn-rose active" id="s9FaultToggle">⚡ Inject Crash: ON</button>
          <button class="btn btn-cyan" id="s9Process">▶ Process Offset 42</button>
          <button class="btn btn-tab" id="s9Reset">↺ Reset</button>
          <button class="btn btn-amber" id="s9PauseBtn" type="button" aria-label="Pause or resume all delivery-semantics simulation activity" title="Pause or resume all simulation activity" aria-pressed="false">⏸ Pause</button>
        </div>

        <div class="panel panel-highlight s9-main-panel">
          <div class="panel-title">
            <span id="s9ModeTitle">At-Least-Once · process before offset commit</span>
            <span class="badge badge-cyan" id="s9OutcomeBadge">Ready · next offset = 42</span>
          </div>

          <div class="s9-visual-row">
            <div class="sim-canvas s9-flow-canvas">
              <svg id="s9Svg" class="sim-svg" viewBox="0 0 1160 230" role="img" aria-label="Consumer processing order: input topic, consumer processor, external processed-payments database and group coordinator offset commit"></svg>
            </div>
            <div class="s9-story-panel">
              <div class="s9-story-kicker" id="s9StoryKicker">PROCESS FIRST</div>
              <h3 id="s9StoryTitle">Work completes before offset commit</h3>
              <p id="s9StoryText">The consumer writes the payment result to the Processed Payments database, then commits next offset 43. A crash in between leaves offset 42 uncommitted, so the record is replayed and the database write may happen twice.</p>
              <div class="s9-orderline" id="s9OrderLine">1. Write to database → 2. Commit next offset 43</div>
            </div>
          </div>

          <div class="grid-3 s9-metrics">
            <div class="metric-box">
              <div class="metric-label">Committed next offset</div>
              <div class="metric-value" id="s9OffsetValue" style="color:var(--cyan)">42</div>
              <div class="s9-metric-sub" id="s9OffsetSub">payments-worker · orders-0</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Database rows written</div>
              <div class="metric-value" id="s9OutputValue" style="color:var(--emerald)">0</div>
              <div class="s9-metric-sub" id="s9OutputSub">Processed Payments Database</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">Processing outcome</div>
              <div class="metric-value s9-outcome-value" id="s9ResultValue">Not run</div>
              <div class="s9-metric-sub" id="s9ResultSub">Crash injection is enabled</div>
            </div>
          </div>

        </div>
      </div>
    `
  },

  /* ==================== SLIDE 6 ==================== */
  {
    id: 'replication-failover',
    section: '06 · DURABILITY',
    title: 'Cluster Replication, acks & Failover',
    summary: 'Clean Producer acks (0 / 1 / all), LEO/HW/ISR & leader failover',
    notes: `
      <p><strong>Before explaining:</strong> Define replication factor, leader, follower, ISR, LEO (the next offset at a replica’s log end), and High Watermark (the commitment boundary, not a universal read cutoff for every consumer; ordinary topic visibility also depends on <code>isolation.level</code> and the Last Stable Offset (LSO)). Distinguish local append, replication, commitment, and producer acknowledgement before introducing <code>acks</code>. For this Kafka 4.4 example, explain the effective <code>min.insync.replicas</code> requirement and its impact on HW advancement.</p>
      <p><strong>Replication and failover walkthrough:</strong></p>
      <ul>
        <li><strong><code>ack 0</code>:</strong> Producer fires and forgets immediately — no ACK is returned.</li>
        <li><strong><code>ack 1</code>:</strong> The leader appends locally (advancing <code>LEO</code>) and can ACK immediately while followers replicate. This ACK does not guarantee the record is committed or replicated to a quorum; a default <code>read_uncommitted</code> consumer may still observe data beyond the HW.</li>
        <li><strong><code>ack all</code>:</strong> For example, start with leader/follower LEO=10 and HW=10. The producer appends record 10, so the leader LEO becomes 11 while HW remains 10. Followers request offset 10, receive and append record 10, and their LEOs become 11. They then send <code>FetchRequest(11)</code>, reporting that progress to the leader. Once the ISR replicas have reported sufficient progress, the leader can advance HW to 11. A later FetchResponse carries that newer HW as separate <code>high_watermark</code> metadata—even if its records payload is empty because record 11 has not been produced. If record 11 is available, a response can carry record 11 and the HW metadata together. The follower applies the HW value carried by the response independently of whether it received records. In real Kafka, the response to the progress-reporting request may still contain the earlier HW snapshot; the newer HW is then propagated by a subsequent response.</li>
        <li><strong><code>min.insync.replicas</code> in Kafka 4.4:</strong> The ISR must meet this minimum for the high watermark to advance. This applies regardless of <code>acks</code>. With ISR=1 and min ISR=2, an <code>acks=1</code> producer can receive the leader ACK while HW remains frozen; a default <code>read_uncommitted</code> consumer may still read beyond HW, whereas a <code>read_committed</code> consumer is bounded by LSO (which can be below HW while a transaction is open). An <code>acks=all</code> write is rejected when the ISR is below the configured minimum. The animation shows the leader advancing HW after the followers report their new LEOs, then propagating it in a FetchResponse whose records payload is empty.</li>
        <li><strong>Follower fetch wait control:</strong> The editable field below is the broker setting <code>replica.fetch.wait.max.ms</code>, which bounds a quiet follower fetch when <code>replica.fetch.min.bytes</code> (default <code>1</code>) is not available. The leader can also complete a fetch early when it knows the follower was last sent an older HW. Keep the wait below <code>replica.lag.time.max.ms</code> (default <code>30000</code> ms) so a quiet topic does not cause an otherwise healthy follower to be removed from ISR. It is distinct from <code>replica.socket.timeout.ms</code> (default <code>30000</code> ms), the network socket timeout; Kafka documents that the socket timeout should be at least the fetch wait. Every successful FetchResponse carries HW metadata, including an empty-record response; the diagram repeats empty FetchResponse → same-offset FetchRequest until new data arrives. Timing nuance: the demo uses the configured wait timer to make the empty-response step visible; Kafka 4.4 can also complete a follower fetch early when it detects that the follower was last sent an older HW.</li>
        <li><strong>Failure-detection simplification:</strong> Clicking a broker crash in this demo marks it offline and removes it from the simulated ISR immediately. Real Kafka first detects an offline KRaft broker when the controller broker lease expires (<code>broker.session.timeout.ms</code>, default <code>9000</code> ms), then updates ISR membership. A follower that remains online but stops fetching or fails to catch up can instead be removed by the leader after <code>replica.lag.time.max.ms</code> (default <code>30000</code> ms). Until the failure is detected and ISR membership changes, an in-flight <code>acks=all</code> write that still needs that replica can remain waiting or time out. This animation deliberately collapses that detection delay into the crash click.</li>
        <li><strong>Failover lesson:</strong> A record acknowledged only by the old leader can still be lost if that leader fails before the record reaches a replica that becomes the new leader.</li>
      </ul>
      <p><strong>Additional references:</strong><br/>
        <a href="https://kafka.apache.org/44/javadoc/org/apache/kafka/clients/consumer/KafkaShareConsumer.html" target="_blank" rel="noopener">Apache Kafka 4.4 — KafkaShareConsumer / Share Groups</a><br/>
        <a href="https://kafka.apache.org/blog/2026/02/17/apache-kafka-4.2.0-release-announcement/" target="_blank" rel="noopener">Apache Kafka 4.2 — Share Groups production-ready</a><br/>
        <a href="https://kafka.apache.org/44/design/design/" target="_blank" rel="noopener">Apache Kafka 4.4 — Replication, active broker sessions and ISR</a><br/>
        <a href="https://raw.githubusercontent.com/apache/kafka/4.4.0/core/src/main/scala/kafka/server/ReplicaFetcherThread.scala" target="_blank" rel="noopener">Apache Kafka 4.4.0 source — follower applies HW from each successful FetchResponse</a><br/>
        <a href="https://raw.githubusercontent.com/apache/kafka/4.4.0/core/src/main/scala/kafka/server/ReplicaManager.scala" target="_blank" rel="noopener">Apache Kafka 4.4.0 source — leader tracks and propagates follower HW</a><br/>
        <a href="https://cwiki.apache.org/confluence/display/KAFKA/KIP-392%3A+Allow+consumers+to+fetch+from+closest+replica" target="_blank" rel="noopener">KIP-392 — High Watermark propagation and early follower-fetch completion</a><br/>
        <a href="https://kafka.apache.org/44/configuration/broker-configs/" target="_blank" rel="noopener">Apache Kafka 4.4 — Broker Configs (<code>replica.lag.time.max.ms</code>)</a>
      </p>
    `,
    render: () => `
      <div class="slide-container" style="gap:10px;">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">06 · Replication &amp; Failover</div>
            <h2 class="slide-title" style="font-size:clamp(1.3rem, 2.1vw, 1.85rem);">Replication, Producer <code>acks</code> &amp; Leader Failover</h2>
            <p class="slide-subtitle" style="font-size:0.84rem;">
              <strong><code>ack 0</code>:</strong> No ACK (fire &amp; forget) &nbsp;·&nbsp;
              <strong><code>ack 1</code>:</strong> Leader ACKs right after updating <code>LEO</code> &nbsp;·&nbsp;
              <strong><code>ack all</code>:</strong> Leader ACKs after all ISRs confirm replication
            </p>
          </div>
        </div>

        <!-- Single Clean Control Bar + min.insync.replicas Config Pill -->
        <div class="control-bar" style="padding:7px 12px;">
          <span style="font-size:0.78rem; color:var(--text-muted); font-weight:600;">Option:</span>
          <div class="s6-acks-group" id="s6AcksGroup" role="radiogroup" aria-label="Producer acks option">
            <button type="button" class="btn btn-tab" data-acks="0" aria-checked="false">ack 0</button>
            <button type="button" class="btn btn-tab" data-acks="1" aria-checked="false">ack 1</button>
            <button type="button" class="btn btn-tab active" data-acks="all" aria-checked="true">ack all</button>
          </div>
          <button class="btn btn-cyan" id="s6WriteBtn">✍️ Send Record</button>
          <button class="btn btn-rose" id="s6CrashB1">💥 Crash Broker 1 (Leader)</button>
          <button class="btn btn-amber" id="s6CrashB2">💥 Crash Broker 2</button>
          <button class="btn btn-emerald" id="s6RecoverAll">🔧 Recover All</button>
          <label class="s6-fetch-config" for="s6ReplicaFetchWait"><span>Broker config</span><code>replica.fetch.wait.max.ms</code><input id="s6ReplicaFetchWait" type="number" min="1" max="29999" step="50" value="500" aria-label="replica.fetch.wait.max.ms in milliseconds" /><small>ms · default 500</small></label>
          <span class="s6-min-isr-pill" title="Minimum ISR required for HW advancement; acks=all writes also fail below this threshold">min.insync.replicas = <strong>2</strong></span>
        </div>

        <!-- Compact LEO, HW & ISR Glossary -->
        <div class="s6-glossary-bar s6-glossary-grid">
          <div class="s6-glossary-item"><strong>LEO (Log End Offset):</strong> Next offset to be written on a broker's local log.</div>
          <div class="s6-glossary-item"><strong>HW (High Watermark):</strong> Exclusive committed boundary. It travels as separate FetchResponse metadata—even when the records payload is empty.</div>
          <div class="s6-glossary-item"><strong>ISR (In-Sync Replicas):</strong> Set of replicas (Leader + Followers) caught up with the Leader's log.</div>
        </div>

        <!-- Full-Width Enlarged Producer + Leader/Followers Stage -->
        <div class="sim-canvas s6-wire-stage s6-wire-stage-full">
          <svg id="s6WireSvg" class="sim-svg" viewBox="0 0 960 320"></svg>
        </div>
      </div>
    `
  },
  /* ==================== SLIDE 7 ==================== */
  {
    id: 'intro',
    section: '07 · END-TO-END FLOW',
    title: 'Apache Kafka: Distributed Event Streaming',
    summary: 'Real-world Kafka data path: Metadata, Produce, Follower Pull, HW & Consumer Fetch',
    notes: `
      <p><strong>Before explaining:</strong> Tell the audience this is a synthesis of concepts already introduced: metadata discovery, Produce requests, follower Fetch requests, LEO/HW, acknowledgements, consumer Fetch requests, and group offset commits. Distinguish the data plane (partition records) from consumer-group coordination. Do not introduce these terms for the first time here.</p>
      <p><strong>Real-World Kafka Protocol Flow:</strong> Walk the audience through what actually happens on the wire when a single event flows through Kafka. The Group Coordinator is a broker-side role; the box is a logical abstraction of the broker coordinating each consumer group.</p>
      <ul>
        <li><strong>Step 0 (Metadata Discovery):</strong> Click <strong>"Metadata Lookup"</strong> to show how a producer uses a bootstrap broker to discover cluster metadata; clients refresh metadata periodically and when needed.</li>
        <li><strong>Step 1 (Follower Fetch Requests):</strong> Followers first send <code>FetchRequest(N)</code> to the partition leader. The request reaches the leader and may remain outstanding while waiting for data.</li>
        <li><strong>Step 2 (Produce &amp; Fetch Responses):</strong> The producer sends <code>ProduceRequest (acks=all)</code> for record <code>N</code>. The leader appends it, then satisfies the outstanding follower requests with <code>FetchResponse(N)</code>.</li>
        <li><strong>Step 3 (Next Fetch, HW &amp; ACK):</strong> Each follower appends <code>N</code> locally and sends <code>FetchRequest(N+1)</code>. The leader uses the reported replica progress to advance the <strong>High Watermark (HW)</strong> and acknowledge the producer when the <code>acks=all</code> condition is met. For RF=3, configuring <code>min.insync.replicas=2</code> is a common durability policy; it is separate from the meaning of <code>acks=all</code>.</li>
        <li><strong>Step 4 (Independent Consumer Pulls &amp; Offset Commits):</strong> Billing (Group A) sends <code>FetchRequest(N)</code> before the record exists; the leader holds that long-poll and responds when N is appended. Analytics (Group B) sends its request after N exists and receives the same record immediately. Both groups commit their own next offsets through their Group Coordinator.</li>
      </ul>
    `,
    render: () => `
      <div class="slide-container">
        <div class="hero-wrap s1-hero-layout">
          <div class="s1-intro-copy">
            <span class="badge badge-cyan">INTERACTIVE ARCHITECTURE DECK</span>
            <h1 class="hero-title s1-hero-title">Apache Kafka<br/>In Motion</h1>
            <div class="s1-step-guide" aria-label="Kafka record walkthrough">
              <div class="s1-step" data-s1-step="0"><span class="s1-step-number">0</span><div><strong>Metadata discovery</strong><small>Producer learns which broker leads partition P0.</small></div></div>
              <div class="s1-step" data-s1-step="1"><span class="s1-step-number">1</span><div><strong>Fetch requests arrive early</strong><small>Followers and Billing request offset N; the leader can hold those requests while waiting for data.</small></div></div>
              <div class="s1-step" data-s1-step="2"><span class="s1-step-number">2</span><div><strong>Producer appends N</strong><small>The leader writes the record to its partition log.</small></div></div>
              <div class="s1-step" data-s1-step="3"><span class="s1-step-number">3</span><div><strong>Fetch responses return</strong><small>Followers receive N, append it locally, then request N+1.</small></div></div>
              <div class="s1-step" data-s1-step="4"><span class="s1-step-number">4</span><div><strong>Replication and ACK</strong><small>Replica progress allows the high watermark to advance; the producer receives its ACK.</small></div></div>
              <div class="s1-step" data-s1-step="5"><span class="s1-step-number">5</span><div><strong>Independent consumer groups</strong><small>Billing's earlier fetch and Analytics' later fetch both receive N; each commits its own next offset.</small></div></div>
            </div>
            <div class="s1-controls">
              <button class="btn btn-cyan" id="s1SendOneBtn">▶ Trace 1 Event</button>
              <button class="btn btn-violet" id="s1MetaBtn">🧭 Metadata Lookup</button>
              <button class="btn btn-tab active" id="s1AutoBtn">Auto-Trace: ON</button>
              <button class="btn btn-amber" id="s1PauseBtn" aria-pressed="false">⏸ Pause Animation</button>
              <button class="btn btn-emerald" id="s1StartBtn">Start Deck →</button>
            </div>
          </div>

          <div class="panel panel-highlight s1-visual-panel">
            <div class="panel-title">
              <span>Real-World Kafka Wire Protocol (Topic: <code style="color:var(--cyan)">orders</code> · P0)</span>
              <span class="s1-title-badges"><span class="badge badge-violet" id="s1ProtoPill" hidden>READY</span><span class="badge badge-emerald" id="s1Counter">HW: 0 · LEO: 0</span></span>
            </div>
            <div class="sim-canvas s1-fixed-canvas">
              <svg id="s1Svg" class="sim-svg" viewBox="0 0 680 355"></svg>
            </div>
            <span id="s1ProtoText" class="s1-sr-only" aria-live="polite">Ready to trace a Kafka record.</span>
          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 8 ==================== */
  {
    id: 'kraft-quorum',
    section: '08 · KRAFT INTERNALS',
    title: 'KRaft: Self-Managed Metadata Quorum',
    summary: 'Interactive Kafka Raft controller quorum, metadata replication, broker metadata fetch & illustrative failover',
    notes: `
      <p><strong>Before explaining:</strong> Distinguish the data plane (replication of topic-partition records) from the control plane (cluster metadata such as broker membership and partition leadership). Define controller, metadata log, Raft quorum, and majority. For three voters, two form a majority. Explain that controller-quorum metadata replication is separate from partition data replication.</p>
      <p><strong>KRaft uses pull-based metadata replication:</strong> controller voters (the active controller and hot standbys) and broker observers repeatedly send <code>Fetch</code> requests to the current metadata-quorum leader. This is a recurring pull/long-poll exchange, not a leader-pushed heartbeat stream or a rapid fixed-rate ping.</p>
      <ul>
        <li><strong>Controller voters:</strong> A hot standby repeatedly sends <code>FetchRequest</code> and receives <code>FetchResponse</code>, with only one outstanding Fetch per follower in this simulation. The request can wait for new records (long polling). A response may contain records or zero records. Even <code>FetchResponse</code> with zero records is a successful response and serves as a liveness signal; it is not a blank body or a failure. If a metadata record is appended while a Fetch is still in transit to or waiting at the leader, that same request is completed with the record—no parallel Fetch is created. Once the leader has already completed the request with an empty response, that response cannot be changed even while it is travelling back; the follower waits for it, then sends the next same-offset Fetch.</li>
        <li><strong>Fetch empty-response wait:</strong> The KRaft Fetch request includes <code>MaxWaitMs</code>. Kafka's current <code>KafkaRaftClient</code> sets this from the source constant <code>MAX_FETCH_WAIT_MS = 500</code>; there is no corresponding broker/server configuration to expose. A record can satisfy the long-poll earlier. This is distinct from the election/failure-detection timer.</li>
        <li><strong>Failure detection:</strong> A voter starts failure detection when it does not receive a <code>FetchResponse</code> from the current leader before <code>controller.quorum.fetch.timeout.ms</code> expires (Kafka 4.4 default: <code>2000 ms</code>). The same setting also bounds how long a leader can go without valid <code>Fetch</code>/<code>FetchSnapshot</code> requests from a majority before resigning/discovering the active quorum. A graceful <code>EndQuorumEpoch</code> can trigger an election without waiting for this timeout.</li>
        <li><strong>KIP-996 Pre-Vote:</strong> A voter whose own fetch timeout expires becomes <em>Prospective</em> and immediately sends non-binding Pre-Vote requests without increasing its epoch. These are not separate wire API message types: Kafka reuses <code>VoteRequest</code> and <code>VoteResponse</code>, setting <code>PreVote=true</code> on both the request and its reply. Therefore PreVote requests <em>do have replies</em>; the reply is a <code>VoteResponse</code> with <code>PreVote=true</code>, and it can grant or reject the request. A Leader rejects same-epoch PreVotes (a higher-epoch request first causes the normal higher-epoch state transition). Unattached, Prospective, Candidate, and Resigned nodes can grant them when the requester's log is sufficiently up-to-date; a Follower rejects if it has successfully fetched from its known leader in its current Follower state. A Follower that has not yet fetched successfully in that state may grant a PreVote. Because PreVotes are not persisted or binding, eligible nodes can grant multiple PreVotes. Only after a majority of PreVotes does the Prospective node become Candidate, increment its epoch, and send standard VoteRequests.</li>
        <li><strong>What the simultaneous-timeout animation shows:</strong> First, C2→C3 and C3→C2 send the two <code>VoteRequest (PreVote=true)</code> packets. After both arrive, C2 and C3 send the two granting <code>VoteResponse (PreVote=true)</code> packets in the reverse directions. Next, both become Candidates in the incremented epoch and send two standard <code>VoteRequest (PreVote=false)</code> packets. Since each has voted for itself, they return two rejected standard <code>VoteResponse (PreVote=false)</code> packets. Only after these replies does the animation show the randomized election timeout; the illustrative draw has C2's timer expire first. C2 then retries with a new PreVote request/reply pair, followed by a higher-epoch standard VoteRequest and its granted VoteResponse.</li>
        <li><strong>Separate election timeout:</strong> <code>controller.quorum.election.timeout.ms</code> (Kafka 4.4 default: <code>1000 ms</code>) is the randomized response-collection window for the election phase. It is distinct from <code>controller.quorum.fetch.timeout.ms</code>, which detects loss of FetchResponses from the leader. The randomized timer does not delay the first PreVote request: the request is sent as the node enters Prospective. KIP-996 removes exponential backoff when a Candidate times out: it returns to Prospective and retries with PreVote. In this split-vote example, each Candidate has only one rejection and no majority, so the illustrated delay represents the remaining randomized election timer; the visual interval is fixed only to make the demo repeatable.</li>
        <li><strong>Broker observers:</strong> Kafka brokers also repeatedly Fetch metadata as observers and apply committed metadata updates. They are not quorum voters, cannot vote, and do not become controller leaders. If a Fetch request to the known leader times out or backs off, an observer can try another bootstrap voter to discover a new leader. It retains its cached metadata and never starts a quorum election.</li>
        <li><strong>Metadata log and High Watermark:</strong> The internal <code>__cluster_metadata</code> log stores ordered cluster changes. <code>LEO</code> is the exclusive next-offset boundary (LEO=3 means offsets 0, 1, and 2 exist). The leader learns a follower's replication progress from that follower's <em>FetchRequest.fetchOffset</em>: after a follower receives a FetchResponse containing a record, it appends the record locally, then its next FetchRequest reports the advanced LEO. The response's arrival at the follower does not itself tell the leader that the append happened. The leader recalculates the majority-replicated boundary from the offsets reported by voters and advances HW only when the quorum boundary includes a record from the current leader epoch. The follower learns the new HW from a later FetchResponse. HW is an exclusive committed boundary: records with offset <code>&lt; HW</code> are committed/eligible for metadata application; offsets <code>&gt;= HW</code> are not yet committed. Here Kafka's metadata listeners use <code>Isolation.COMMITTED</code>, so they apply only committed records. Do not generalize this as a universal read cutoff for every ordinary topic consumer: the default <code>read_uncommitted</code> mode can read beyond HW, while <code>read_committed</code> consumers are bounded by LSO, which may be below HW while a transaction is open. Here HW belongs to <code>__cluster_metadata</code>, not a user topic partition; each topic partition has its own HW commitment boundary.</li>
        <li><strong>Observer visibility:</strong> Broker observers are not consumer groups. They may fetch metadata-log data, but Kafka's metadata listeners apply/materialize only records below the committed HW boundary. In this simulation, each broker's <code>cacheOffset</code> deliberately represents its applied/visible metadata position, not the raw observer log LEO; the simulated metadata delta is therefore withheld until the leader HW advances.</li>
        <li><strong>Simulation timing:</strong> Each follower has its own Fetch-timeout clock, measured from its own last successful <code>FetchResponse</code>. This repeatable demo deliberately assumes both remaining followers' Fetch timeouts expire together. Both enter Prospective and send PreVotes. Because PreVotes are non-binding, both can grant each other a PreVote and both can become Candidates.</li>
        <li><strong>Split formal vote and retry:</strong> In the same epoch, each Candidate votes for itself, so neither can grant the other's standard vote. The demo then illustrates one possible randomized election-timeout ordering: C2's election timer expires first, C2 returns to Prospective and retries PreVote while C3 is still Candidate. C3 can grant that non-binding PreVote. C2 then starts a higher-epoch formal election; C3 observes the higher epoch, transitions to Unattached and can grant C2's standard vote. C2 wins the majority. This is one possible outcome, not a guaranteed winner or exact timing; Kafka's election timeout is randomized. Packet travel and animation durations are illustrative.</li>
        <li><strong>Simulation scope note:</strong> To keep the picture focused on user metadata, the animation does not draw Kafka's automatic internal leader-change control record on every leader transition. A user metadata record in the new epoch stands in for the current-epoch record used in this simplified HW demonstration. The rule being taught remains: an old-epoch record cannot by itself move the new leader's HW forward; a current-epoch record must be replicated to a quorum.</li>
      </ul>
      <p><strong>Playback:</strong> Use <em>Pause</em> to freeze all in-flight packets and pending Fetch/election timers; <em>Resume</em> continues from the same positions and remaining timer delays.</p>
      <p><strong>References:</strong><br/>
        <a href="https://cwiki.apache.org/confluence/spaces/KAFKA/pages/148647470/KIP-595+A+Raft+Protocol+for+the+Metadata+Quorum" target="_blank" rel="noopener">KIP-595: A Raft Protocol for the Metadata Quorum</a><br/>
        <a href="https://kafka.apache.org/44/configuration/broker-configs/" target="_blank" rel="noopener">Apache Kafka 4.4 Broker Configs — controller.quorum.fetch.timeout.ms</a><br/>
        <a href="https://cwiki.apache.org/confluence/spaces/KAFKA/pages/272927537/KIP-996+Pre-Vote" target="_blank" rel="noopener">KIP-996: Pre-Vote</a><br/>
        <a href="https://github.com/apache/kafka/blob/4.4.0/raft/src/main/java/org/apache/kafka/raft/KafkaRaftClient.java" target="_blank" rel="noopener">Kafka 4.4 KafkaRaftClient implementation</a>
        <a href="https://kafka.apache.org/44/configuration/consumer-configs/" target="_blank" rel="noopener">Apache Kafka 4.4 — Consumer Configs (read_uncommitted, read_committed and LSO)</a><br/>
      </p>
    `,
    render: () => `
      <div class="slide-container" style="gap:10px;">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">08 · KRaft Metadata Quorum</div>
            <h2 class="slide-title" style="font-size:clamp(1.3rem, 2.1vw, 1.85rem);">KRaft: Self-Managed Metadata Quorum</h2>
            <p class="slide-subtitle" style="font-size:0.84rem;">
              KRaft is pull-based: a follower appends a FetchResponse, then its next FetchRequest reports the new LEO so the leader can advance HW. Failover shows the full PreVote and formal vote request/reply exchanges.
            </p>
          </div>
          <span class="badge badge-emerald" id="s8QuorumBadge">Quorum Healthy · 3/3 Voters · Epoch 1</span>
        </div>

        <div class="control-bar" style="padding:7px 12px;">
          <button class="btn btn-cyan" id="s8AppendBtn">✍️ Append Metadata Event</button>
          <button class="btn btn-rose" id="s8FailoverBtn">⚡ Crash Active Controller</button>
          <button class="btn btn-amber" id="s8CrashStandbyBtn">💥 Crash Standby</button>
          <button class="btn btn-emerald" id="s8RecoverBtn" disabled>🔧 Recover Controller</button>
          <button class="btn" id="s8ResetBtn">🔄 Reset</button>
          <button class="btn btn-amber" id="s8PauseBtn" type="button" aria-label="Pause or resume all KRaft simulation activity" title="Pause or resume all simulation activity" aria-pressed="false">⏸ Pause</button>
          <label class="s8-fetch-timeout-config" for="s8FetchTimeout"><span>Controller config</span><code>controller.quorum.fetch.timeout.ms</code><input id="s8FetchTimeout" type="number" min="0" step="100" value="2000" aria-label="controller.quorum.fetch.timeout.ms in milliseconds" /><small>ms · default 2000</small></label>
          <span class="s8-hint-pill" id="s8HintPill">Next FetchReq reports follower LEO → HW</span>
        </div>

        <div class="grid-2 s8-layout">
          <div class="panel panel-highlight" style="gap:8px; padding:12px 14px;">
            <div class="panel-title">
              <span>KRaft Controller Quorum &amp; <code>__cluster_metadata</code> Log</span>
              <span class="badge badge-cyan" id="s8PhaseBadge">Ready · Pull Sync Active</span>
            </div>
            <div class="sim-canvas s8-stage">
              <svg id="s8Svg" class="sim-svg" viewBox="0 0 820 390"></svg>
            </div>
          </div>

          <div class="panel s8-side-panel">
            <div class="panel-title">
              <span>Quorum Telemetry</span>
              <span class="badge badge-violet" id="s8ModeTag">Kafka 4.0+ Native</span>
            </div>

            <div class="s8-metrics-grid">
              <div class="metric-box">
                <div class="metric-label">Active Controller</div>
                <div class="metric-value s8-metric-val" style="color:var(--emerald)" id="s8MetLeader">Controller 1</div>
              </div>
              <div class="metric-box">
                <div class="metric-label">Quorum Epoch</div>
                <div class="metric-value s8-metric-val" style="color:var(--violet)" id="s8MetEpoch">Epoch 1</div>
              </div>
              <div class="metric-box">
                <div class="metric-label">Committed HW</div>
                <div class="metric-value s8-metric-val" style="color:var(--cyan)" id="s8MetHw">Offset 2</div>
              </div>
              <div class="metric-box">
                <div class="metric-label">Voters Online</div>
                <div class="metric-value s8-metric-val" style="color:var(--emerald)" id="s8MetVoters">3 / 3 (Maj 2)</div>
              </div>
            </div>

          </div>
        </div>
      </div>
    `
  },

  /* ==================== SLIDE 9 ==================== */
  {
    id: 'summary',
    section: '09 · ARCHITECTURE',
    title: 'When to Use Kafka & Key Takeaways',
    summary: 'Interactive architectural decision selector & real-world use cases',
    notes: `
      <p><strong>Before explaining:</strong> No new technical prerequisite is needed. Ask the audience to reuse the order-event story from the presentation: publish, store, partition, consume, recover, replicate, and operate. The decision is whether the benefits justify Kafka’s operational complexity.</p>
      <p><strong>Closing:</strong> Great engineers know BOTH when to use Kafka and when NOT to use Kafka.</p>
      <ul>
        <li>Click through the interactive scenario cards on the left to spark Q&amp;A discussion with the audience.</li>
        <li>Summarize the 4 pillars: Decoupled Microservices, Horizontal Partitioning, Immutable Replayable Log, and efficient sequential writes plus batching. Zero-copy is a read-path optimization (when the transport and platform allow it), not the source of Kafka's write throughput. See the <a href="https://kafka.apache.org/44/design/design/" target="_blank" rel="noopener">Kafka 4.4 design documentation</a> for the sendfile read path and its TLS/SSL limitation.</li>
      </ul>
    `,
    render: () => `
      <div class="slide-container">
        <div class="slide-header">
          <div>
            <div class="slide-kicker">09 · Architectural Decisions</div>
            <h2 class="slide-title">Should You Use Apache Kafka?</h2>
            <p class="slide-subtitle">Click a scenario below to evaluate whether Kafka is the right tool or if a simpler alternative fits better.</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="panel">
            <div class="panel-title"><span>Select a Real-World Scenario</span></div>
            <div id="s12Scenarios" style="display:flex; flex-direction:column; gap:10px;"></div>
          </div>

          <div class="panel panel-highlight" style="justify-content:space-between;">
            <div>
              <div class="panel-title">
                <span id="s12VerdictTitle">Scenario Verdict</span>
                <span class="badge badge-emerald" id="s12VerdictBadge">GREAT FIT</span>
              </div>
              <p id="s12VerdictDesc" style="margin-top:12px; font-size:0.92rem; line-height:1.6; color:var(--text-soft);"></p>
              <div id="s12VerdictBullets" style="margin-top:14px; display:flex; flex-direction:column; gap:8px;"></div>
            </div>

            <div class="callout">
              <strong>Core Mental Model to Remember:</strong> Kafka is not just a queue — it is a <strong>distributed, fault-tolerant, append-only commit log</strong> built for high-throughput event streaming and replayability.
            </div>
          </div>
        </div>
      </div>
    `
  }
];
