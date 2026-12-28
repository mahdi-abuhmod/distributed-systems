'use strict';

const SVG_NS = 'http://www.w3.org/2000/svg';
const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const SLIDES = [
  {
    id: 1,
    title: 'Kafka Cluster',
    defaultPrompt: 'Click Verify Cluster to check live brokers, or Explore Partitions to inspect replica placement.',
    defaultCard: {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Kafka Cluster',
      body: 'Three brokers coordinate through one KRaft controller to store replicated topic partitions.',
      label: 'Cluster Status',
      value: 'Waiting…',
      tone: ''
    }
  },
  {
    id: 2,
    title: 'Producer & Partitioning',
    defaultPrompt: 'Click Send With Key for key-consistent ordering, or Send Without Key for default partitioning.',
    defaultCard: {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Partition Routing',
      body: 'Producers write directly to a partition leader, preserving message order inside each partition.',
      label: 'Observed',
      value: 'Ready to send',
      tone: ''
    }
  },
  {
    id: 3,
    title: 'Replication & ISR',
    defaultPrompt: 'Click Replicate Message to write to the leader and confirm live In-Sync Replicas.',
    defaultCard: {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Replication & ISR',
      body: 'The partition leader accepts writes while follower replicas stay synchronized inside the ISR.',
      label: 'Confirmed ISR',
      value: 'Ready',
      tone: ''
    }
  },
  {
    id: 4,
    title: 'Consumer Groups',
    defaultPrompt: 'Click Demonstrate Group Assignment to inspect rebalancing & idle consumers, or Add Second Consumer Group.',
    defaultCard: {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Pull-Based Groups',
      body: 'Consumers send fetch requests for their assigned partitions; one partition maps to one consumer per group.',
      label: 'Group Lag',
      value: 'Ready',
      tone: ''
    }
  },
  {
    id: 5,
    title: 'Acknowledgments (ACKs)',
    defaultPrompt: 'Compare real producer durability configurations: acks=0, acks=1, and acks=all.',
    defaultCard: {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Producer ACKs',
      body: 'Choose acks=0, acks=1, or acks=all to trade write latency against replication durability.',
      label: 'Topic Policy',
      value: 'min.insync.replicas = 2',
      tone: ''
    }
  },
  {
    id: 6,
    title: 'Broker Failure & Leader Election',
    defaultPrompt: 'Click Fail Leader for a real broker crash and election, or Simulate Network Isolation.',
    defaultCard: {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Leader Election',
      body: 'The controller selects an eligible replica for P0. Eligible Leader Replicas may qualify when enabled and the ISR cannot supply a leader.',
      label: 'P0 Leader',
      value: 'Ready',
      tone: ''
    }
  },
  {
    id: 7,
    title: 'Recovery, Retention & Replay',
    defaultPrompt: 'Click Recover Broker to rejoin a stopped node, or Replay Orders to reread retained records.',
    defaultCard: {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Recovery & Replay',
      body: 'Recovered brokers sync as followers, while consumers can fetch retained logs from earlier offsets.',
      label: 'Retained Log',
      value: 'Ready',
      tone: ''
    }
  },
  {
    id: 8,
    title: 'Delivery Semantics',
    defaultPrompt: 'Click Normal Run for baseline processing, or Simulate Crash to compare all three guarantees.',
    defaultCard: {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Delivery Semantics',
      body: 'Offset commit timing determines whether a mid-processing crash loses, duplicates, or commits once.',
      label: 'Audit Mode',
      value: 'read_committed',
      tone: ''
    }
  }
];

const state = {
  step: 1,
  data: null,
  running: false,
  busyLabel: '',
  panelCollapsed: false,
  detailsOpen: false,
  completed: new Set(),
  resultText: {},
  resultTone: {},
  cardBySlide: {},
  kvBySlide: {},
  lastMetricsBySlide: {},
  animEpoch: 0,
  showPartitionChips: false,
  activeChip: null,
  meshHighlight: false,
  syncingBrokers: new Set(),
  syncedBrokers: new Set(),
  isolatedBroker: null,
  isolationSimActive: false,
  newLeaderBroker: null,
  highlightBrokers: new Map(),
  highlightConsumers: new Set(),
  highlightGroup2: false,
  highlightProducer: null,
  producerPill: null,
  consumerPill: null,
  highlightSingleConsumer: false,
  activePaths: new Map(),
  keylessSeq: 201,
  orderCycle: 0,
  replayInfo: null,
  recoverySec: null,
  semResults: null,
  semLaneState: { early: '', late: '', tx: '' },
  semNodeIn: false,
  semNodeOut: false
};

/* ==================== DYNAMIC SVG ANCHOR GEOMETRY ENGINE ==================== */

function boxOf(id) {
  const el = document.getElementById(id);
  if (!el || typeof el.getBBox !== 'function') return null;
  try {
    const b = el.getBBox();
    if (b.width > 0 && b.height > 0) return b;
  } catch {
    // Hidden SVG elements fall back to explicit rect attributes
  }
  const x = parseFloat(el.getAttribute('x') || '0');
  const y = parseFloat(el.getAttribute('y') || '0');
  const width = parseFloat(el.getAttribute('width') || '0');
  const height = parseFloat(el.getAttribute('height') || '0');
  return width > 0 ? { x, y, width, height } : null;
}

function setPathD(id, d) {
  const el = document.getElementById(id);
  if (el && d) el.setAttribute('d', d);
}

function cubicH(x1, y1, x2, y2, bias = 0.52) {
  const dx = (x2 - x1) * bias;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function computeAllPaths() {
  const prod = boxOf('producer-card');
  const cluster = boxOf('cluster-box');
  const bBoxes = { 1: boxOf('b1-card'), 2: boxOf('b2-card'), 3: boxOf('b3-card') };
  const cSingle = boxOf('consumer-single-card');
  const cgBoxes = {
    1: boxOf('cg1-card'),
    2: boxOf('cg2-card'),
    3: boxOf('cg3-card'),
    4: boxOf('cg4-card')
  };
  const g2 = boxOf('g2-card');

  const GAP = 3; // Stop arrows cleanly outside card stroke so arrowheads never overlap borders

  if (prod && bBoxes[1] && bBoxes[2] && bBoxes[3] && cluster) {
    const pRight = prod.x + prod.width + GAP;
    const pMidY = prod.y + prod.height / 2;

    // 1. Producer -> Brokers (upper write lanes, y-offset -14 on broker left edge)
    // 2. Brokers -> Producer ACKs (lower return lanes, y-offset +18 on broker left edge -> lower producer port)
    for (const id of [1, 2, 3]) {
      const b = bBoxes[id];
      const bLeft = b.x - GAP;
      const bWriteY = b.y + b.height * 0.36;
      const bAckY = b.y + b.height * 0.72;
      const pWriteY = pMidY - 24 + (id - 2) * 10;
      const pAckY = pMidY + 30 + (id - 2) * 6;

      setPathD(`path-p-b${id}`, cubicH(pRight, pWriteY, bLeft, bWriteY, 0.5));
      setPathD(`path-ack-b${id}-p`, cubicH(bLeft, bAckY, pRight, pAckY, 0.48));
    }

    // 3. Slide 1 Cluster Peer Metadata Mesh (routed strictly inside the right cluster gutter)
    const gutterBase = bBoxes[1].x + bBoxes[1].width + 2;
    const mid1 = bBoxes[1].y + bBoxes[1].height / 2;
    const mid2 = bBoxes[2].y + bBoxes[2].height / 2;
    const mid3 = bBoxes[3].y + bBoxes[3].height / 2;
    const nearArcX = gutterBase + 32;
    const farArcX = cluster.x + cluster.width - 14;

    setPathD('path-mesh-1-2', `M ${gutterBase} ${mid1 + 12} C ${nearArcX} ${mid1 + 24}, ${nearArcX} ${mid2 - 24}, ${gutterBase} ${mid2 - 12}`);
    setPathD('path-mesh-2-3', `M ${gutterBase} ${mid2 + 12} C ${nearArcX} ${mid2 + 24}, ${nearArcX} ${mid3 - 24}, ${gutterBase} ${mid3 - 12}`);
    setPathD('path-mesh-1-3', `M ${gutterBase} ${mid1 - 10} C ${farArcX} ${mid1 + 45}, ${farArcX} ${mid3 - 45}, ${gutterBase} ${mid3 + 10}`);

    // 4. Internal Replication, Sync & Election Arcs (strictly inside cluster box right gutter!)
    const repX = bBoxes[1].x + bBoxes[1].width + GAP;
    const repNearX = repX + 43;
    const repFarX = cluster.x + cluster.width - 2;

    setPathD('path-rep-1-2', `M ${repX} ${mid1 + 14} C ${repNearX} ${mid1 + 28}, ${repNearX} ${mid2 - 28}, ${repX} ${mid2 - 14}`);
    setPathD('path-rep-2-1', `M ${repX} ${mid2 - 14} C ${repNearX} ${mid2 - 28}, ${repNearX} ${mid1 + 28}, ${repX} ${mid1 + 14}`);
    setPathD('path-rep-2-3', `M ${repX} ${mid2 + 14} C ${repNearX} ${mid2 + 28}, ${repNearX} ${mid3 - 28}, ${repX} ${mid3 - 14}`);
    setPathD('path-rep-3-2', `M ${repX} ${mid3 - 14} C ${repNearX} ${mid3 - 28}, ${repNearX} ${mid2 + 28}, ${repX} ${mid2 + 14}`);
    setPathD('path-rep-1-3', `M ${repX} ${mid1 - 6} C ${repFarX} ${mid1 + 60}, ${repFarX} ${mid3 - 60}, ${repX} ${mid3 + 6}`);
    setPathD('path-rep-3-1', `M ${repX} ${mid3 + 6} C ${repFarX} ${mid3 - 60}, ${repFarX} ${mid1 + 60}, ${repX} ${mid1 - 6}`);

    // 5. Single Consumer Fetch (Consumer -> Broker, lower lane) & Response (Broker -> Consumer, upper lane)
    if (cSingle) {
      const cLeft = cSingle.x - GAP;
      const cMidY = cSingle.y + cSingle.height / 2;
      for (const id of [1, 2, 3]) {
        const b = bBoxes[id];
        const bRight = b.x + b.width + GAP;
        const bRespY = b.y + b.height * 0.38;
        const bFetchY = b.y + b.height * 0.68;
        const cRespY = cMidY - 22 + (id - 2) * 10;
        const cFetchY = cMidY + 26 + (id - 2) * 8;

        setPathD(`path-b${id}-c`, cubicH(bRight, bRespY, cLeft, cRespY, 0.48));
        setPathD(`path-fetch-c-b${id}`, cubicH(cLeft, cFetchY, bRight, bFetchY, 0.48));
      }
    }

    // 6. Slide 4 Consumer Group 1 (C1-C4): separate Fetch (leftward) and Response (rightward) lanes
    for (const bId of [1, 2, 3]) {
      const b = bBoxes[bId];
      const bRight = b.x + b.width + GAP;
      const bRespY = b.y + b.height * 0.36;
      const bFetchY = b.y + b.height * 0.66;

      for (const slot of [1, 2, 3, 4]) {
        const cg = cgBoxes[slot];
        if (!cg) continue;
        const cgLeft = cg.x - GAP;
        const cgRespY = cg.y + cg.height * 0.36;
        const cgFetchY = cg.y + cg.height * 0.68;

        setPathD(`path-b${bId}-cg${slot}`, cubicH(bRight, bRespY, cgLeft, cgRespY, 0.5));
        setPathD(`path-fetch-cg${slot}-b${bId}`, cubicH(cgLeft, cgFetchY, bRight, bFetchY, 0.5));
      }

      // 7. Slide 4 Independent Group 2 (analytics): flush with g2-card left border!
      if (g2) {
        const g2Left = g2.x - GAP;
        const g2RespY = g2.y + g2.height * 0.36 + (bId - 2) * 6;
        const g2FetchY = g2.y + g2.height * 0.72 + (bId - 2) * 5;
        setPathD(`path-b${bId}-g2`, cubicH(bRight, bRespY, g2Left, g2RespY, 0.52));
        setPathD(`path-fetch-g2-b${bId}`, cubicH(g2Left, g2FetchY, bRight, bFetchY, 0.52));
      }
    }
  }

  // 8. Slide 8 Delivery Semantics: Split External Input & Output Paths (ZERO lines through cards!)
  const sIn = boxOf('sem-in-card');
  const sOut = boxOf('sem-out-card');
  const sLanes = {
    early: boxOf('sem-card-early'),
    late: boxOf('sem-card-late'),
    tx: boxOf('sem-card-tx')
  };
  if (sIn && sOut && sLanes.early && sLanes.late && sLanes.tx) {
    const inRight = sIn.x + sIn.width + GAP;
    const inMidY = sIn.y + sIn.height / 2;
    const outLeft = sOut.x - GAP;
    const outMidY = sOut.y + sOut.height / 2;

    const offsets = { early: -18, late: 0, tx: 18 };
    for (const key of ['early', 'late', 'tx']) {
      const card = sLanes[key];
      const laneMidY = card.y + card.height / 2;
      const laneLeft = card.x - GAP;
      const laneRight = card.x + card.width + GAP;
      setPathD(`path-sem-in-${key}`, cubicH(inRight, inMidY + offsets[key], laneLeft, laneMidY, 0.5));
      setPathD(`path-sem-out-${key}`, cubicH(laneRight, laneMidY, outLeft, outMidY + offsets[key], 0.5));
    }
  }
}

/* ==================== BACKEND API HELPERS ==================== */

async function fetchState() {
  const res = await fetch('/state', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('Dashboard unavailable');
  return res.json();
}

function isStale(d) {
  return !d || !d.updated || !!d.error || Date.now() - d.updated > 7500;
}

function getRows(c) {
  return ((c && c.rows) || []).slice().sort((a, b) => a.p - b.p);
}

function getRow(c, p) {
  return getRows(c).find((r) => r.p === p) || null;
}

function getGroup(c, name) {
  const groups = (c && c.groups) || [];
  return groups.find((g) => g.name === name) || { name, workers: [], offsets: [] };
}

function sortedWorkers(c, groupName) {
  const g = getGroup(c, groupName);
  return (g.workers || []).slice().sort((a, b) => a.id.localeCompare(b.id));
}

function workerHasPartitions(w) {
  return Boolean(w && w.assignment && /^P\d/.test(w.assignment));
}

function retainedSpan(c){return getRows(c).reduce((sum,r)=>sum+Math.max(0,r.end-r.start),0);}

function calcGroupTotals(c, groupName) {
  const rows = getRows(c);
  const g = getGroup(c, groupName);
  const logEnd = rows.reduce((acc, r) => acc + Math.max(0, Number(r.end || 0)), 0);
  const committed = (g.offsets || []).reduce((acc, o) => acc + (o.commit >= 0 ? Number(o.commit) : 0), 0);
  const anyCommitted = (g.offsets || []).some((o) => o.commit >= 0);
  const lag = (g.offsets || []).reduce((acc, o) => acc + Math.max(0, Number(o.lag || 0)), 0);
  return { logEnd, committed, anyCommitted, lag };
}

async function pollOnce() {
  try {
    if (state.running) return;
    const next = await fetchState();
    if (state.running) return;
    acceptState(next);
    renderUI();
  } catch {
    if (!state.running) { acceptState(null); renderUI(); renderOffline(); }
  }
}

async function waitFor(predicate, timeoutMs = 45000, intervalMs = 450) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const s = await fetchState();
      acceptState(s);
      renderUI();
      if (predicate(s)) return s;
    } catch (e) {
      if(!(e instanceof TypeError || e.name==='TimeoutError' || e.message==='Dashboard unavailable')) throw e;
    }
    await sleep(intervalMs);
  }
  throw new Error('Timed out waiting for Kafka cluster response.');
}

async function postAction(payload, timeoutMs = 60000) {
  const clean = { requestId: crypto.randomUUID() };
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined && v !== null) clean[k] = String(v);
  }
  const res = await fetch('/action', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'X-Cafe': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(clean)
  });
  if (!res.ok) {
    throw new Error((await res.text()) || `Kafka request failed (${res.status})`);
  }
  const done = await waitFor(s => !s.busy, timeoutMs, 380);
  const op = done.operation;
  if (op?.id !== clean.requestId || op.action !== clean.action)
    throw Error('Result changed in another session. Check the cluster before retrying.');
  if (op.outcome !== 'Completed ' + clean.action)
    throw Error(op.outcome?.replace(/^Error\s*·\s*/, '') || 'No confirmed result.');
  if (['send','create','replay'].includes(clean.action)) {
    const fresh = await waitFor(s => !isStale(s) && s.updated > done.updated, 20000);
    if (fresh.operation?.id !== op.id) throw Error('Operation superseded. Please retry.');
    return fresh;
  }
  return done;
}

// A snapshot is a routing observation, never a trace of a broker connection.
function routeSignature(d) {
  const c=d?.cluster;
  return JSON.stringify([d?.operation?.boot,c?.controller,c?.nodes,c?.min,
    getRows(c).map(r=>[r.leader,[...r.isr].sort()])]);
}
function acceptState(next) {
  const prev=state.data;
  if(!state.running && state.step===4 && prev && next){
    const assignments=d=>JSON.stringify(d.cluster.groups?.map(g=>sortedWorkers(d.cluster,g.name).map(w=>[w.id,w.assignment])));
    if(assignments(prev)!==assignments(next)){
      clearTransientVisuals();
      for(const cache of [state.kvBySlide,state.cardBySlide,state.resultText,state.resultTone]) delete cache[4];
    }
  }
  if (prev && (routeSignature(next)!==routeSignature(prev) || isStale(next))) {
    for (const i of [1,2,3,4,5,6,7]) {
      if (state.running && state.step===i) continue;
      for (const cache of [state.cardBySlide,state.kvBySlide,state.lastMetricsBySlide,state.resultText,state.resultTone])
        delete cache[i];
    }
    if (!state.running && state.step!==8) clearTransientVisuals();
    state.replayInfo=null;
  }
  state.data=next;
}
function leaderFor(d,p) {
  const leader=getRow(d?.cluster,p)?.leader;
  if(isStale(d)||!d.cluster.nodes.includes(leader)||leader<=0)
    throw Error("No current leader confirmed for P"+p+".");
  return leader;
}
function findProducedEntry(before, after, id, value) {
  const data=after.operation?.data;
  if(!data || data.id!==id || data.value!==value || !Number.isInteger(data.partition) ||
      (data.ack!=='0' && !Number.isSafeInteger(data.offset)) || (data.ack!=='0' && data.offset<0))
    throw Error('No matching Kafka record metadata. Check the order before retrying.');
  leaderFor(after,data.partition);
  state.focusPartition=data.partition;
  return data;
}
function ownerSlot(c,g,p,offset) {
  const w=sortedWorkers(c,g).find(w=>w.assignment.split(' ').includes('P'+p) && w.processed?.['P'+p]===offset);
  return w ? Number(w.id.slice(g.length)) : null;
}
function observed(s,g,p,offset) {
  if(isStale(s)) return false;
  const o=getGroup(s.cluster,g).offsets.find(o=>o.p===p);
  return o && o.commit>offset && ownerSlot(s.cluster,g,p,offset);
}
function workerAt(ws,slot) { return ws.find(w=>w.id.endsWith(String(slot))); }

/* ==================== SMOOTH SVG ANIMATIONS (FOLLOWING ACTUAL VISIBLE PATHS) ==================== */

function clearTransientVisuals() {
  state.animEpoch += 1;
  state.focusPartition=null;
  state.simLeader=null;
  state.highlightBrokers.clear();
  state.highlightConsumers.clear();
  state.highlightGroup2 = false;
  state.highlightProducer = null;
  state.producerPill = null;
  state.consumerPill = null;
  state.highlightSingleConsumer = false;
  state.activePaths.clear();
  state.syncedBrokers.clear();
  state.isolatedBroker = null;
  state.isolationSimActive = false;
  state.newLeaderBroker = null;
  state.activeChip = null;
  state.meshHighlight = false;
  state.semLaneState = { early: '', late: '', tx: '' };
  state.semNodeIn = false;
  state.semNodeOut = false;
  const layer = $('#layer-anim');
  if (layer) layer.replaceChildren();
}

function createBubbleElement(label, variant = 'coral') {
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', `msg-bubble ${variant}`);
  const width = Math.max(88, label.length * 8.4 + 22);
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('class', 'msg-bubble-rect');
  rect.setAttribute('x', String(-width / 2));
  rect.setAttribute('y', '-14');
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', '28');
  rect.setAttribute('rx', '14');

  const text = document.createElementNS(SVG_NS, 'text');
  text.setAttribute('class', 'msg-bubble-text');
  text.setAttribute('x', '0');
  text.setAttribute('y', '4.5');
  text.setAttribute('text-anchor', 'middle');
  text.textContent = label;

  g.appendChild(rect);
  g.appendChild(text);
  return g;
}

// Animates strictly along the actual visible SVG path and fades cleanly upon delivery (never overlaps broker cards)
function animateTokenAlongPath(pathId, label, options = {}) {
  const {
    variant = 'coral',
    duration = 950,
    endFraction = 0.96,
    holdMs = 220,
    keepPathLit = true
  } = options;

  const epoch = state.animEpoch;
  const pathEl = document.getElementById(pathId);
  const layer = $('#layer-anim');
  if (!pathEl || !layer) return Promise.resolve();

  const totalLen = pathEl.getTotalLength();
  if (!totalLen) return Promise.resolve();

  const bubble = createBubbleElement(label, variant);
  const startPt=pathEl.getPointAtLength(0),endPt=pathEl.getPointAtLength(totalLen);
  const isArc=pathId.startsWith('path-rep-');
  if(isArc){
    // Keep the sync label legible within the much narrower internal gutter.
    const text=bubble.lastChild;
    if(/Sync/.test(label)) text.textContent='Sync';
    const width=text.textContent.length*7.6+12;
    bubble.firstChild.setAttribute('width',width);
    bubble.firstChild.setAttribute('x',-width/2);
  }
  const half=Number(bubble.firstChild.getAttribute('width'))/2+3;
  const left=isArc?startPt.x:Math.min(startPt.x,endPt.x);
  const right=isArc?boxOf('cluster-box').x+boxOf('cluster-box').width:Math.max(startPt.x,endPt.x);
  bubble.setAttribute('visibility','hidden');
  layer.appendChild(bubble);

  state.activePaths.set(pathId, variant);
  renderDiagram();

  return new Promise((resolve) => {
    const start = performance.now();
    function tick(now) {
      if (state.animEpoch !== epoch) {
        bubble.remove();
        resolve();
        return;
      }
      const raw = Math.max(0, Math.min(1, (now - start) / duration));
      const t = easeInOutCubic(raw) * endFraction;
      const pt = pathEl.getPointAtLength(t * totalLen);
      // Scale at the ports to avoid painting a wide label over either endpoint.
      const scale=Math.max(0,Math.min(1,(pt.x-left)/half,(right-pt.x)/half));
      bubble.setAttribute('visibility',scale<0.07?'hidden':'visible');
      bubble.setAttribute('transform',`translate(${pt.x},${pt.y}) scale(${scale})`);

      if (raw < 1) {
        requestAnimationFrame(tick);
      } else {
        setTimeout(() => {
          bubble.remove();
          if (!keepPathLit && state.animEpoch === epoch) {
            state.activePaths.delete(pathId);
            renderDiagram();
          }
          resolve();
        }, holdMs);
      }
    }
    requestAnimationFrame(tick);
  });
}

function pulseBroker(brokerId, color = 'green') {
  const el = document.getElementById(`broker-${brokerId}`);
  if (!el) return;
  const cls = color === 'coral' ? 'pulse-coral' : 'pulse-green';
  el.classList.remove('pulse-green', 'pulse-coral');
  void el.getBoundingClientRect();
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 1150);
}

/* ==================== COMPACT EXPLANATION CARD & RESULT HELPERS ==================== */

function setStepResult(step, tone, text) {
  state.resultTone[step] = tone;
  state.resultText[step] = text;
  renderDock();
}

function setExplainCard(step, cardObj, kvList) {
  state.cardBySlide[step] = cardObj;
  if (kvList !== undefined) state.kvBySlide[step] = kvList;
  renderExplainCard();
}

/* ==================== EXPERIMENT DISPATCHER (ALL 8 SLIDES) ==================== */

async function runExperiment(slot) {
  if (state.running || !$('#reset-modal').classList.contains('hidden-el')) return;
  const step = state.step;
  const d = state.data;
  const c = (d && d.cluster) || {};

  clearTransientVisuals();
  for(const cache of [state.lastMetricsBySlide,state.kvBySlide,state.cardBySlide,state.resultText,state.resultTone]) delete cache[step];
  if(step===7) state.replayInfo=null;
  if (step === 8) state.semResults = null;
  state.running = true;
  renderUI();

  try {
    if (step === 1 && slot === 'a') await runSlide1Verify(c);
    else if (step === 1 && slot === 'b') await runSlide1Explore(c);
    else if (step === 2 && slot === 'a') await runSlide2Keyed();
    else if (step === 2 && slot === 'b') await runSlide2Keyless();
    else if (step === 3) await runSlide3Replicate(d);
    else if (step === 4 && slot === 'a') await runSlide4GroupAssignment(d);
    else if (step === 4 && slot === 'b') await runSlide4SecondGroup(d);
    else if (step === 5 && slot === 'a') await runSlide5Ack(d, 'all');
    else if (step === 5 && slot === 'b') await runSlide5Ack(d, '1');
    else if (step === 5 && slot === 'c') await runSlide5Ack(d, '0');
    else if (step === 6 && slot === 'a') await runSlide6FailLeader(c);
    else if (step === 6 && slot === 'b') await runSlide6NetworkIsolation(c);
    else if (step === 7 && slot === 'a') await runSlide7Recover(c);
    else if (step === 7 && slot === 'b') await runSlide7Replay(d);
    else if (step === 8 && slot === 'a') await runSlide8Semantics(true);
    else if (step === 8 && slot === 'b') await runSlide8Semantics(false);
  } catch (err) {
    clearTransientVisuals();
    const msg = (err.message || 'Kafka operation failed.').replace(/^.*?Exception: /,'').slice(0,130);
    setStepResult(step, 'err', msg);
    setExplainCard(step, {
      badge: { text: 'ERROR', cls: 'err' },
      title: 'Operation Failed',
      body: msg,
      label: 'Status',
      value: 'Check cluster state',
      tone: 'err'
    });
  } finally {
    state.running = false;
    state.busyLabel = '';
    state.syncingBrokers.clear();
    await pollOnce();
  }
}

/* ==================== SLIDE 1: KAFKA CLUSTER ==================== */

async function runSlide1Verify(c) {
  const epoch = state.animEpoch;
  state.showPartitionChips = false;
  state.busyLabel = c.ready && !isStale(state.data) ? 'Verifying Brokers…' : 'Starting Cluster…';
  setExplainCard(1, {
    badge: { text: 'CHECKING', cls: 'sim' },
    title: 'Verifying Cluster',
    body: 'Querying live broker health and KRaft controller leadership from Apache Kafka.',
    label: 'Status',
    value: 'Querying…',
    tone: 'warn'
  });
  setStepResult(1, 'warn', 'Checking live health of Brokers 1, 2, and 3…');
  renderUI();

  if (!c.ready || isStale(state.data)) {
    await postAction({ action: 'up' });
    await waitFor((s) => !isStale(s) && s.cluster && s.cluster.ready, 95000, 800);
  } else {
    await postAction({ action: 'create' });
  }
  if (state.animEpoch !== epoch) return;

  if(isStale(state.data)||!state.data.cluster.ready) throw Error('Cluster is not fully synchronized yet.');
  const latest = state.data.cluster;
  const online = latest.nodes || [];
  const rows = getRows(latest);

  state.meshHighlight = online.length === 3;
  for (const id of online) {
    if (state.animEpoch !== epoch) return;
    state.highlightBrokers.set(id, 'green');
    pulseBroker(id, 'green');
    renderDiagram();
    await sleep(240);
  }

  state.completed.add(1);
  const leaderList = rows.map((r) => `P${r.p}→B${r.leader}`).join(' · ');

  setExplainCard(
    1,
    {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Cluster Verified',
      body: 'All online brokers coordinate under one elected KRaft controller, separate from partition leaders.',
      label: 'Observed',
      value: `${online.length}/3 Online · Ctrl B${latest.controller}`,
      tone: online.length === 3 ? 'ok' : 'warn'
    },
    [
      { k: 'Brokers', v: `${online.length} / 3` },
      { k: 'KRaft Controller', v: `Broker ${latest.controller}` },
      { k: 'Partition Leaders', v: leaderList || '—' },
      { k: 'min.insync.replicas', v: String(latest.min ?? '—') }
    ]
  );

  setStepResult(
    1,
    online.length === 3 ? 'ok' : 'warn',
    `Verified ${online.length}/3 Kafka brokers online. KRaft Controller is Broker ${latest.controller}.`
  );
}

async function runSlide1Explore(c) {
  const epoch = state.animEpoch;
  state.busyLabel = 'Reading Partitions…';
  setStepResult(1, 'warn', 'Reading real partition leader and follower placement from Kafka…');
  renderUI();

  const fresh = await fetchState();
  if(isStale(fresh)) throw Error('Waiting for live partition metadata.');
  acceptState(fresh);
  const cluster = fresh.cluster || c || {};
  const rows = getRows(cluster);
  if (!rows.length) throw new Error('No partition metadata returned for cafe.orders.');

  state.showPartitionChips = true;
  renderDiagram();

  for (const r of rows) {
    if (state.animEpoch !== epoch) return;
    if (r.leader > 0) {
      state.activeChip = { brokerId: r.leader, p: r.p };
      state.highlightBrokers.set(r.leader, 'coral');
      pulseBroker(r.leader, 'coral');
      renderDiagram();
      await sleep(550);
    }
  }
  state.activeChip = null;
  renderDiagram();

  state.completed.add(1);
  const summary = rows.map((r) => `P${r.p}→B${r.leader}`).join('  ');

  setExplainCard(
    1,
    {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Partition Placement',
      body: 'Each partition has one leader. A broker may lead several partitions and store follower copies for others.',
      label: 'Observed Leaders',
      value: summary,
      tone: 'ok'
    },
    rows.map((r) => ({
      k: `Partition P${r.p}`,
      v: `L:B${r.leader} · ISR[${(r.isr || []).join(',')}]`
    }))
  );

  setStepResult(1, 'ok', `Live partition leaders: ${rows.map((r) => `P${r.p}→B${r.leader} (ISR ${(r.isr || []).length}/3)`).join(' · ')}.`);
}

/* ==================== SLIDE 2: PRODUCER & PARTITIONING ==================== */

async function runSlide2Keyed() {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  state.busyLabel = 'Sending Keyed Orders…';
  state.highlightProducer = 'coral';
  setExplainCard(2, {
    badge: { text: 'SENDING', cls: 'sim' },
    title: 'Keyed Partitioning',
    body: 'Producing two real records with key 102 and confirming their assigned partition.',
    label: 'Status',
    value: 'Waiting for broker…',
    tone: 'warn'
  });
  setStepResult(2, 'warn', 'Sending two real orders with key 102…');
  renderUI();

  const results = [];
  for (const val of ['Placed', 'Paid']) {
    if (state.animEpoch !== epoch) return;
    const before = state.data;
    const after = await postAction({
      action: 'send',
      id: '102',
      value: val,
      ack: 'all',
      keyed: 'true'
    });
    if (state.animEpoch !== epoch) return;
    const prod = findProducedEntry(before, after, '102', val);
    const p = prod.partition;
    const row = p !== null ? getRow(after.cluster, p) : null;
    const leader = row && row.leader > 0 ? row.leader : null;
    results.push({ key: '102', val, p, offset: prod ? prod.offset : null, leader });

    if (leader !== null) {
      await animateTokenAlongPath(`path-p-b${leader}`, `Key 102 · ${val}`, {
        variant: 'coral',
        duration: 920
      });
      if (state.animEpoch !== epoch) return;
      state.activeChip = { brokerId: leader, p };
      state.highlightBrokers.set(leader, 'coral');
      pulseBroker(leader, 'coral');
      renderDiagram();
      await sleep(240);
    }
  }

  const [r1, r2] = results;
  if(r1.p!==r2.p || r1.offset>=r2.offset || r1.leader!==r2.leader)
    throw Error('Routing changed during the two sends. Check current metadata.');
  state.completed.add(2);
  state.lastMetricsBySlide[2] = [
    { text: `Key: 102`, tone: 'coral' },
    { text: `Partition: P${r1.p}`, tone: 'ok' },
    { text: `Leader: Broker ${r1.leader}`, tone: '' },
    { text: `Offsets: ${r1.offset ?? '—'} → ${r2.offset ?? '—'}`, tone: 'ok' }
  ];

  setExplainCard(
    2,
    {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Keyed Ordering',
      body: 'With this default key hash and fixed partition count, key 102 selects the same partition. Offsets show append order.',
      label: 'Observed',
      value: `P${r1.p} · @${r1.offset ?? '—'} → @${r2.offset ?? '—'}`,
      tone: 'ok'
    },
    [
      { k: 'Message Key', v: '102 (2 records)' },
      { k: 'Partition', v: `P${r1.p} & P${r2.p}` },
      { k: 'Offsets', v: `${r1.offset ?? '—'}, ${r2.offset ?? '—'}` },
      { k: 'Broker Leader', v: `Broker ${r2.leader}` }
    ]
  );

  setStepResult(2, 'ok', `Both Key 102 messages routed to Partition P${r1.p} on Broker ${r1.leader} (offsets ${r1.offset ?? '—'} and ${r2.offset ?? '—'}).`);
}

async function runSlide2Keyless() {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  state.busyLabel = 'Sending Keyless Orders…';
  state.highlightProducer = 'coral';
  setExplainCard(2, {
    badge: { text: 'SENDING', cls: 'sim' },
    title: 'Keyless Partitioning',
    body: 'Producing two real records with no key to observe Kafka’s default partitioner.',
    label: 'Status',
    value: 'Waiting for broker…',
    tone: 'warn'
  });
  setStepResult(2, 'warn', 'Sending two real messages without a key…');
  renderUI();

  const results = [];
  for (let i = 0; i < 2; i++) {
    if (state.animEpoch !== epoch) return;
    const id = String(state.keylessSeq++);
    const val = i === 0 ? 'Placed' : 'Preparing';
    const before = state.data;
    const after = await postAction({
      action: 'send',
      id,
      value: val,
      ack: 'all',
      keyed: 'false'
    });
    if (state.animEpoch !== epoch) return;
    const prod = findProducedEntry(before, after, id, val);
    const p = prod.partition;
    const row = p !== null ? getRow(after.cluster, p) : null;
    const leader = row && row.leader > 0 ? row.leader : null;
    results.push({ id, val, p, offset: prod ? prod.offset : null, leader });

    if (leader !== null) {
      await animateTokenAlongPath(`path-p-b${leader}`, `#${id} (no key)`, {
        variant: 'coral',
        duration: 920
      });
      if (state.animEpoch !== epoch) return;
      state.activeChip = { brokerId: leader, p };
      state.highlightBrokers.set(leader, 'coral');
      pulseBroker(leader, 'coral');
      renderDiagram();
      await sleep(240);
    }
  }

  const [r1, r2] = results;
  state.completed.add(2);
  state.lastMetricsBySlide[2] = [
    { text: 'Key: null', tone: '' },
    { text: `#${r1.id} → P${r1.p} @${r1.offset ?? '—'} (B${r1.leader})`, tone: 'coral' },
    { text: `#${r2.id} → P${r2.p} @${r2.offset ?? '—'} (B${r2.leader})`, tone: 'coral' }
  ];

  setExplainCard(
    2,
    {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Keyless Partitioning',
      body: 'Each send uses a fresh producer. Keyless routing is batch-aware. The two partitions or leaders can coincide.',
      label: 'Observed',
      value: `P${r1.p} (@${r1.offset ?? '—'}), P${r2.p} (@${r2.offset ?? '—'})`,
      tone: 'ok'
    },
    [
      { k: 'Message Key', v: 'null' },
      { k: `Order #${r1.id}`, v: `P${r1.p} @${r1.offset ?? '—'} · B${r1.leader}` },
      { k: `Order #${r2.id}`, v: `P${r2.p} @${r2.offset ?? '—'} · B${r2.leader}` }
    ]
  );

  setStepResult(2, 'ok', `Keyless orders routed to P${r1.p} (B${r1.leader}, @${r1.offset ?? '—'}) and P${r2.p} (B${r2.leader}, @${r2.offset ?? '—'}).`);
}

/* ==================== SLIDE 3: REPLICATION & ISR ==================== */

async function runSlide3Replicate(beforeData) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  state.busyLabel = 'Replicating Order #102…';
  state.highlightProducer = 'coral';
  setExplainCard(3, {
    badge: { text: 'WRITING', cls: 'sim' },
    title: 'Writing to Leader',
    body: 'Producing Order #102 to the partition leader before verifying live ISR metadata.',
    label: 'Status',
    value: 'Waiting for broker…',
    tone: 'warn'
  });
  setStepResult(3, 'warn', 'Producing Order #102 and querying confirmed replica & ISR metadata…');
  renderUI();

  // Wait for real Kafka confirmation BEFORE animating
  const after = await postAction({
    action: 'send',
    id: '102',
    value: 'Paid',
    ack: 'all',
    keyed: 'true'
  });
  if (state.animEpoch !== epoch) return;

  const prod = findProducedEntry(beforeData, after, '102', 'Paid');
  const p = prod.partition;
  const row = getRow(after.cluster, p);
  const leader = row && row.leader > 0 ? row.leader : null;
  const replicas = (row && row.replicas) || [];
  const isr = (row && row.isr) || [];
  const isrFollowers = isr.filter((id) => id !== leader);

  if (leader === null) throw new Error(`No active leader reported for Partition P${p}.`);

  // Phase 1: Producer -> Leader (Coral)
  await animateTokenAlongPath(`path-p-b${leader}`, 'Order #102', {
    variant: 'coral',
    duration: 900
  });
  if (state.animEpoch !== epoch) return;

  state.activeChip = { brokerId: leader, p };
  state.highlightBrokers.set(leader, 'coral');
  pulseBroker(leader, 'coral');
  renderDiagram();

  // Phase 2: Conceptual Leader -> Followers replication in dedicated internal gutter (Amber sync)
  if (isrFollowers.length > 0) {
    setExplainCard(3, {
      badge: { text: 'CONCEPTUAL SYNC', cls: 'sim' },
      title: 'Follower Replication',
      body: 'Followers fetch from the leader. Arcs illustrate record flow using ISR membership, not network traces.',
      label: 'Target Followers',
      value: isrFollowers.map((id) => `B${id}`).join(', '),
      tone: 'warn'
    });
    await sleep(220);
    if (state.animEpoch !== epoch) return;

    await Promise.all(
      isrFollowers.map((fId) =>
        animateTokenAlongPath(`path-rep-${leader}-${fId}`, 'Sync', {
          variant: 'amber',
          duration: 1050
        })
      )
    );
    if (state.animEpoch !== epoch) return;
    isrFollowers.forEach((fId) => {
      state.activePaths.set(`path-rep-${leader}-${fId}`, 'green');
      state.syncedBrokers.add(fId);
      state.highlightBrokers.set(fId, 'green');
      pulseBroker(fId, 'green');
    });
    renderDiagram();
  }

  state.completed.add(3);
  state.lastMetricsBySlide[3] = [
    { text: `P${p} Leader: B${leader}`, tone: 'coral' },
    { text: `Offset: @${prod && prod.offset !== null ? prod.offset : '—'}`, tone: '' },
    { text: `Confirmed ISR: ${isr.length}/${replicas.length} [${isr.join(',')}]`, tone: isr.length === replicas.length ? 'ok' : 'warn' }
  ];

  setExplainCard(
    3,
    {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'In-Sync Replicas',
      body: 'Kafka confirmed the write. Arcs illustrate follower replication from the leader using the reported ISR.',
      label: 'Confirmed ISR',
      value: `${isr.length}/${replicas.length} · P${p} @${prod && prod.offset !== null ? prod.offset : '—'}`,
      tone: isr.length === replicas.length ? 'ok' : 'warn'
    },
    [
      { k: 'Partition & Offset', v: `P${p} @${prod && prod.offset !== null ? prod.offset : '—'}` },
      { k: 'Leader', v: `Broker ${leader}` },
      { k: 'Followers', v: replicas.filter((id) => id !== leader).map((id) => `B${id}`).join(', ') || 'None' },
      { k: 'Confirmed ISR', v: `[${isr.join(', ')}] (${isr.length}/${replicas.length})` }
    ]
  );

  setStepResult(3, isr.length === replicas.length ? 'ok' : 'warn', `Order #102 written to P${p} on Broker ${leader}. Live metadata confirms ISR ${isr.length}/${replicas.length}.`);
}

/* ==================== SLIDE 4: CONSUMER GROUPS ==================== */

async function runSlide4GroupAssignment(beforeData) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  let current = beforeData || (await fetchState());
  const existing = sortedWorkers(current.cluster, 'kitchen');
  let mode = 'consume';

  if (existing.length === 0) {
    mode = 'rebalance2';
    state.busyLabel = 'Starting Group (1→2)…';
    setExplainCard(4, {
      badge: { text: 'REBALANCING', cls: 'sim' },
      title: 'Group Rebalance',
      body: 'Starting consumers C1 and C2 in group kitchen to trigger a real Kafka rebalance.',
      label: 'Status',
      value: 'Joining kitchen…',
      tone: 'warn'
    });
    setStepResult(4, 'warn', 'Starting C1, then adding C2 in group kitchen to observe live rebalancing…');
    renderUI();

    await postAction({ action: 'join', group: 'kitchen' });
    current = await waitFor((s) => {
      const ws = sortedWorkers(s.cluster, 'kitchen');
      return ws.length >= 1 && ws.every(workerHasPartitions);
    }, 20000, 450);
    if (state.animEpoch !== epoch) return;

    state.highlightConsumers.add(1);
    renderDiagram();
    await sleep(900);
    if (state.animEpoch !== epoch) return;

    await postAction({ action: 'join', group: 'kitchen' });
    current = await waitFor((s) => {
      const ws = sortedWorkers(s.cluster, 'kitchen');
      return ws.length >= 2 && ws.every(workerHasPartitions);
    }, 22000, 450);
  } else if (existing.length < 4) {
    mode = 'idle4';
    state.busyLabel = 'Scaling to 4 Consumers…';
    setExplainCard(4, {
      badge: { text: 'REBALANCING', cls: 'sim' },
      title: 'Scaling to 4 Consumers',
      body: 'Joining consumers up to 4 members on a 3-partition topic to show an idle member.',
      label: 'Status',
      value: 'Rebalancing…',
      tone: 'warn'
    });
    setStepResult(4, 'warn', 'Scaling group kitchen to 4 consumers for 3 partitions…');
    renderUI();

    for (let target = existing.length + 1; target <= 4; target++) {
      if (state.animEpoch !== epoch) return;
      await postAction({ action: 'join', group: 'kitchen' });
      await sleep(320);
    }
    current = await waitFor((s) => {
      const ws = sortedWorkers(s.cluster, 'kitchen');
      return ws.length >= 4 && ws.filter(workerHasPartitions).length === 3 && ws.some(w=>w.assignment==="Idle");
    }, 26000, 500);
  }

  if (state.animEpoch !== epoch) return;

  // Produce a real order and verify consumption before animating fetch + delivery
  const keys = ['102', '110', '101'];
  const orderId = keys[state.orderCycle++ % keys.length];
  state.busyLabel = `Fetching Order #${orderId}…`;
  state.highlightProducer = 'coral';
  renderUI();

  const beforeSend = state.data;
  const afterSend = await postAction({
    action: 'send',
    id: orderId,
    value: 'Ready',
    ack: 'all',
    keyed: 'true'
  });
  if (state.animEpoch !== epoch) return;

  const prod = findProducedEntry(beforeSend, afterSend, orderId, 'Ready');
  const p = prod.partition;
  const row = getRow(afterSend.cluster, p);
  const leader = row.leader;

  const afterConsume=await waitFor(s=>observed(s,'kitchen',p,prod.offset),22000);
  if(leaderFor(afterConsume,p)!==leader) throw Error('Leader changed while consuming.');
  const ws=sortedWorkers(afterConsume.cluster,'kitchen');
  const targetSlot=ownerSlot(afterConsume.cluster,'kitchen',p,prod.offset);

  await animateTokenAlongPath(`path-p-b${leader}`, `Order #${orderId}`, {
    variant: 'coral',
    duration: 780
  });
  if (state.animEpoch !== epoch) return;
  state.highlightBrokers.set(leader, 'coral');
  pulseBroker(leader, 'coral');
  renderDiagram();

  // 2. Consumer -> Broker Fetch Request (Amber pull)
  await animateTokenAlongPath(`path-fetch-cg${targetSlot}-b${leader}`, `fetch(P${p})`, {
    variant: 'amber',
    duration: 680,
    holdMs: 120
  });
  if (state.animEpoch !== epoch) return;

  // 3. Broker -> Consumer Fetched Record (Green)
  await animateTokenAlongPath(`path-b${leader}-cg${targetSlot}`, `Order #${orderId}`, {
    variant: 'green',
    duration: 860
  });
  if (state.animEpoch !== epoch) return;

  state.highlightConsumers.clear();
  state.highlightConsumers.add(targetSlot);
  state.completed.add(4);
  renderDiagram();

  const idleWorkers = ws.filter(w=>w.assignment==='Idle');
  const totals = calcGroupTotals(afterConsume.cluster, 'kitchen');

  const cardTitle =
    mode === 'rebalance2' ? 'Group Rebalance' : idleWorkers.length > 0 ? 'Idle Consumer' : 'Consumer Fetch';
  const cardBody =
    mode === 'rebalance2'
      ? 'Two consumers now fetch their own subsets of the three partitions.'
      : idleWorkers.length > 0
      ? `Three partitions can occupy three consumers. C${idleWorkers[0].id.slice(7)} has no assignment.`
      : `Consumer C${targetSlot} pulled Order #${orderId} from Partition P${p} via a fetch request.`;
  const cardVal =
    idleWorkers.length > 0
      ? `3 Active · ${idleWorkers.length} Idle`
      : `${ws.length} Active · Lag ${totals.lag}`;

  setExplainCard(
    4,
    {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: cardTitle,
      body: cardBody,
      label: 'Observed',
      value: cardVal,
      tone: idleWorkers.length > 0 ? 'warn' : 'ok'
    },
    [
      { k: 'Members', v: `${ws.length} (${idleWorkers.length} idle)` },
      { k: 'Consumed By', v: `C${targetSlot} (P${p})` },
      { k: 'Log End', v: String(totals.logEnd) },
      { k: 'kitchen Lag', v: String(totals.lag) }
    ]
  );

  setStepResult(
    4,
    'ok',
    `Group kitchen (${ws.length} members${idleWorkers.length ? `, ${idleWorkers.length} idle` : ''}): C${targetSlot} fetched Order #${orderId} from P${p}.`
  );
}

async function runSlide4SecondGroup(beforeData) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  let current = beforeData || (await fetchState());
  const analyticsWorkers = sortedWorkers(current.cluster, 'analytics');

  if (analyticsWorkers.length === 0) {
    state.busyLabel = 'Starting analytics…';
    setExplainCard(4, {
      badge: { text: 'JOINING', cls: 'sim' },
      title: 'Second Consumer Group',
      body: 'Starting independent group analytics to subscribe to the exact same topic.',
      label: 'Status',
      value: 'Subscribing…',
      tone: 'warn'
    });
    setStepResult(4, 'warn', 'Starting independent consumer group analytics on cafe.orders…');
    renderUI();

    await postAction({ action: 'join', group: 'analytics' });
    current = await waitFor((s) => {
      const ws = sortedWorkers(s.cluster, 'analytics');
      return ws.length >= 1 && ws.every(workerHasPartitions);
    }, 20000, 450);
    if (state.animEpoch !== epoch) return;
  }

  const orderId = '102';
  state.busyLabel = 'Fetching Independently…';
  state.highlightProducer = 'coral';
  renderUI();

  const beforeSend = state.data;
  const afterSend = await postAction({
    action: 'send',
    id: orderId,
    value: 'Ready',
    ack: 'all',
    keyed: 'true'
  });
  if (state.animEpoch !== epoch) return;

  const prod = findProducedEntry(beforeSend, afterSend, orderId, 'Ready');
  const p = prod.partition;
  const row = getRow(afterSend.cluster, p);
  const leader = row.leader;

  const includeKitchen=sortedWorkers(afterSend.cluster,'kitchen').length>0;
  const afterConsume=await waitFor(s=>observed(s,'analytics',p,prod.offset) &&
    (!includeKitchen || observed(s,'kitchen',p,prod.offset)),22000);
  if(leaderFor(afterConsume,p)!==leader) throw Error('Leader changed while consuming.');

  await animateTokenAlongPath(`path-p-b${leader}`, `Order #${orderId}`, {
    variant: 'coral',
    duration: 780
  });
  if (state.animEpoch !== epoch) return;
  state.highlightBrokers.set(leader, 'coral');
  pulseBroker(leader, 'coral');
  renderDiagram();

  const kSlot=ownerSlot(afterConsume.cluster,'kitchen',p,prod.offset);
  const fetchAnims = [
    animateTokenAlongPath(`path-fetch-g2-b${leader}`, `fetch(P${p})`, {
      variant: 'amber',
      duration: 680,
      holdMs: 100
    })
  ];
  if (kSlot) {
    fetchAnims.push(
      animateTokenAlongPath(`path-fetch-cg${kSlot}-b${leader}`, `fetch(P${p})`, {
        variant: 'amber',
        duration: 680,
        holdMs: 100
      })
    );
  }
  await Promise.all(fetchAnims);
  if (state.animEpoch !== epoch) return;

  // 3. Broker responds with fetched record to both independent groups (Green)
  const respAnims = [
    animateTokenAlongPath(`path-b${leader}-g2`, `Order #${orderId}`, {
      variant: 'green',
      duration: 860
    })
  ];
  if (kSlot) {
    respAnims.push(
      animateTokenAlongPath(`path-b${leader}-cg${kSlot}`, `Order #${orderId}`, {
        variant: 'green',
        duration: 860
      })
    );
  }
  await Promise.all(respAnims);
  if (state.animEpoch !== epoch) return;

  state.highlightGroup2 = true;
  if (kSlot) state.highlightConsumers.add(kSlot);
  state.completed.add(4);
  renderDiagram();

  const aTot = calcGroupTotals(afterConsume.cluster, 'analytics');
  const kTot = calcGroupTotals(afterConsume.cluster, 'kitchen');

  setExplainCard(
    4,
    {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Independent Group',
      body: 'Group analytics fetched the same topic independently with its own partition assignments and committed offsets.',
      label: 'Observed',
      value: `analytics Lag: ${aTot.lag}`,
      tone: aTot.lag === 0 ? 'ok' : 'warn'
    },
    [
      { k: 'analytics Commit', v: `${aTot.committed} / ${aTot.logEnd}` },
      { k: 'analytics Lag', v: String(aTot.lag) },
      { k: 'kitchen Lag', v: String(kTot.lag) }
    ]
  );

  setStepResult(4, 'ok', `Independent group analytics fetched Order #${orderId} from P${p} with its own offsets (lag: ${aTot.lag}).`);
}

/* ==================== SLIDE 5: ACKNOWLEDGMENTS ==================== */

async function runSlide5Ack(beforeData, ackMode) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  const orderVal = ackMode === 'all' ? 'Paid' : ackMode === '1' ? 'Preparing' : 'Placed';

  state.busyLabel = `Sending (acks=${ackMode})…`;
  state.highlightProducer = 'coral';
  setExplainCard(5, {
    badge: { text: 'SENDING', cls: 'sim' },
    title: `Testing acks=${ackMode}`,
    body: `Sending a real record with producer configuration acks=${ackMode}.`,
    label: 'Status',
    value: 'Waiting for Kafka…',
    tone: 'warn'
  });
  setStepResult(5, 'warn', `Sending Order #102 with real Kafka configuration acks=${ackMode}…`);
  renderUI();

  // Wait for backend confirmation BEFORE animating
  const after = await postAction({
    action: 'send',
    id: '102',
    value: orderVal,
    ack: ackMode,
    keyed: 'true'
  });
  if (state.animEpoch !== epoch) return;

  const prod = findProducedEntry(beforeData, after, '102', orderVal);
  const p = prod.partition;
  const row = getRow(after.cluster, p);
  const leader = row && row.leader > 0 ? row.leader : null;
  const isr = (row && row.isr) || [];
  const minIsr = after.cluster ? after.cluster.min : null;
  const followers = isr.filter((id) => id !== leader);

  if (leader === null) throw new Error(`No active leader for P${p}.`);

  // Step 1: Outgoing record Producer -> Leader (Coral)
  await animateTokenAlongPath(`path-p-b${leader}`, `acks=${ackMode}`, {
    variant: 'coral',
    duration: 880
  });
  if (state.animEpoch !== epoch) return;

  state.activeChip = { brokerId: leader, p };
  state.highlightBrokers.set(leader, 'coral');
  pulseBroker(leader, 'coral');
  renderDiagram();

  if (ackMode === '0') {
    // NEVER animate a broker acknowledgment for acks=0!
    state.highlightProducer = 'amber';
    state.producerPill = { text: 'No ACK (acks=0)', style: 'style-warn' };
    state.completed.add(5);
    renderDiagram();

    state.lastMetricsBySlide[5] = [
      { text: 'acks=0', tone: 'warn' },
      { text: `Target: P${p} (B${leader})`, tone: '' },
      { text: 'Broker ACK: None', tone: 'warn' },
      { text: `ISR: [${isr.join(',')}] · min=${minIsr ?? '—'}`, tone: '' }
    ];

    setExplainCard(
      5,
      {
        badge: { text: 'LIVE KAFKA', cls: 'live' },
        title: 'No Acknowledgment',
        body: 'No response was requested. Dispatch alone cannot confirm storage or an offset.',
        label: 'Observed',
        value: 'acks=0 · No Broker ACK',
        tone: 'warn'
      },
      [
        { k: 'Producer acks', v: '0' },
        { k: 'Broker ACK', v: 'None waited' },
        { k: 'ISR / min', v: `[${isr.join(',')}] / ${minIsr ?? '—'}` }
      ]
    );
    setStepResult(5, 'warn', `Order #102 dispatched with acks=0 to P${p} (B${leader}) without waiting for any broker ACK.`);
  } else if (ackMode === '1') {
    await sleep(180);
    if (state.animEpoch !== epoch) return;

    // Leader -> Producer ACK on lower return lane (Amber)
    await animateTokenAlongPath(`path-ack-b${leader}-p`, 'Leader ACK', {
      variant: 'amber',
      duration: 940
    });
    if (state.animEpoch !== epoch) return;

    state.highlightProducer = 'amber';
    state.producerPill = { text: 'Leader ACK ✓', style: 'style-warn' };
    state.completed.add(5);
    renderDiagram();

    state.lastMetricsBySlide[5] = [
      { text: 'acks=1', tone: 'warn' },
      { text: `Leader ACK: B${leader} (P${p} @${prod && prod.offset !== null ? prod.offset : '—'})`, tone: 'ok' },
      { text: `ISR: [${isr.join(',')}] · min=${minIsr ?? '—'}`, tone: '' }
    ];

    setExplainCard(
      5,
      {
        badge: { text: 'LIVE KAFKA', cls: 'live' },
        title: 'Leader Acknowledgment',
        body: 'The partition leader confirmed the write locally without waiting for every follower replica.',
        label: 'Observed',
        value: `acks=1 · P${p} @${prod && prod.offset !== null ? prod.offset : '—'}`,
        tone: 'warn'
      },
      [
        { k: 'Producer acks', v: '1 (Leader only)' },
        { k: 'Confirmed Offset', v: `P${p} @${prod && prod.offset !== null ? prod.offset : '—'}` },
        { k: 'ISR / min', v: `[${isr.join(',')}] / ${minIsr ?? '—'}` }
      ]
    );
    setStepResult(5, 'ok', `Leader Broker ${leader} acknowledged Order #102 on P${p} (@${prod && prod.offset !== null ? prod.offset : '—'}) with acks=1.`);
  } else {
    // acks=all: Conceptual ISR sync (Amber) in gutter -> Confirmed Full ISR ACK (Amber -> Green confirmed)
    if (followers.length > 0) {
      await sleep(180);
      if (state.animEpoch !== epoch) return;
      await Promise.all(
        followers.map((fId) =>
          animateTokenAlongPath(`path-rep-${leader}-${fId}`, 'ISR Sync', {
            variant: 'amber',
            duration: 780
          })
        )
      );
      if (state.animEpoch !== epoch) return;
      followers.forEach((fId) => {
        state.activePaths.set(`path-rep-${leader}-${fId}`, 'green');
        state.syncedBrokers.add(fId);
        state.highlightBrokers.set(fId, 'green');
        pulseBroker(fId, 'green');
      });
      renderDiagram();
    }

    await sleep(160);
    if (state.animEpoch !== epoch) return;
    await animateTokenAlongPath(`path-ack-b${leader}-p`, 'ISR ACK ✓', {
      variant: 'amber',
      duration: 940
    });
    if (state.animEpoch !== epoch) return;

    state.activePaths.set(`path-ack-b${leader}-p`, 'green');
    state.highlightProducer = 'green';
    state.producerPill = { text: 'Full ISR ACK ✓', style: 'style-synced' };
    state.completed.add(5);
    renderDiagram();

    state.lastMetricsBySlide[5] = [
      { text: 'acks=all', tone: 'ok' },
      { text: `Offset: P${p} @${prod && prod.offset !== null ? prod.offset : '—'}`, tone: 'ok' },
      { text: `Live ISR: [${isr.join(',')}] (${isr.length}/${row.replicas.length})`, tone: 'ok' },
      { text: `min.insync.replicas = ${minIsr ?? '—'}`, tone: '' }
    ];

    setExplainCard(
      5,
      {
        badge: { text: 'LIVE KAFKA', cls: 'live' },
        title: 'Full ISR Acknowledgment',
        body: 'The leader waits for the ISR and enforces the minimum. The arcs illustrate replication using a metadata snapshot.',
        label: 'Observed',
        value: `acks=all · ISR ${isr.length}/${row.replicas.length} · @${prod && prod.offset !== null ? prod.offset : '—'}`,
        tone: 'ok'
      },
      [
        { k: 'Producer acks', v: 'all (+ idempotence)' },
        { k: 'Confirmed Offset', v: `P${p} @${prod && prod.offset !== null ? prod.offset : '—'}` },
        { k: 'Live ISR', v: `[${isr.join(', ')}] (${isr.length}/${row.replicas.length})` },
        { k: 'min.insync.replicas', v: String(minIsr ?? '—') }
      ]
    );
    setStepResult(5, 'ok', `Confirmed acks=all on P${p} (@${prod && prod.offset !== null ? prod.offset : '—'}) with live ISR [${isr.join(', ')}] and min.insync.replicas=${minIsr}.`);
  }
}

/* ==================== SLIDE 6: BROKER FAILURE & LEADER ELECTION ==================== */

async function runSlide6FailLeader(c) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  const p0 = getRow(c, 0);

  if (!c.ready || !p0 || p0.leader <= 0) {
    const beforeSend = state.data;
    state.busyLabel = 'Testing Surviving Leader…';
    state.highlightProducer = 'coral';
    setStepResult(6, 'warn', 'A broker is offline. Testing a live write to the current P0 leader…');
    renderUI();

    const afterSend = await postAction({
      action: 'send',
      id: '102',
      value: 'Preparing',
      ack: 'all',
      keyed: 'true'
    });
    if (state.animEpoch !== epoch) return;

    const prod = findProducedEntry(beforeSend, afterSend, '102', 'Preparing');
    const row = getRow(afterSend.cluster, prod.partition);
    const leader = row && row.leader > 0 ? row.leader : null;
    if (leader) {
      state.focusPartition=prod.partition;
      await animateTokenAlongPath(`path-p-b${leader}`, 'Order #102', {
        variant: 'coral',
        duration: 880
      });
      if (state.animEpoch !== epoch) return;
      state.activePaths.set(`path-p-b${leader}`, 'green');
      state.highlightBrokers.set(leader, 'green');
      pulseBroker(leader, 'green');
      renderDiagram();
    }

    const isr = (row && row.isr) || [];
    state.completed.add(6);
    setExplainCard(
      6,
      {
        badge: { text: 'LIVE KAFKA', cls: 'live' },
        title: 'Surviving Leader Active',
        body: 'Writes continue on the surviving leader while ISR still satisfies min.insync.replicas.',
        label: 'Observed',
        value: `Leader B${leader} · ISR ${isr.length}/${row.replicas.length}`,
        tone: 'ok'
      },
      [
        { k: 'P0 Leader', v: `Broker ${leader}` },
        { k: 'Updated ISR', v: `[${isr.join(', ')}] (${isr.length}/${row.replicas.length})` },
        { k: 'Leader Epoch', v: 'KRaft internal' }
      ]
    );
    setStepResult(6, 'ok', `Surviving leader Broker ${leader} accepted Order #102 with ISR [${isr.join(', ')}].`);
    return;
  }

  const victim = p0.leader;
  state.busyLabel = `Stopping Broker ${victim}…`;
  setExplainCard(6, {
    badge: { text: 'FAILOVER', cls: 'sim' },
    title: 'Stopping Leader',
    body: `Stopping Broker ${victim} and waiting for the KRaft controller to elect a new leader.`,
    label: 'Status',
    value: `Killing Broker ${victim}…`,
    tone: 'warn'
  });
  setStepResult(6, 'warn', `Stopping Partition 0 Leader (Broker ${victim}) and measuring election recovery…`);
  renderUI();

  const tStart = performance.now();
  await postAction({ action: `fail${victim}`, partition: 0 });
  const afterFail = await waitFor((s) => {
    if (isStale(s) || !s.cluster) return false;
    const nodes = s.cluster.nodes || [];
    const row0 = getRow(s.cluster, 0);
    return !nodes.includes(victim) && row0 && row0.leader > 0 && row0.leader !== victim && nodes.includes(row0.leader) && !row0.isr.includes(victim);
  }, 65000, 450);
  if (state.animEpoch !== epoch) return;

  const electionSec = ((performance.now() - tStart) / 1000).toFixed(1);
  state.recoverySec = electionSec;
  const newRow0 = getRow(afterFail.cluster, 0);
  const newLeader = newRow0.leader;
  const newIsr = newRow0.isr || [];

  // Phase 2: Animate confirmed leadership promotion (only ONE leader highlighted!)
  state.newLeaderBroker = newLeader;
  state.highlightBrokers.set(newLeader, 'amber');
  setExplainCard(6, {
    badge: { text: 'ELECTED', cls: 'live' },
    title: 'New Leader Elected',
    body: `The controller selected B${newLeader} for P0. The arrow shows a role change. Testing a write now.`,
    label: 'Time to observe',
    value: `B${newLeader} in ${electionSec}s`,
    tone: 'warn'
  });
  renderDiagram();

  await animateTokenAlongPath(`path-rep-${victim}-${newLeader}`, 'Elected', {
    variant: 'amber',
    duration: 920
  });
  if (state.animEpoch !== epoch) return;
  pulseBroker(newLeader, 'coral');

  // Phase 3: Verified post-failover write
  const beforeSend = state.data;
  state.highlightProducer = 'coral';
  renderDiagram();

  let prod = null;
  let writeOk = false;
  try {
    const afterSend = await postAction({
      action: 'send',
      id: '102',
      value: 'Preparing',
      ack: 'all',
      keyed: 'true'
    });
    if (state.animEpoch !== epoch) return;
    prod = findProducedEntry(beforeSend, afterSend, '102', 'Preparing');
    const destLeader=leaderFor(afterSend,prod.partition);
    if(prod.partition!==0 || destLeader!==newLeader)throw Error('P0 route changed during verification.');

    await animateTokenAlongPath(`path-p-b${destLeader}`, 'Order #102', {
      variant: 'coral',
      duration: 880
    });
    if (state.animEpoch !== epoch) return;
    state.activePaths.set(`path-p-b${destLeader}`, 'green');
    state.highlightBrokers.set(destLeader, 'green');
    pulseBroker(destLeader, 'green');
    writeOk = true;
    renderDiagram();
  } catch (e) {
    throw Error('B'+newLeader+' elected. Write unverified. '+e.message);
  }

  state.completed.add(6);
  state.lastMetricsBySlide[6] = [
    { text: `Offline: B${victim}`, tone: 'err' },
    { text: `New Leader: B${newLeader}`, tone: 'ok' },
    { text: `ISR: [${newIsr.join(',')}] (${newIsr.length}/3)`, tone: 'warn' },
    { text: `Observed: ${electionSec}s`, tone: 'ok' }
  ];

  setExplainCard(
    6,
    {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Failover Complete',
      body: `B${newLeader} now leads P0. Kafka acknowledged a new write at @${prod.offset}. Time includes detection and polling.`,
      label: 'Observed',
      value: `B${newLeader} · ${electionSec}s · ISR ${newIsr.length}/3`,
      tone: writeOk ? 'ok' : 'warn'
    },
    [
      { k: 'Failed Broker', v: `Broker ${victim}` },
      { k: 'New P0 Leader', v: `Broker ${newLeader}` },
      { k: 'Updated ISR', v: `[${newIsr.join(', ')}]` },
      { k: 'Time to observe', v: `${electionSec}s` },
      { k: 'Leader Epoch', v: 'KRaft internal' }
    ]
  );

  setStepResult(6, 'ok', `Broker ${victim} stopped. Kafka elected Broker ${newLeader} in ${electionSec}s (ISR [${newIsr.join(', ')}]); write verified.`);
}

async function runSlide6NetworkIsolation(c) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  state.isolationSimActive = true;

  const p0 = getRow(c, 0);
  const isolated = leaderFor(state.data,0);
  // Independent hypothetical scenario assumes the complete assigned replica set.
  const survivors = p0.replicas.filter(id=>id!==isolated);
  state.simLeader=survivors[0];
  const newLeader = survivors[0];

  state.isolatedBroker = isolated;
  state.busyLabel = 'Running Simulation…';
  setExplainCard(6, {
    badge: { text: 'CONCEPTUAL', cls: 'sim' },
    title: 'Network Partition',
    body: `Assume all replicas started in sync. B${isolated} loses contact and the controller promotes B${newLeader} for P0.`,
    label: 'Simulation',
    value: `Quorum: B${survivors.join(' & B')}`,
    tone: 'warn'
  });
  setStepResult(6, 'warn', 'Conceptual Simulation: demonstrating leader epoch fencing and split-brain prevention…');
  renderUI();

  await sleep(450);
  if (state.animEpoch !== epoch) return;

  // Step 1: Majority quorum advances epoch to sole valid leader
  state.highlightBrokers.set(newLeader, 'amber');
  await animateTokenAlongPath(`path-rep-${isolated}-${newLeader}`, 'Epoch N+1', {
    variant: 'amber',
    duration: 980
  });
  if (state.animEpoch !== epoch) return;

  // Step 2: Stale write to isolated broker is rejected (Red)
  await animateTokenAlongPath(`path-p-b${isolated}`, 'Stale Epoch ✕', {
    variant: 'red',
    duration: 880,
    endFraction: 0.9
  });
  if (state.animEpoch !== epoch) return;

  // Step 3: Valid write routes to the sole quorum-elected leader (Green)
  await animateTokenAlongPath(`path-p-b${newLeader}`, 'Epoch N+1 ✓', {
    variant: 'green',
    duration: 920
  });
  if (state.animEpoch !== epoch) return;

  state.highlightBrokers.set(newLeader, 'green');
  pulseBroker(newLeader, 'green');
  state.completed.add(6);
  renderDiagram();

  setExplainCard(
    6,
    {
      badge: { text: 'CONCEPTUAL', cls: 'sim' },
      title: 'Stale Leader Fenced',
      body: 'The controller fences the old broker and assigns a higher P0 epoch. This scenario leaves the real network unchanged.',
      label: 'Simulation',
      value: `Only B${newLeader} Valid`,
      tone: 'warn'
    },
    [
      { k: 'Mode', v: 'Conceptual Simulation' },
      { k: 'Fenced Node', v: `Broker ${isolated}` },
      { k: 'P0 Leader (Sim)', v: `Broker ${newLeader} (Epoch N+1)` },
      { k: 'Real Cluster', v: 'Unchanged' }
    ]
  );

  setStepResult(6, 'warn', `Conceptual Simulation: Isolated Broker ${isolated} is fenced by quorum & leader epoch; only Broker ${newLeader} serves writes.`);
}

/* ==================== SLIDE 7: RECOVERY, RETENTION & REPLAY ==================== */

async function runSlide7Recover(c) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;
  const offlineIds = [1, 2, 3].filter((id) => !(c.nodes || []).includes(id));

  if (!isStale(state.data) && offlineIds.length === 0 && c.ready) {
    const p0 = getRow(c, 0);
    for (const id of [1, 2, 3]) {
      state.syncedBrokers.add(id);
      state.highlightBrokers.set(id, 'green');
      pulseBroker(id, 'green');
    }
    renderDiagram();
    state.completed.add(7);
    setExplainCard(
      7,
      {
        badge: { text: 'LIVE METADATA', cls: 'live' },
        title: 'All Brokers In Sync',
        body: 'All three brokers are online and confirmed in the ISR; fail a leader on Slide 6 to watch recovery.',
        label: 'Observed',
        value: `ISR ${(p0?.isr || []).length}/3 · Leader B${p0?.leader ?? '—'}`,
        tone: 'ok'
      },
      [
        { k: 'Brokers', v: '3 / 3 Online' },
        { k: 'P0 Leader', v: `Broker ${p0?.leader ?? '—'}` },
        { k: 'Confirmed ISR', v: `[${(p0?.isr || []).join(', ')}]` }
      ]
    );
    setStepResult(7, 'ok', `All 3 brokers are already online and in sync (P0 Leader: Broker ${p0?.leader ?? '—'}).`);
    return;
  }

  if(isStale(state.data))offlineIds.length=0;
  const recovering=offlineIds.length?'B'+offlineIds.join(', B'):'Cluster';
  offlineIds.forEach((id) => state.syncingBrokers.add(id));
  state.busyLabel = 'Recovering Broker…';
  setExplainCard(7, {
    badge: { text: 'SYNCING', cls: 'sim' },
    title: 'Checking Recovery',
    body: `${recovering} recovery requested. Waiting for live broker and ISR confirmation.`,
    label: 'State',
    value: 'Checking ISR…',
    tone: 'warn'
  });
  setStepResult(7, 'warn', `Requesting recovery for ${recovering} and checking ISR membership…`);
  renderUI();

  await postAction({ action: 'up' });
  const recovered = await waitFor((s) => !isStale(s) && s.cluster && s.cluster.ready, 95000, 700);
  if (state.animEpoch !== epoch) return;

  state.syncingBrokers.clear();
  const p0 = getRow(recovered.cluster, 0);
  const curLeader = leaderFor(recovered,0);
  const curIsr = (p0 && p0.isr) || [];

  for (const id of offlineIds) {
    if (id !== curLeader) {
      await animateTokenAlongPath(`path-rep-${curLeader}-${id}`, 'Log Sync', {
        variant: 'amber',
        duration: 940
      });
    }
    if (state.animEpoch !== epoch) return;
    if (id !== curLeader) state.activePaths.set(`path-rep-${curLeader}-${id}`, 'green');
    state.syncedBrokers.add(id);
    state.highlightBrokers.set(id, 'green');
    pulseBroker(id, 'green');
    renderDiagram();
  }

  state.completed.add(7);
  setExplainCard(
    7,
    {
      badge: { text: 'LIVE METADATA', cls: 'live' },
      title: 'Broker In Sync',
      body: `${recovering} is online. All replicas are in sync. Arcs illustrate catch-up using the current P0 leader.`,
      label: 'Observed',
      value: `ISR ${curIsr.length}/3 · Leader B${curLeader}`,
      tone: 'ok'
    },
    [
      { k: 'Recovered', v: recovering },
      { k: 'P0 Leader', v: `Broker ${curLeader}` },
      { k: 'Confirmed ISR', v: `[${curIsr.join(', ')}] (${curIsr.length}/3)` }
    ]
  );

  setStepResult(7, 'ok', `${recovering} recovered. ISR ${curIsr.length}/3. Current P0 leader is Broker ${curLeader}.`);
}

async function runSlide7Replay(beforeData) {
  const epoch = state.animEpoch;
  state.showPartitionChips = true;


  state.busyLabel = 'Replaying Log…';
  setExplainCard(7, {
    badge: { text: 'FETCHING', cls: 'sim' },
    title: 'Replay Fetch',
    body: 'A replay consumer is fetching retained records from the earliest offset without producer resend.',
    label: 'Status',
    value: 'Seeking earliest…',
    tone: 'warn'
  });
  setStepResult(7, 'warn', 'Running real replay consumer from earliest retained offset…');
  renderUI();

  const afterReplay = await postAction({ action: 'replay' });
  if (state.animEpoch !== epoch) return;

  const {count:replayedCount,samples:replaySamples,starts}=afterReplay.operation.data;
  if(!Number.isInteger(replayedCount)||!starts||!replaySamples) throw Error('Replay results unavailable.');
  const startOffset=starts.P0;
  const kitchenTotals = calcGroupTotals(afterReplay.cluster, 'kitchen');
  const p0Kitchen = (getGroup(afterReplay.cluster, 'kitchen').offsets || []).find((o) => o.p === 0);

  state.replayInfo = {
    startOffset,
    count: replayedCount,
    currentGroupCommit: p0Kitchen && p0Kitchen.commit >= 0 ? p0Kitchen.commit : null,
    logEnd: kitchenTotals.logEnd,
    progressText: String(replayedCount)
  };
  renderTelemetryBar();

  if (replayedCount > 0) {
    state.highlightSingleConsumer = true;
    const animItems = replaySamples.slice(0, 4);
    const fetched=new Set();
    for(const item of animItems){
      const leader=leaderFor(afterReplay,item.p);
      if(!fetched.has(item.p)){
        await animateTokenAlongPath(`path-fetch-c-b${leader}`,`P${item.p} @${item.offset}`,{variant:'amber',duration:720,holdMs:120});
        fetched.add(item.p);
      }
      item.id=item.value.split(' ')[1];
      state.consumerPill={text:`P${item.p} @${item.offset}`, style:'style-synced'};
      state.highlightBrokers.set(leader, 'green');
      renderDiagram();
      renderTelemetryBar();

      await animateTokenAlongPath(`path-b${leader}-c`, `#${item.id} @${item.offset}`, {
        variant: 'green',
        duration: 740,
        holdMs: 120
      });
    }
  }

  if (state.animEpoch !== epoch) return;
  state.completed.add(7);
  state.consumerPill={text:`Replayed ${replayedCount}`,style:'style-synced'};
  setExplainCard(
    7,
    {
      badge: { text: 'LIVE KAFKA', cls: 'live' },
      title: 'Log Replay Complete',
      body: 'Reads leave records available until retention removes them. The animation samples the replay without changing group offsets.',
      label: 'Observed',
      value: `${replayedCount} Replayed · P0 @${startOffset}`,
      tone: 'ok'
    },
    [
      { k: 'P0 Start', v: `@${startOffset}` },
      { k: 'Replayed Count', v: String(replayedCount) },
      { k: 'Group Commit (P0)', v: p0Kitchen && p0Kitchen.commit >= 0 ? `@${p0Kitchen.commit}` : 'Uncommitted' },
      { k: 'Total Retained', v: String(replayedCount) }
    ]
  );

  setStepResult(
    7,
    'ok',
    replayedCount > 0
      ? `Replayed ${replayedCount} orders from each partition’s earliest retained offset (Producer stayed idle).`
      : 'Replay completed: 0 retained orders in cafe.orders yet. Send orders on Slide 2 first.'
  );
}

/* ==================== SLIDE 8: DELIVERY SEMANTICS ==================== */

async function runSlide8Semantics(crash) {
  const epoch = state.animEpoch;
  state.busyLabel = crash ? 'Simulating Crash…' : 'Running Normal…';
  state.semNodeIn = true;
  setExplainCard(8, {
    badge: { text: 'RUNNING', cls: 'sim' },
    title: crash ? 'Simulating Crash' : 'Normal Run',
    body: crash
      ? 'Controlled interruption and consumer restart. Kafka output and offsets are audited after retry.'
      : 'Executing all three real Kafka delivery pipelines cleanly without crashes.',
    label: 'Status',
    value: 'Auditing…',
    tone: 'warn'
  });
  setStepResult(8, 'warn', crash ? 'Running real crash semantics audit in Kafka…' : 'Running normal delivery semantics check…');
  renderUI();

  const after = await postAction({ action: crash ? 'crash' : 'normal' }, 75000);
  if (state.animEpoch !== epoch) return;

  const lanes = after.lanes || [];
  const early = lanes.find((l) => (l.mode || '').startsWith('Early'));
  const late = lanes.find((l) => (l.mode || '').startsWith('Late'));
  const tx = lanes.find((l) => (l.mode || '').startsWith('Trans'));
  if (!early || !late || !tx) throw new Error('Kafka did not return delivery semantics audit data.');

  state.semResults = { crash, early, late, tx };
  if(early.count!==(crash?0:1)||late.count!==(crash?2:1)||tx.count!==1)
    throw Error(`Unexpected audit. Early ${early.count}, late ${late.count}, transaction ${tx.count}.`);

  // Lane 1: At-Most-Once (Input -> Card, then Output if count > 0)
  await animateTokenAlongPath('path-sem-in-early', 'Order #102', { variant: 'coral', duration: 640, holdMs: 100 });
  if (state.animEpoch !== epoch) return;
  if (early.count === 0) {
    state.semLaneState.early = 'err';
    renderDiagram();
  } else {
    state.semLaneState.early = 'ok';
    await animateTokenAlongPath('path-sem-out-early', '1 Output', { variant: 'green', duration: 680, holdMs: 100 });
  }
  if (state.animEpoch !== epoch) return;
  renderDiagram();

  // Lane 2: At-Least-Once
  await animateTokenAlongPath('path-sem-in-late', 'Order #102', { variant: 'coral', duration: 640, holdMs: 100 });
  if (state.animEpoch !== epoch) return;
  if (late.count >= 2) {
    state.semLaneState.late = 'warn';
    renderDiagram();
    await animateTokenAlongPath('path-sem-out-late', 'Attempt 1', { variant: 'amber', duration: 640, holdMs: 100 });
    if (state.animEpoch !== epoch) return;
    await animateTokenAlongPath('path-sem-out-late', 'Attempt 2 (Dup)', { variant: 'amber', duration: 640, holdMs: 100 });
  } else {
    state.semLaneState.late = 'ok';
    await animateTokenAlongPath('path-sem-out-late', '1 Output', { variant: 'green', duration: 680, holdMs: 100 });
  }
  if (state.animEpoch !== epoch) return;
  renderDiagram();

  // Lane 3: Exactly-Once (Kafka Tx)
  await animateTokenAlongPath('path-sem-in-tx', 'Order #102', { variant: 'coral', duration: 640, holdMs: 100 });
  if (state.animEpoch !== epoch) return;
  state.semLaneState.tx = tx.count === 1 ? 'ok' : 'warn';
  renderDiagram();
  await animateTokenAlongPath('path-sem-out-tx', tx.count === 1 ? '1 Committed ✓' : `${tx.count} Output`, {
    variant: 'green',
    duration: 720,
    holdMs: 120
  });
  if (state.animEpoch !== epoch) return;

  state.semNodeOut = true;
  state.completed.add(8);
  renderDiagram();

  const tries = (l) => (l.retry ? 2 : 1);
  setExplainCard(
    8,
    {
      badge: { text: 'LIVE AUDIT', cls: 'live' },
      title: crash ? 'Crash Comparison' : 'Normal Processing',
      body: crash
        ? 'Early commit skipped the output. Late commit duplicated it. One Kafka output was visible to read_committed after the transactional retry.'
        : 'Without a crash, all three Kafka pipelines committed exactly one visible output cleanly.',
      label: 'read_committed Outputs',
      value: `Early ${early.count} · Late ${late.count} · Tx ${tx.count}`,
      tone: 'ok'
    },
    [
      { k: 'At-Most-Once', v: `${early.count} out · ${tries(early)} try` },
      { k: 'At-Least-Once', v: `${late.count} out · ${tries(late)} tries` },
      { k: 'Exactly-Once (Tx)', v: `${tx.count} out · ${tries(tx)} tries` },
      { k: 'Input → Commit', v: `@${tx.input} → @${tx.commit}` }
    ]
  );

  setStepResult(
    8,
    'ok',
    crash
      ? `Controlled restart: At-Most-Once=${early.count}, At-Least-Once=${late.count} (${tries(late)} attempts), Exactly-Once=${tx.count} committed output.`
      : `Normal run audit: Early=${early.count}, Late=${late.count}, Transaction=${tx.count} committed output each.`
  );
}

/* ==================== RENDERING ==================== */

function setBadge(badgeId, textId, text, styleClass) {
  const badge = document.getElementById(badgeId);
  const textEl = document.getElementById(textId);
  if (!badge || !textEl) return;
  if (!text) {
    badge.setAttribute('opacity', '0');
    textEl.textContent = '';
    return;
  }
  badge.setAttribute('opacity', '1');
  badge.setAttribute('class', `role-badge ${styleClass}`);
  textEl.textContent = text;
}

function renderPartitionChipsForBroker(brokerId, rows, isOnline) {
  const container = document.getElementById(`b${brokerId}-parts`);
  if (!container) return;

  const shouldShow = state.showPartitionChips || state.step >= 2;
  if (!shouldShow || !rows.length) {
    container.replaceChildren();
    return;
  }

  const baseY = brokerId === 1 ? 132 : brokerId === 2 ? 266 : 400;
  const chips = [];
  for (const r of rows) {
    const isLeader = isOnline && r.leader === brokerId;
    const isReplica = (r.replicas || []).includes(brokerId);
    if (!isLeader && !isReplica) continue;
    chips.push({ p: r.p, isLeader, inIsr: (r.isr || []).includes(brokerId) });
  }

  container.replaceChildren();
  chips.forEach((chip, idx) => {
    const x = 350 + idx * 112;
    const g = document.createElementNS(SVG_NS, 'g');
    const isActive = state.activeChip && state.activeChip.brokerId === brokerId && state.activeChip.p === chip.p;
    let cls = chip.isLeader ? 'leader' : chip.inIsr && state.syncedBrokers.has(brokerId) ? 'synced' : 'follower';
    if (isActive) cls = 'active';
    g.setAttribute('class', `part-chip ${cls}`);

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('class', 'part-chip-rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(baseY));
    rect.setAttribute('width', '104');
    rect.setAttribute('height', '26');
    rect.setAttribute('rx', '13');

    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('class', 'part-chip-text');
    text.setAttribute('x', String(x + 52));
    text.setAttribute('y', String(baseY + 17.5));
    text.setAttribute('text-anchor', 'middle');
    const roleTag = !isOnline ? 'OFF' : chip.isLeader ? 'Leader' : chip.inIsr ? 'ISR' : 'Lag';
    text.textContent = `P${chip.p} · ${roleTag}`;

    g.appendChild(rect);
    g.appendChild(text);
    container.appendChild(g);
  });
}

function renderHeader() {
  const slide = SLIDES[state.step - 1];
  $('#step-badge').textContent = `${state.step} / 8`;
  $('#step-title').textContent = slide.title;

  const dotsWrap = $('#step-dots');
  if (dotsWrap.children.length !== SLIDES.length) {
    dotsWrap.innerHTML = SLIDES.map(
      (s) =>
        `<button type="button" class="step-dot" data-step="${s.id}" title="${s.id}. ${s.title}" aria-label="Slide ${s.id}: ${s.title}"></button>`
    ).join('');
  }
  Array.from(dotsWrap.children).forEach((dot, idx) => {
    const id = idx + 1;
    dot.className = `step-dot${id === state.step ? ' active' : state.completed.has(id) ? ' done' : ''}`;
  });

  const liveDot = $('#live-dot');
  const d = state.data;
  const c = (d && d.cluster) || {};
  if (!d || isStale(d)) {
    liveDot.className = 'live-dot err';
    liveDot.title = 'Connecting to Kafka cluster';
  } else if (c.ready) {
    liveDot.className = 'live-dot ok';
    liveDot.title = 'Kafka 4.3.0 healthy (3/3 brokers)';
  } else {
    liveDot.className = 'live-dot warn';
    liveDot.title = `Degraded (${(c.nodes || []).length}/3 brokers online)`;
  }

  const ws = $('#workspace');
  const toggleBtn = $('#btn-toggle-panel');
  ws.classList.toggle('panel-collapsed', state.panelCollapsed);
  toggleBtn.textContent = state.panelCollapsed ? 'Note ▸' : 'Note ▾';
  toggleBtn.setAttribute('aria-expanded', String(!state.panelCollapsed));
}

function renderSemanticsScene() {
  $('#sem-node-in').setAttribute('class', `actor-node${state.semNodeIn ? ' highlight-coral' : ''}`);
  $('#sem-node-out').setAttribute('class', `actor-node${state.semNodeOut ? ' highlight-green' : ''}`);

  const res = state.semResults;
  const items = [
    { key: 'early', lane: res && res.early, defNote: 'Commits offset before writing output', crashText: '2. Crash ✕', okText: '2. Process' },
    { key: 'late', lane: res && res.late, defNote: 'Writes output before committing offset', crashText: '2. Crash ✕', okText: '2. Commit' },
    { key: 'tx', lane: res && res.tx, defNote: 'Kafka-to-Kafka transactional scope (not external DBs)', crashText: '2. Abort ↺', okText: '2. Output + Off' }
  ];

  for (const item of items) {
    const st = state.semLaneState[item.key];
    const laneEl = document.getElementById(`sem-lane-${item.key}`);
    const noteEl = document.getElementById(`sem-note-${item.key}`);
    const crashChip = document.getElementById(`sem-crash-${item.key}`);
    const crashTxt = document.getElementById(`sem-crash-${item.key}-text`);
    laneEl.setAttribute('class', `sem-lane${st ? ` state-${st}` : ''}`);

    const inPid = `path-sem-in-${item.key}`;
    const outPid = `path-sem-out-${item.key}`;
    const inCol = state.activePaths.get(inPid);
    const outCol = state.activePaths.get(outPid);
    const inEl = document.getElementById(inPid);
    const outEl = document.getElementById(outPid);

    inEl.setAttribute('class', `flow-path sem-path${inCol ? ` active-${inCol}` : ''}`);
    inEl.setAttribute('marker-end', `url(#arrow-${inCol || 'idle'})`);
    outEl.setAttribute('class', `flow-path sem-path${outCol ? ` active-${outCol}` : ''}`);
    outEl.setAttribute('marker-end', `url(#arrow-${outCol || 'idle'})`);

    const steps=laneEl.querySelectorAll('.step-chip-text');
    const interrupted=res?.crash && st;
    steps[2].textContent=interrupted
      ? {early:'3. No output',late:'3. Retry + save',tx:'3. Retry + save'}[item.key]
      : {early:'3. Write Output',late:'3. Done',tx:'3. Commit Tx'}[item.key];
    if(item.key==='tx') steps[0].textContent=interrupted?'1. Stage both':'1. Begin Tx';
    if(item.key==='early') outEl.classList.toggle('hidden-path',!!interrupted);
    if (!res || !st || !item.lane) {
      setBadge(`sem-badge-${item.key}`, `sem-badge-${item.key}-text`, 'Ready', 'style-follower');
      noteEl.textContent = item.defNote;
      crashTxt.textContent = item.okText;
      crashChip.setAttribute('class', 'step-chip crash-chip');
    } else {
      const cnt = item.lane.count;
      const tries = item.lane.retry ? 2 : 1;
      crashTxt.textContent = res.crash ? item.crashText : item.okText;
      crashChip.setAttribute('class', `step-chip crash-chip${res.crash ? ' hit' : ''}`);
      if (cnt === 0) {
        setBadge(`sem-badge-${item.key}`, `sem-badge-${item.key}-text`, '0 Output · Lost', 'style-offline');
        noteEl.textContent = `Skipped input @${item.lane.input} · resumed @${item.lane.resume}`;
      } else if (cnt >= 2) {
        setBadge(`sem-badge-${item.key}`, `sem-badge-${item.key}-text`, `${cnt} Outputs · Dup`, 'style-warn');
        noteEl.textContent = `${tries} attempts · retried @${item.lane.resume} before offset commit`;
      } else {
        setBadge(`sem-badge-${item.key}`, `sem-badge-${item.key}-text`, res.crash && item.key === 'tx' ? '1 Output · Exact' : '1 Output ✓', 'style-synced');
        noteEl.textContent =
          res.crash && item.lane.retry
            ? `${tries} attempts · read_committed hides aborted output`
            : `Confirmed: ${tries} attempt · committed cleanly at @${item.lane.commit}`;
      }
    }
  }
}

function renderDiagram() {
  const step = state.step;
  const isSemantics = step === 8;

  $('#scene-cluster').setAttribute('class', isSemantics ? 'hidden-svg' : '');
  $('#scene-semantics').setAttribute('class', isSemantics ? '' : 'hidden-svg');

  if (isSemantics) {
    renderSemanticsScene();
    return;
  }

  const d = state.data;
  const c = (d && d.cluster) || {};
  const stale = isStale(d);
  const onlineNodes = stale ? [] : c.nodes || [];
  const rows = getRows(c);
  const focus=([3,5].includes(step)?state.focusPartition:null)??0;
  const p0 = getRow(c,focus);

  // Slide 1 Peer Cluster Mesh (no misleading controller-to-partition arrows)
  for (const mid of ['path-mesh-1-2', 'path-mesh-2-3', 'path-mesh-1-3']) {
    const el = document.getElementById(mid);
    if (!el) continue;
    el.style.display=mid.split('-').slice(-2).every(n=>onlineNodes.includes(+n))?'':'none';
    el.setAttribute('class', `mesh-path${step === 1 ? ' visible' : ''}${step === 1 && state.meshHighlight ? ' active-green' : ''}`);
  }

  // Slide 6 Conceptual Isolation Banner & Barrier (positioned strictly in the 22px gap between cards!)
  const simOn = step === 6 && state.isolationSimActive && state.isolatedBroker;
  $('#sim-banner').setAttribute('class', simOn ? '' : 'hidden-svg');
  $('#cluster-box-title').setAttribute('y',simOn?'48':'40');
  $('#cluster-box-title').textContent = simOn
    ? 'P0 · LEADER EPOCH FENCING'
    : 'KAFKA CLUSTER · TOPIC: cafe.orders';

  const wall = $('#isolation-wall');
  if (simOn) {
    wall.setAttribute('class', '');
    // Gap between B1 & B2 is y=181; gap between B2 & B3 is y=315
    const wallY = state.isolatedBroker===1 || (state.isolatedBroker===2 && state.simLeader===1) ? 181 : 315;
    $('#iso-line').setAttribute('y1', String(wallY));
    $('#iso-line').setAttribute('y2', String(wallY));
    $('#iso-pill-bg').setAttribute('y', String(wallY - 10));
    $('#iso-pill-text').setAttribute('y', String(wallY + 4));
  } else {
    wall.setAttribute('class', 'hidden-svg');
  }

  const producerNode = $('#node-producer');
  const consumerSingle = $('#node-consumer-single');
  const consumerGroup = $('#node-consumer-group');
  const cgBg = $('#node-cg-bg');

  const producerDimmed = step === 1 || step === 7;
  producerNode.setAttribute(
    'class',
    `actor-node${producerDimmed ? ' dimmed' : ''}${state.highlightProducer ? ` highlight-${state.highlightProducer}` : ''}`
  );

  if (state.producerPill && step === 5) {
    setBadge('producer-pill', 'producer-pill-text', state.producerPill.text, state.producerPill.style);
  } else {
    setBadge('producer-pill', 'producer-pill-text', '', '');
  }

  if (state.consumerPill && step === 7) {
    setBadge('consumer-pill', 'consumer-pill-text', state.consumerPill.text, state.consumerPill.style);
  } else {
    setBadge('consumer-pill', 'consumer-pill-text', '', '');
  }

  const showGroup = step === 4;
  const consumerDimmed = step <= 3 || step === 5 || step === 6;
  consumerSingle.setAttribute(
    'class',
    `actor-node${showGroup ? ' hidden-svg' : ''}${consumerDimmed ? ' dimmed' : ''}${state.highlightSingleConsumer ? ' highlight-green' : ''}`
  );
  consumerGroup.setAttribute('class', `cg-panel${showGroup ? '' : ' hidden-svg'}`);
  cgBg.setAttribute('class', showGroup ? '' : 'hidden-svg');
  $('#consumer-single-sub').textContent = step === 7 ? 'Replay Pull' : 'Pull / Fetch';

  // Brokers 1–3
  for (const id of [1, 2, 3]) {
    const node = document.getElementById(`broker-${id}`);
    const statusEl = document.getElementById(`b${id}-status`);
    const isOnline = simOn ? id!==state.isolatedBroker : onlineNodes.includes(id);
    const isSyncing = state.syncingBrokers.has(id) && isOnline && rows.some(r=>!r.isr.includes(id));
    const isIsolated = simOn && state.isolatedBroker === id;
    const hl = isOnline ? state.highlightBrokers.get(id) : null;

    let statusClass = 'offline';
    let statusText = stale ? 'Connecting…' : 'Offline';
    if (isIsolated) {
      statusClass = 'isolated';
      statusText = 'Isolated (Sim)';
    } else if (isSyncing) {
      statusClass = 'syncing';
      statusText = 'Syncing…';
    } else if (isOnline) {
      statusClass = 'online';
      statusText = simOn ? 'Online (Sim)' : state.syncedBrokers.has(id) && rows.every(r=>r.isr.includes(id)) ? 'Online · In Sync' : 'Online';
    } else if (stale) {
      statusClass = 'syncing';
    }

    node.setAttribute('class', `broker-node ${statusClass}${hl ? ` highlight-${hl}` : ''}`);
    statusEl.textContent = statusText;

    // Role Badge (never imply two simultaneous leaders for the same partition)
    if (stale) {
      setBadge(`b${id}-badge`, `b${id}-badge-text`, '', '');
    } else if (isIsolated) {
      setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Fenced (Sim)', 'style-warn');
    } else if (step === 1) {
      if (c.controller === id && isOnline) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'KRaft Controller', 'style-controller');
      else setBadge(`b${id}-badge`, `b${id}-badge-text`, '', '');
    } else if (step === 3 || step === 5) {
      if (!isOnline) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Offline', 'style-offline');
      else if (p0 && p0.leader === id) setBadge(`b${id}-badge`, `b${id}-badge-text`, `P${focus} Leader`, 'style-leader');
      else if (state.syncedBrokers.has(id)) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'In Sync ✓', 'style-synced');
      else if (p0 && (p0.isr || []).includes(id)) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'ISR Follower', 'style-follower');
      else setBadge(`b${id}-badge`, `b${id}-badge-text`, '', '');
    } else if (step === 6) {
      if (!isOnline) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Offline ✕', 'style-offline');
      else if (simOn) {
        if (id === state.simLeader) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'P0 Leader (Sim)', 'style-new-leader');
        else setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Follower (Sim)', 'style-follower');
      } else if (state.newLeaderBroker === id && p0?.leader===id) {
        setBadge(`b${id}-badge`, `b${id}-badge-text`, 'New Leader', 'style-new-leader');
      } else if (p0 && p0.leader === id) {
        setBadge(`b${id}-badge`, `b${id}-badge-text`, `P${focus} Leader`, 'style-leader');
      } else {
        setBadge(`b${id}-badge`, `b${id}-badge-text`, p0?.isr.includes(id)?'ISR Follower':'Follower', 'style-follower');
      }
    } else if (step === 7) {
      if (isSyncing) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Syncing…', 'style-warn');
      else if (!isOnline) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Offline', 'style-offline');
      else if (p0 && p0.leader === id) setBadge(`b${id}-badge`, `b${id}-badge-text`, `P${focus} Leader`, 'style-leader');
      else if (state.syncedBrokers.has(id)) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'In Sync ✓', 'style-synced');
      else setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Follower', 'style-follower');
    } else {
      if (!isOnline) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Offline', 'style-offline');
      else if (c.controller === id) setBadge(`b${id}-badge`, `b${id}-badge-text`, 'Controller', 'style-controller');
      else setBadge(`b${id}-badge`, `b${id}-badge-text`, '', '');
    }

    renderPartitionChipsForBroker(id, stale ? [] : simOn ? [{...p0,leader:state.simLeader,isr:p0.replicas.filter(n=>n!==state.isolatedBroker)}] : rows, isOnline);
  }

  // Consumer Group Cards (Slide 4)
  if (showGroup) {
    const kWorkers = sortedWorkers(c, 'kitchen');
    for (const slot of [1, 2, 3, 4]) {
      const card = document.getElementById(`cg-${slot}`);
      const pillText = document.getElementById(`cg${slot}-pill-text`);
      const w = stale?null:workerAt(kWorkers,slot);
      const hasParts = workerHasPartitions(w);
      const isIdle = w?.assignment==='Idle';
      const hl = hasParts && state.highlightConsumers.has(slot);
      const cls = !w ? 'standby' : isIdle ? 'idle' : 'active';
      card.setAttribute('class', `cg-card ${cls}${hl ? ' highlight-green' : ''}`);
      pillText.textContent = stale?'Unknown':!w?'Standby':isIdle?'Idle':w.assignment;
    }

    const aWorkers = sortedWorkers(c, 'analytics');
    const g2Card = $('#cg-group2');
    const g2Text = $('#g2-pill-text');
    const g2Active = !stale && aWorkers.length > 0;
    g2Card.setAttribute('class', `cg-card ${g2Active ? 'active' : 'standby'}${state.highlightGroup2 ? ' highlight-green' : ''}`);
    g2Text.textContent = g2Active
      ? aWorkers.length===1 ? `1 consumer · ${aWorkers[0].assignment}` : `${aWorkers.length} workers · ${aWorkers.flatMap(w=>w.assignment.split(' ')).filter(p=>/^P/.test(p)).join(' ')}`
      : stale?'Unknown':'Not Started';
  }

  // Producer -> Broker, Broker -> Producer ACK, Single Consumer Fetch & Response Paths
  const hideProducerPaths = step === 1 || step === 7;
  const hideSingleConsumerPaths = showGroup || step === 1 || step === 2 || step === 3 || step === 5 || step === 6;

  for (const id of [1, 2, 3]) {
    const leads = onlineNodes.includes(id) && rows.some(r=>r.leader===id);
    const pPath = document.getElementById(`path-p-b${id}`);
    const pActive = state.activePaths.get(`path-p-b${id}`);
    pPath.setAttribute(
      'class',
      `flow-path${(hideProducerPaths || !leads || simOn || state.activePaths.size) && !pActive ? ' hidden-path' : ''}${pActive ? ` active-${pActive}` : ''}`
    );
    pPath.setAttribute('marker-end', `url(#arrow-${pActive || 'idle'})`);

    const ackPath = document.getElementById(`path-ack-b${id}-p`);
    const ackActive = state.activePaths.get(`path-ack-b${id}-p`);
    ackPath.setAttribute('class', `ack-path${ackActive ? ` active-${ackActive}` : ''}`);
    ackPath.setAttribute('marker-end', `url(#arrow-${ackActive || 'amber'})`);

    const cPath = document.getElementById(`path-b${id}-c`);
    const cActive = state.activePaths.get(`path-b${id}-c`);
    cPath.setAttribute(
      'class',
      `flow-path consumer-single-path${(hideSingleConsumerPaths || !leads || !state.activePaths.has(`path-fetch-c-b${id}`)) && !cActive ? ' hidden-path' : ''}${cActive ? ` active-${cActive}` : ''}`
    );
    cPath.setAttribute('marker-end', `url(#arrow-${cActive || 'idle'})`);

    const fPath = document.getElementById(`path-fetch-c-b${id}`);
    const fActive = state.activePaths.get(`path-fetch-c-b${id}`);
    const showFetchHint = step === 7 && leads;
    fPath.setAttribute(
      'class',
      `fetch-path${showFetchHint ? ' visible' : ''}${fActive ? ` active-${fActive}` : ''}`
    );
    fPath.setAttribute('marker-end', `url(#arrow-${fActive || 'idle'})`);
  }

  // Slide 4 Consumer Group Paths (Idle consumers stay strictly disconnected!)
  const kWorkers = showGroup ? sortedWorkers(c, 'kitchen') : [];
  const aWorkers = showGroup ? sortedWorkers(c, 'analytics') : [];
  for (const bId of [1, 2, 3]) {
    const ledParts = rows.filter((r) => onlineNodes.includes(bId) && r.leader === bId).map((r) => `P${r.p}`);
    for (const slot of [1, 2, 3, 4]) {
      const w = stale?null:workerAt(kWorkers,slot);
      const assigned = w && workerHasPartitions(w) ? (w.assignment || '').split(/\s+/) : [];
      const connected = showGroup && ledParts.some((lp) => assigned.includes(lp));

      const respId = `path-b${bId}-cg${slot}`;
      const respEl = document.getElementById(respId);
      const respCol = state.activePaths.get(respId);
      respEl.setAttribute('class', `flow-path cg-path${connected ? ' visible' : ''}${respCol ? ` active-${respCol}` : ''}`);
      respEl.setAttribute('marker-end', `url(#arrow-${respCol || 'idle'})`);

      const fetchId = `path-fetch-cg${slot}-b${bId}`;
      const fetchEl = document.getElementById(fetchId);
      const fetchCol = state.activePaths.get(fetchId);
      fetchEl.setAttribute('class', `fetch-path cg-path${connected ? ' visible' : ''}${fetchCol ? ` active-${fetchCol}` : ''}`);
      fetchEl.setAttribute('marker-end', `url(#arrow-${fetchCol || 'idle'})`);
    }

    const g2Connected = showGroup && !stale && aWorkers.some(w=>ledParts.some(p=>w.assignment.split(' ').includes(p)));
    const g2RespId = `path-b${bId}-g2`;
    const g2RespEl = document.getElementById(g2RespId);
    const g2RespCol = state.activePaths.get(g2RespId);
    g2RespEl.setAttribute('class', `flow-path cg-path${g2Connected ? ' visible' : ''}${g2RespCol ? ` active-${g2RespCol}` : ''}`);
    g2RespEl.setAttribute('marker-end', `url(#arrow-${g2RespCol || 'idle'})`);

    const g2FetchId = `path-fetch-g2-b${bId}`;
    const g2FetchEl = document.getElementById(g2FetchId);
    const g2FetchCol = state.activePaths.get(g2FetchId);
    g2FetchEl.setAttribute('class', `fetch-path cg-path${g2Connected ? ' visible' : ''}${g2FetchCol ? ` active-${g2FetchCol}` : ''}`);
    g2FetchEl.setAttribute('marker-end', `url(#arrow-${g2FetchCol || 'idle'})`);
  }

  // Internal Replication / Sync / Election Gutter Arcs
  for (const a of [1, 2, 3]) {
    for (const b of [1, 2, 3]) {
      if (a === b) continue;
      const pid = `path-rep-${a}-${b}`;
      const el = document.getElementById(pid);
      const col = state.activePaths.get(pid);
      el.setAttribute('class', `rep-path${col ? ` active-${col}` : ''}`);
      el.setAttribute('marker-end', `url(#arrow-${col || 'amber'})`);
    }
  }
}

function renderTelemetryBar() {
  const step = state.step;
  const c = (state.data && state.data.cluster) || {};
  const nodes = c.nodes || [];
  const p0 = getRow(c, 0);
  const el = $('#telemetry-metrics');
  let chips = [];

  if (step === 1) {
    chips = [
      { text: `Brokers: ${nodes.length}/3`, tone: nodes.length === 3 ? 'ok' : 'warn' },
      { text: `Controller: B${c.controller ?? '—'}`, tone: '' },
      { text: `min.insync.replicas: ${c.min ?? '—'}`, tone: '' }
    ];
  } else if (step === 2) {
    chips = state.lastMetricsBySlide[2] || [
      { text: 'Topic: cafe.orders (3 partitions)', tone: '' },
      { text: `P0→B${p0?.leader ?? '—'}`, tone: '' }
    ];
  } else if (step === 3) {
    chips = state.lastMetricsBySlide[3] || [
      { text: `P0 Leader: B${p0?.leader ?? '—'}`, tone: '' },
      { text: `ISR: ${(p0?.isr || []).length}/3`, tone: (p0?.isr || []).length === 3 ? 'ok' : 'warn' },
      { text: `RF: ${(p0?.replicas || []).length || 3}`, tone: '' }
    ];
  } else if (step === 4) {
    const kTot = calcGroupTotals(c, 'kitchen');
    const aTot = calcGroupTotals(c, 'analytics');
    const aActive = sortedWorkers(c, 'analytics').length > 0;
    chips = [
      { text: `Log End: ${kTot.logEnd}`, tone: '' },
      { text: `kitchen Commit: ${kTot.anyCommitted ? kTot.committed : '—'}`, tone: '' },
      { text: `kitchen Lag: ${kTot.lag}`, tone: kTot.lag === 0 ? 'ok' : 'warn' }
    ];
    if (aActive) chips.push({ text: `analytics Lag: ${aTot.lag}`, tone: aTot.lag === 0 ? 'ok' : 'warn' });
  } else if (step === 5) {
    chips = state.lastMetricsBySlide[5] || [
      { text: `P0 Leader: B${p0?.leader ?? '—'}`, tone: '' },
      { text: `Live ISR: [${(p0?.isr || []).join(',')}]`, tone: (p0?.isr || []).length === 3 ? 'ok' : 'warn' },
      { text: `min.insync.replicas: ${c.min ?? '—'}`, tone: '' }
    ];
  } else if (step === 6) {
    chips = state.lastMetricsBySlide[6] || [
      { text: `P0 Leader: B${p0?.leader ?? '—'}`, tone: '' },
      { text: `ISR: ${(p0?.isr || []).length}/3`, tone: (p0?.isr || []).length === 3 ? 'ok' : 'warn' },
      { text: `min.insync.replicas: ${c.min ?? '—'}`, tone: '' }
    ];
  } else if (step === 7) {
    const kTot = calcGroupTotals(c, 'kitchen');
    const p0K = (getGroup(c, 'kitchen').offsets || []).find((o) => o.p === 0);
    const curOff = p0K && p0K.commit >= 0 ? `@${p0K.commit}` : 'Uncommitted';
    const replayStart = state.replayInfo ? `@${state.replayInfo.startOffset}` : 'earliest';
    chips = [
      { text: `Group Offset (P0): ${curOff}`, tone: '' },
      { text: `P0 Start: ${replayStart}`, tone: 'coral' },
      { text: state.replayInfo ? `Replayed: ${state.replayInfo.progressText}` : `Offset span: ${retainedSpan(c)}`, tone: 'ok' }
    ];
  } else if (step === 8) {
    if (state.semResults) {
      const { early, late, tx } = state.semResults;
      chips = [
        { text: `Early: ${early.count} out`, tone: early.count === 0 ? 'err' : 'ok' },
        { text: `Late: ${late.count} out`, tone: late.count > 1 ? 'warn' : 'ok' },
        { text: `Tx: ${tx.count} out`, tone: tx.count === 1 ? 'ok' : 'warn' },
        { text: `Input @${tx.input}`, tone: '' }
      ];
    } else {
      chips = [
        { text: 'Topics: cafe.input → cafe.tickets', tone: '' },
        { text: 'Audit Isolation: read_committed', tone: '' }
      ];
    }
  }

  if(step===6 && state.isolationSimActive) chips=[{text:`Conceptual P0 leader: B${state.simLeader}`,tone:'warn'},{text:'Real network unchanged',tone:''}];
  if(isStale(state.data))chips=[{text:'Waiting for current metadata…',tone:'warn'}];
  el.innerHTML = chips
    .map((ch) => `<span class="metric-chip${ch.tone ? ` ${ch.tone}` : ''}">${ch.text}</span>`)
    .join('');
}

function renderExplainCard() {
  const step = state.step;
  const slide = SLIDES[step - 1];
  const d = state.data;
  const c = (d && d.cluster) || {};
  const p0 = getRow(c, 0);

  let card = state.cardBySlide[step];
  if (!card) {
    // Populate live default observed value from actual backend state
    card = { ...slide.defaultCard };
    if (d && !isStale(d)) {
      if (step === 1) card.value = `${(c.nodes || []).length}/3 Online · Ctrl B${c.controller ?? '—'}`;
      else if (step === 3 && p0) card.value = `${(p0.isr || []).length}/${(p0.replicas || []).length} · Leader B${p0.leader}`;
      else if (step === 4) card.value = `Lag: ${calcGroupTotals(c, 'kitchen').lag}`;
      else if (step === 5) card.value = `min.insync.replicas = ${c.min ?? '—'}`;
      else if (step === 6 && p0) card.value = `Broker ${p0.leader} · ISR ${(p0.isr || []).length}/3`;
      else if (step === 7) card.value = `${retainedSpan(c)} offset span`;
    }
  }

  if(isStale(d)&&!state.running&&card.tone!=='err')
    card={...card,badge:{text:'WAITING',cls:'sim'},value:'Metadata unavailable',tone:'warn',body:'Waiting for Kafka. Use Recover Broker on slide 7 if a node is down.'};
  const cardEl = $('#explain-card');
  cardEl.className = `explain-card${card.tone ? ` tone-${card.tone}` : ''}`;

  const badge = $('#evidence-badge');
  badge.textContent = card.badge.text;
  badge.className = `evidence-badge ${card.badge.cls}`;

  $('#explain-title').textContent = card.title;
  $('#explain-body').textContent = card.body;
  $('#result-label').textContent = card.label || 'Observed';

  const valEl = $('#result-value');
  valEl.textContent = card.value;
  valEl.className = `result-value${card.tone ? ` ${card.tone}` : ''}`;

  // Optional collapsed secondary details
  const detBtn = $('#btn-details');
  const detBox = $('#explain-details');
  detBtn.textContent = state.detailsOpen ? 'Details ▾' : 'Details ▸';
  detBtn.setAttribute('aria-expanded', String(state.detailsOpen));
  detBox.classList.toggle('hidden-el', !state.detailsOpen);

  const items = isStale(d)?[]:state.kvBySlide[step] || [
    { k: 'Brokers', v: d ? `${(c.nodes || []).length} / 3` : '—' },
    { k: 'Controller', v: c.controller ? `Broker ${c.controller}` : '—' },
    { k: 'P0 Leader / ISR', v: p0 ? `B${p0.leader} · [${(p0.isr || []).join(',')}]` : '—' },
    { k: 'min.insync.replicas', v: c.min !== undefined ? String(c.min) : '—' }
  ];
  $('#panel-kv').innerHTML = items
    .map((it) => `<div class="kv-row"><span class="kv-k">${it.k}</span><span class="kv-v">${it.v}</span></div>`)
    .join('');
}

function getButtonsForSlide() {
  const step = state.step;
  const c = (state.data && state.data.cluster) || {};
  const p0 = getRow(c, 0);

  if (step === 1) return { a: (c.ready && !isStale(state.data)) || !state.data ? 'Verify Cluster' : 'Recover Cluster', b: 'Explore Partitions', c: null };
  if (step === 2) return { a: 'Send With Key', b: 'Send Without Key', c: null };
  if (step === 3) return { a: 'Replicate Message', b: null, c: null };
  if (step === 4) {
    const count = sortedWorkers(c, 'kitchen').length;
    const labelA = count === 0 ? 'Demonstrate Group Assignment' : count < 4 ? 'Scale to 4 (Show Idle)' : 'Send & Consume Order';
    return { a: labelA, b: 'Add Second Consumer Group', c: null };
  }
  if (step === 5) return { a: 'acks=all', b: 'acks=1', c: 'acks=0' };
  if (step === 6) return { a: c.ready && p0 && p0.leader > 0 ? `Fail Leader (B${p0.leader})` : 'Test Surviving Leader', b: 'Simulate Network Isolation', c: null };
  if (step === 7) return { a: 'Recover Broker', b: 'Replay Orders', c: null };
  if (step === 8) return { a: 'Simulate Crash', b: 'Normal Run', c: null };
  return { a: 'Run', b: null, c: null };
}

function renderDock() {
  const step = state.step;
  const slide = SLIDES[step - 1];
  const d = state.data;
  const stale = isStale(d);
  const busy = state.running || Boolean(d && d.busy);

  const btnA = $('#btn-a');
  const btnB = $('#btn-b');
  const btnC = $('#btn-c');
  const btnBack = $('#btn-back');
  const btnNext = $('#btn-next');
  const btnReset = $('#btn-open-reset');

  const cfg = getButtonsForSlide();
  btnA.textContent = state.running && state.busyLabel ? state.busyLabel : cfg.a;
  btnB.classList.toggle('hidden-el', !cfg.b);
  if (cfg.b) btnB.textContent = cfg.b;
  btnC.classList.toggle('hidden-el', !cfg.c);
  if (cfg.c) btnC.textContent = cfg.c;

  const allowAWhenStale = !!d && (step===7 || step===1);
  const allowBWhenStale = false;
  btnA.disabled = busy || (!allowAWhenStale && stale);
  btnB.disabled = busy || (!allowBWhenStale && stale);
  btnC.disabled = busy || stale;

  btnBack.disabled = busy || step === 1;
  btnNext.disabled = busy;
  btnNext.textContent = step < SLIDES.length ? 'Next →' : 'Start Over';
  btnReset.disabled=busy||!d;
  btnReset.classList.toggle('hidden-el', step !== SLIDES.length);

  const text =
    state.resultText[step] ||
    (stale && !d ? 'Connecting to the Apache Kafka 4.3.0 cluster…' : slide.defaultPrompt);
  const tone = state.resultTone[step] || '';
  const resultLine = $('#result-line');
  resultLine.textContent = text;
  resultLine.className = `result-line${tone ? ` ${tone}` : ''}`;
}

function renderUI() {
  renderHeader();
  renderDiagram();
  renderTelemetryBar();
  renderExplainCard();
  renderDock();
}

function renderOffline() {
  $('#live-dot').className = 'live-dot err';
  const resultLine = $('#result-line');
  resultLine.textContent = 'Waiting for local Kafka dashboard (published port). Start kafka-demo in Docker Desktop.';
  resultLine.className = 'result-line err';
  $('#btn-a').disabled = true;
  $('#btn-b').disabled = true;
  $('#btn-c').disabled = true;
}

function goToStep(nextStep) {
  if (state.running || state.data?.busy || !$('#reset-modal').classList.contains('hidden-el')) return;
  const target = nextStep > SLIDES.length ? 1 : Math.max(1, nextStep);
  clearTransientVisuals();
  if(target===8) state.semResults=null;
  if(target===7) state.replayInfo=null;
  for(const cache of [state.lastMetricsBySlide,state.kvBySlide,state.cardBySlide,state.resultText,state.resultTone])delete cache[target];
  state.detailsOpen=false;
  state.step = target;
  renderUI();
  requestAnimationFrame(computeAllPaths);
}

/* ==================== SAFE DEMO RESET HANDLERS ==================== */

function openResetModal() {
  $('#reset-confirm-input').value = '';
  $('#btn-reset-data').disabled = true;
  $('#reset-modal').classList.remove('hidden-el');
}

function closeResetModal() {
  $('#reset-modal').classList.add('hidden-el');
}

function resetVisualsOnly() {
  clearTransientVisuals();
  state.completed.clear();
  state.resultText = {};
  state.resultTone = {};
  state.cardBySlide = {};
  state.kvBySlide = {};
  state.lastMetricsBySlide = {};
  state.replayInfo = null;
  state.recoverySec = null;
  state.semResults = null;
  state.showPartitionChips = false;
  state.step = 1;
  closeResetModal();
  renderUI();
  requestAnimationFrame(computeAllPaths);
  setStepResult(1, 'ok', 'Presentation visuals reset. Persistent Kafka topics and records were preserved.');
}

async function resetKafkaDataConfirmed() {
  if ($('#reset-confirm-input').value.trim() !== 'RESET') return;
  closeResetModal();
  state.running = true;
  state.busyLabel = 'Resetting Kafka Data…';
  setStepResult(state.step, 'warn', 'Erasing demo Kafka data directories and restarting all 3 brokers…');
  renderDock();
  try {
    const boot=state.data?.operation?.boot;
    const response=await fetch('/action', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'X-Cafe': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset', confirm: 'reset' })
    });
    if(!response.ok)throw Error(await response.text());
    await waitFor(s=>s.operation?.boot!==boot && !isStale(s) && s.cluster?.ready && !s.busy,150000,1000);
    resetVisualsOnly();
    setStepResult(1, 'ok', 'Kafka demo data erased and all 3 brokers restarted cleanly.');
  } catch (err) {
    setStepResult(state.step, 'err', err.message || 'Cluster restart in progress. Wait a few seconds and refresh.');
  } finally {
    state.running = false;
    state.busyLabel = '';
    await pollOnce();
  }
}

/* ==================== EVENT LISTENERS & RESIZE OBSERVER ==================== */

$('#btn-a').addEventListener('click', () => runExperiment('a'));
$('#btn-b').addEventListener('click', () => runExperiment('b'));
$('#btn-c').addEventListener('click', () => runExperiment('c'));
$('#btn-back').addEventListener('click', () => goToStep(state.step - 1));
$('#btn-next').addEventListener('click', () => goToStep(state.step + 1));

$('#btn-toggle-panel').addEventListener('click', () => {
  state.panelCollapsed = !state.panelCollapsed;
  renderHeader();
  requestAnimationFrame(computeAllPaths);
});

$('#btn-details').addEventListener('click', () => {
  state.detailsOpen = !state.detailsOpen;
  renderExplainCard();
});

$('#btn-open-reset').addEventListener('click', openResetModal);
$('#btn-close-reset').addEventListener('click', closeResetModal);
$('#btn-reset-visuals').addEventListener('click', resetVisualsOnly);
$('#btn-reset-data').addEventListener('click', resetKafkaDataConfirmed);
$('#reset-confirm-input').addEventListener('input', (e) => {
  $('#btn-reset-data').disabled = e.target.value.trim() !== 'RESET';
});
$('#reset-modal').addEventListener('click', (e) => {
  if (e.target === $('#reset-modal')) closeResetModal();
});

document.addEventListener('click', (e) => {
  const dot = e.target.closest('.step-dot');
  if (dot && dot.dataset.step) goToStep(Number(dot.dataset.step));
});

document.addEventListener('keydown', (e) => {
  if (!$('#reset-modal').classList.contains('hidden-el')) {
    if (e.key === 'Escape') closeResetModal();
    return;
  }
  if (state.running) return;
  if (e.key === 'ArrowRight') goToStep(state.step < SLIDES.length ? state.step + 1 : 1);
  else if (e.key === 'ArrowLeft' && state.step > 1) goToStep(state.step - 1);
});

window.addEventListener('resize', () => requestAnimationFrame(computeAllPaths));
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(() => requestAnimationFrame(computeAllPaths));
  const wrap = $('#diagram-wrap');
  if (wrap) ro.observe(wrap);
}

/* ==================== BOOT ==================== */

renderUI();
computeAllPaths();
(async function pollLoop() {
  await pollOnce();
  setTimeout(pollLoop, 900);
})();
