(function () {
  window.KafkaDeck = window.KafkaDeck || {};
  let activeCleanups = [];

  function registerCleanup(fn) {
    activeCleanups.push(fn);
  }

  function clearSimulations() {
    activeCleanups.forEach(fn => {
      try { fn(); } catch (_) {}
    });
    activeCleanups = [];
  }

  // Global speed multiplier helper (0.25x = extra slow, 0.5x = slow-mo, 1x = clear presentation pace, 1.5x = brisk)
  function getSpeed() {
    const s = Number(window.KafkaDeck && window.KafkaDeck.animSpeed);
    return (s && s > 0) ? s : 1;
  }

  function scaledMs(ms) {
    return Math.max(40, Math.round(ms / getSpeed()));
  }

  // Tracked timer helper — automatically cleared on slide switch or reset
  function schedule(fn, delayMs) {
    const id = setTimeout(fn, scaledMs(delayMs));
    registerCleanup(() => clearTimeout(id));
    return id;
  }

  // Live Theme Palette reader (adapts SVG & dynamic cards to Bright Studio, Sunny Pop, and Dark themes)
  function getThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const theme = document.documentElement.getAttribute('data-theme') || 'bright';
    const isLight = theme !== 'graphite';
    const v = (name, fallback) => (cs.getPropertyValue(name).trim() || fallback);
    const cyanRgb = v('--cyan-rgb', '2, 132, 199');
    const emeraldRgb = v('--emerald-rgb', '5, 150, 105');
    const amberRgb = v('--amber-rgb', '217, 119, 6');
    const violetRgb = v('--violet-rgb', '124, 58, 237');
    const roseRgb = v('--rose-rgb', '225, 29, 72');

    return {
      isLight,
      bgCard: v('--bg-card', '#ffffff'),
      bgCard2: v('--bg-card-2', '#eef5ff'),
      canvasBg: v('--canvas-bg', '#fafdff'),
      stripBg: v('--strip-bg', '#f0f6ff'),
      consoleBg: v('--console-bg', '#f4f8fe'),
      text: v('--text', '#0f172a'),
      textSoft: v('--text-soft', '#1e293b'),
      textMuted: v('--text-muted', '#475569'),
      border: v('--border', 'rgba(37, 99, 235, 0.16)'),
      cyan: v('--cyan', '#0284c7'),
      emerald: v('--emerald', '#059669'),
      amber: v('--amber', '#d97706'),
      violet: v('--violet', '#7c3aed'),
      rose: v('--rose', '#e11d48'),
      cyanRgb,
      emeraldRgb,
      amberRgb,
      violetRgb,
      roseRgb,
      tintCyan: (a = 0.14) => `rgba(${cyanRgb}, ${a})`,
      tintEmerald: (a = 0.14) => `rgba(${emeraldRgb}, ${a})`,
      tintAmber: (a = 0.14) => `rgba(${amberRgb}, ${a})`,
      tintViolet: (a = 0.14) => `rgba(${violetRgb}, ${a})`,
      tintRose: (a = 0.16) => `rgba(${roseRgb}, ${a})`,
      lineNeutral: (a = 0.35) =>
        isLight
          ? `rgba(15, 23, 42, ${a})`
          : `rgba(148, 163, 184, ${a})`
    };
  }

  // SVG Helpers
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    return el;
  }

  // Ensures a persistent static layer + dedicated packet layer so nodes/edges NEVER vanish mid-flight
  function ensureLayers(svg) {
    let staticLayer = svg.querySelector('.sim-static-layer');
    let packetLayer = svg.querySelector('.sim-packet-layer');
    if (!staticLayer) {
      staticLayer = svgEl('g', { class: 'sim-static-layer' });
      svg.appendChild(staticLayer);
    }
    if (!packetLayer) {
      packetLayer = svgEl('g', { class: 'sim-packet-layer' });
      svg.appendChild(packetLayer);
    }
    return { staticLayer, packetLayer };
  }

  // Smoothly animates a glowing packet (and optional protocol pill) along waypoints
  function animatePacket(svg, points, color, duration = 900, onDone = null, opts = {}) {
    if (!svg || points.length < 2) return () => {};
    const { packetLayer } = ensureLayers(svg);
    const P = getThemePalette();

    const g = svgEl('g');
    const halo = svgEl('circle', {
      r: opts.radius ? opts.radius + 5 : 11,
      fill: color,
      opacity: '0.24',
      cx: points[0][0],
      cy: points[0][1]
    });
    const dot = svgEl('circle', {
      r: opts.radius || 6,
      fill: color,
      stroke: P.canvasBg,
      'stroke-width': 1.6,
      cx: points[0][0],
      cy: points[0][1]
    });
    g.appendChild(halo);
    g.appendChild(dot);

    let badgeBg = null;
    let badgeTxt = null;
    if (opts.label) {
      const w = Math.max(38, opts.label.length * 6.4 + 12);
      badgeBg = svgEl('rect', {
        x: points[0][0] - w / 2,
        y: points[0][1] - 24,
        width: w,
        height: 15,
        rx: 5,
        fill: P.bgCard,
        stroke: color,
        'stroke-width': 1.1
      });
      badgeTxt = svgEl('text', {
        x: points[0][0],
        y: points[0][1] - 13.5,
        'text-anchor': 'middle',
        fill: P.text,
        'font-size': opts.labelFontSize || 8.5,
        'font-weight': 700,
        'font-family': 'var(--font-mono)'
      });
      badgeTxt.textContent = opts.label;
      g.appendChild(badgeBg);
      g.appendChild(badgeTxt);
    }

    packetLayer.appendChild(g);

    const segLengths = [];
    let totalLen = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const dx = points[i + 1][0] - points[i][0];
      const dy = points[i + 1][1] - points[i][1];
      const len = Math.hypot(dx, dy);
      segLengths.push(len);
      totalLen += len;
    }

    if (totalLen === 0) {
      if (g.parentNode) g.parentNode.removeChild(g);
      if (onDone) onDone();
      return () => {};
    }

    // Default duration scaled nicely for clear readability + global speed control
    const baseMs = opts.rawDuration ? duration : Math.max(680, duration * 1.45);
    const effectiveMs = scaledMs(baseMs);
    let start = performance.now();
    let pausedAt = null;
    let cancelled = false;
    registerCleanup(() => {
      cancelled = true;
      if (g.parentNode) g.parentNode.removeChild(g);
    });

    function tick(now) {
      if (cancelled || !svg.isConnected) {
        if (g.parentNode) g.parentNode.removeChild(g);
        return;
      }
      if (opts.pauseController && opts.pauseController.isPaused()) {
        if (pausedAt === null) pausedAt = now;
        requestAnimationFrame(tick);
        return;
      }
      if (pausedAt !== null) {
        start += now - pausedAt;
        pausedAt = null;
      }
      const rawT = Math.min(1, (now - start) / effectiveMs);
      // Gentle ease-in-out so packet start & arrival are easy for eyes to track
      const t = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2;
      let dist = t * totalLen;
      let seg = 0;
      while (seg < segLengths.length - 1 && dist > segLengths[seg]) {
        dist -= segLengths[seg];
        seg++;
      }
      const segT = segLengths[seg] === 0 ? 0 : dist / segLengths[seg];
      const x = points[seg][0] + (points[seg + 1][0] - points[seg][0]) * segT;
      const y = points[seg][1] + (points[seg + 1][1] - points[seg][1]) * segT;

      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
      halo.setAttribute('cx', x);
      halo.setAttribute('cy', y);

      if (badgeBg && badgeTxt) {
        const w = Number(badgeBg.getAttribute('width'));
        badgeBg.setAttribute('x', x - w / 2);
        badgeBg.setAttribute('y', y - 24);
        badgeTxt.setAttribute('x', x);
        badgeTxt.setAttribute('y', y - 13.5);
      }

      if (rawT < 1) {
        requestAnimationFrame(tick);
      } else {
        if (g.parentNode) g.parentNode.removeChild(g);
        if (onDone) onDone();
      }
    }
    requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (g.parentNode) g.parentNode.removeChild(g);
    };
  }

  function drawNode(parent, x, y, w, h, title, sub, stroke, fill = null) {
    const P = getThemePalette();
    const resolvedFill = fill || P.bgCard;
    const g = svgEl('g');
    const rect = svgEl('rect', {
      x, y, width: w, height: h, rx: 11,
      fill: resolvedFill,
      stroke,
      'stroke-width': 1.6
    });
    const t1 = svgEl('text', {
      x: x + w / 2,
      y: y + (sub ? h / 2 - 4 : h / 2 + 4),
      'text-anchor': 'middle',
      fill: P.text,
      'font-size': 11.5,
      'font-weight': 700
    });
    t1.textContent = title;
    g.appendChild(rect);
    g.appendChild(t1);

    let t2 = null;
    if (sub) {
      t2 = svgEl('text', {
        x: x + w / 2,
        y: y + h / 2 + 12,
        'text-anchor': 'middle',
        fill: P.textMuted,
        'font-size': 9.3,
        'font-family': 'var(--font-mono)'
      });
      t2.textContent = sub;
      g.appendChild(t2);
    }
    parent.appendChild(g);
    return { g, rect, titleEl: t1, subEl: t2 };
  }

  function drawLine(parent, x1, y1, x2, y2, stroke = null, dashed = false) {
    const P = getThemePalette();
    const line = svgEl('line', {
      x1, y1, x2, y2,
      stroke: stroke || P.lineNeutral(0.4),
      'stroke-width': 1.7
    });
    if (dashed) line.setAttribute('stroke-dasharray', '5 4');
    parent.appendChild(line);
    return line;
  }

  function drawLabel(parent, x, y, text, color = null, size = 9) {
    const P = getThemePalette();
    const t = svgEl('text', {
      x, y,
      'text-anchor': 'middle',
      fill: color || P.textMuted,
      'font-size': size,
      'font-weight': 600,
      'font-family': 'var(--font-mono)'
    });
    t.textContent = text;
    parent.appendChild(t);
    return t;
  }

  // Authentic Apache Kafka Utils.toPositive(Utils.murmur2(utf8Bytes))
  function simpleHash(str) {
    const bytes = new TextEncoder().encode(String(str));
    const length = bytes.length;
    const seed = 0x9747b28c;
    const m = 0x5bd1e995;
    const r = 24;

    let h = (seed ^ length) | 0;
    const length4 = Math.floor(length / 4);

    for (let i = 0; i < length4; i++) {
      const i4 = i * 4;
      let k =
        (bytes[i4] & 0xff) |
        ((bytes[i4 + 1] & 0xff) << 8) |
        ((bytes[i4 + 2] & 0xff) << 16) |
        ((bytes[i4 + 3] & 0xff) << 24);
      k = Math.imul(k, m);
      k ^= (k >>> r);
      k = Math.imul(k, m);
      h = Math.imul(h, m);
      h ^= k;
    }

    switch (length % 4) {
      case 3:
        h ^= (bytes[(length & ~3) + 2] & 0xff) << 16;
      case 2:
        h ^= (bytes[(length & ~3) + 1] & 0xff) << 8;
      case 1:
        h ^= (bytes[length & ~3] & 0xff);
        h = Math.imul(h, m);
    }

    h ^= (h >>> 13);
    h = Math.imul(h, m);
    h ^= (h >>> 15);

    return (h & 0x7fffffff);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ==================== SLIDE 1 SIM ==================== */
  function initSlide1() {
    const svg = document.getElementById('s1Svg');
    const counterEl = document.getElementById('s1Counter');
    const protoPill = document.getElementById('s1ProtoPill');
    const protoText = document.getElementById('s1ProtoText');
    const sendOneBtn = document.getElementById('s1SendOneBtn');
    const metaBtn = document.getElementById('s1MetaBtn');
    const autoBtn = document.getElementById('s1AutoBtn');
    const pauseBtn = document.getElementById('s1PauseBtn');
    const startBtn = document.getElementById('s1StartBtn');
    if (!svg) return;

    const P = getThemePalette();
    const { staticLayer, packetLayer } = ensureLayers(svg);

    let leo = 0;
    let hw = 0;
    let f2Leo = 0;
    let f3Leo = 0;
    let offBilling = 0;
    let offAnalytics = 0;
    let committedBilling = 0;
    let committedAnalytics = 0;
    let inFlight = false;
    let autoMode = true;
    let alive = true;
    let runToken = 0;
    let localTimers = [];
    let activePacketCancels = [];
    let cycleSnapshot = null;
    // Each follower maintains one outstanding FetchRequest at a time. After both
    // request N+1 messages arrive, the next auto-cycle must reuse them, not resend.
    let followerFetchOutstanding = null;
    let animationPaused = false;

    function clearLocalTimers() {
      localTimers.forEach(entry => {
        if (entry && typeof entry.cancel === 'function') entry.cancel();
        else clearTimeout(entry);
      });
      localTimers = [];
    }

    function setAnimationPaused(value) {
      if (animationPaused === value) return;
      animationPaused = value;
      localTimers.forEach(entry => {
        if (!entry || typeof entry.pause !== 'function') return;
        if (animationPaused) entry.pause();
        else entry.resume();
      });
      if (pauseBtn) {
        pauseBtn.textContent = animationPaused ? '▶ Resume Animation' : '⏸ Pause Animation';
        pauseBtn.classList.toggle('active', animationPaused);
        pauseBtn.setAttribute('aria-pressed', animationPaused ? 'true' : 'false');
      }
    }

    const pauseController = { isPaused: () => animationPaused };

    function clearActivePackets() {
      activePacketCancels.forEach(fn => {
        try { fn(); } catch (_) {}
      });
      activePacketCancels = [];
      if (packetLayer) packetLayer.innerHTML = '';
    }

    function trackPacket(points, color, duration, onDone, opts) {
      const myToken = runToken;
      const cancel = animatePacket(svg, points, color, duration, () => {
        if (!alive || myToken !== runToken) return;
        if (onDone) onDone();
      }, { ...(opts || {}), pauseController });
      if (typeof cancel === 'function') activePacketCancels.push(cancel);
      return cancel;
    }

    function localSchedule(fn, delayMs) {
      const myToken = runToken;
      const entry = { id: null, remaining: scaledMs(delayMs), startedAt: 0, cancelled: false };
      const removeEntry = () => { localTimers = localTimers.filter(item => item !== entry); };
      const arm = () => {
        if (entry.cancelled || animationPaused || !alive || myToken !== runToken) return;
        entry.startedAt = performance.now();
        entry.id = setTimeout(() => {
          entry.id = null;
          if (entry.cancelled) return;
          removeEntry();
          if (!alive || myToken !== runToken || animationPaused) return;
          fn();
        }, entry.remaining);
      };
      entry.pause = () => {
        if (entry.id !== null) {
          clearTimeout(entry.id);
          entry.id = null;
          entry.remaining = Math.max(0, entry.remaining - (performance.now() - entry.startedAt));
        }
      };
      entry.resume = arm;
      entry.cancel = () => {
        entry.cancelled = true;
        if (entry.id !== null) clearTimeout(entry.id);
        entry.id = null;
        removeEntry();
      };
      localTimers.push(entry);
      arm();
      return entry;
    }

    function cancelActiveRun(restoreUnfinished = true) {
      runToken++;
      clearLocalTimers();
      clearActivePackets();
      if (restoreUnfinished && cycleSnapshot) {
        leo = cycleSnapshot.leo;
        hw = cycleSnapshot.hw;
        f2Leo = cycleSnapshot.f2Leo;
        f3Leo = cycleSnapshot.f3Leo;
        offBilling = cycleSnapshot.offBilling;
        offAnalytics = cycleSnapshot.offAnalytics;
        committedBilling = cycleSnapshot.committedBilling;
        committedAnalytics = cycleSnapshot.committedAnalytics;
        followerFetchOutstanding = cycleSnapshot.followerFetchOutstanding;
        cycleSnapshot = null;
        refreshLabels();
      }
      inFlight = false;
      b1Node.rect.setAttribute('stroke', P.cyan);
      groupCoordNode.rect.setAttribute('stroke', P.amber);
    }

    registerCleanup(() => {
      alive = false;
      runToken++;
      clearLocalTimers();
      clearActivePackets();
    });

    function setProto(step, text, tone = '') {
      if (protoPill) {
        protoPill.textContent = step;
        protoPill.className = 'badge ' + (tone === 'emerald' ? 'badge-emerald' : tone === 'violet' ? 'badge-violet' : tone === 'amber' ? 'badge-amber' : 'badge-cyan');
      }
      if (protoText) protoText.textContent = text;
      const match = String(step).match(/STEP\s+(\d)/i);
      let activeStep = match ? Number(match[1]) : (String(step).includes('METADATA') ? 0 : (String(step).includes('CYCLE') ? 5 : -1));
      if (String(step).startsWith('STEP 1')) activeStep = 1;
      if (String(step).startsWith('STEP 2')) activeStep = 2;
      if (String(step).startsWith('STEP 3')) activeStep = 3;
      if (String(step).startsWith('STEP 4')) activeStep = 3;
      if (String(step).startsWith('STEP 5')) activeStep = 4;
      if (String(step).startsWith('STEP 6')) activeStep = 5;
      document.querySelectorAll('[data-s1-step]').forEach(node => {
        node.classList.toggle('is-active', Number(node.getAttribute('data-s1-step')) === activeStep);
      });
    }

    // Cluster container
    const clusterRect = svgEl('rect', {
      x: 196, y: 18, width: 274, height: 322, rx: 14,
      fill: P.tintEmerald(0.06), stroke: P.tintEmerald(0.48), 'stroke-width': 1.5
    });
    staticLayer.appendChild(clusterRect);
    drawLabel(staticLayer, 333, 35, 'KAFKA CLUSTER · Topic "orders" (RF=3)', P.emerald, 9.5);

    // Wire paths (clean static labels — real offset numbers appear only on moving balls)
    drawLine(staticLayer, 148, 84, 218, 84, P.tintCyan(0.55));
    drawLine(staticLayer, 148, 102, 218, 102, P.tintEmerald(0.45), true);
    drawLabel(staticLayer, 183, 75, 'Produce', P.cyan, 8);
    drawLabel(staticLayer, 183, 115, 'ACK', P.emerald, 8);

    // Metadata dotted path Producer <-> Broker 2 (bootstrap)
    drawLine(staticLayer, 90, 138, 90, 202, P.tintViolet(0.42), true);
    drawLine(staticLayer, 90, 202, 214, 202, P.tintViolet(0.42), true);
    drawLabel(staticLayer, 152, 195, 'Metadata', P.violet, 8);

    // Leader <-> Followers replication paths (no static N / N+1)
    drawLine(staticLayer, 270, 122, 270, 174, P.tintAmber(0.55), true);
    drawLine(staticLayer, 396, 122, 396, 174, P.tintAmber(0.55), true);
    drawLabel(staticLayer, 333, 151, 'ISR Replication', P.amber, 8);

    // Broker 1 (Leader) <-> Consumer Groups (Fetch & Deliver)
    drawLine(staticLayer, 448, 76, 520, 76, P.tintEmerald(0.55));
    drawLine(staticLayer, 448, 98, 520, 180, P.tintViolet(0.55));
    drawLabel(staticLayer, 484, 67, 'Fetch', P.emerald, 8);
    drawLabel(staticLayer, 496, 146, 'Fetch', P.violet, 8);

    // Independent OffsetCommit paths from Billing and Analytics to their Group Coordinator
    drawLine(staticLayer, 520, 106, 486, 106, P.tintEmerald(0.48), true);
    drawLine(staticLayer, 486, 106, 486, 282, P.tintEmerald(0.48), true);
    drawLine(staticLayer, 486, 282, 448, 282, P.tintEmerald(0.48), true);

    drawLine(staticLayer, 520, 208, 502, 208, P.tintViolet(0.52), true);
    drawLine(staticLayer, 502, 208, 502, 308, P.tintViolet(0.52), true);
    drawLine(staticLayer, 502, 308, 448, 308, P.tintViolet(0.52), true);
    drawLabel(staticLayer, 475, 321, 'Commit', P.amber, 8);

    // Nodes
    const prodNode = drawNode(staticLayer, 16, 54, 132, 84, 'Producer Client', 'Metadata: P0→B1', P.cyan, P.bgCard);
    drawLabel(staticLayer, 82, 127, 'acks=all · Batcher', P.cyan, 8.2);

    const b1Node = drawNode(staticLayer, 218, 50, 230, 72, 'Broker 1 · P0 LEADER', 'LEO: 0  |  HW: 0', P.cyan, P.bgCard2);
    drawLabel(staticLayer, 333, 113, 'ISR: [B1, B2, B3]', P.emerald, 8.2);

    const b2Node = drawNode(staticLayer, 214, 174, 112, 56, 'Broker 2', 'P0 Follower · 0', P.amber, P.bgCard);
    const b3Node = drawNode(staticLayer, 340, 174, 112, 56, 'Broker 3', 'P0 Follower · 0', P.amber, P.bgCard);

    const groupCoordNode = drawNode(staticLayer, 218, 266, 230, 60, 'Group Coordinator', 'Broker role · Billing: 0 · Analytics: 0', P.amber, P.bgCard);

    const consANode = drawNode(staticLayer, 520, 50, 144, 68, 'Billing (Group A)', 'Next Offset: 0', P.emerald, P.bgCard);
    const consBNode = drawNode(staticLayer, 520, 156, 144, 68, 'Analytics (Group B)', 'Next Offset: 0', P.violet, P.bgCard);
    drawNode(staticLayer, 520, 266, 144, 58, 'Both Groups Read', 'Independent Copies!', P.textMuted, P.bgCard2);

    function refreshLabels() {
      b1Node.subEl.textContent = `LEO: ${leo}  |  HW: ${hw}`;
      b2Node.subEl.textContent = `P0 Follower · ${f2Leo}`;
      b3Node.subEl.textContent = `P0 Follower · ${f3Leo}`;
      consANode.subEl.textContent = `Next Offset: ${offBilling}`;
      consBNode.subEl.textContent = `Next Offset: ${offAnalytics}`;
      groupCoordNode.subEl.textContent = `Billing: ${committedBilling}  |  Analytics: ${committedAnalytics}`;
      if (counterEl) counterEl.textContent = `HW: ${hw} · LEO: ${leo}`;
    }

    function runMetadataLookup(force = false) {
      if (!alive || animationPaused) return;
      if (force) {
        cancelActiveRun(true);
      } else if (inFlight) {
        return;
      }
      inFlight = true;
      setProto('STEP 0 · METADATA', 'Producer asks bootstrap broker (Broker 2): "Who leads orders-P0?"', 'violet');

      trackPacket([[90, 138], [90, 202], [214, 202]], P.violet, 1000, () => {
        setProto('METADATA RESP', 'Cluster replies: P0 Leader = Broker 1, ISR = [B1, B2, B3]. Producer caches routing table.', 'violet');
        trackPacket([[214, 202], [90, 202], [90, 138]], P.violet, 1000, () => {
          prodNode.subEl.textContent = 'Cached: P0→Broker 1';
          inFlight = false;
          if (autoMode) {
            localSchedule(() => runFullEventTrace(false), 1200);
          }
        }, { label: 'P0→B1', rawDuration: true });
      }, { label: 'MetaReq', rawDuration: true });
    }

    function runFullEventTrace(force = false) {
      if (!alive || animationPaused) return;
      if (force) {
        cancelActiveRun(true);
      } else if (inFlight) {
        return;
      }
      inFlight = true;
      cycleSnapshot = {
        leo, hw, f2Leo, f3Leo,
        offBilling, offAnalytics,
        committedBilling, committedAnalytics,
        followerFetchOutstanding
      };

      const targetOff = leo;
      const nextOff = targetOff + 1;

      const startProducerAfterFollowerFetches = () => {
        // Both followers have exactly one FetchRequest(targetOff) outstanding.
        followerFetchOutstanding = targetOff;
        setProto('STEP 1B · BILLING LONG POLL', `Billing (Group A) sends FetchRequest(${targetOff}) before record #${targetOff} exists; the request reaches the leader and waits.`, 'violet');
        trackPacket([[520, 76], [448, 76]], P.violet, 820, () => {
          setProto('STEP 2 · PRODUCE', `The follower FetchRequest(${targetOff}) calls are already outstanding. Producer now appends record #${targetOff}; no duplicate follower request is sent.`, '');
          trackPacket([[148, 84], [218, 84]], P.cyan, 1050, () => {
            leo = nextOff;
            b1Node.rect.setAttribute('stroke', P.amber);
            refreshLabels();

            setProto('STEP 3 · FETCH RESPONSE', `Broker 1 appended #${targetOff} and returns FetchResponse(${targetOff}) to each follower.`, 'amber');
            let followerResponsesArrived = 0;
            let followerNextFetchesArrived = 0;
            const onFollowerResponse = (which) => {
              if (which === 2) f2Leo = nextOff;
              if (which === 3) f3Leo = nextOff;
              followerResponsesArrived++;
              if (followerResponsesArrived === 2) {
                // Both earlier FetchRequest(N) calls have now been answered.
                followerFetchOutstanding = null;
              }
              refreshLabels();

              const pathUp = which === 2 ? [[270, 174], [270, 122]] : [[396, 174], [396, 122]];
              setProto('STEP 4 · NEXT FETCH', `Follower ${which} appended #${targetOff}, then sends its next FetchRequest(${nextOff}).`, 'amber');
              trackPacket(pathUp, P.amber, 860, () => {
                followerNextFetchesArrived++;
                if (followerNextFetchesArrived < 2) return;

                // Exactly one outstanding request per follower, both now at N+1.
                followerFetchOutstanding = nextOff;
                hw = nextOff;
                b1Node.rect.setAttribute('stroke', P.emerald);
                refreshLabels();
                setProto('STEP 5 · HW + ACK', `Both followers already have FetchRequest(${nextOff}) outstanding at the leader. HW advances to ${hw}; producer receives ACK for #${targetOff}.`, 'emerald');

                trackPacket([[218, 102], [148, 102]], P.emerald, 920, () => {
                  b1Node.rect.setAttribute('stroke', P.cyan);
                  setProto('STEP 6 · CONSUMER FETCH & COMMIT', `Billing (Group A) and Analytics (Group B) each fetch #${targetOff}, receive FetchResponse(${targetOff}), then commit next offset ${nextOff} through their Group Coordinator.`, 'violet');
                  let commitsDone = 0;
                  const onGroupCommitted = (grp) => {
                    if (grp === 'A') committedBilling = nextOff;
                    if (grp === 'B') committedAnalytics = nextOff;
                    groupCoordNode.rect.setAttribute('stroke', grp === 'A' ? P.emerald : P.violet);
                    refreshLabels();
                    localSchedule(() => { groupCoordNode.rect.setAttribute('stroke', P.amber); }, 320);
                    commitsDone++;
                    if (commitsDone < 2) return;

                    cycleSnapshot = null;
                    setProto('CYCLE COMPLETE', `Record #${targetOff} replicated (HW=${hw}); Billing and Analytics committed next offset ${nextOff}. Followers already hold one outstanding FetchRequest(${nextOff}).`, 'emerald');
                    inFlight = false;
                    if (autoMode) localSchedule(() => runFullEventTrace(false), 1400);
                  };

                  // Billing's long-poll FetchRequest(N) was issued before the append.
                  trackPacket([[448, 76], [520, 76]], P.emerald, 860, () => {
                    offBilling = nextOff;
                    refreshLabels();
                    trackPacket([[520, 106], [486, 106], [486, 282], [448, 282]], P.emerald, 960, () => onGroupCommitted('A'), {
                      label: `Commit #${nextOff}`, rawDuration: true
                    });
                  }, { label: `FetchResp #${targetOff}`, rawDuration: true });

                  // Analytics issues its request after the append, then receives the same record.
                  localSchedule(() => {
                    trackPacket([[520, 180], [448, 98]], P.violet, 880, () => {
                      trackPacket([[448, 98], [520, 180]], P.violet, 900, () => {
                        offAnalytics = nextOff;
                        refreshLabels();
                        trackPacket([[520, 208], [502, 208], [502, 308], [448, 308]], P.violet, 960, () => onGroupCommitted('B'), {
                          label: `Commit #${nextOff}`, rawDuration: true
                        });
                      }, { label: `FetchResp #${targetOff}`, rawDuration: true });
                    }, { label: `FetchReq #${targetOff}`, rawDuration: true });
                  }, 240);
                }, { label: `ACK #${targetOff}`, rawDuration: true });
              }, { label: `FetchReq #${nextOff}`, rawDuration: true });
            };

            trackPacket([[270, 122], [270, 174]], P.amber, 840, () => onFollowerResponse(2), {
              label: `FetchResp #${targetOff}`, rawDuration: true
            });
            trackPacket([[396, 122], [396, 174]], P.amber, 900, () => onFollowerResponse(3), {
              label: `FetchResp #${targetOff}`, rawDuration: true
            });
          }, { label: `Produce #${targetOff}`, rawDuration: true });
        }, { label: `FetchReq #${targetOff} · Group A`, rawDuration: true });
      };

      if (followerFetchOutstanding === targetOff) {
        setProto('STEP 1 · FETCH ALREADY OUTSTANDING', `Both followers already have FetchRequest(${targetOff}) waiting at Broker 1 from the previous cycle. Reuse those requests; do not send duplicates.`, 'amber');
        startProducerAfterFollowerFetches();
      } else {
        setProto('STEP 1 · FOLLOWER FETCH', `Each follower sends one FetchRequest(${targetOff}) to Broker 1. The leader may hold each request until record ${targetOff} is available.`, 'amber');
        let followerRequestsArrived = 0;
        const onFollowerRequestArrived = () => {
          followerRequestsArrived++;
          if (followerRequestsArrived === 2) startProducerAfterFollowerFetches();
        };
        trackPacket([[270, 174], [270, 122]], P.amber, 860, onFollowerRequestArrived, {
          label: `FetchReq #${targetOff}`, rawDuration: true
        });
        trackPacket([[396, 174], [396, 122]], P.amber, 900, onFollowerRequestArrived, {
          label: `FetchReq #${targetOff}`, rawDuration: true
        });
      }
    }

    // Left-panel action buttons — always respond immediately even mid-cycle
    if (sendOneBtn) {
      sendOneBtn.addEventListener('click', () => {
        runFullEventTrace(true);
      });
    }
    if (metaBtn) {
      metaBtn.addEventListener('click', () => {
        runMetadataLookup(true);
      });
    }
    if (pauseBtn) {
      pauseBtn.addEventListener('click', () => setAnimationPaused(!animationPaused));
    }
    if (autoBtn) {
      autoBtn.addEventListener('click', () => {
        autoMode = !autoMode;
        autoBtn.classList.toggle('active', autoMode);
        autoBtn.textContent = autoMode ? 'Auto-Trace: ON' : 'Auto-Trace: OFF';
        if (autoMode && !inFlight) {
          runFullEventTrace(false);
        } else if (!autoMode && !inFlight) {
          clearLocalTimers();
        }
      });
      autoBtn.classList.add('active');
    }
    if (startBtn) {
      startBtn.addEventListener('click', () => {
        if (window.KafkaDeck && typeof window.KafkaDeck.goTo === 'function') {
          window.KafkaDeck.goTo(0);
        }
      });
    }

    refreshLabels();
    localSchedule(() => {
      if (autoMode && alive) runFullEventTrace(false);
    }, 650);
  }

  /* ==================== SLIDE 2 SIM ==================== */
  function initSlide2() {
    const rpcSvg = document.getElementById('s2RpcSvg');
    const kafkaSvg = document.getElementById('s2KafkaSvg');
    if (!rpcSvg || !kafkaSvg) return;

    const P = getThemePalette();
    const rpcLayers = ensureLayers(rpcSvg);
    const kafkaLayers = ensureLayers(kafkaSvg);

    let emailDown = false;
    let rpcOk = 0, rpcFail = 0;
    let orderSeq = 0;

    let partitionLog = [];
    const offsets = { inv: 0, pay: 0, email: 0 };
    const busy = { inv: false, pay: false, email: false };
    const fetchButtons = {
      inv: document.getElementById('s2FetchInv'),
      pay: document.getElementById('s2FetchPay'),
      email: document.getElementById('s2FetchEmail')
    };
    const fetchNames = { inv: 'Inventory', pay: 'Payment', email: 'Email' };
    const fetchWaiting = {};
    const fetchWaitInput = document.getElementById('s2FetchMaxWait');
    const getFetchWaitMs = () => {
      const value = Number(fetchWaitInput && fetchWaitInput.value);
      return Number.isFinite(value) ? Math.max(0, value) : 500;
    };
    let alive = true;
    registerCleanup(() => {
      alive = false;
      Object.values(fetchWaiting).forEach(pending => {
        if (pending && pending.timerId) clearTimeout(pending.timerId);
      });
    });

    // Static RPC Diagram
    drawLine(rpcLayers.staticLayer, 146, 135, 382, 58, P.tintCyan(0.45));
    drawLine(rpcLayers.staticLayer, 146, 135, 382, 135, P.tintEmerald(0.45));
    const rpcEmailLine = drawLine(rpcLayers.staticLayer, 146, 135, 382, 212, P.tintViolet(0.45));

    const rpcOrderNode = drawNode(rpcLayers.staticLayer, 18, 102, 128, 66, 'Order Service', 'Sync Caller', P.cyan, P.bgCard);
    drawNode(rpcLayers.staticLayer, 382, 34, 152, 48, 'Inventory API', 'HTTP / gRPC', P.cyan, P.bgCard);
    drawNode(rpcLayers.staticLayer, 382, 111, 152, 48, 'Payment API', 'HTTP / gRPC', P.emerald, P.bgCard);
    const rpcEmailNode = drawNode(rpcLayers.staticLayer, 382, 188, 152, 48, 'Email API', 'HTTP / gRPC', P.violet, P.bgCard);

    // Static Kafka Diagram
    drawLine(kafkaLayers.staticLayer, 126, 114, 198, 114, P.tintCyan(0.55));
    drawLine(kafkaLayers.staticLayer, 126, 134, 198, 134, P.tintEmerald(0.45), true);
    drawLabel(kafkaLayers.staticLayer, 162, 106, 'Produce', P.cyan, 9.4);
    drawLabel(kafkaLayers.staticLayer, 162, 146, 'ACK', P.emerald, 9.4);

    drawLine(kafkaLayers.staticLayer, 322, 122, 394, 46, P.tintCyan(0.45));
    drawLine(kafkaLayers.staticLayer, 322, 122, 394, 122, P.tintEmerald(0.45));
    const kafkaEmailLine = drawLine(kafkaLayers.staticLayer, 322, 122, 394, 198, P.tintViolet(0.45));
    drawLabel(kafkaLayers.staticLayer, 358, 16, 'Long-poll + FetchResponse', P.textMuted, 9.4);

    drawNode(kafkaLayers.staticLayer, 12, 92, 114, 62, 'Order Service', '1 Produce', P.cyan, P.bgCard);
    const brokerNode = drawNode(kafkaLayers.staticLayer, 198, 72, 124, 100, 'KAFKA P0', '0 events', P.emerald, P.tintEmerald(0.12));
    drawLabel(kafkaLayers.staticLayer, 260, 156, 'orders.created', P.emerald, 9.4);

    const kInvNode = drawNode(kafkaLayers.staticLayer, 394, 24, 150, 46, 'Inventory Grp', 'Off: 0', P.cyan, P.bgCard);
    const kPayNode = drawNode(kafkaLayers.staticLayer, 394, 99, 150, 46, 'Payment Grp', 'Off: 0', P.emerald, P.bgCard);
    const kEmailNode = drawNode(kafkaLayers.staticLayer, 394, 174, 150, 46, 'Email Grp', 'Off: 0', P.violet, P.bgCard);

    function setRpcTrace(pill, text, tone = 'rose') {
      const pEl = document.getElementById('s2RpcPill');
      const tEl = document.getElementById('s2RpcTrace');
      if (pEl) {
        pEl.textContent = pill;
        pEl.className = 'protocol-step-pill ' + tone;
      }
      if (tEl) tEl.textContent = text;
    }

    function updateUI() {
      const totalEvents = partitionLog.length;

      brokerNode.subEl.textContent = `${totalEvents} ${totalEvents === 1 ? 'event' : 'events'}`;
      const statusFor = key => {
        const pending = fetchWaiting[key];
        if (!busy[key]) return `Next: ${offsets[key]}`;
        if (!pending) return `FETCH · #${offsets[key]}`;
        if (pending.state === 'EMPTY_RESPONSE') return `EMPTY RESP · #${pending.targetOff}`;
        return `WAIT · #${pending.targetOff}`;
      };
      kInvNode.subEl.textContent = statusFor('inv');
      kPayNode.subEl.textContent = statusFor('pay');
      kEmailNode.subEl.textContent = emailDown ? `DOWN · Off: ${offsets.email}` : statusFor('email');
      Object.keys(fetchButtons).forEach(key => {
        const btn = fetchButtons[key];
        if (!btn) return;
        btn.disabled = busy[key] || (key === 'email' && emailDown);
        const pending = fetchWaiting[key];
        btn.textContent = busy[key]
          ? (pending && pending.state === 'EMPTY_RESPONSE'
            ? `↻ ${fetchNames[key]} retrying #${pending.targetOff}`
            : (pending ? `⏳ ${fetchNames[key]} waiting for #${pending.targetOff}` : `↻ ${fetchNames[key]} request in flight`))
          : `⬇ Fetch ${fetchNames[key]} (#${offsets[key]})`;
      });

      rpcEmailNode.rect.setAttribute('stroke', emailDown ? P.rose : P.violet);
      rpcEmailNode.rect.setAttribute('fill', emailDown ? P.tintRose(0.18) : P.bgCard);
      rpcEmailNode.subEl.textContent = emailDown ? '503 DOWN 💥' : 'HTTP / gRPC';
      rpcEmailLine.setAttribute('stroke', emailDown ? P.tintRose(0.65) : P.tintViolet(0.45));
      if (emailDown) rpcEmailLine.setAttribute('stroke-dasharray', '5 5');
      else rpcEmailLine.removeAttribute('stroke-dasharray');

      kEmailNode.rect.setAttribute('stroke', emailDown ? P.rose : P.violet);
      kEmailNode.rect.setAttribute('fill', emailDown ? P.tintRose(0.15) : P.bgCard);
      kafkaEmailLine.setAttribute('stroke', emailDown ? P.tintAmber(0.55) : P.tintViolet(0.45));
      if (emailDown) kafkaEmailLine.setAttribute('stroke-dasharray', '5 5');
      else kafkaEmailLine.removeAttribute('stroke-dasharray');

      const elRpcOk = document.getElementById('s2RpcOk');
      const elRpcFail = document.getElementById('s2RpcFail');
      if (elRpcOk) elRpcOk.textContent = rpcOk;
      if (elRpcFail) elRpcFail.textContent = rpcFail;
    }

    const waitingFetches = fetchWaiting;
    function pollConsumer(key, yTarget, color) {
      if (!alive || busy[key]) return;
      if (key === 'email' && emailDown) return;
      busy[key] = true;
      updateUI();
      const targetOff = offsets[key];
      const request = () => {
        if (!alive || (key === 'email' && emailDown)) return;
        animatePacket(kafkaSvg, [[394, yTarget], [322, 122]], color, 580, () => {
          if (!alive) return;
          if (key === 'email' && emailDown) { busy[key] = false; updateUI(); return; }
          if (targetOff >= partitionLog.length) {
            // The broker waits no longer than fetch.max.wait.ms for fetch.min.bytes.
            const pending = { yTarget, color, targetOff, state: 'WAITING', timerId: null };
            waitingFetches[key] = pending;
            const hint = document.getElementById('s2FetchHint');
            if (hint) hint.textContent = `${fetchNames[key]} FetchRequest(${targetOff}) reached the log end. Broker wait: up to ${getFetchWaitMs()} ms; if no data arrives, an empty FetchResponse triggers a retry at offset ${targetOff}.`;
            updateUI();
            pending.timerId = setTimeout(() => timeoutConsumerFetch(key, pending, request), scaledMs(getFetchWaitMs()));
            return;
          }
          deliverFetch(key, yTarget, color, targetOff);
        }, { label: `FetchReq #${targetOff}`, rawDuration: true });
      };
      request();
    }

    function timeoutConsumerFetch(key, pending, retryRequest) {
      if (!alive || waitingFetches[key] !== pending || pending.state !== 'WAITING') return;
      pending.timerId = null;
      pending.state = 'EMPTY_RESPONSE';
      updateUI();
      const hint = document.getElementById('s2FetchHint');
      if (hint) hint.textContent = `${fetchNames[key]} timed out waiting for data: broker returns FetchResponse with 0 records. Retrying FetchRequest(${pending.targetOff})...`;
      animatePacket(kafkaSvg, [[322, 122], [394, pending.yTarget]], pending.color, 460, () => {
        if (!alive || waitingFetches[key] !== pending) return;
        delete waitingFetches[key];
        if (key === 'email' && emailDown) {
          busy[key] = false;
          updateUI();
          return;
        }
        updateUI();
        retryRequest();
      }, { label: 'FetchResp Ø', rawDuration: true });
    }

    function deliverFetch(key, yTarget, color, targetOff) {
      if (!alive) return;
      const pending = waitingFetches[key];
      if (pending && pending.timerId) clearTimeout(pending.timerId);
      delete waitingFetches[key];
      updateUI();
      animatePacket(kafkaSvg, [[322, 122], [394, yTarget]], color, 620, () => {
        if (!alive) return;
        if (key === 'email' && emailDown) {
          busy.email = false;
          updateUI();
          return;
        }
        offsets[key] = targetOff + 1;
        busy[key] = false;
        updateUI();
        const hint = document.getElementById('s2FetchHint');
        if (hint) hint.textContent = `${fetchNames[key]} received record #${targetOff}. This demo pauses after a record; click Fetch again for the next offset.`;
      }, { label: `FetchResp #${targetOff}`, rawDuration: true });
    }


    function sendOrder() {
      orderSeq++;
      const ordId = 100 + orderSeq;

      rpcOrderNode.subEl.textContent = `Waiting #${ordId}...`;
      setRpcTrace('SYNC CALL', `Order #${ordId} calls Inventory, Payment & Email synchronously and blocks for 200 OK...`, 'amber');

      let replies = 0;
      let failed = false;
      const finishRpc = (ok) => {
        if (!ok) failed = true;
        replies++;
        if (replies < 3 || !alive) return;
        rpcOrderNode.subEl.textContent = 'Sync Caller';
        if (failed) {
          rpcFail++;
          setRpcTrace('503 FAILED', `Email API returned 503! Order #${ordId} checkout failed/stalled due to tight coupling.`, 'rose');
        } else {
          rpcOk++;
          setRpcTrace('200 OK', `All 3 APIs replied 200 OK for Order #${ordId}.`, 'emerald');
        }
        updateUI();
      };

      animatePacket(rpcSvg, [[146, 135], [382, 58]], P.cyan, 650, () => {
        animatePacket(rpcSvg, [[382, 58], [146, 135]], P.emerald, 650, () => finishRpc(true), { label: '200 OK', rawDuration: true });
      }, { label: `POST #${ordId}`, rawDuration: true });

      animatePacket(rpcSvg, [[146, 135], [382, 135]], P.emerald, 720, () => {
        animatePacket(rpcSvg, [[382, 135], [146, 135]], P.emerald, 720, () => finishRpc(true), { label: '200 OK', rawDuration: true });
      }, { label: `POST #${ordId}`, rawDuration: true });

      animatePacket(rpcSvg, [[146, 135], [382, 212]], P.violet, 780, () => {
        if (emailDown) {
          animatePacket(rpcSvg, [[382, 212], [146, 135]], P.rose, 720, () => finishRpc(false), { label: '503 ERR', rawDuration: true });
        } else {
          animatePacket(rpcSvg, [[382, 212], [146, 135]], P.emerald, 780, () => finishRpc(true), { label: '200 OK', rawDuration: true });
        }
      }, { label: `POST #${ordId}`, rawDuration: true });

      animatePacket(kafkaSvg, [[126, 114], [198, 114]], P.cyan, 650, () => {
        if (!alive) return;
        const off = partitionLog.length;
        partitionLog.push({ off, id: ordId });
        updateUI();

        animatePacket(kafkaSvg, [[198, 134], [126, 134]], P.emerald, 560, null, { label: `ACK(${off})`, rawDuration: true });
        // Any consumer group with a FetchRequest already waiting at the log end
        // receives the matching FetchResponse when the requested record is appended.
        Object.entries(waitingFetches).forEach(([key, pending]) => {
          if (pending && pending.state === 'WAITING' && pending.targetOff < partitionLog.length && !(key === 'email' && emailDown)) {
            deliverFetch(key, pending.yTarget, pending.color, pending.targetOff);
          }
        });
      }, { label: `Prod #${ordId}`, rawDuration: true });
    }

    document.getElementById('s2SendOne').addEventListener('click', sendOrder);
    document.getElementById('s2Spike').addEventListener('click', () => {
      for (let i = 0; i < 4; i++) {
        schedule(sendOrder, i * 480);
      }
    });

    const crashBtn = document.getElementById('s2ToggleCrash');
    const status = document.getElementById('s2StatusText');
    crashBtn.addEventListener('click', () => {
      emailDown = !emailDown;
      crashBtn.textContent = emailDown ? '🔧 Restart Email Service' : '💥 Crash Email Service';
      crashBtn.className = emailDown ? 'btn btn-emerald' : 'btn btn-rose';

      if (emailDown) {
        if (waitingFetches.email) {
          if (waitingFetches.email.timerId) clearTimeout(waitingFetches.email.timerId);
          delete waitingFetches.email;
          busy.email = false;
        }
        status.textContent = 'Email CRASHED! Direct RPC returns 503; Kafka keeps appending while Email is offline.';
        status.style.color = P.rose;
      } else {
        const pending = partitionLog.length - offsets.email;
        status.textContent = pending > 0
          ? `Email RECOVERED! ${pending} record(s) are available; use Fetch Email to resume at off:${offsets.email}.`
          : 'Email RECOVERED! Caught up.';
        status.style.color = P.emerald;
      }
      updateUI();
    });

    const fetchDefs = [
      ['inv', 46, P.cyan],
      ['pay', 122, P.emerald],
      ['email', 198, P.violet]
    ];
    fetchDefs.forEach(([key, y, color]) => {
      if (fetchButtons[key]) fetchButtons[key].addEventListener('click', () => pollConsumer(key, y, color));
    });
    updateUI();
  }

  /* ==================== SLIDE 3 SIM ==================== */
  function initSlide3() {
    const svg = document.getElementById('s3Svg');
    const strip = document.getElementById('s3LogStrip');
    const tailHint = document.getElementById('s3TailHint');
    const produceBtn = document.getElementById('s3Produce');
    const readABtn = document.getElementById('s3ReadA');
    const readBBtn = document.getElementById('s3ReadB');
    if (!svg || !strip) return;

    const P = getThemePalette();
    const { staticLayer } = ensureLayers(svg);

    let mode = 'kafka';
    let events = [
      { off: 0, label: 'Order#10' },
      { off: 1, label: 'Order#11' },
      { off: 2, label: 'Order#12' }
    ];
    // Traditional queue mode has its own destructive FIFO copy. It must never
    // mutate the canonical Kafka commit log shown when switching back to Kafka mode.
    let queueEvents = events.map(ev => ({ ...ev }));
    let nextOffset = 3;
    // Seeded records 0–2 are already consumed; both groups begin caught up at tail offset 3.
    let offA = nextOffset;
    let offB = nextOffset;
    let committedA = nextOffset;
    let committedB = nextOffset;
    let producing = false;
    let pollingA = false;
    let pollingB = false;
    let pendingFetchA = null;
    let pendingFetchB = null;
    const fetchWaitInput = document.getElementById('s3FetchMaxWait');
    const getFetchWaitMs = () => {
      const value = Number(fetchWaitInput && fetchWaitInput.value);
      return Number.isFinite(value) ? Math.max(0, value) : 500;
    };
    let alive = true;
    registerCleanup(() => {
      alive = false;
      [pendingFetchA, pendingFetchB].forEach(pending => {
        if (pending && pending.timerId) clearTimeout(pending.timerId);
      });
    });

    function addArrowMarker(defs, id, color) {
      const marker = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto'
      });
      marker.appendChild(svgEl('path', { d: 'M0,1 L9,5 L0,9 z', fill: color }));
      defs.appendChild(marker);
    }

    function drawMiniPill(parent, x, y, w, h, text, stroke, textColor) {
      parent.appendChild(svgEl('rect', {
        x, y, width: w, height: h, rx: 7,
        fill: P.canvasBg,
        stroke,
        'stroke-width': 1.3
      }));
      const t = svgEl('text', {
        x: x + w / 2,
        y: y + h / 2 + 4,
        'text-anchor': 'middle',
        fill: textColor,
        'font-size': 11.5,
        'font-weight': 700,
        'font-family': 'var(--font-mono)'
      });
      t.textContent = text;
      parent.appendChild(t);
    }

    function drawDiagram() {
      const isKafka = mode === 'kafka';
      staticLayer.innerHTML = '';

      const defs = svgEl('defs');
      addArrowMarker(defs, 's3ArrCyan', P.cyan);
      addArrowMarker(defs, 's3ArrEmerald', P.emerald);
      addArrowMarker(defs, 's3ArrAmber', P.amber);
      staticLayer.appendChild(defs);

      // Producer <-> Broker wires
      const prodLine = drawLine(staticLayer, 210, 64, 354, 64, P.tintCyan(0.7));
      prodLine.setAttribute('stroke-width', '2');
      prodLine.setAttribute('marker-end', 'url(#s3ArrCyan)');

      const ackLine = drawLine(staticLayer, 358, 100, 214, 100, P.tintEmerald(0.6), true);
      ackLine.setAttribute('stroke-width', '1.9');
      ackLine.setAttribute('marker-end', 'url(#s3ArrEmerald)');

      drawLabel(staticLayer, 284, 52, 'ProduceRequest', P.cyan, 11.5);
      drawLabel(staticLayer, 284, 118, 'ACK', P.emerald, 11.2);

      // Broker <-> Consumer wires
      const fetchALine = drawLine(staticLayer, 732, 62, 900, 48, P.tintEmerald(0.65));
      fetchALine.setAttribute('stroke-width', '2');
      const fetchBLine = drawLine(staticLayer, 732, 102, 900, 130, P.tintViolet(0.65));
      fetchBLine.setAttribute('stroke-width', '2');

      drawLabel(staticLayer, 816, 38, isKafka ? 'FetchRequest ↔ FetchResponse' : 'Pop & Delete', P.emerald, 8.9);
      drawLabel(staticLayer, 816, 136, isKafka ? 'FetchRequest ↔ FetchResponse' : 'Pop & Delete', P.violet, 8.9);

      // OffsetCommit paths: Consumers -> Group Coordinator (no line crossings!)
      const commitGroup = svgEl('g', { opacity: isKafka ? '1' : '0.18' });
      const billingCommitPath = svgEl('path', {
        d: 'M 1114 48 L 1138 48 L 1138 250 L 880 250',
        fill: 'none',
        stroke: P.amber,
        'stroke-width': 1.9,
        'stroke-dasharray': '5 4',
        'marker-end': 'url(#s3ArrAmber)'
      });
      const analyticsCommitPath = svgEl('path', {
        d: 'M 1007 164 L 1007 250',
        fill: 'none',
        stroke: P.amber,
        'stroke-width': 1.9,
        'stroke-dasharray': '5 4'
      });
      commitGroup.appendChild(billingCommitPath);
      commitGroup.appendChild(analyticsCommitPath);
      staticLayer.appendChild(commitGroup);

      // Producer Node (Left)
      const prodG = svgEl('g');
      prodG.appendChild(svgEl('rect', {
        x: 24, y: 34, width: 186, height: 96, rx: 13,
        fill: P.bgCard, stroke: P.cyan, 'stroke-width': 2
      }));
      const pTitle = svgEl('text', {
        x: 117, y: 87, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 14, 'font-weight': 700
      });
      pTitle.textContent = 'Producer Client';
      prodG.appendChild(pTitle);

      staticLayer.appendChild(prodG);

      // Broker / Partition 0 Log Node (Center)
      const brokerG = svgEl('g');
      brokerG.appendChild(svgEl('rect', {
        x: 358, y: 20, width: 374, height: 122, rx: 14,
        fill: P.bgCard2, stroke: isKafka ? P.emerald : P.amber, 'stroke-width': 2.2
      }));
      const bTitle = svgEl('text', {
        x: 545, y: 54, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 15, 'font-weight': 800
      });
      bTitle.textContent = isKafka ? 'Kafka Partition 0 Log' : 'Traditional FIFO Queue';
      brokerG.appendChild(bTitle);

      if (isKafka) {
        drawMiniPill(brokerG, 444, 94, 202, 30, `${events.length} record(s) retained`, P.emerald, P.emerald);
      } else {
        drawMiniPill(brokerG, 452, 94, 186, 30, `${queueEvents.length} message(s) left`, P.amber, P.amber);
      }
      staticLayer.appendChild(brokerG);

      // Consumer A: Billing (Top Right)
      const cAG = svgEl('g');
      cAG.appendChild(svgEl('rect', {
        x: 900, y: 14, width: 214, height: 68, rx: 12,
        fill: P.bgCard, stroke: P.emerald, 'stroke-width': 2
      }));
      const cATitle = svgEl('text', {
        x: 1007, y: 52, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 13, 'font-weight': 700
      });
      cATitle.textContent = 'Billing (Group A)';
      cAG.appendChild(cATitle);

      staticLayer.appendChild(cAG);

      // Consumer B: Analytics (Mid Right)
      const cBG = svgEl('g');
      cBG.appendChild(svgEl('rect', {
        x: 900, y: 96, width: 214, height: 68, rx: 12,
        fill: P.bgCard, stroke: P.violet, 'stroke-width': 2
      }));
      const cBTitle = svgEl('text', {
        x: 1007, y: 134, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 13, 'font-weight': 700
      });
      cBTitle.textContent = 'Analytics (Group B)';
      cBG.appendChild(cBTitle);

      staticLayer.appendChild(cBG);

      // Group Coordinator panel: show only the committed next offset per group.
      // The internal persistence mechanism is intentionally omitted from this presentation.
      const groupCoordG = svgEl('g', { opacity: isKafka ? '1' : '0.26' });
      groupCoordG.appendChild(svgEl('rect', {
        x: 24, y: 186, width: 852, height: 126, rx: 13,
        fill: P.bgCard, stroke: P.amber, 'stroke-width': 2
      }));
      const coordTitle = svgEl('text', {
        x: 42, y: 208, 'text-anchor': 'start',
        fill: P.amber, 'font-size': 12.2, 'font-weight': 800, 'font-family': 'var(--font-mono)'
      });
      coordTitle.textContent = 'Group Coordinator';
      groupCoordG.appendChild(coordTitle);
      groupCoordG.appendChild(svgEl('line', {
        x1: 36, y1: 218, x2: 864, y2: 218,
        stroke: P.tintAmber(0.28), 'stroke-width': 1
      }));

      const coordinatorStatus = [
        { x: 54, label: 'Billing · Group A', value: `Committed next offset: ${committedA}`, color: P.emerald, fill: P.tintEmerald(0.10) },
        { x: 450, label: 'Analytics · Group B', value: `Committed next offset: ${committedB}`, color: P.violet, fill: P.tintViolet(0.10) }
      ];
      coordinatorStatus.forEach(item => {
        groupCoordG.appendChild(svgEl('rect', {
          x: item.x, y: 232, width: 360, height: 64, rx: 9,
          fill: isKafka ? item.fill : P.bgCard2,
          stroke: isKafka ? item.color : P.border,
          'stroke-width': 1.3
        }));
        const groupText = svgEl('text', {
          x: item.x + 16, y: 255, 'text-anchor': 'start',
          fill: isKafka ? item.color : P.textMuted,
          'font-size': 11, 'font-weight': 800
        });
        groupText.textContent = item.label;
        groupCoordG.appendChild(groupText);
        const valueText = svgEl('text', {
          x: item.x + 16, y: 278, 'text-anchor': 'start',
          fill: isKafka ? P.text : P.textMuted,
          'font-size': 10.5, 'font-family': 'var(--font-mono)'
        });
        valueText.textContent = isKafka ? item.value : '—';
        groupCoordG.appendChild(valueText);
      });
      staticLayer.appendChild(groupCoordG);
    }

    function updateFetchControls() {
      if (produceBtn) produceBtn.textContent = `➕ Produce at tail (#${nextOffset})`;
      if (readABtn) {
        readABtn.disabled = mode === 'kafka' ? !!pendingFetchA : (pollingA || queueEvents.length === 0);
        readABtn.textContent = pendingFetchA
          ? (pendingFetchA.state === 'WAITING' ? `⏳ Billing waiting for #${pendingFetchA.offset}`
            : (pendingFetchA.state === 'EMPTY_RESPONSE' ? `↻ Billing retrying #${pendingFetchA.offset}` : `↻ Billing ${pendingFetchA.state.toLowerCase()} #${pendingFetchA.offset}`))
          : (mode === 'kafka' ? `⬇ Billing Fetch (#${offA})` : '⬇ Billing Pop (FIFO)');
      }
      if (readBBtn) {
        readBBtn.disabled = mode === 'kafka' ? !!pendingFetchB : (pollingB || queueEvents.length === 0);
        readBBtn.textContent = pendingFetchB
          ? (pendingFetchB.state === 'WAITING' ? `⏳ Analytics waiting for #${pendingFetchB.offset}`
            : (pendingFetchB.state === 'EMPTY_RESPONSE' ? `↻ Analytics retrying #${pendingFetchB.offset}` : `↻ Analytics ${pendingFetchB.state.toLowerCase()} #${pendingFetchB.offset}`))
          : (mode === 'kafka' ? `⬇ Analytics Fetch (#${offB})` : '⬇ Analytics Pop (FIFO)');
      }
      if (tailHint) {
        const pending = [pendingFetchA, pendingFetchB].filter(Boolean);
        const waiting = pending.filter(p => p.state === 'WAITING');
        const empty = pending.filter(p => p.state === 'EMPTY_RESPONSE');
        if (empty.length) {
          tailHint.textContent = `FetchResponse returned 0 records after ${getFetchWaitMs()} ms. ${empty.map(p => `offset ${p.offset}`).join(', ')} will be requested again.`;
        } else if (waiting.length) {
          tailHint.textContent = `FetchRequest(${waiting.map(p => p.offset).join(', ')}) is at the broker. It can wait up to ${getFetchWaitMs()} ms; if no data arrives, an empty FetchResponse triggers a same-offset retry.`;
        } else {
          tailHint.textContent = `Current log end: ${nextOffset}. Billing next offset: ${offA}; Analytics next offset: ${offB}. A fetch at the tail will retry the same offset after an empty response.`;
        }
      }
    }

    function renderLog() {
      updateFetchControls();
      strip.innerHTML = '';
      const visibleRecords = mode === 'kafka' ? events : queueEvents;
      if (visibleRecords.length === 0) {
        strip.innerHTML = mode === 'kafka'
          ? '<span style="color:var(--text-muted); font-size:0.8rem;">No retained records.</span>'
          : '<span style="color:var(--text-muted); font-size:0.8rem;">Queue is empty — produce events to see messages.</span>';
      }
      visibleRecords.forEach(ev => {
        const cell = document.createElement('div');
        cell.className = 'log-cell';
        const markers = [];
        if (mode === 'kafka') {
          if (ev.off === offA) markers.push('<span style="color:var(--emerald)">▲A</span>');
          if (ev.off === offB) markers.push('<span style="color:var(--violet)">▲B</span>');
        }
        cell.innerHTML = `<span class="log-offset">off:${ev.off}</span><strong>${ev.label}</strong>${markers.length ? '<div style="font-size:0.65rem;margin-top:2px;">' + markers.join(' ') + '</div>' : ''}`;
        strip.appendChild(cell);
      });

      drawDiagram();
    }

    function updateCoordinatorOffset(group, committedVal) {
      if (group === 'billing') committedA = committedVal;
      if (group === 'analytics') committedB = committedVal;
      drawDiagram();
    }

    function pendingFor(group) {
      return group === 'A' ? pendingFetchA : pendingFetchB;
    }

    function setPendingFor(group, value) {
      if (group === 'A') pendingFetchA = value;
      else pendingFetchB = value;
    }

    function setPolling(group, value) {
      if (group === 'A') pollingA = value;
      else pollingB = value;
    }

    function groupOffset(group) { return group === 'A' ? offA : offB; }

    function completeKafkaFetch(group, offset, ev) {
      if (!alive || mode !== 'kafka') return;
      const color = group === 'A' ? P.emerald : P.violet;
      const consumerStart = group === 'A' ? [900, 48] : [900, 130];
      const brokerPoint = group === 'A' ? [732, 62] : [732, 102];
      // Processing is an explicit, visible step inside the consumer card.
      // The earlier 16px loop made the Process label too easy to miss.
      const processCenter = group === 'A' ? [1007, 48] : [1007, 130];
      const processPath = [consumerStart, [954, processCenter[1]], [1060, processCenter[1]], processCenter];
      const commitPath = group === 'A'
        ? [[1114, 48], [1138, 48], [1138, 250], [876, 250]]
        : [[1007, 164], [1007, 250], [876, 250]];
      const pending = pendingFor(group);
      if (!pending || pending.offset !== offset) return;
      if (pending.timerId) clearTimeout(pending.timerId);
      pending.timerId = null;
      pending.state = 'RESPONDING';
      renderLog();
      animatePacket(svg, [brokerPoint, consumerStart], color, 780, () => {
        if (!alive || mode !== 'kafka') return;
        const p = pendingFor(group);
        if (!p || p.offset !== offset) return;
        p.state = 'PROCESSING';
        renderLog();
        animatePacket(svg, processPath, P.amber, 1050, () => {
          if (!alive || mode !== 'kafka') return;
          if (group === 'A') offA = offset + 1;
          else offB = offset + 1;
          p.state = 'COMMITTING';
          renderLog();
          animatePacket(svg, commitPath, P.amber, group === 'A' ? 900 : 760, () => {
            if (!alive || mode !== 'kafka') return;
            if (group === 'A') committedA = offset + 1;
            else committedB = offset + 1;
            setPendingFor(group, null);
            setPolling(group, false);
            renderLog();
          }, { label: `OffsetCommit(${offset + 1})`, rawDuration: true });
        }, { label: `Process #${offset}`, rawDuration: true, labelFontSize: 10.2 });
      }, { label: `FetchResp #${offset} · ${ev.label}`, rawDuration: true });
    }

    function timeoutKafkaFetch(group, pending) {
      if (!alive || mode !== 'kafka' || pendingFor(group) !== pending || pending.state !== 'WAITING') return;
      pending.timerId = null;
      pending.state = 'EMPTY_RESPONSE';
      renderLog();
      const color = group === 'A' ? P.emerald : P.violet;
      const consumerPoint = group === 'A' ? [900, 48] : [900, 130];
      const brokerPoint = group === 'A' ? [732, 62] : [732, 102];
      animatePacket(svg, [brokerPoint, consumerPoint], color, 420, () => {
        if (!alive || mode !== 'kafka' || pendingFor(group) !== pending) return;
        pending.state = 'RETRYING';
        renderLog();
        issueKafkaFetch(group, true);
      }, { label: 'FetchResp Ø', rawDuration: true });
    }

    function issueKafkaFetch(group, isRetry = false) {
      if (!alive || mode !== 'kafka') return;
      let pending = pendingFor(group);
      if (!pending) {
        if (isRetry) return;
        const offset = groupOffset(group);
        pending = { offset, state: 'REQUESTING', timerId: null };
        setPendingFor(group, pending);
        setPolling(group, true);
      } else if (!isRetry || pending.state !== 'RETRYING') {
        return;
      }
      const offset = pending.offset;
      const brokerPoint = group === 'A' ? [732, 62] : [732, 102];
      const consumerPoint = group === 'A' ? [900, 48] : [900, 130];
      const color = group === 'A' ? P.emerald : P.violet;
      pending.state = 'REQUESTING';
      renderLog();
      animatePacket(svg, [consumerPoint, brokerPoint], color, 740, () => {
        if (!alive || mode !== 'kafka' || pendingFor(group) !== pending) return;
        const ev = events.find(e => e.off === offset);
        if (ev) {
          completeKafkaFetch(group, offset, ev);
        } else {
          pending.state = 'WAITING';
          pending.timerId = setTimeout(() => timeoutKafkaFetch(group, pending), scaledMs(getFetchWaitMs()));
          renderLog();
        }
      }, { label: `FetchReq #${offset}`, rawDuration: true });
    }

    document.getElementById('s3Produce').addEventListener('click', () => {
      if (producing || !alive) return;
      producing = true;
      const newOff = nextOffset;
      const label = `Order#${10 + newOff}`;

      animatePacket(svg, [[210, 64], [358, 64]], P.cyan, 820, () => {
        if (!alive) return;
        const newRecord = { off: newOff, label };
        events.push(newRecord);
        queueEvents.push({ ...newRecord });
        nextOffset++;
        renderLog();

        // A FetchRequest already waiting at the log end is satisfied by this append.
        if (pendingFetchA && pendingFetchA.state === 'WAITING' && pendingFetchA.offset === newOff) {
          completeKafkaFetch('A', newOff, events.find(e => e.off === newOff));
        }
        if (pendingFetchB && pendingFetchB.state === 'WAITING' && pendingFetchB.offset === newOff) {
          completeKafkaFetch('B', newOff, events.find(e => e.off === newOff));
        }

        animatePacket(svg, [[358, 100], [210, 100]], P.emerald, 760, () => {
          producing = false;
        }, { label: mode === 'kafka' ? `ACK(${newOff})` : 'ACK', rawDuration: true });
      }, { label, rawDuration: true });
    });

    document.getElementById('s3ReadA').addEventListener('click', () => {
      if (pollingA || !alive) return;
      if (mode === 'kafka') {
        issueKafkaFetch('A');
      } else {
        if (queueEvents.length === 0) return;
        pollingA = true;
        const popped = queueEvents.shift();
        renderLog();
        animatePacket(svg, [[732, 62], [900, 48]], P.emerald, 760, () => {
          pollingA = false;
          renderLog();
        }, { label: `${popped.label} (Gone)`, rawDuration: true });
      }
    });

    document.getElementById('s3ReadB').addEventListener('click', () => {
      if (pollingB || !alive) return;
      if (mode === 'kafka') {
        issueKafkaFetch('B');
      } else {
        if (queueEvents.length === 0) return;
        pollingB = true;
        const popped = queueEvents.shift();
        renderLog();
        animatePacket(svg, [[732, 102], [900, 130]], P.violet, 760, () => {
          pollingB = false;
          renderLog();
        }, { label: `${popped.label} (Gone)`, rawDuration: true });
      }
    });

    document.getElementById('s3RewindB').addEventListener('click', () => {
      if (mode !== 'kafka' || pollingB) return;
      offB = 0;
      renderLog();
    });

    const btnK = document.getElementById('s3ModeKafka');
    const btnQ = document.getElementById('s3ModeQueue');
    btnK.addEventListener('click', () => {
      if (pollingA || pollingB) return;
      mode = 'kafka';
      btnK.classList.add('active'); btnQ.classList.remove('active');
      renderLog();
    });
    btnQ.addEventListener('click', () => {
      if (pollingA || pollingB) return;
      mode = 'queue';
      btnQ.classList.add('active'); btnK.classList.remove('active');
      renderLog();
    });

    renderLog();
  }

  /* ==================== SLIDE 4 SIM ==================== */
  function initSlide4() {
    const svg = document.getElementById('s4Svg');
    const container = document.getElementById('s4PartitionsContainer');
    const keyInput = document.getElementById('s4KeyInput');
    const stickyBtn = document.getElementById('s4StickyBtn');
    const sendBtn = document.getElementById('s4SendBtn');
    const routeNote = document.getElementById('s4RouteNote');
    const setRouteNote = (text) => { if (routeNote) routeNote.textContent = text; };
    if (!svg || !container || !keyInput || !sendBtn) return;

    const P = getThemePalette();
    const { staticLayer } = ensureLayers(svg);

    let numPartitions = 3;
    let logs = [[], [], []];
    let stickyMode = false;
    let savedKeyText = keyInput.value;
    let stickyPartition = 0;
    let stickyBatchCount = 0;
    const STICKY_BATCH_SIZE = 3;
    let totalSent = 0;
    let alive = true;
    registerCleanup(() => { alive = false; });

    function truncateLabel(str, maxLen = 14) {
      return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
    }

    function keyStyle(key, isSticky) {
      if (isSticky || key === null) return { cls: 'key-none', color: P.amber };
      if (key === 'user-A') return { cls: 'key-a', color: P.cyan };
      if (key === 'user-B') return { cls: 'key-b', color: P.emerald };
      if (key === 'user-C') return { cls: 'key-c', color: P.violet };
      const palette = [
        { cls: 'key-a', color: P.cyan },
        { cls: 'key-b', color: P.emerald },
        { cls: 'key-c', color: P.violet }
      ];
      return palette[simpleHash(key) % palette.length];
    }

    function updateLivePreview() {
      const raw = keyInput.value;
      const useSticky = stickyMode || raw.length === 0;
      if (useSticky) {
        const target = stickyPartition % numPartitions;
        setRouteNote(`null key → Sticky P${target} (${stickyBatchCount}/${STICKY_BATCH_SIZE})`);
      } else {
        const hash = simpleHash(raw);
        const target = hash % numPartitions;
        const shortKey = truncateLabel(raw, 16);
        setRouteNote(`hash ${hash} % ${numPartitions} = P${target}`);
      }
    }

    function setStickyMode(enabled) {
      stickyMode = enabled;
      if (stickyBtn) {
        stickyBtn.classList.toggle('active', stickyMode);
        stickyBtn.setAttribute('aria-pressed', stickyMode ? 'true' : 'false');
      }
      if (stickyMode) {
        if (keyInput.value.length > 0) savedKeyText = keyInput.value;
        keyInput.value = '';
        keyInput.disabled = true;
        keyInput.placeholder = 'null — Sticky Partitioner active';
      } else {
        keyInput.disabled = false;
        keyInput.placeholder = 'Type any key (empty = Sticky)...';
        if (keyInput.value.length === 0 && savedKeyText) {
          keyInput.value = savedKeyText;
        }
        keyInput.focus();
      }
      updateLivePreview();
    }

    function drawRouterDiagram() {
      staticLayer.innerHTML = '';
      const subText = (stickyMode || keyInput.value.length === 0)
        ? `Sticky (batch ${STICKY_BATCH_SIZE})`
        : 'Murmur2(key) % N';
      drawNode(staticLayer, 20, 102, 136, 76, 'Producer', subText, P.cyan, P.bgCard);

      const ys = numPartitions === 3 ? [46, 140, 234] : [34, 105, 176, 247];
      ys.forEach((y, idx) => {
        drawLine(staticLayer, 156, 140, 310, y, P.lineNeutral(0.45));
        drawNode(staticLayer, 310, y - 22, 146, 44, `Partition ${idx}`, `${logs[idx].length} events`, P.emerald, P.bgCard);
      });
    }

    function renderPartitions() {
      container.innerHTML = '';
      logs.forEach((arr, idx) => {
        const row = document.createElement('div');
        row.className = 'partition-row';
        row.innerHTML = `
          <div class="partition-label">Partition ${idx}<div style="font-size:0.68rem; color:var(--text-muted)">LEO: ${arr.length}</div></div>
          <div class="log-strip">
            ${arr.length === 0 ? '<span style="font-size:0.75rem; color:var(--text-muted)">Empty</span>' : arr.map(item => {
              const displayKey = item.isSticky ? 'null' : item.key;
              const safeFull = escapeHtml(displayKey);
              const safeShort = escapeHtml(truncateLabel(displayKey, 14));
              return `
                <div class="log-cell ${keyStyle(item.isSticky ? null : item.key, item.isSticky).cls}" title="${safeFull}${item.hash !== null ? ' (murmur2=' + item.hash + ')' : ' (Sticky Partitioner)'}">
                  <span class="log-offset">off:${item.off}</span>
                  <strong>${safeShort}</strong>
                  <div style="font-size:0.68rem; opacity:0.85">#${item.seq}</div>
                </div>
              `;
            }).join('')}
          </div>
        `;
        container.appendChild(row);
      });
      document.getElementById('s4TotalCount').textContent = `${totalSent} messages`;
      updateLivePreview();
      drawRouterDiagram();
    }

    function sendCurrentEvent() {
      if (!alive) return;
      const rawKey = keyInput.value;
      const isSticky = stickyMode || rawKey.length === 0;
      totalSent++;
      const seq = totalSent;

      let target;
      let hashVal = null;
      let pktLabel;

      if (isSticky) {
        target = stickyPartition % numPartitions;
        stickyBatchCount++;
        pktLabel = 'null (Sticky)';
        setRouteNote(`null → Sticky P${target} (batch ${stickyBatchCount}/${STICKY_BATCH_SIZE})`);
        if (stickyBatchCount >= STICKY_BATCH_SIZE) {
          stickyPartition = (stickyPartition + 1) % numPartitions;
          stickyBatchCount = 0;
        }
      } else {
        hashVal = simpleHash(rawKey);
        target = hashVal % numPartitions;
        pktLabel = truncateLabel(rawKey, 14);
        setRouteNote(`murmur2("${truncateLabel(rawKey, 12)}") = ${hashVal} % ${numPartitions} → P${target}`);
      }

      const ys = numPartitions === 3 ? [46, 140, 234] : [34, 105, 176, 247];
      const st = keyStyle(isSticky ? null : rawKey, isSticky);
      animatePacket(svg, [[156, 140], [310, ys[target]]], st.color, 520, () => {
        if (!alive) return;
        const off = logs[target].length;
        logs[target].push({ off, key: isSticky ? 'null' : rawKey, isSticky, hash: hashVal, seq });
        renderPartitions();
        animatePacket(svg, [[310, ys[target]], [156, 140]], P.emerald, 380, null, { label: `ACK P${target}@${off}`, rawDuration: true });
      }, { label: pktLabel, rawDuration: true });
    }

    sendBtn.addEventListener('click', sendCurrentEvent);

    keyInput.addEventListener('input', () => {
      savedKeyText = keyInput.value;
      updateLivePreview();
      drawRouterDiagram();
    });

    keyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendCurrentEvent();
      }
    });

    if (stickyBtn) {
      stickyBtn.addEventListener('click', () => {
        setStickyMode(!stickyMode);
        drawRouterDiagram();
      });
    }

    function setPartitions(n) {
      const previousCount = numPartitions;
      if (n > previousCount) {
        // Kafka partition expansion does not move or delete existing records.
        logs = logs.concat(Array.from({ length: n - previousCount }, () => []));
      } else if (n < previousCount) {
        // Kafka does not support reducing a topic's partition count; keep the demo from implying it does.
        setRouteNote('Kafka does not support decreasing a topic partition count.');
        return;
      }
      numPartitions = n;
      stickyPartition = stickyPartition % n;
      stickyBatchCount = 0;
      document.getElementById('s4P3').classList.toggle('active', n === 3);
      document.getElementById('s4P4').classList.toggle('active', n === 4);
      renderPartitions();
      setRouteNote(`Expanded to ${n} partitions; existing records remain in place, new keys use the new partition count.`);
    }

    document.getElementById('s4P3').addEventListener('click', () => setPartitions(3));
    document.getElementById('s4P4').addEventListener('click', () => setPartitions(4));

    renderPartitions();
  }

  /* ==================== SLIDE 5 SIM ==================== */
  function initSlide5() {
    const svg = document.getElementById('s5Svg');
    if (!svg) return;

    const P = getThemePalette();
    const { staticLayer } = ensureLayers(svg);

    let consumersA = ['C1', 'C2'];
    let showGroupB = false;
    let rebalances = 0;
    let processed = 0;
    const groupAOffsets = [0, 0, 0, 0];
    const groupBOffsets = [0, 0, 0, 0];
    let animationPaused = false;
    let alive = true;
    const localTimers = new Set();
    registerCleanup(() => {
      alive = false;
      localTimers.forEach(entry => {
        entry.cancelled = true;
        if (entry.id !== null) clearTimeout(entry.id);
        entry.id = null;
      });
      localTimers.clear();
    });

    // One pause controller is shared by every packet in this slide, so the dot,
    // its label, and all simultaneous consumer-group fetches freeze together.
    const pauseController = { isPaused: () => animationPaused };

    // Slide-local timers preserve their remaining delay while paused, just like
    // a video timeline. They also respect the deck-wide 0.25x / 0.5x / 1x / 1.5x speed.
    function scheduleSlide5(fn, delayMs) {
      const entry = {
        id: null,
        remaining: scaledMs(delayMs),
        startedAt: 0,
        cancelled: false
      };
      const remove = () => localTimers.delete(entry);
      const arm = () => {
        if (entry.cancelled || animationPaused || !alive) return;
        entry.startedAt = performance.now();
        entry.id = setTimeout(() => {
          entry.id = null;
          if (entry.cancelled || !alive) return;
          remove();
          if (animationPaused) return;
          fn();
        }, entry.remaining);
      };
      entry.pause = () => {
        if (entry.id !== null) {
          clearTimeout(entry.id);
          entry.id = null;
          entry.remaining = Math.max(0, entry.remaining - (performance.now() - entry.startedAt));
        }
      };
      entry.resume = arm;
      entry.cancel = () => {
        entry.cancelled = true;
        if (entry.id !== null) clearTimeout(entry.id);
        entry.id = null;
        remove();
      };
      localTimers.add(entry);
      arm();
      return entry;
    }

    function setAnimationPaused(value) {
      if (animationPaused === value) return;
      animationPaused = value;
      localTimers.forEach(entry => {
        if (animationPaused) entry.pause();
        else entry.resume();
      });
      pauseBtn.textContent = animationPaused ? '▶ Resume Animation' : '⏸ Pause Animation';
      pauseBtn.setAttribute('aria-pressed', animationPaused ? 'true' : 'false');
      pauseBtn.classList.toggle('active', animationPaused);
    }

    function computeAssignments(list) {
      const map = Array.from({ length: list.length }, () => []);
      for (let p = 0; p < 4; p++) {
        if (list.length > 0) map[p % list.length].push(p);
      }
      return map;
    }

    function groupBRoute(consumerY, partitionY) {
      // Route above/below Group A's consumer cards. Group B must not appear
      // to fetch through Group A's consumer processes.
      const outerLaneY = consumerY < 170 ? 16 : 322;
      return [[880, consumerY], [838, consumerY], [838, outerLaneY], [258, outerLaneY], [240, partitionY]];
    }

    function draw() {
      staticLayer.innerHTML = '';
      const partYs = [52, 128, 204, 280];

      partYs.forEach((y, p) => {
        drawNode(staticLayer, 50, y - 24, 190, 48, `Topic Partition ${p}`, `Leader: Broker ${(p % 3) + 1}`, P.cyan, P.bgCard);
      });

      const assignA = computeAssignments(consumersA);
      const stepA = 280 / Math.max(1, consumersA.length);
      consumersA.forEach((name, idx) => {
        const cy = 35 + stepA * idx + stepA / 2;
        const owned = assignA[idx];
        const isIdle = owned.length === 0;
        owned.forEach(p => drawLine(staticLayer, 240, partYs[p], 560, cy, P.tintEmerald(0.55)));
        drawNode(
          staticLayer, 560, cy - 23, 215, 46,
          `Group A · ${name}`,
          isIdle ? 'IDLE (No Partition)' : `Owns: ${owned.map(x => 'P' + x).join(', ')}`,
          isIdle ? P.amber : P.emerald,
          isIdle ? P.tintAmber(0.14) : P.bgCard
        );
      });

      if (showGroupB) {
        const consumersB = ['Analytics-1', 'Analytics-2'];
        const assignB = computeAssignments(consumersB);
        consumersB.forEach((name, idx) => {
          const cy = idx === 0 ? 105 : 235;
          const owned = assignB[idx];
          owned.forEach(p => {
            const route = groupBRoute(cy, partYs[p]);
            const d = route.map((point, pointIndex) => `${pointIndex === 0 ? 'M' : 'L'} ${point[0]} ${point[1]}`).join(' ');
            staticLayer.appendChild(svgEl('path', {
              d, fill: 'none', stroke: P.tintViolet(0.55), 'stroke-width': 1.7,
              'stroke-dasharray': '5 4', opacity: 0.95
            }));
          });
          drawNode(staticLayer, 880, cy - 25, 225, 50, `Group B · ${name}`,
            `Independent Copy: ${owned.map(x => 'P' + x).join(', ')}`, P.violet, P.bgCard);
        });
      } else {
        drawNode(staticLayer, 880, 125, 225, 80, '2nd Consumer Group', 'Click "Toggle 2nd Group" for Pub/Sub', P.textMuted, P.bgCard2);
      }

      const active = assignA.filter(a => a.length > 0).length;
      const idle = consumersA.length - active;
      document.getElementById('s5ActiveCount').textContent = active;
      document.getElementById('s5IdleCount').textContent = idle;
      document.getElementById('s5RebalCount').textContent = rebalances;
    }

    function triggerRebalance(reason) {
      rebalances++;
      const badge = document.getElementById('s5RebalanceBadge');
      badge.textContent = `⚡ Reassignment demo: ${reason}`;
      badge.className = 'badge badge-amber';
      draw();
      scheduleSlide5(() => {
        if (!alive) return;
        badge.textContent = `Stable · ${consumersA.length} Consumer(s)`;
        badge.className = 'badge badge-cyan';
      }, 1400);
    }

    function tickStream() {
      if (!alive || animationPaused) return;
      const p = Math.floor(Math.random() * 4);
      const partYs = [52, 128, 204, 280];
      const targetIdx = p % consumersA.length;
      const stepA = 280 / consumersA.length;
      const cy = 35 + stepA * targetIdx + stepA / 2;

      // Request travels consumer -> partition leader; response returns only after
      // the request reaches the partition. The entire packet group is pause-aware.
      const offsetA = groupAOffsets[p];
      animatePacket(svg, [[560, cy], [240, partYs[p]]], P.emerald, 860, () => {
        if (!alive) return;
        animatePacket(svg, [[240, partYs[p]], [560, cy]], P.emerald, 940, () => {
          if (!alive) return;
          groupAOffsets[p] = offsetA + 1;
          processed++;
          document.getElementById('s5Processed').textContent = processed;
        }, { label: `FetchResp P${p} #${offsetA}`, rawDuration: true, pauseController });
      }, { label: `FetchReq P${p} #${offsetA}`, rawDuration: true, pauseController });

      // Group B has its own offset and independently fetches the same partition.
      if (showGroupB) {
        const cyB = (p % 2 === 0) ? 105 : 235;
        const offsetB = groupBOffsets[p];
        const routeB = groupBRoute(cyB, partYs[p]);
        animatePacket(svg, routeB, P.violet, 900, () => {
          if (!alive) return;
          animatePacket(svg, [...routeB].reverse(), P.violet, 980, () => {
            if (!alive) return;
            groupBOffsets[p] = offsetB + 1;
          }, { label: `FetchResp P${p} #${offsetB}`, rawDuration: true, pauseController });
        }, { label: `FetchReq P${p} #${offsetB}`, rawDuration: true, pauseController });
      }

      // Leave enough space for the request and response to be read clearly.
      scheduleSlide5(tickStream, 2350);
    }

    const addBtn = document.getElementById('s5AddC');
    const killBtn = document.getElementById('s5KillC');
    const groupBtn = document.getElementById('s5ToggleGroup2');
    const pauseBtn = document.getElementById('s5ToggleStream');

    addBtn.addEventListener('click', () => {
      if (consumersA.length >= 6) return;
      consumersA.push(`C${consumersA.length + 1}`);
      triggerRebalance('Consumer Joined');
    });

    killBtn.addEventListener('click', () => {
      if (consumersA.length <= 1) return;
      consumersA.pop();
      triggerRebalance('Consumer Left / Heartbeat Timeout');
    });

    groupBtn.addEventListener('click', () => {
      showGroupB = !showGroupB;
      draw();
    });

    pauseBtn.addEventListener('click', () => setAnimationPaused(!animationPaused));

    draw();
    pauseBtn.textContent = '⏸ Pause Animation';
    pauseBtn.setAttribute('aria-pressed', 'false');
    scheduleSlide5(tickStream, 800);
  }

  /* ==================== SLIDE 6 SIM ==================== */
  function initSlide6() {
    const acksButtons = Array.from(document.querySelectorAll('#s6AcksGroup button[data-acks]'));
    const wireSvg = document.getElementById('s6WireSvg');

    const writeBtn = document.getElementById('s6WriteBtn');
    const crashB1Btn = document.getElementById('s6CrashB1');
    const crashB2Btn = document.getElementById('s6CrashB2');
    const recoverBtn = document.getElementById('s6RecoverAll');
    const replicaFetchWaitInput = document.getElementById('s6ReplicaFetchWait');
    const getReplicaFetchWaitMs = () => {
      const value = Number(replicaFetchWaitInput && replicaFetchWaitInput.value);
      return Number.isFinite(value) ? Math.min(29999, Math.max(1, value)) : 500;
    };

    if (!wireSvg || !writeBtn) return;

    const { staticLayer } = ensureLayers(wireSvg);

    // Slide 6 is a teaching animation: make each packet take longer to travel
    // so protocol labels can be followed, even at the deck's slowest speed.
    const animateS6Packet = (points, color, duration, onDone = null, opts = {}) =>
      animatePacket(wireSvg, points, color, Math.round(duration * 1.75), onDone, opts);

    const MIN_ISR = 2;
    const LEADER_CENTER_Y = 160;
    const FOLLOWER_SLOTS_Y = [82, 238]; // Fixed visual slot centers for the 2 non-leader brokers

    let currentAcks = 'all';
    let producerStatus = { text: 'Ready to send', tone: 'muted' };
    let brokers = [
      { id: 1, up: true, role: 'LEADER', leo: 10, hw: 10 },
      { id: 2, up: true, role: 'FOLLOWER (ISR)', leo: 10, hw: 10 },
      { id: 3, up: true, role: 'FOLLOWER (ISR)', leo: 10, hw: 10 }
    ];
    let inFlight = null;
    let lastWrite = null;
    // Each follower can have only one FetchRequest outstanding to its current leader.
    // The next Produce cycle reuses this request instead of issuing a duplicate.
    const followerFetchOutstanding = new Map();
    const followerFetchTimers = new Map();
    const followerFetchStates = new Map();
    function clearFollowerFetchTimer(brokerId) {
      const timerId = followerFetchTimers.get(brokerId);
      if (timerId) clearTimeout(timerId);
      followerFetchTimers.delete(brokerId);
    }
    function clearAllFollowerFetchTimers() {
      Array.from(followerFetchTimers.keys()).forEach(clearFollowerFetchTimer);
    }
    // Records above the high watermark are not yet committed/visible. Keep their
    // write objects so a later leader failure can report an acknowledged data loss.
    let uncommittedWrites = [];
    let alive = true;
    registerCleanup(() => {
      alive = false;
      clearAllFollowerFetchTimers();
    });

    function getLeader() {
      return brokers.find(b => b.up && b.role === 'LEADER') || null;
    }

    function getIsrBrokers() {
      return brokers.filter(b => b.up && (b.role === 'LEADER' || b.role === 'FOLLOWER (ISR)'));
    }

    function advanceHighWatermarkIfAllowed(leader) {
      if (!leader || !leader.up || leader.role !== 'LEADER') return false;
      const isr = getIsrBrokers();
      // Kafka 4.4/KIP-966: HW cannot advance below min.insync.replicas,
      // even if the producer chose acks=1 or acks=0.
      if (isr.length < MIN_ISR) return false;
      const replicatedBoundary = Math.min(...isr.map(replica => replica.leo));
      if (replicatedBoundary > leader.hw) {
        // The leader advances HW when ISR progress permits. Followers learn the
        // new HW from a later FetchResponse; do not update their HW instantaneously.
        leader.hw = replicatedBoundary;
        // Offsets below HW are now committed/visible; discard their pending-loss tracking.
        uncommittedWrites = uncommittedWrites.filter(write => write.offset >= replicatedBoundary);
        return true;
      }
      return false;
    }

    function formatLostWriteStatus(writeObj) {
      if (writeObj.acks === '0') {
        return `⚠️ Outcome unknown to producer for #${writeObj.offset} · acks=0 (no ACK)`;
      }
      if (writeObj.acks === '1') {
        return writeObj.ackDelivered
          ? `⚠️ ACK #${writeObj.offset} · DATA LOST`
          : `⚠️ DATA LOSS #${writeObj.offset} · ACK PENDING`;
      }
      return `⚠️ Uncommitted write #${writeObj.offset} · outcome depends on elected replica`;
    }

    // Bind every non-leader broker to its FIXED visual slot Y BEFORE filtering b.up
    // so crashing Broker 2 (or Broker 1 after failover) never sends animations to the dead slot.
    function getFollowerSlots(leader) {
      const leaderId = leader ? leader.id : 1;
      return brokers
        .filter(b => b.id !== leaderId)
        .map((broker, idx) => ({
          broker,
          y: FOLLOWER_SLOTS_Y[idx]
        }));
    }

    function followerRequestPath(slot) {
      const isTop = slot.y < LEADER_CENTER_Y;
      return {
        request: [[706, slot.y + 18], [580, isTop ? 150 : 206]],
        response: [[580, isTop ? 130 : 186], [706, slot.y - 18]]
      };
    }

    function registerFollowerFetchWait(slot, offset, leaderId) {
      if (!alive || !slot.broker.up) return;
      clearFollowerFetchTimer(slot.broker.id);
      followerFetchOutstanding.set(slot.broker.id, offset);
      followerFetchStates.set(slot.broker.id, 'WAITING');
      updateClusterStatus();
      let timerId = null;
      timerId = setTimeout(() => {
        if (!alive || followerFetchTimers.get(slot.broker.id) !== timerId) return;
        followerFetchTimers.delete(slot.broker.id);
        const activeLeader = getLeader();
        if (!slot.broker.up || !activeLeader || activeLeader.id !== leaderId || followerFetchOutstanding.get(slot.broker.id) !== offset) return;
        // The broker's long-poll completes with a successful FetchResponse whose
        // records payload is empty. The response still carries the leader's HW.
        // Capture the HW at response creation; the follower applies it only when
        // this response reaches the broker.
        followerFetchOutstanding.delete(slot.broker.id);
        followerFetchStates.set(slot.broker.id, 'EMPTY_RESPONSE');
        updateClusterStatus();
        const responseHighWatermark = activeLeader.hw;
        const path = followerRequestPath(slot);
        const P = getThemePalette();
        animateS6Packet(path.response, P.amber, 340, () => {
          const currentLeader = getLeader();
          if (!alive || !slot.broker.up || !currentLeader || currentLeader.id !== leaderId) return;
          slot.broker.hw = Math.max(slot.broker.hw, responseHighWatermark);
          followerFetchStates.set(slot.broker.id, 'EMPTY_RESPONSE');
          updateClusterStatus();
          followerFetchStates.set(slot.broker.id, 'REQUEST_IN_FLIGHT');
          sendFollowerFetch(slot, offset, leaderId);
        }, { label: `FetchResp Ø · HW=${responseHighWatermark}`, rawDuration: true });
      }, scaledMs(getReplicaFetchWaitMs()));
      followerFetchTimers.set(slot.broker.id, timerId);
    }

    function sendFollowerFetch(slot, offset, leaderId, onArrived = null) {
      if (!alive || !slot.broker.up) return;
      const activeLeader = getLeader();
      if (!activeLeader || activeLeader.id !== leaderId) return;
      clearFollowerFetchTimer(slot.broker.id);
      followerFetchStates.set(slot.broker.id, 'REQUEST_IN_FLIGHT');
      updateClusterStatus();
      const path = followerRequestPath(slot);
      const P = getThemePalette();
      animateS6Packet(path.request, P.violet, 340, () => {
        const currentLeader = getLeader();
        if (!alive || !slot.broker.up || !currentLeader || currentLeader.id !== leaderId) return;
        if (onArrived) onArrived();
        if (inFlight && !inFlight.completed && inFlight.leaderId === leaderId && inFlight.offset === offset && typeof inFlight.onFollowerReady === 'function') {
          inFlight.onFollowerReady(slot);
        } else {
          registerFollowerFetchWait(slot, offset, leaderId);
        }
      }, { label: `FetchReq #${offset}`, rawDuration: true });
    }

    function setProducerStatus(text, tone = 'muted') {
      producerStatus = { text, tone };
      drawWireDiagram();
    }

    function updateCrashButtons() {
      const b1 = brokers.find(b => b.id === 1);
      const b2 = brokers.find(b => b.id === 2);
      if (crashB1Btn && b1) {
        if (b1.up) {
          crashB1Btn.textContent = b1.role === 'LEADER' ? '💥 Crash Broker 1 (Leader)' : '💥 Crash Broker 1';
          crashB1Btn.className = 'btn btn-rose';
        } else {
          crashB1Btn.textContent = '🔧 Restart Broker 1';
          crashB1Btn.className = 'btn btn-emerald';
        }
      }
      if (crashB2Btn && b2) {
        if (b2.up) {
          crashB2Btn.textContent = b2.role === 'LEADER' ? '💥 Crash Broker 2 (Leader)' : '💥 Crash Broker 2';
          crashB2Btn.className = 'btn btn-amber';
        } else {
          crashB2Btn.textContent = '🔧 Restart Broker 2';
          crashB2Btn.className = 'btn btn-emerald';
        }
      }
    }

    function addArrowMarker(defs, id, color) {
      const marker = svgEl('marker', {
        id,
        viewBox: '0 0 10 10',
        refX: '8.5',
        refY: '5',
        markerWidth: '6.5',
        markerHeight: '6.5',
        orient: 'auto'
      });
      marker.appendChild(svgEl('path', { d: 'M0,1 L9,5 L0,9 z', fill: color }));
      defs.appendChild(marker);
    }

    function drawPill(parent, x, y, w, h, text, stroke, textColor, P) {
      parent.appendChild(svgEl('rect', {
        x, y, width: w, height: h, rx: 7,
        fill: P.canvasBg,
        stroke,
        'stroke-width': 1.3
      }));
      const t = svgEl('text', {
        x: x + w / 2,
        y: y + h / 2 + 4.5,
        'text-anchor': 'middle',
        fill: textColor,
        'font-size': 12,
        'font-weight': 700,
        'font-family': 'var(--font-mono)'
      });
      t.textContent = text;
      parent.appendChild(t);
    }

    function toneToColor(tone, P) {
      if (tone === 'emerald') return P.emerald;
      if (tone === 'amber') return P.amber;
      if (tone === 'rose') return P.rose;
      if (tone === 'cyan') return P.cyan;
      return P.textMuted;
    }

    function drawWireDiagram() {
      const P = getThemePalette();
      staticLayer.innerHTML = '';

      const leader = getLeader();
      const followerSlots = getFollowerSlots(leader);

      const ackStroke = currentAcks === '0' ? P.rose : currentAcks === '1' ? P.amber : P.emerald;
      const ackWireLabel = currentAcks === '0' ? 'No ACK' : 'ACK';

      const defs = svgEl('defs');
      addArrowMarker(defs, 's6ArrCyan', P.cyan);
      addArrowMarker(defs, 's6ArrAmber', P.amber);
      addArrowMarker(defs, 's6ArrViolet', P.violet);
      addArrowMarker(defs, 's6ArrAck', ackStroke);
      staticLayer.appendChild(defs);

      // Producer -> Leader: Produce #N
      const prodLine = drawLine(staticLayer, 206, 134, 356, 134, P.cyan, false);
      prodLine.setAttribute('stroke-width', '2.4');
      prodLine.setAttribute('marker-end', 'url(#s6ArrCyan)');
      drawLabel(staticLayer, 281, 121, 'Produce #N', P.cyan, 11);

      // Leader -> Producer: ACK
      const ackLine = drawLine(
        staticLayer,
        356, 188, 206, 188,
        currentAcks === '0' ? P.tintRose(0.35) : ackStroke,
        true
      );
      ackLine.setAttribute('stroke-width', '2.2');
      if (currentAcks !== '0') ackLine.setAttribute('marker-end', 'url(#s6ArrAck)');
      drawLabel(staticLayer, 281, 208, ackWireLabel, ackStroke, 10.8);

      // Leader/follower request and response paths; protocol names and offsets stay on moving packets
      followerSlots.forEach(slot => {
        const f = slot.broker;
        const fy = slot.y;
        const isTop = fy < LEADER_CENTER_Y;
        const aliveLink = Boolean(leader && f.up);

        const syncStartY = isTop ? 130 : 186;
        const syncEndY = fy - 18;
        const fetchStartY = fy + 18;
        const fetchEndY = isTop ? 150 : 206;

        // Leader -> Follower wire
        const syncLine = drawLine(
          staticLayer,
          580, syncStartY, 706, syncEndY,
          aliveLink ? P.amber : P.tintRose(0.3),
          !aliveLink
        );
        syncLine.setAttribute('stroke-width', '2.2');
        if (aliveLink) syncLine.setAttribute('marker-end', 'url(#s6ArrAmber)');

        // Follower -> Leader wire
        const fetchLine = drawLine(
          staticLayer,
          706, fetchStartY, 580, fetchEndY,
          aliveLink ? P.violet : P.tintRose(0.24),
          true
        );
        fetchLine.setAttribute('stroke-width', '2.2');
        if (aliveLink) fetchLine.setAttribute('marker-end', 'url(#s6ArrViolet)');
      });

      // Producer Node (left)
      const pStatusColor = toneToColor(producerStatus.tone, P);
      const prodBorder = producerStatus.tone === 'rose'
        ? P.rose
        : producerStatus.tone === 'emerald'
          ? P.emerald
          : producerStatus.tone === 'amber'
            ? P.amber
            : P.cyan;

      const prodGroup = svgEl('g');
      prodGroup.appendChild(svgEl('rect', {
        x: 22, y: 92, width: 184, height: 136, rx: 14,
        fill: P.bgCard2,
        stroke: prodBorder,
        'stroke-width': 2.2
      }));
      const pTitle = svgEl('text', {
        x: 114, y: 126, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 15, 'font-weight': 700
      });
      pTitle.textContent = 'Producer';
      prodGroup.appendChild(pTitle);

      drawPill(prodGroup, 58, 142, 112, 28, `ack ${currentAcks}`, ackStroke, ackStroke, P);

      const pSub = svgEl('text', {
        x: 114, y: 190, 'text-anchor': 'middle',
        fill: pStatusColor, 'font-size': 9.1, 'font-weight': 700, 'font-family': 'var(--font-mono)'
      });
      // Keep long failover messages inside the producer card. The full state
      // remains available as a title/accessible label; the card shows two concise lines.
      const statusText = String(producerStatus.text);
      let statusLines;
      const lostAck = statusText.match(/ACK #(\d+) · DATA LOST/i);
      const pendingLoss = statusText.match(/DATA LOSS #(\d+)/i);
      const unknownOutcome = statusText.match(/Outcome unknown to producer for #(\d+)/i);
      const uncommittedWrite = statusText.match(/Uncommitted write #(\d+)/i);
      const unconfirmedAllAck = statusText.match(/Write #(\d+) met ISR condition/i);
      const beforeAppend = statusText.match(/Leader failed before append.*?#(\d+)/i);
      if (lostAck) statusLines = [`ACK #${lostAck[1]} · DATA LOST`, 'not on elected leader'];
      else if (pendingLoss) statusLines = [`DATA LOSS #${pendingLoss[1]}`, 'leader ACK pending'];
      else if (unknownOutcome) statusLines = ['Outcome unknown · acks=0', `record #${unknownOutcome[1]} · no ACK`];
      else if (uncommittedWrite) statusLines = [`Uncommitted #${uncommittedWrite[1]} · no ACK`, 'outcome depends on new leader'];
      else if (unconfirmedAllAck) statusLines = [`Write #${unconfirmedAllAck[1]} · ISR condition met`, 'producer ACK unconfirmed'];
      else if (beforeAppend) statusLines = [`Leader failed before append`, `write #${beforeAppend[1]} · no ACK`];
      else {
        const words = statusText.split(/\s+/);
        statusLines = [''];
        words.forEach(word => {
          const current = statusLines[statusLines.length - 1];
          if ((current + (current ? ' ' : '') + word).length > 25 && statusLines.length < 2) statusLines.push(word);
          else if ((current + (current ? ' ' : '') + word).length <= 25) statusLines[statusLines.length - 1] = current ? `${current} ${word}` : word;
        });
        statusLines = statusLines.slice(0, 2);
      }
      statusLines.filter(Boolean).forEach((line, idx) => {
        const span = svgEl('tspan', { x: 114, dy: idx === 0 ? 0 : 13 });
        span.textContent = line;
        pSub.appendChild(span);
      });
      pSub.setAttribute('aria-label', statusText);
      pSub.setAttribute('title', statusText);
      prodGroup.appendChild(pSub);

      const pHint = svgEl('text', {
        x: 114, y: 222, 'text-anchor': 'middle',
        fill: P.textMuted, 'font-size': 9.8, 'font-family': 'var(--font-mono)'
      });
      pHint.textContent = 'Partition 0 Client';
      prodGroup.appendChild(pHint);
      staticLayer.appendChild(prodGroup);

      // Leader Node (center)
      const leaderUnreplicated = Boolean(leader && leader.leo > leader.hw);
      const leaderStroke = !leader ? P.rose : (leaderUnreplicated ? P.amber : P.emerald);
      const leaderFill = !leader ? P.tintRose(0.12) : P.bgCard;

      const lGroup = svgEl('g');
      lGroup.appendChild(svgEl('rect', {
        x: 360, y: 80, width: 220, height: 160, rx: 15,
        fill: leaderFill,
        stroke: leaderStroke,
        'stroke-width': 2.5
      }));

      const lRole = svgEl('text', {
        x: 470, y: 109, 'text-anchor': 'middle',
        fill: leader ? P.emerald : P.rose,
        'font-size': 12.2, 'font-weight': 800, 'font-family': 'var(--font-mono)'
      });
      lRole.textContent = leader ? `BROKER ${leader.id} · LEADER` : 'NO LEADER!';
      lGroup.appendChild(lRole);

      const lTitle = svgEl('text', {
        x: 470, y: 135, 'text-anchor': 'middle',
        fill: P.text, 'font-size': 15, 'font-weight': 700
      });
      lTitle.textContent = leader ? 'Partition 0 Log' : 'Cluster Unavailable';
      lGroup.appendChild(lTitle);

      drawPill(lGroup, 378, 152, 86, 32, `LEO: ${leader ? leader.leo : '-'}`, P.cyan, P.cyan, P);
      drawPill(lGroup, 476, 152, 86, 32, `HW: ${leader ? leader.hw : '-'}`, P.emerald, P.emerald, P);

      const lStatus = svgEl('text', {
        x: 470, y: 214, 'text-anchor': 'middle',
        fill: leaderUnreplicated ? P.amber : P.textMuted,
        'font-size': 10.8, 'font-weight': 600, 'font-family': 'var(--font-mono)'
      });
      lStatus.textContent = !leader
        ? 'All brokers offline'
        : leaderUnreplicated
          ? 'LEO > HW · replicating…'
          : 'All ISRs caught up ✓';
      lGroup.appendChild(lStatus);
      staticLayer.appendChild(lGroup);

      // Follower Nodes (right, in fixed vertical slots)
      followerSlots.forEach(slot => {
        const f = slot.broker;
        const top = slot.y - 58;
        const fGroup = svgEl('g');

        const rect = svgEl('rect', {
          x: 710, y: top, width: 228, height: 116, rx: 14,
          fill: f.up ? P.bgCard : P.tintRose(0.11),
          stroke: f.up ? P.emerald : P.rose,
          'stroke-width': 2.2
        });
        if (!f.up) rect.setAttribute('stroke-dasharray', '6 4');
        fGroup.appendChild(rect);

        const fRole = svgEl('text', {
          x: 824, y: top + 28, 'text-anchor': 'middle',
          fill: f.up ? P.text : P.rose,
          'font-size': 12.2, 'font-weight': 800, 'font-family': 'var(--font-mono)'
        });
        fRole.textContent = f.up
          ? (f.role === 'RECOVERING' ? `BROKER ${f.id} · RECOVERING` : `BROKER ${f.id} · FOLLOWER (ISR)`)
          : `BROKER ${f.id} · OFFLINE 💥`;
        fGroup.appendChild(fRole);

        if (f.up) {
          drawPill(fGroup, 730, top + 42, 88, 30, `LEO: ${f.leo}`, P.cyan, P.cyan, P);
          drawPill(fGroup, 830, top + 42, 88, 30, `HW: ${f.hw}`, P.emerald, P.emerald, P);

          const fSub = svgEl('text', {
            x: 824, y: top + 96, 'text-anchor': 'middle',
            fill: f.leo > f.hw ? P.violet : P.textMuted,
            'font-size': 10.6, 'font-weight': 600, 'font-family': 'var(--font-mono)'
          });
          const fetchState = followerFetchStates.get(f.id);
          const pendingOffset = followerFetchOutstanding.get(f.id);
          fSub.textContent = f.role === 'RECOVERING'
            ? 'Catching up · outside ISR'
            : (fetchState === 'EMPTY_RESPONSE' ? 'Empty records · HW included'
              : (fetchState === 'REQUEST_IN_FLIGHT' ? `FetchReq(${f.leo}) in flight`
                : (fetchState === 'WAITING' ? `FetchReq(${pendingOffset}) · waiting`
                  : (f.leo > f.hw ? 'Confirming offset…' : 'Active ISR ✓'))));
          fGroup.appendChild(fSub);
        } else {
          const fDown = svgEl('text', {
            x: 824, y: top + 66, 'text-anchor': 'middle',
            fill: P.rose, 'font-size': 12, 'font-weight': 700, 'font-family': 'var(--font-mono)'
          });
          fDown.textContent = 'Removed from ISR';
          fGroup.appendChild(fDown);

          const fSub = svgEl('text', {
            x: 824, y: top + 92, 'text-anchor': 'middle',
            fill: P.textMuted, 'font-size': 10.4, 'font-family': 'var(--font-mono)'
          });
          fSub.textContent = 'Unreachable · offline';
          fGroup.appendChild(fSub);
        }

        staticLayer.appendChild(fGroup);
      });
    }

    function updateClusterStatus() {
      updateCrashButtons();
      drawWireDiagram();
    }

    function syncAcksUI(val) {
      currentAcks = val;

      acksButtons.forEach(btn => {
        const active = btn.dataset.acks === val;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });

      if (!inFlight) {
        if (val === '0') {
          producerStatus = { text: 'Fire & Forget (no ACK)', tone: 'rose' };
        } else if (val === '1') {
          producerStatus = { text: 'ACK after Leader LEO', tone: 'amber' };
        } else {
          producerStatus = { text: 'ACK after all ISRs', tone: 'emerald' };
        }
      }
      drawWireDiagram();
    }

    function finalizeWriteIfReady(writeObj, leader) {
      if (!alive || writeObj.completed) return;
      if (!leader || !leader.up || leader.role !== 'LEADER') return;

      const stillUpFollowers = getFollowerSlots(leader).filter(s => s.broker.up);
      const allUpFetched = stillUpFollowers.every(s => writeObj.fetchedIds.has(s.broker.id));
      if (!allUpFetched) return;

      const nextOffset = writeObj.offset + 1;
      advanceHighWatermarkIfAllowed(leader);
      updateClusterStatus();

      // acks=all succeeds only once the record is below the committed HW boundary.
      if (writeObj.acks === 'all' && leader.hw < nextOffset) return;

      writeObj.completed = true;
      if (inFlight === writeObj) inFlight = null;
      const P = getThemePalette();

      if (writeObj.acks === 'all') {
        animateS6Packet([[356, 188], [206, 188]], P.emerald, 520, () => {
          if (!alive) return;
          // The producer has received the ACK only when this packet reaches it.
          writeObj.ackDelivered = true;
          setProducerStatus(`✅ ACK(${writeObj.offset}) · HW=${leader.hw}`, 'emerald');
        }, { label: `ACK(${writeObj.offset})`, rawDuration: true });
      }
    }

    writeBtn.addEventListener('click', () => {
      const P = getThemePalette();
      if (inFlight && !inFlight.completed) return;

      const leader = getLeader();
      if (!leader) {
        setProducerStatus('❌ No Leader online', 'rose');
        return;
      }

      const upCount = getIsrBrokers().length;
      if (currentAcks === 'all' && upCount < MIN_ISR) {
        setProducerStatus(`❌ Rejected: ISR(${upCount}) < ${MIN_ISR}`, 'rose');
        return;
      }

      const writeOffset = leader.leo;
      const nextFetchOffset = writeOffset + 1;
      const mode = currentAcks;
      const currentWrite = {
        offset: writeOffset,
        acks: mode,
        leaderId: leader.id,
        completed: false,
        cancelled: false,
        appended: false,
        ackDelivered: false,
        dataLost: false,
        fetchedIds: new Set(),
        readyFollowerIds: new Set(),
        onFollowerReady: null
      };
      inFlight = currentWrite;
      lastWrite = currentWrite;

      const liveFollowerSlots = getFollowerSlots(leader).filter(s => s.broker.up);
      if (mode === '0') {
        setProducerStatus(`⚡ Sending #${writeOffset} (no ACK will be returned)`, 'rose');
      } else if (mode === '1') {
        setProducerStatus(`⏳ Waiting Leader ACK…`, 'amber');
      } else {
        setProducerStatus(`⏳ Waiting ISR ACK…`, 'amber');
      }

      // Each follower continuously long-polls at its current LEO. If a request
      // expires empty, the follower retries the same offset automatically.
      const appendAndRespond = () => {
        if (!alive || currentWrite.completed) return;
        const activeLeader = brokers.find(b => b.id === currentWrite.leaderId && b.up && b.role === 'LEADER');
        if (!activeLeader) return;

        animateS6Packet([[206, 134], [356, 134]], P.cyan, 420, () => {
          if (!alive || currentWrite.completed) return;
          activeLeader.leo = nextFetchOffset;
          currentWrite.appended = true;
          uncommittedWrites.push(currentWrite);
          liveFollowerSlots.forEach(slot => {
            clearFollowerFetchTimer(slot.broker.id);
            followerFetchStates.set(slot.broker.id, 'RESPONDING');
          });
          advanceHighWatermarkIfAllowed(activeLeader);
          updateClusterStatus();

          // acks=1 acknowledges the leader's local append, not HW commitment.
          // If that leader later fails before replication, preserve the data-loss warning.
          if (mode === '1') {
            animateS6Packet([[356, 188], [206, 188]], P.amber, 420, () => {
              if (!alive || currentWrite.cancelled) return;
              currentWrite.ackDelivered = true;
              if (currentWrite.dataLost) {
                setProducerStatus(formatLostWriteStatus(currentWrite), 'rose');
              } else {
                setProducerStatus(`ACK #${writeOffset} · HW=${activeLeader.hw}`, 'amber');
              }
            }, { label: `ACK(${writeOffset})`, rawDuration: true });
          }

          if (liveFollowerSlots.length === 0) {
            // The leader may append and ACK, but HW stays frozen while ISR < min ISR.
            advanceHighWatermarkIfAllowed(activeLeader);
            updateClusterStatus();
            currentWrite.completed = true;
            if (inFlight === currentWrite) inFlight = null;
            return;
          }

          // The leader satisfies each outstanding FetchRequest(N) with a
          // FetchResponse containing record N plus separate HW metadata.
          liveFollowerSlots.forEach(slot => {
            const path = followerRequestPath(slot);
            const responseHighWatermark = activeLeader.hw;
            animateS6Packet(path.response, P.amber, 360, () => {
              if (!alive || currentWrite.completed) return;
              if (!slot.broker.up) {
                finalizeWriteIfReady(currentWrite, activeLeader);
                return;
              }
              slot.broker.leo = nextFetchOffset;
              // Apply only the HW carried by this response. It may still be the
              // old HW because this follower has not yet reported its new LEO.
              slot.broker.hw = Math.max(slot.broker.hw, responseHighWatermark);
              clearFollowerFetchTimer(slot.broker.id);
              followerFetchOutstanding.delete(slot.broker.id);
              followerFetchStates.set(slot.broker.id, 'APPENDED');
              updateClusterStatus();

              // After appending N locally, the follower asks for N+1. This
              // request reports its new LEO to the leader; HW may then advance.
              sendFollowerFetch(slot, nextFetchOffset, activeLeader.id, () => {
                if (!alive || currentWrite.completed) return;
                currentWrite.fetchedIds.add(slot.broker.id);
                finalizeWriteIfReady(currentWrite, activeLeader);
              });
            }, { label: `FetchResp #${writeOffset} · HW=${responseHighWatermark}`, rawDuration: true });
          });
        }, { label: `Produce(${writeOffset})`, rawDuration: true });
      };

      const onFetchReady = slot => {
        if (!alive || currentWrite.completed || currentWrite.readyFollowerIds.has(slot.broker.id)) return;
        currentWrite.readyFollowerIds.add(slot.broker.id);
        clearFollowerFetchTimer(slot.broker.id);
        followerFetchOutstanding.set(slot.broker.id, writeOffset);
        followerFetchStates.set(slot.broker.id, 'MATCHED_FOR_APPEND');
        updateClusterStatus();
        if (currentWrite.readyFollowerIds.size === liveFollowerSlots.length) appendAndRespond();
      };
      currentWrite.onFollowerReady = onFetchReady;

      if (liveFollowerSlots.length === 0) {
        appendAndRespond();
      } else {
        liveFollowerSlots.forEach(slot => {
          const followerId = slot.broker.id;
          const outstandingOffset = followerFetchOutstanding.get(followerId);
          if (outstandingOffset === writeOffset) {
            // Reuse the already outstanding FetchRequest for this exact offset.
            onFetchReady(slot);
            return;
          }
          const fetchState = followerFetchStates.get(followerId);
          if (fetchState === 'REQUEST_IN_FLIGHT' || fetchState === 'EMPTY_RESPONSE') {
            // A request/retry is already travelling; its arrival callback will
            // satisfy this write instead of sending a duplicate FetchRequest.
            return;
          }
          sendFollowerFetch(slot, writeOffset, leader.id);
        });
      }
    });

    function toggleBrokerCrash(brokerId) {
      const target = brokers.find(b => b.id === brokerId);
      if (!target) return;
      let electedNewLeader = null;

      if (target.up) {
        const wasLeader = target.role === 'LEADER';
        target.up = false;
        target.role = 'OFFLINE';

        if (wasLeader) {
          const nextLeader = brokers.find(b => b.up && b.role === 'FOLLOWER (ISR)') || brokers.find(b => b.up);
          if (nextLeader) {
            nextLeader.role = 'LEADER';
            electedNewLeader = nextLeader;
          }

          // A write above HW is lost if the elected replica does not contain it.
          // Preserve this state even after the producer ACK animation completes.
          // Fetch requests were addressed to the failed leader. They are no longer
          // outstanding at the new leader; the surviving follower must re-fetch.
          clearAllFollowerFetchTimers();
          followerFetchOutstanding.clear();
          followerFetchStates.clear();
          const lostPending = uncommittedWrites.filter(write =>
            write.leaderId === brokerId && write.appended && write.acks !== 'all' &&
            nextLeader && nextLeader.leo <= write.offset
          );
          lostPending.forEach(write => { write.dataLost = true; });

          if (inFlight && !inFlight.completed && inFlight.leaderId === brokerId) {
            const lostWrite = inFlight;
            lostWrite.completed = true;
            inFlight = null;
            if (nextLeader) {
              const rememberFailoverOutcome = (text, tone) => {
                // Keep the producer's unresolved outcome through the later
                // new-leader watermark reconciliation animation.
                lostWrite.failoverStatus = { text, tone };
                producerStatus = lostWrite.failoverStatus;
              };

              if (lostWrite.acks === 'all' && !lostWrite.appended) {
                rememberFailoverOutcome(
                  `⚠️ Leader failed before append; no acks=all ACK for #${lostWrite.offset}; retry is a client decision`,
                  'amber'
                );
              } else if (lostWrite.acks === 'all') {
                rememberFailoverOutcome(
                  `⚠️ Uncommitted write #${lostWrite.offset} · no ACK; outcome depends on elected replica`,
                  'amber'
                );
              } else if (lostWrite.dataLost) {
                rememberFailoverOutcome(formatLostWriteStatus(lostWrite), 'rose');
              } else if (lostWrite.acks === '0') {
                rememberFailoverOutcome(formatLostWriteStatus(lostWrite), 'amber');
              } else if (!lostWrite.appended) {
                rememberFailoverOutcome(
                  `⚠️ Leader failed before append; producer saw no ACK. Retry is a client decision for #${lostWrite.offset}`,
                  'amber'
                );
              } else {
                rememberFailoverOutcome(`✓ Record #${lostWrite.offset} exists on new leader B${nextLeader.id}`, 'emerald');
              }
            }
          } else if (lostPending.length) {
            const latestLost = lostPending[lostPending.length - 1];
            latestLost.failoverStatus = { text: formatLostWriteStatus(latestLost), tone: 'rose' };
            producerStatus = latestLost.failoverStatus;
          }
        } else {
          clearFollowerFetchTimer(target.id);
          followerFetchOutstanding.delete(target.id);
          followerFetchStates.set(target.id, 'OFFLINE');
          const isrCount = getIsrBrokers().length;
          const activeLeader = getLeader();
          if (inFlight && !inFlight.completed && activeLeader) {
            if (inFlight.acks === 'all' && isrCount < MIN_ISR) {
              inFlight.completed = true;
              inFlight = null;
              producerStatus = { text: `❌ Aborted: ISR(${isrCount}) < ${MIN_ISR}`, tone: 'rose' };
            } else {
              finalizeWriteIfReady(inFlight, activeLeader);
            }
          }
        }
      } else {
        const leader = getLeader();
        if (leader && target.id !== leader.id) {
          // A returning replica is not immediately ISR: keep it out while it catches up.
          clearFollowerFetchTimer(target.id);
          followerFetchOutstanding.delete(target.id);
          followerFetchStates.set(target.id, 'RECOVERING');
          target.up = false;
          target.role = 'RECOVERING';
          updateClusterStatus();
          setProducerStatus(`⏳ Broker ${target.id} recovering; catching up with leader...`, 'amber');
          schedule(() => {
            if (!alive) return;
            const currentLeader = getLeader();
            if (!currentLeader || target.role !== 'RECOVERING') return;
            target.leo = currentLeader.leo;
            target.hw = currentLeader.hw;
            followerFetchOutstanding.delete(target.id);
            target.up = true;
            target.role = 'FOLLOWER (ISR)';
            followerFetchStates.delete(target.id);
            const hwAdvanced = advanceHighWatermarkIfAllowed(currentLeader);
            updateClusterStatus();
            const followerSlot = getFollowerSlots(currentLeader).find(slot => slot.broker.id === target.id);
            if (followerSlot) sendFollowerFetch(followerSlot, target.leo, currentLeader.id);
            setProducerStatus(hwAdvanced
              ? `✓ Broker ${target.id} rejoined ISR; min ISR met, HW advanced to ${currentLeader.hw}`
              : `✓ Broker ${target.id} caught up and rejoined ISR`, 'emerald');
          }, 1100);
          return;
        }
        target.up = true;
        target.role = 'LEADER';
      }

      updateClusterStatus();
      if (electedNewLeader) reconcileNewLeaderWatermark(electedNewLeader);
    }

    function reconcileNewLeaderWatermark(newLeader) {
      if (!newLeader || !newLeader.up || newLeader.role !== 'LEADER') return;
      const survivor = getFollowerSlots(newLeader).find(slot => slot.broker.up);
      if (!survivor) return;
      const P = getThemePalette();
      const isTop = survivor.y < LEADER_CENTER_Y;
      const requestStartY = survivor.y + 18;
      const requestEndY = isTop ? 150 : 206;
      const responseStartY = isTop ? 130 : 186;
      const responseEndY = survivor.y - 18;
      const fetchOffset = survivor.broker.leo;
      const wasAlreadyAtLeaderEnd = fetchOffset === newLeader.leo;

      const leaveNextFetchOutstanding = nextOffset => {
        animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 760, () => {
          if (!alive || !newLeader.up || !survivor.broker.up) return;
          registerFollowerFetchWait(survivor, nextOffset, newLeader.id);
          // A progress update must not erase a known acks=1 data-loss outcome.
          // The producer may already have received its leader ACK before failover.
          if (lastWrite && lastWrite.dataLost) {
            setProducerStatus(formatLostWriteStatus(lastWrite), 'rose');
          } else if (lastWrite && lastWrite.failoverStatus && !lastWrite.ackDelivered) {
            setProducerStatus(lastWrite.failoverStatus.text, lastWrite.failoverStatus.tone);
          } else if (lastWrite && lastWrite.acks === 'all' && lastWrite.completed && !lastWrite.ackDelivered) {
            // The replication condition was met, but the producer may not have
            // received the ACK before the leader failed.
            setProducerStatus(
              `⚠️ Write #${lastWrite.offset} met ISR condition; producer ACK was not confirmed`,
              'amber'
            );
          } else {
            // This is cluster-replication progress, not a producer write ACK.
            setProducerStatus(`New leader B${newLeader.id} received replica progress · HW=${newLeader.hw}`, 'cyan');
          }
        }, { label: `FetchReq #${nextOffset}`, rawDuration: true });
      };

      // The first FetchRequest carries the follower's current fetch offset. If it
      // is already at the new leader's LEO, this request itself reports that
      // replica progress, so the leader can advance HW before sending this response.
      clearFollowerFetchTimer(survivor.broker.id);
      followerFetchStates.set(survivor.broker.id, 'REQUEST_IN_FLIGHT');
      animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 760, () => {
        if (!alive || !newLeader.up || newLeader.role !== 'LEADER' || !survivor.broker.up) return;
        followerFetchOutstanding.set(survivor.broker.id, fetchOffset);
        followerFetchStates.set(survivor.broker.id, 'RECONCILING');
        if (wasAlreadyAtLeaderEnd) advanceHighWatermarkIfAllowed(newLeader);

        const missingLast = newLeader.leo - 1;
        const responseLabel = fetchOffset < newLeader.leo
          ? `FetchResp #${fetchOffset}..#${missingLast}`
          : `FetchResp · HW=${newLeader.hw}`;
        animateS6Packet([[580, responseStartY], [706, responseEndY]], P.amber, 760, () => {
          if (!alive || !newLeader.up || !survivor.broker.up) return;
          survivor.broker.leo = Math.max(survivor.broker.leo, newLeader.leo);
          survivor.broker.hw = Math.max(survivor.broker.hw, newLeader.hw);
          clearFollowerFetchTimer(survivor.broker.id);
          followerFetchOutstanding.delete(survivor.broker.id);
          followerFetchStates.set(survivor.broker.id, 'APPENDED');
          updateClusterStatus();

          const nextOffset = survivor.broker.leo;
          if (wasAlreadyAtLeaderEnd) {
            // This response can carry the newly advanced HW; the next request is
            // the one left outstanding for future appends.
            leaveNextFetchOutstanding(nextOffset);
            return;
          }

          // If the follower needed records, its next FetchRequest reports the
          // updated LEO. The leader can now recalculate HW and include it in the
          // corresponding FetchResponse.
          followerFetchStates.set(survivor.broker.id, 'REQUEST_IN_FLIGHT');
          animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 760, () => {
            if (!alive || !newLeader.up || !survivor.broker.up) return;
            followerFetchOutstanding.set(survivor.broker.id, nextOffset);
            followerFetchStates.set(survivor.broker.id, 'RECONCILING');
            advanceHighWatermarkIfAllowed(newLeader);
            updateClusterStatus();
            animateS6Packet([[580, responseStartY], [706, responseEndY]], P.emerald, 760, () => {
              if (!alive || !newLeader.up || !survivor.broker.up) return;
              survivor.broker.hw = Math.max(survivor.broker.hw, newLeader.hw);
              followerFetchOutstanding.delete(survivor.broker.id);
              followerFetchStates.set(survivor.broker.id, 'APPENDED');
              updateClusterStatus();
              leaveNextFetchOutstanding(survivor.broker.leo);
            }, { label: `FetchResp · HW=${newLeader.hw}`, rawDuration: true });
          }, { label: `FetchReq #${nextOffset}`, rawDuration: true });
        }, { label: responseLabel, rawDuration: true });
      }, { label: `FetchReq #${fetchOffset}`, rawDuration: true });
    }

    if (crashB1Btn) crashB1Btn.addEventListener('click', () => toggleBrokerCrash(1));
    if (crashB2Btn) crashB2Btn.addEventListener('click', () => toggleBrokerCrash(2));

    if (recoverBtn) {
      recoverBtn.addEventListener('click', () => {
        const P = getThemePalette();
        const sourceLeader = getLeader();
        if (!sourceLeader) {
          setProducerStatus('Cannot recover all: no active leader is available to provide the log.', 'rose');
          return;
        }
        if (inFlight) {
          inFlight.cancelled = true;
          inFlight.completed = true;
          inFlight = null;
        }
        const lostAckedWrite = lastWrite && lastWrite.dataLost ? lastWrite : null;
        if (lastWrite) lastWrite.cancelled = true;
        clearAllFollowerFetchTimers();
        followerFetchOutstanding.clear();
        followerFetchStates.clear();
        const sourceId = sourceLeader.id;
        const sourceLeo = sourceLeader.leo;
        const sourceHw = sourceLeader.hw;
        brokers.forEach(b => {
          if (b.id === sourceId) {
            b.up = true;
            b.role = 'LEADER';
          } else {
            // Keep each returning replica's old LEO/HW until its FetchResponse
            // delivers missing records and the leader's current HW.
            b.up = true;
            b.role = 'RECOVERING';
          }
        });
        uncommittedWrites = uncommittedWrites.filter(write => write.offset >= sourceHw && write.offset < sourceLeo);
        syncAcksUI(currentAcks);
        updateClusterStatus();
        const recoveredSlots = getFollowerSlots(sourceLeader).filter(slot => slot.broker.up);
        const recoveryCompleteText = () => lostAckedWrite
          ? `${formatLostWriteStatus(lostAckedWrite)} · replicas recovered from B${sourceId}; offset ${lostAckedWrite.offset} is absent on the elected leader`
          : `All replicas synchronized from B${sourceId} · LEO=${sourceLeo} · HW=${sourceLeader.hw}`;
        if (recoveredSlots.length === 0) {
          setProducerStatus(recoveryCompleteText(), lostAckedWrite ? 'rose' : 'emerald');
          return;
        }
        let recoveredCount = 0;
        recoveredSlots.forEach(slot => {
          clearFollowerFetchTimer(slot.broker.id);
          followerFetchOutstanding.delete(slot.broker.id);
          followerFetchStates.set(slot.broker.id, 'REQUEST_IN_FLIGHT');
          const isTop = slot.y < LEADER_CENTER_Y;
          const requestStartY = slot.y + 18;
          const requestEndY = isTop ? 150 : 206;
          const responseStartY = isTop ? 130 : 186;
          const responseEndY = slot.y - 18;
          const oldLeo = slot.broker.leo;
          animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 620, () => {
            if (!alive || !slot.broker.up || !sourceLeader.up) return;
            const divergentTail = oldLeo > sourceLeo;
            const responseLabel = divergentTail
              ? `Divergence · truncate to ${sourceLeo}`
              : oldLeo < sourceLeo
                ? `FetchResp #${oldLeo}..#${sourceLeo - 1}`
                : `FetchResp · HW=${sourceLeader.hw}`;
            if (divergentTail) {
              setProducerStatus(
                lostAckedWrite
                  ? `${formatLostWriteStatus(lostAckedWrite)} · truncating divergent suffix on B${slot.broker.id}`
                  : `Reconciling B${slot.broker.id}: truncate uncommitted suffix to leader LEO ${sourceLeo}`,
                lostAckedWrite ? 'rose' : 'amber'
              );
            }
            animateS6Packet([[580, responseStartY], [706, responseEndY]], P.emerald, 620, () => {
              if (!alive || !slot.broker.up) return;
              followerFetchOutstanding.delete(slot.broker.id);
              followerFetchStates.set(slot.broker.id, 'APPENDED');
              // A recovered former leader may have an uncommitted suffix absent
              // from the elected leader. Do not Math.max() the LEO: truncate the
              // divergent suffix to the elected leader's log end before rejoining.
              slot.broker.leo = sourceLeo;
              slot.broker.hw = Math.min(slot.broker.hw, sourceHw, sourceLeo);
              slot.broker.role = 'FOLLOWER (ISR)';
              updateClusterStatus();
              const nextOffset = slot.broker.leo;
              // The follower reports its caught-up LEO in the next request; only
              // then can the leader use it for HW and send the updated HW back.
              followerFetchStates.set(slot.broker.id, 'REQUEST_IN_FLIGHT');
              animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 620, () => {
                if (!alive || !slot.broker.up || !sourceLeader.up) return;
                followerFetchOutstanding.set(slot.broker.id, nextOffset);
                followerFetchStates.set(slot.broker.id, 'RECONCILING');
                advanceHighWatermarkIfAllowed(sourceLeader);
                updateClusterStatus();
                animateS6Packet([[580, responseStartY], [706, responseEndY]], P.emerald, 620, () => {
                  if (!alive || !slot.broker.up) return;
                  slot.broker.hw = Math.max(slot.broker.hw, sourceLeader.hw);
                  followerFetchOutstanding.delete(slot.broker.id);
                  followerFetchStates.set(slot.broker.id, 'APPENDED');
                  updateClusterStatus();
                  recoveredCount++;
                  if (recoveredCount === recoveredSlots.length) {
                    setProducerStatus(recoveryCompleteText(), lostAckedWrite ? 'rose' : 'emerald');
                  }
                  // Leave one new long-poll request outstanding after the HW response.
                  animateS6Packet([[706, requestStartY], [580, requestEndY]], P.violet, 620, () => {
                    if (!alive || !slot.broker.up || !sourceLeader.up) return;
                    registerFollowerFetchWait(slot, slot.broker.leo, sourceLeader.id);
                  }, { label: `FetchReq #${slot.broker.leo}`, rawDuration: true });
                }, { label: `FetchResp · HW=${sourceLeader.hw}`, rawDuration: true });
              }, { label: `FetchReq #${nextOffset}`, rawDuration: true });
            }, { label: responseLabel, rawDuration: true });
          }, { label: `FetchReq #${oldLeo}`, rawDuration: true });
        });
      });
    }

    acksButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        syncAcksUI(btn.dataset.acks);
      });
    });

    syncAcksUI('all');
    updateClusterStatus();
    // Start each follower's steady-state long poll at the current log end.
    // A producer write can then satisfy the already-outstanding request; if no
    // write arrives first, the configured wait expires into an empty response
    // followed by another FetchRequest at the same offset.
    const initialLeader = getLeader();
    if (initialLeader) {
      getFollowerSlots(initialLeader)
        .filter(slot => slot.broker.up)
        .forEach(slot => sendFollowerFetch(slot, slot.broker.leo, initialLeader.id));
    }
  }
  /* ==================== SLIDE 7 SIM ==================== */
  function initSlide8() {
    const svg = document.getElementById('s8Svg');
    if (!svg) return;

    const quorumBadge = document.getElementById('s8QuorumBadge');
    const phaseBadge = document.getElementById('s8PhaseBadge');
    const metLeader = document.getElementById('s8MetLeader');
    const metEpoch = document.getElementById('s8MetEpoch');
    const metHw = document.getElementById('s8MetHw');
    const metVoters = document.getElementById('s8MetVoters');
    const appendBtn = document.getElementById('s8AppendBtn');
    const failoverBtn = document.getElementById('s8FailoverBtn');
    const crashStandbyBtn = document.getElementById('s8CrashStandbyBtn');
    const recoverBtn = document.getElementById('s8RecoverBtn');
    const resetBtn = document.getElementById('s8ResetBtn');
    const fetchTimeoutInput = document.getElementById('s8FetchTimeout');
    const getQuorumFetchTimeoutMs = () => {
      const value = Number(fetchTimeoutInput && fetchTimeoutInput.value);
      return Number.isFinite(value) ? Math.max(0, value) : 2000;
    };

    const { staticLayer, packetLayer } = ensureLayers(svg);

    const CTRL_COORDS = [
      { id: 1, x: 34, cx: 148, y: 38, w: 228, h: 110 },
      { id: 2, x: 296, cx: 410, y: 38, w: 228, h: 110 },
      { id: 3, x: 558, cx: 672, y: 38, w: 228, h: 110 }
    ];
    const BROKER_COORDS = [
      { id: 1, x: 34, cx: 148, y: 296, w: 228, h: 84 },
      { id: 2, x: 296, cx: 410, y: 296, w: 228, h: 84 },
      { id: 3, x: 558, cx: 672, y: 296, w: 228, h: 84 }
    ];

    const METADATA_EVENTS = [
      { op: 'CreateTopic', detail: 'payments (p=6)' },
      { op: 'AlterPart', detail: 'orders-p2 → B3' },
      { op: 'AlterCfg', detail: 'retention=7d' },
      { op: 'CreateTopic', detail: 'clicks (p=12)' },
      { op: 'AlterPart', detail: 'pay-p0 → B2' },
      { op: 'RegBroker', detail: 'Broker 4 Ready' },
      { op: 'AlterCfg', detail: 'min.isr=2' },
      { op: 'CreateTopic', detail: 'audit (p=3)' }
    ];

    let alive = true;
    let runToken = 0;
    let busy = false;
    let animationPaused = false;
    let localTimerSequence = 0;
    const pauseBtn = document.getElementById('s8PauseBtn');
    const pauseController = { isPaused: () => animationPaused };
    let failureDetectionPending = false;
    // Independent follower fetch-timeout callbacks still pending after a leader crash.
    let pendingFailoverTimeouts = 0;
    let epoch = 1;
    let eventIdx = 0;
    let controllers = [];
    let brokers = [];
    let logEntries = [];
    let pulseBrokerIds = new Set();
    let pulseCtrlIds = new Set();
    let activePacketCancels = [];
    const pollTimers = new Map();
    const voterFetchStates = new Map();
    const brokerFetchStates = new Map();
    // KafkaRaftClient currently uses MAX_FETCH_WAIT_MS = 500 as an implementation
    // constant. It is not a broker configuration and is intentionally not editable.
    const RAFT_FETCH_MAX_WAIT_MS = 500;
    const voterFetchInFlight = new Set();
    const brokerFetchInFlight = new Set();
    const pendingVoterFetches = new Map();
    const pendingBrokerFetches = new Map();
    const voterFetchWaiters = new Map();
    const brokerFetchWaiters = new Map();

    function cancelPoll(key) {
      const entry = pollTimers.get(key);
      if (entry) {
        entry.cancelled = true;
        if (entry.id !== null) clearTimeout(entry.id);
        entry.id = null;
      }
      pollTimers.delete(key);
    }

    function clearAllPollTimers() {
      pollTimers.forEach(entry => {
        entry.cancelled = true;
        if (entry.id !== null) clearTimeout(entry.id);
        entry.id = null;
      });
      pollTimers.clear();
      pendingVoterFetches.clear();
      pendingBrokerFetches.clear();
      voterFetchInFlight.clear();
      brokerFetchInFlight.clear();
      voterFetchWaiters.clear();
      brokerFetchWaiters.clear();
    }

    function armLocalTimer(key, entry) {
      if (entry.cancelled || animationPaused || !alive) return;
      entry.startedAt = performance.now();
      entry.id = setTimeout(() => {
        entry.id = null;
        if (entry.cancelled || !alive) return;
        if (pollTimers.get(key) === entry) pollTimers.delete(key);
        if (animationPaused) {
          entry.remaining = 0;
          pollTimers.set(key, entry);
          return;
        }
        entry.callback();
      }, entry.remaining);
    }

    function schedulePoll(key, callback, delayMs) {
      cancelPoll(key);
      const entry = {
        id: null,
        remaining: scaledMs(delayMs),
        startedAt: 0,
        cancelled: false,
        callback,
        pause() {
          if (this.id !== null) {
            clearTimeout(this.id);
            this.id = null;
            this.remaining = Math.max(0, this.remaining - (performance.now() - this.startedAt));
          }
        },
        resume() { armLocalTimer(key, this); }
      };
      pollTimers.set(key, entry);
      armLocalTimer(key, entry);
      return entry;
    }

    function setAnimationPaused(value) {
      if (animationPaused === value) return;
      animationPaused = value;
      pollTimers.forEach(entry => {
        if (animationPaused) entry.pause();
        else entry.resume();
      });
      if (pauseBtn) {
        pauseBtn.textContent = animationPaused ? '▶ Resume' : '⏸ Pause';
        pauseBtn.setAttribute('aria-pressed', animationPaused ? 'true' : 'false');
        pauseBtn.classList.toggle('active', animationPaused);
      }
      updateTelemetry();
    }

    function addFetchWaiter(waiterMap, id, callback) {
      const waiters = waiterMap.get(id) || [];
      waiters.push(callback);
      waiterMap.set(id, waiters);
    }

    function notifyFetchWaiters(waiterMap, id, payload) {
      const waiters = waiterMap.get(id) || [];
      waiterMap.delete(id);
      waiters.forEach(callback => callback(payload));
    }

    function cancelPackets() {
      activePacketCancels.forEach(fn => {
        try { fn(); } catch (_) {}
      });
      activePacketCancels = [];
      if (packetLayer) packetLayer.innerHTML = '';
    }

    function sendPacket(points, color, duration, onDone, opts) {
      let cancel = null;
      const complete = () => {
        if (cancel) {
          const index = activePacketCancels.indexOf(cancel);
          if (index >= 0) activePacketCancels.splice(index, 1);
        }
        if (onDone) onDone();
      };
      cancel = animatePacket(svg, points, color, duration, complete, {
        ...(opts || {}),
        pauseController
      });
      activePacketCancels.push(cancel);
      return cancel;
    }

    registerCleanup(() => {
      alive = false;
      runToken++;
      clearAllPollTimers();
      cancelPackets();
    });

    function safeSchedule(fn, delayMs, token) {
      const key = `__safe:${++localTimerSequence}`;
      return schedulePoll(key, () => {
        if (!alive || token !== runToken) return;
        fn();
      }, delayMs);
    }

    // Trace panel intentionally removed from Slide 7; keep action call-sites
    // lightweight without rendering the old verbose log UI.
    function addLog() {}

    function getLeader() {
      return controllers.find(c => c.status === 'leader') || null;
    }

    function getOnlineControllers() {
      return controllers.filter(c => c.status !== 'offline');
    }

    function getOfflineControllers() {
      return controllers.filter(c => c.status === 'offline');
    }

    function getStandbyControllers() {
      return controllers.filter(c => c.status === 'standby');
    }

    function getCommittedHw() {
      let hw = -1;
      for (const e of logEntries) {
        if (e.committed && e.offset + 1 > hw) hw = e.offset + 1;
      }
      return hw;
    }

    // The leader can only use a voter's progress after that voter sends a
    // subsequent FetchRequest carrying its advanced fetchOffset (its local LEO).
    // For three voters, the second-highest reported offset is the majority
    // replication boundary. A current-epoch record must be inside that boundary
    // before Raft can advance the HW.
    function maybeAdvanceLeaderHighWatermark(leader) {
      if (!leader || leader.status !== 'leader') return false;
      const majority = Math.floor(controllers.length / 2) + 1;
      const reportedOffsets = controllers.map(replica => {
        if (replica.id === leader.id) return leader.leo;
        return Number.isFinite(replica.leaderReportedLeo) ? replica.leaderReportedLeo : -1;
      }).sort((a, b) => b - a);
      const quorumBoundary = Math.min(leader.leo, reportedOffsets[majority - 1] ?? -1);
      if (quorumBoundary <= leader.hw) return false;

      const currentEpochRecordReplicated = logEntries.some(entry =>
        entry.epoch === leader.epoch && entry.offset < quorumBoundary
      );
      if (!currentEpochRecordReplicated) return false;

      leader.hw = quorumBoundary;
      logEntries.forEach(entry => {
        if (entry.offset < leader.hw) entry.committed = true;
      });
      draw();
      updateTelemetry();
      return true;
    }

    // On election, discard the new leader's inherited view of replica progress.
    // The new leader relearns each voter's current LEO from its next FetchRequest.
    function resetLeaderReplicaReports(leader) {
      controllers.forEach(replica => {
        replica.leaderReportedLeo = replica.id === leader.id ? leader.leo : null;
      });
    }

    function setPhase(text, badgeCls = 'badge-cyan') {
      if (!phaseBadge) return;
      phaseBadge.textContent = text;
      phaseBadge.className = `badge ${badgeCls}`;
    }

    function updateTelemetry() {
      const leader = getLeader();
      const online = getOnlineControllers();
      const offline = getOfflineControllers();
      const standbys = getStandbyControllers();
      const hw = getCommittedHw();
      const hasQuorum = online.length >= 2 && !!leader;

      if (metLeader) {
        metLeader.textContent = leader ? `Controller ${leader.id}` : 'None (No Quorum)';
        metLeader.style.color = leader ? 'var(--emerald)' : 'var(--rose)';
      }
      if (metEpoch) {
        metEpoch.textContent = `Epoch ${epoch}`;
      }
      if (metHw) {
        metHw.textContent = `Offset ${hw}`;
      }
      if (metVoters) {
        metVoters.textContent = `${online.length} / 3 (Maj 2)`;
        metVoters.style.color = online.length === 3 ? 'var(--emerald)' : (online.length === 2 ? 'var(--amber)' : 'var(--rose)');
      }

      if (quorumBadge) {
        if (failureDetectionPending && online.length >= 2 && !leader) {
          quorumBadge.textContent = `Leader Unresponsive · ${online.length}/3 Voters · Fetch Timeout`;
          quorumBadge.className = 'badge badge-amber';
        } else if (!leader && online.length >= 2 && busy) {
          quorumBadge.textContent = `Election in Progress · ${online.length}/3 Voters`;
          quorumBadge.className = 'badge badge-amber';
        } else if (online.length === 3 && leader) {
          quorumBadge.textContent = `Quorum Healthy · 3/3 Voters · Epoch ${epoch}`;
          quorumBadge.className = 'badge badge-emerald';
        } else if (online.length === 2 && leader) {
          quorumBadge.textContent = `Quorum Degraded · 2/3 Voters · Epoch ${epoch}`;
          quorumBadge.className = 'badge badge-amber';
        } else {
          quorumBadge.textContent = `Quorum Lost · ${online.length}/3 Voters · Writes Fenced`;
          quorumBadge.className = 'badge badge-rose';
        }
      }

      if (appendBtn) appendBtn.disabled = animationPaused || busy || !hasQuorum;
      if (failoverBtn) failoverBtn.disabled = animationPaused || busy || !leader;
      if (crashStandbyBtn) crashStandbyBtn.disabled = animationPaused || busy || standbys.length === 0;
      if (recoverBtn) recoverBtn.disabled = animationPaused || busy || offline.length === 0;

      return hasQuorum;
    }

    function draw() {
      const P = getThemePalette();
      staticLayer.innerHTML = '';

      const leader = getLeader();
      const online = getOnlineControllers();
      const hw = getCommittedHw();
      const hasQuorum = online.length >= 2 && !!leader;

      // 1. Top Quorum Container
      const quorumStroke = online.length === 3 && leader
        ? P.tintEmerald(0.45)
        : (online.length === 2 && leader ? P.tintAmber(0.5) : P.tintRose(0.55));
      const quorumFill = online.length === 3 && leader
        ? P.tintEmerald(0.05)
        : (online.length === 2 && leader ? P.tintAmber(0.05) : P.tintRose(0.06));

      staticLayer.appendChild(svgEl('rect', {
        x: 16, y: 10, width: 788, height: 150, rx: 14,
        fill: quorumFill,
        stroke: quorumStroke,
        'stroke-width': 1.4,
        'stroke-dasharray': hasQuorum ? 'none' : '6 4'
      }));

      const qTitle = svgEl('text', {
        x: 30, y: 27,
        fill: hasQuorum ? P.emerald : P.rose,
        'font-size': 10,
        'font-weight': 800,
        'font-family': 'var(--font-mono)'
      });
      qTitle.textContent = 'KRAFT CONTROLLER QUORUM (VOTERS · MAJORITY = 2/3)';
      staticLayer.appendChild(qTitle);

      const qRight = svgEl('text', {
        x: 790, y: 27,
        'text-anchor': 'end',
        fill: P.textMuted,
        'font-size': 9.5,
        'font-weight': 700,
        'font-family': 'var(--font-mono)'
      });
      qRight.textContent = hasQuorum
        ? `Epoch ${epoch} · Active: C${leader.id} · Voters: ${online.length}/3`
        : `Epoch ${epoch} · NO QUORUM (${online.length}/3 online)`;
      staticLayer.appendChild(qRight);

      // 2. Inter-Controller Raft Links
      const c1 = controllers[0], c2 = controllers[1], c3 = controllers[2];
      const linkColor12 = (c1.status !== 'offline' && c2.status !== 'offline') ? P.tintViolet(0.6) : P.lineNeutral(0.18);
      const linkColor23 = (c2.status !== 'offline' && c3.status !== 'offline') ? P.tintViolet(0.6) : P.lineNeutral(0.18);
      drawLine(staticLayer, 262, 92, 296, 92, linkColor12, true);
      drawLine(staticLayer, 524, 92, 558, 92, linkColor23, true);

      // Subtle curved peer link C1 <-> C3 along top rail
      const linkColor13 = (c1.status !== 'offline' && c3.status !== 'offline') ? P.tintViolet(0.32) : P.lineNeutral(0.12);
      staticLayer.appendChild(svgEl('path', {
        d: 'M 148 148 Q 410 165 672 148',
        fill: 'none',
        stroke: linkColor13,
        'stroke-width': 1.3,
        'stroke-dasharray': '4 4'
      }));

      // 3. Connectors from Controllers down to __cluster_metadata Log Strip (y=148 -> y=176)
      CTRL_COORDS.forEach((cc, idx) => {
        const ctrl = controllers[idx];
        if (ctrl.status === 'offline') {
          drawLine(staticLayer, cc.cx, 148, cc.cx, 176, P.lineNeutral(0.15), true);
        } else if (ctrl.status === 'leader') {
          const line = drawLine(staticLayer, cc.cx, 148, cc.cx, 176, P.emerald, false);
          line.setAttribute('stroke-width', '2.5');
        } else {
          drawLine(staticLayer, cc.cx, 148, cc.cx, 176, P.tintViolet(0.65), true);
        }
      });

      // 4. Controller Cards (clickable to crash / recover)
      const recentOffsets = logEntries.slice(-5);
      CTRL_COORDS.forEach((cc, idx) => {
        const ctrl = controllers[idx];
        const isLeader = ctrl.status === 'leader';
        const isStandby = ctrl.status === 'standby';
        const isUnattached = ctrl.status === 'unattached';
        const isProspective = ctrl.status === 'prospective';
        const isCandidate = ctrl.status === 'candidate';
        const isCatchup = ctrl.status === 'catching_up';
        const isOffline = ctrl.status === 'offline';
        const isPulsed = pulseCtrlIds.has(ctrl.id);

        let stroke = P.violet;
        let fill = P.bgCard;
        let badgeText = 'HOT STANDBY';
        let badgeBg = P.tintViolet(0.16);
        let badgeCol = P.violet;
        const voterFetchState = voterFetchStates.get(ctrl.id) || 'FETCH LOOP';
        let footerText = isStandby
          ? (voterFetchState === 'NO RESPONSE' ? 'No FetchResponse · timeout' : (voterFetchState === 'RESPONSE PENDING' ? 'FetchResponse in flight' : `Voter Fetch · ${voterFetchState}`))
          : 'Tailing Raft log · Warm in-memory';

        if (isLeader) {
          stroke = P.emerald;
          fill = P.tintEmerald(isPulsed ? 0.2 : 0.11);
          badgeText = 'ACTIVE LEADER';
          badgeBg = P.tintEmerald(0.22);
          badgeCol = P.emerald;
          const knownFollowerOffsets = controllers
            .filter(replica => replica.id !== ctrl.id)
            .map(replica => `C${replica.id}:${Number.isFinite(replica.leaderReportedLeo) ? replica.leaderReportedLeo : '?'}`)
            .join(' ');
          footerText = `Known Fetch LEOs · ${knownFollowerOffsets}`;
        } else if (isProspective) {
          stroke = P.cyan;
          fill = P.tintCyan(0.14);
          badgeText = 'PROSPECTIVE';
          badgeBg = P.tintCyan(0.22);
          badgeCol = P.cyan;
          footerText = 'KIP-996 Pre-Vote · epoch unchanged';
        } else if (isUnattached) {
          stroke = P.cyan;
          fill = P.tintCyan(0.08);
          badgeText = 'UNATTACHED';
          badgeBg = P.tintCyan(0.14);
          badgeCol = P.cyan;
          footerText = 'Higher epoch observed · evaluating vote';
        } else if (isCandidate) {
          stroke = P.amber;
          fill = P.tintAmber(0.14);
          badgeText = 'CANDIDATE';
          badgeBg = P.tintAmber(0.22);
          badgeCol = P.amber;
          footerText = 'Standard Vote · epoch bumped';
        } else if (isCatchup) {
          stroke = P.cyan;
          fill = P.tintCyan(0.13);
          badgeText = 'CATCHING UP';
          badgeBg = P.tintCyan(0.22);
          badgeCol = P.cyan;
          footerText = 'Fetching missed __cluster_metadata';
        } else if (isOffline) {
          stroke = P.rose;
          fill = P.tintRose(0.08);
          badgeText = 'OFFLINE';
          badgeBg = P.tintRose(0.2);
          badgeCol = P.rose;
          footerText = 'Click card to recover voter';
        } else if (isPulsed) {
          fill = P.tintViolet(0.16);
        }

        const g = svgEl('g', {
          class: 's8-ctrl-node',
          'data-ctrl-id': String(ctrl.id)
        });
        g.style.cursor = busy ? 'default' : 'pointer';

        const cardRect = svgEl('rect', {
          x: cc.x, y: cc.y, width: cc.w, height: cc.h, rx: 11,
          fill,
          stroke,
          'stroke-width': isLeader ? 2.2 : 1.6,
          'stroke-dasharray': isOffline ? '5 4' : 'none',
          opacity: isOffline ? '0.82' : '1'
        });
        g.appendChild(cardRect);

        // Card Title
        const titleEl = svgEl('text', {
          x: cc.x + 12, y: cc.y + 21,
          fill: isOffline ? P.textMuted : P.text,
          'font-size': 12,
          'font-weight': 800
        });
        titleEl.textContent = `Controller ${ctrl.id}`;
        g.appendChild(titleEl);

        // Role Badge Pill
        const pillW = 94;
        g.appendChild(svgEl('rect', {
          x: cc.x + cc.w - pillW - 9, y: cc.y + 8,
          width: pillW, height: 18, rx: 9,
          fill: badgeBg,
          stroke: badgeCol,
          'stroke-width': 0.9
        }));
        const pillTxt = svgEl('text', {
          x: cc.x + cc.w - pillW / 2 - 9, y: cc.y + 20,
          'text-anchor': 'middle',
          fill: badgeCol,
          'font-size': 8.2,
          'font-weight': 800,
          'font-family': 'var(--font-mono)'
        });
        pillTxt.textContent = badgeText;
        g.appendChild(pillTxt);

        // Epoch / LEO / HW Row
        const statsEl = svgEl('text', {
          x: cc.x + 12, y: cc.y + 40,
          fill: P.textMuted,
          'font-size': 9.2,
          'font-weight': 600,
          'font-family': 'var(--font-mono)'
        });
        statsEl.textContent = isOffline
          ? `Last LEO:${ctrl.leo} · HW:${ctrl.hw} · Down`
          : `Ep:${ctrl.epoch}  ·  LEO:${ctrl.leo}  ·  HW:${ctrl.hw}`;
        g.appendChild(statsEl);

        // Mini Replicated Log Cells inside Controller Card (shows last 5 offsets)
        const cellW = 38;
        const cellGap = 4;
        const startX = cc.x + 12;
        const cellY = cc.y + 50;
        recentOffsets.forEach((entry, sIdx) => {
          const cx0 = startX + sIdx * (cellW + cellGap);
          const hasOffset = ctrl.leo > entry.offset;
          const isComm = hasOffset && ctrl.hw > entry.offset && entry.committed;

          let cFill = P.canvasBg;
          let cStroke = P.lineNeutral(0.28);
          let cTxt = P.textMuted;
          let cDash = '3 2';

          if (isOffline) {
            cFill = hasOffset ? P.tintRose(0.08) : P.canvasBg;
            cStroke = hasOffset ? P.tintRose(0.35) : P.lineNeutral(0.18);
            cTxt = P.textMuted;
          } else if (isComm) {
            cFill = P.tintEmerald(0.18);
            cStroke = P.emerald;
            cTxt = P.emerald;
            cDash = 'none';
          } else if (hasOffset) {
            cFill = P.tintAmber(0.2);
            cStroke = P.amber;
            cTxt = P.amber;
            cDash = '3 2';
          }

          g.appendChild(svgEl('rect', {
            x: cx0, y: cellY, width: cellW, height: 24, rx: 5,
            fill: cFill,
            stroke: cStroke,
            'stroke-width': 1.1,
            'stroke-dasharray': cDash
          }));
          const ot = svgEl('text', {
            x: cx0 + cellW / 2, y: cellY + 15,
            'text-anchor': 'middle',
            fill: cTxt,
            'font-size': 8.5,
            'font-weight': 700,
            'font-family': 'var(--font-mono)'
          });
          ot.textContent = hasOffset ? `#${entry.offset}` : '—';
          g.appendChild(ot);
        });

        // Footer caption
        const footEl = svgEl('text', {
          x: cc.x + 12, y: cc.y + 96,
          fill: isOffline ? P.rose : P.textMuted,
          'font-size': 8.7,
          'font-family': 'var(--font-mono)'
        });
        footEl.textContent = footerText;
        g.appendChild(footEl);

        // Click interaction directly on controller card
        g.addEventListener('click', () => {
          if (busy) return;
          if (ctrl.status === 'offline') {
            recoverController(ctrl.id);
          } else {
            crashController(ctrl.id);
          }
        });

        staticLayer.appendChild(g);
      });

      // 5. Middle Band: Replicated __cluster_metadata Commit Log Strip (y=176..248)
      staticLayer.appendChild(svgEl('rect', {
        x: 16, y: 176, width: 788, height: 72, rx: 12,
        fill: P.bgCard,
        stroke: hasQuorum ? P.tintCyan(0.45) : P.tintRose(0.45),
        'stroke-width': 1.5
      }));

      const logTitle = svgEl('text', {
        x: 30, y: 193,
        fill: P.cyan,
        'font-size': 9.6,
        'font-weight': 800,
        'font-family': 'var(--font-mono)'
      });
      logTitle.textContent = 'INTERNAL RAFT LOG: __cluster_metadata (Partition 0)';
      staticLayer.appendChild(logTitle);

      const logMeta = svgEl('text', {
        x: 790, y: 193,
        'text-anchor': 'end',
        fill: P.textMuted,
        'font-size': 9.2,
        'font-weight': 700,
        'font-family': 'var(--font-mono)'
      });
      logMeta.textContent = `Committed HW: offset ${hw} · Showing latest ${Math.min(6, logEntries.length)} records`;
      staticLayer.appendChild(logMeta);

      const visibleLog = logEntries.slice(-6);
      const logCellW = 120;
      const logCellGap = 8;
      visibleLog.forEach((entry, i) => {
        const lx = 30 + i * (logCellW + logCellGap);
        const ly = 201;
        const isComm = entry.committed;

        staticLayer.appendChild(svgEl('rect', {
          x: lx, y: ly, width: logCellW, height: 39, rx: 7,
          fill: isComm ? P.tintEmerald(0.11) : P.tintAmber(0.16),
          stroke: isComm ? P.emerald : P.amber,
          'stroke-width': 1.2,
          'stroke-dasharray': isComm ? 'none' : '4 3'
        }));

        const offEl = svgEl('text', {
          x: lx + 7, y: ly + 12,
          fill: isComm ? P.emerald : P.amber,
          'font-size': 8.2,
          'font-weight': 800,
          'font-family': 'var(--font-mono)'
        });
        offEl.textContent = `off:${entry.offset} · E${entry.epoch}`;
        staticLayer.appendChild(offEl);

        const stEl = svgEl('text', {
          x: lx + logCellW - 7, y: ly + 12,
          'text-anchor': 'end',
          fill: isComm ? P.emerald : P.amber,
          'font-size': 8.2,
          'font-weight': 800,
          'font-family': 'var(--font-mono)'
        });
        stEl.textContent = isComm ? 'HW ✓' : 'WAIT';
        staticLayer.appendChild(stEl);

        const opEl = svgEl('text', {
          x: lx + 7, y: ly + 25,
          fill: P.text,
          'font-size': 9.4,
          'font-weight': 700
        });
        opEl.textContent = entry.op;
        staticLayer.appendChild(opEl);

        const detEl = svgEl('text', {
          x: lx + 7, y: ly + 35,
          fill: P.textMuted,
          'font-size': 8,
          'font-family': 'var(--font-mono)'
        });
        detEl.textContent = entry.detail;
        staticLayer.appendChild(detEl);
      });

      // 6. Broker Pull Channel (y=248..296)
      const leaderCoord = leader ? CTRL_COORDS[leader.id - 1] : null;
      const railColor = hasQuorum ? P.tintCyan(0.55) : P.lineNeutral(0.25);

      // Horizontal pull bus at y=272
      drawLine(staticLayer, 148, 272, 672, 272, railColor, !hasQuorum);
      if (leaderCoord) {
        const feedLine = drawLine(staticLayer, leaderCoord.cx, 248, leaderCoord.cx, 272, P.emerald, false);
        feedLine.setAttribute('stroke-width', '2.2');
      }
      BROKER_COORDS.forEach(bc => {
        drawLine(staticLayer, bc.cx, 272, bc.cx, 296, railColor, false);
      });

      // Subtle pill label on pull bus (placed away from leader stem)
      const labelX = leaderCoord && leaderCoord.cx === 410 ? 279 : 410;
      staticLayer.appendChild(svgEl('rect', {
        x: labelX - 96, y: 263, width: 192, height: 17, rx: 8,
        fill: P.canvasBg,
        stroke: hasQuorum ? P.tintCyan(0.4) : P.lineNeutral(0.3),
        'stroke-width': 1
      }));
      drawLabel(
        staticLayer,
        labelX,
        274.5,
        hasQuorum ? `BROKERS PULL MetaΔ FROM C${leader.id}` : 'BROKERS CACHED (WAITING QUORUM)',
        hasQuorum ? P.cyan : P.textMuted,
        8.2
      );

      // 7. Bottom Row: 3 Kafka Broker Nodes (Non-Voting Observers)
      BROKER_COORDS.forEach((bc, idx) => {
        const br = brokers[idx];
        const caughtUp = br.cacheOffset >= hw;
        const isPulsed = pulseBrokerIds.has(br.id);

        const bStroke = isPulsed ? P.emerald : (caughtUp ? P.cyan : P.amber);
        const bFill = isPulsed ? P.tintEmerald(0.12) : P.bgCard;

        staticLayer.appendChild(svgEl('rect', {
          x: bc.x, y: bc.y, width: bc.w, height: bc.h, rx: 11,
          fill: bFill,
          stroke: bStroke,
          'stroke-width': isPulsed ? 2 : 1.5
        }));

        const bt = svgEl('text', {
          x: bc.x + 12, y: bc.y + 21,
          fill: P.text,
          'font-size': 11.8,
          'font-weight': 800
        });
        bt.textContent = `Kafka Broker ${br.id}`;
        staticLayer.appendChild(bt);

        // Observer badge
        staticLayer.appendChild(svgEl('rect', {
          x: bc.x + bc.w - 78, y: bc.y + 8, width: 68, height: 17, rx: 8,
          fill: P.tintCyan(0.16),
          stroke: P.cyan,
          'stroke-width': 0.9
        }));
        const obsTxt = svgEl('text', {
          x: bc.x + bc.w - 44, y: bc.y + 19.5,
          'text-anchor': 'middle',
          fill: P.cyan,
          'font-size': 7.8,
          'font-weight': 800,
          'font-family': 'var(--font-mono)'
        });
        obsTxt.textContent = 'OBSERVER';
        staticLayer.appendChild(obsTxt);

        const cacheEl = svgEl('text', {
          x: bc.x + 12, y: bc.y + 42,
          fill: caughtUp ? P.emerald : P.amber,
          'font-size': 9.6,
          'font-weight': 700,
          'font-family': 'var(--font-mono)'
        });
        cacheEl.textContent = `Metadata Cache: offset ${br.cacheOffset} ${caughtUp ? '✓' : '↻'}`;
        staticLayer.appendChild(cacheEl);

        const followEl = svgEl('text', {
          x: bc.x + 12, y: bc.y + 59,
          fill: P.textMuted,
          'font-size': 8.8,
          'font-family': 'var(--font-mono)'
        });
        const observerState = brokerFetchStates.get(br.id) || 'FETCH LOOP';
        followEl.textContent = leader
          ? `Observer Fetch → C${br.leaderId} · ${observerState}`
          : `Observer Fetch · ${observerState} · cached`;
        staticLayer.appendChild(followEl);

        const lastEl = svgEl('text', {
          x: bc.x + 12, y: bc.y + 74,
          fill: P.textSoft,
          'font-size': 8.6,
          'font-family': 'var(--font-mono)'
        });
        lastEl.textContent = `Last Δ: ${br.lastOp} · non-voting observer`;
        staticLayer.appendChild(lastEl);
      });
    }

    function routeCtrlPoints(fromId, toId) {
      const a = CTRL_COORDS[fromId - 1];
      const b = CTRL_COORDS[toId - 1];
      if (Math.abs(fromId - toId) === 1) {
        // The controller cards are close together; a straight edge-to-edge
        // path was only 34 px and made Vote/PreVote responses almost invisible.
        // Route ordinary point-to-point messages along a lower lane.
        const laneY = (fromId + toId) <= 3 ? 158 : 166;
        return [[a.cx, 148], [a.cx, laneY], [b.cx, laneY], [b.cx, 148]];
      }
      // C1 <-> C3 uses a lower quorum arc, kept below the controller cards.
      return [[a.cx, 148], [a.cx, 169], [410, 173], [b.cx, 169], [b.cx, 148]];
    }

    // Two peer messages can be in flight at the same time. Use separate lanes
    // so opposing packets remain visually distinct instead of occupying the
    // same centerline and appearing as one ball.
    function routeCtrlBidirectionalPoints(fromId, toId) {
      const a = CTRL_COORDS[fromId - 1];
      const b = CTRL_COORDS[toId - 1];
      const laneY = fromId < toId ? 154 : 170;
      return [[a.cx, 148], [a.cx, laneY], [b.cx, laneY], [b.cx, 148]];
    }

    function sendBidirectionalControllerPackets(color, duration, labels, onBothArrived) {
      let arrivals = 0;
      const onArrive = () => {
        arrivals += 1;
        if (arrivals === 2 && onBothArrived) onBothArrived();
      };
      // Both directions start together; each packet carries its own protocol
      // label so requests and their later replies cannot be mistaken for one.
      sendPacket(routeCtrlBidirectionalPoints(2, 3), color, duration, onArrive,
        { label: labels[0], labelFontSize: 7.5 });
      sendPacket(routeCtrlBidirectionalPoints(3, 2), color, duration, onArrive,
        { label: labels[1], labelFontSize: 7.5 });
    }

    function brokerToLeaderPoints(brokerId, leaderId) {
      const b = BROKER_COORDS[brokerId - 1];
      const l = CTRL_COORDS[leaderId - 1];
      return [[b.cx, 296], [b.cx, 272], [l.cx, 272], [l.cx, 248]];
    }

    function leaderToBrokerPoints(leaderId, brokerId) {
      const b = BROKER_COORDS[brokerId - 1];
      const l = CTRL_COORDS[leaderId - 1];
      return [[l.cx, 248], [l.cx, 272], [b.cx, 272], [b.cx, 296]];
    }

    // KRaft Fetch is a single outstanding pull per follower/observer. A request
    // waits at the leader until records become available or maxWaitMs expires;
    // only then does the receiver issue the next Fetch at the same offset.
    function sendVoterFetchResponse(voterId, leaderId, hasRecords) {
      const voter = controllers.find(c => c.id === voterId);
      const leader = controllers.find(c => c.id === leaderId);
      if (!voter || !leader || voter.status !== 'standby' || leader.status !== 'leader') return;

      cancelPoll(`voterWait:${voterId}`);
      pendingVoterFetches.delete(voterId);
      voterFetchStates.set(voterId, 'RESPONSE PENDING');
      draw();
      const P = getThemePalette();
      const requestedOffset = voter.leo;
      // FetchResponse contents are fixed when the leader constructs the reply,
      // not when the animated packet later reaches the follower.
      const responseLeo = leader.leo;
      const responseHighWatermark = leader.hw;
      const responseLabel = hasRecords
        ? `FetchResp + · @${requestedOffset}`
        : `FetchResp Ø · HW ${responseHighWatermark}`;
      sendPacket(routeCtrlPoints(leaderId, voterId), P.emerald, 650, () => {
        const currentLeader = getLeader();
        if (!alive || voter.status !== 'standby' || !currentLeader || currentLeader.id !== leaderId) {
          voterFetchInFlight.delete(voterId);
          voterFetchStates.set(voterId, 'NO RESPONSE');
          draw();
          return;
        }

        if (hasRecords) voter.leo = Math.max(voter.leo, responseLeo);
        // Followers learn the leader's committed boundary from the response.
        voter.hw = Math.min(voter.leo, Math.max(voter.hw, responseHighWatermark));
        voter.epoch = epoch;
        // KIP-996: a Follower that has successfully fetched from its known
        // leader rejects PreVotes. A newly-created FollowerState starts false.
        voter.hasFetchedFromLeader = true;
        voterFetchInFlight.delete(voterId);
        voterFetchStates.set(voterId, hasRecords ? 'APPENDED · NEXT FETCH' : 'HW UPDATED / EMPTY');
        draw();

        // IMPORTANT: receipt/appending of this response is not yet reported
        // back to the leader. The next FetchRequest will carry the new LEO.
        schedulePoll(`voter:${voterId}`, () => startVoterFetchCycle(voterId), hasRecords ? 160 : 100);
      }, { label: responseLabel });
    }

    function startVoterFetchCycle(voterId) {
      const voter = controllers.find(c => c.id === voterId);
      if (!voter || voter.status !== 'standby' || voterFetchInFlight.has(voterId)) return;
      if (failureDetectionPending) return;
      const leader = getLeader();
      if (!leader) return;

      const leaderId = leader.id;
      const requestOffset = voter.leo;
      voterFetchInFlight.add(voterId);
      voterFetchStates.set(voterId, 'REQUESTING');
      draw();
      const P = getThemePalette();
      sendPacket(routeCtrlPoints(voterId, leaderId), P.violet, 650, () => {
        const currentLeader = getLeader();
        if (!alive || voter.status !== 'standby' || !currentLeader || currentLeader.id !== leaderId) {
          voterFetchInFlight.delete(voterId);
          voterFetchStates.set(voterId, 'NO RESPONSE');
          draw();
          return;
        }

        // This is the moment the leader learns that the follower has appended
        // what it received in the previous FetchResponse.
        voter.leaderReportedLeo = Math.max(
          Number.isFinite(voter.leaderReportedLeo) ? voter.leaderReportedLeo : -1,
          requestOffset
        );
        maybeAdvanceLeaderHighWatermark(currentLeader);

        // A waiting metadata-write callback is satisfied only by a later
        // FetchRequest that reports the appended record's new exclusive LEO.
        if (requestOffset >= currentLeader.leo) {
          notifyFetchWaiters(voterFetchWaiters, voterId, {
            voter,
            leader: currentLeader,
            reportedOffset: requestOffset
          });
        }

        const hasRecords = currentLeader.leo > requestOffset;
        if (hasRecords) {
          // The already-outstanding request receives records. The follower
          // must append them and then issue another FetchRequest to report its LEO.
          sendVoterFetchResponse(voterId, leaderId, true);
        } else if (currentLeader.hw > voter.hw) {
          // Even an empty response can carry a newer committed HW to the follower.
          sendVoterFetchResponse(voterId, leaderId, false);
        } else {
          // Park the existing request. A later append wakes it; otherwise the
          // implementation's fixed maxWaitMs expires into an empty response.
          voterFetchStates.set(voterId, 'WAITING');
          pendingVoterFetches.set(voterId, { leaderId });
          draw();
          schedulePoll(`voterWait:${voterId}`, () => {
            const pending = pendingVoterFetches.get(voterId);
            if (pending && pending.leaderId === leaderId) {
              sendVoterFetchResponse(voterId, leaderId, false);
            }
          }, RAFT_FETCH_MAX_WAIT_MS);
        }
      }, { label: `FetchReq C${voterId} @${requestOffset}` });
    }

    function ensureVoterFetchCycle(voterId) {
      if (!voterFetchInFlight.has(voterId) && !pollTimers.has(`voter:${voterId}`)) {
        startVoterFetchCycle(voterId);
      }
    }

    function sendBrokerFetchResponse(brokerId, leaderId, hasDelta) {
      const broker = brokers.find(b => b.id === brokerId);
      const leader = controllers.find(c => c.id === leaderId);
      if (!broker || !leader || leader.status !== 'leader') return;

      cancelPoll(`brokerWait:${brokerId}`);
      pendingBrokerFetches.delete(brokerId);
      brokerFetchStates.set(brokerId, 'RESPONSE PENDING');
      draw();
      const P = getThemePalette();
      const requestedOffset = broker.cacheOffset;
      const responseHighWatermark = leader.hw;
      const responseLabel = hasDelta
        ? `ObsResp committed Δ · HW ${responseHighWatermark}`
        : `ObsResp Ø · HW ${responseHighWatermark}`;
      sendPacket(leaderToBrokerPoints(leaderId, brokerId), P.emerald, 620, () => {
        const currentLeader = getLeader();
        if (!alive || !currentLeader || currentLeader.id !== leaderId) {
          brokerFetchInFlight.delete(brokerId);
          brokerFetchStates.set(brokerId, 'NO RESPONSE');
          draw();
          return;
        }

        if (hasDelta) {
          // This observer response exposes only the committed metadata boundary
          // that existed when the leader constructed the FetchResponse.
          broker.cacheOffset = Math.max(broker.cacheOffset, responseHighWatermark);
          broker.leaderId = leaderId;
          const latestCommitted = [...logEntries].reverse().find(entry =>
            entry.committed && entry.offset < responseHighWatermark
          );
          if (latestCommitted) broker.lastOp = latestCommitted.op;
          pulseBrokerIds.add(brokerId);
        }
        brokerFetchInFlight.delete(brokerId);
        brokerFetchStates.set(brokerId, hasDelta ? 'METAΔ' : 'EMPTY · RETRY');
        draw();
        if (hasDelta) notifyFetchWaiters(brokerFetchWaiters, brokerId, { broker, leader: currentLeader });
        schedulePoll(`broker:${brokerId}`, () => startBrokerObserverFetchCycle(brokerId), hasDelta ? 180 : 100);
      }, { label: responseLabel });
    }

    function startBrokerObserverFetchCycle(brokerId) {
      const broker = brokers.find(b => b.id === brokerId);
      if (!broker || brokerFetchInFlight.has(brokerId) || failureDetectionPending) return;
      const leader = getLeader();
      if (!leader) return;

      const leaderId = leader.id;
      brokerFetchInFlight.add(brokerId);
      brokerFetchStates.set(brokerId, 'REQUESTING');
      draw();
      const P = getThemePalette();
      sendPacket(brokerToLeaderPoints(brokerId, leaderId), P.cyan, 620, () => {
        const currentLeader = getLeader();
        if (!alive || !currentLeader || currentLeader.id !== leaderId) {
          brokerFetchInFlight.delete(brokerId);
          brokerFetchStates.set(brokerId, 'NO RESPONSE');
          draw();
          return;
        }

        const hasDelta = broker.cacheOffset < currentLeader.hw;
        if (hasDelta) {
          sendBrokerFetchResponse(brokerId, leaderId, true);
        } else {
          // Broker observers use the same Raft Fetch max-wait constant, but
          // they are not voters and never enter the election state machine.
          brokerFetchStates.set(brokerId, 'WAITING');
          pendingBrokerFetches.set(brokerId, { leaderId });
          draw();
          schedulePoll(`brokerWait:${brokerId}`, () => {
            const pending = pendingBrokerFetches.get(brokerId);
            if (pending && pending.leaderId === leaderId) {
              sendBrokerFetchResponse(brokerId, leaderId, false);
            }
          }, RAFT_FETCH_MAX_WAIT_MS);
        }
      }, { label: `ObsFetchReq B${brokerId} @${broker.cacheOffset}` });
    }

    function ensureBrokerFetchCycle(brokerId) {
      if (!brokerFetchInFlight.has(brokerId) && !pollTimers.has(`broker:${brokerId}`)) {
        startBrokerObserverFetchCycle(brokerId);
      }
    }

    function startAllFetchLoops() {
      if (!alive || failureDetectionPending || !getLeader()) return;
      controllers.filter(c => c.status === 'standby').forEach(c => {
        if (!voterFetchInFlight.has(c.id) && !pollTimers.has(`voter:${c.id}`)) {
          schedulePoll(`voter:${c.id}`, () => startVoterFetchCycle(c.id), 120);
        }
      });
      brokers.forEach(b => {
        if (!brokerFetchInFlight.has(b.id) && !pollTimers.has(`broker:${b.id}`)) {
          schedulePoll(`broker:${b.id}`, () => startBrokerObserverFetchCycle(b.id), 160);
        }
      });
    }

    // ==================== ACTION 1: APPEND METADATA EVENT ====================
    function appendMetadataEvent() {
      if (busy || animationPaused) return;
      const P = getThemePalette();
      const leader = getLeader();
      const online = getOnlineControllers();
      const token = runToken;

      if (!leader || online.length < 2) {
        setPhase('Write Fenced · No Quorum', 'badge-rose');
        addLog(`❌ Write rejected: ${online.length}/3 voters online (need majority 2/3 to commit).`, 'err');
        if (online.length === 1) {
          const survivor = CTRL_COORDS[online[0].id - 1];
          sendPacket([[survivor.cx, 148], [survivor.cx, 176]], P.rose, 520, null, { label: 'Fenced (1/3)' });
        }
        updateTelemetry();
        return;
      }

      busy = true;
      updateTelemetry();

      const evt = METADATA_EVENTS[eventIdx % METADATA_EVENTS.length];
      eventIdx++;
      const nextOffset = logEntries.length;
      const nextLeo = nextOffset + 1;
      const record = { offset: nextOffset, op: evt.op, detail: evt.detail, committed: false, epoch };
      logEntries.push(record);
      leader.leo = nextLeo;
      pulseCtrlIds.add(leader.id);

      setPhase(`1/3 · C${leader.id} Appends off:${nextOffset}`, 'badge-amber');
      addLog(`📝 C${leader.id} appended off:${nextOffset} (${evt.op}: ${evt.detail}) [uncommitted]`, 'warn');
      draw();

      const lCoord = CTRL_COORDS[leader.id - 1];
      sendPacket([[lCoord.cx, 148], [lCoord.cx, 176]], P.amber, 420, () => {
        if (!alive || token !== runToken) return;
        pulseCtrlIds.clear();
        const onlineStandbys = controllers.filter(c => c.status === 'standby');
        if (onlineStandbys.length === 0) {
          busy = false;
          setPhase('Replication Incomplete · No Majority', 'badge-rose');
          addLog('❌ No online follower can replicate the new record; it remains uncommitted.', 'err');
          draw();
          updateTelemetry();
          return;
        }

        setPhase('2/3 · Waiting for follower append + next FetchRequest', 'badge-violet');
        addLog(`📥 The follower's first FetchResponse delivers off:${nextOffset}. It appends locally; only its next FetchRequest reports the new LEO to C${leader.id}.`, 'info');

        let observerPropagationStarted = false;
        const startObserverPropagation = () => {
          if (!alive || token !== runToken || observerPropagationStarted) return;
          if (!record.committed || leader.hw < nextLeo) return;
          observerPropagationStarted = true;
          draw();
          setPhase(`3/3 · HW=${leader.hw} committed → broker observers`, 'badge-emerald');
          addLog(`✅ C${leader.id} learned a follower LEO=${nextLeo} from the subsequent FetchRequest. Leader + follower form the 2/3 majority, so HW advances to ${leader.hw}.`, 'ok');

          // Broker observers can only apply/materialize metadata below the
          // committed HW. Their cacheOffset here represents applied metadata,
          // not the raw observer log's physical LEO.
          let brokersSynced = 0;
          const finishBrokerFetch = () => {
            if (!alive || token !== runToken) return;
            brokersSynced++;
            if (brokersSynced !== brokers.length) return;
            pulseCtrlIds.clear();
            pulseBrokerIds.clear();
            busy = false;
            const allInSync = brokers.every(br => br.cacheOffset >= leader.hw);
            setPhase(allInSync ? 'Ready · All Broker Caches Committed' : 'Committed · Broker Caches Catching Up', allInSync ? 'badge-emerald' : 'badge-amber');
            addLog(allInSync
              ? `📡 Brokers B1–B3 applied committed MetaΔ #${nextOffset}; visible next offset=${leader.hw}.`
              : `⚠️ Metadata committed at HW=${leader.hw}, but one or more broker caches are behind.`, allInSync ? 'ok' : 'warn');
            draw();
            updateTelemetry();
            startAllFetchLoops();
          };

          setPhase(`3/3 · Observer FetchResponses carry committed HW=${leader.hw}`, 'badge-cyan');
          addLog('📡 Broker observers receive/apply the metadata update only after the leader HW has advanced.', 'info');
          brokers.forEach(br => {
            addFetchWaiter(brokerFetchWaiters, br.id, finishBrokerFetch);
            const pending = pendingBrokerFetches.get(br.id);
            if (pending && pending.leaderId === leader.id && br.cacheOffset < leader.hw) {
              sendBrokerFetchResponse(br.id, leader.id, true);
            }
            ensureBrokerFetchCycle(br.id);
          });
        };

        onlineStandbys.forEach(st => {
          // The acknowledgement waiter fires on a later FetchRequest carrying
          // the follower's advanced LEO—not when its FetchResponse packet lands.
          addFetchWaiter(voterFetchWaiters, st.id, ({ reportedOffset, leader: reportingLeader }) => {
            if (!alive || token !== runToken) return;
            if (reportedOffset >= nextLeo && reportingLeader.hw >= nextLeo && record.committed) {
              startObserverPropagation();
            }
          });

          // A request already parked at the leader is completed with the new
          // record. That response does not itself advance the leader's HW.
          const pending = pendingVoterFetches.get(st.id);
          if (pending && pending.leaderId === leader.id) {
            sendVoterFetchResponse(st.id, leader.id, true);
          }
          ensureVoterFetchCycle(st.id);
        });
      }, { label: `Local append #${nextOffset}` });
    }

    function clearFetchCyclesForLeaderChange() {
      controllers.forEach(voter => {
        cancelPoll(`voter:${voter.id}`);
        cancelPoll(`voterWait:${voter.id}`);
        pendingVoterFetches.delete(voter.id);
        voterFetchInFlight.delete(voter.id);
        voterFetchWaiters.delete(voter.id);
      });
      brokers.forEach(broker => {
        cancelPoll(`broker:${broker.id}`);
        cancelPoll(`brokerWait:${broker.id}`);
        pendingBrokerFetches.delete(broker.id);
        brokerFetchInFlight.delete(broker.id);
        brokerFetchWaiters.delete(broker.id);
      });
    }

    // ==================== ACTION 2: CRASH CONTROLLER / FAILOVER ====================
    function crashController(targetId) {
      if (busy || animationPaused) return;
      const target = controllers.find(c => c.id === targetId);
      if (!target || target.status === 'offline') return;

      const P = getThemePalette();
      const token = runToken;
      const wasLeader = target.status === 'leader';

      target.status = 'offline';
      const remaining = getOnlineControllers();

      // Case A: Remaining online voters < 2 -> QUORUM LOST
      if (remaining.length < 2) {
        clearFetchCyclesForLeaderChange();
        remaining.forEach(c => {
          if (c.status === 'leader') c.status = 'standby';
        });
        setPhase('QUORUM LOST (1/3) · Writes Fenced', 'badge-rose');
        addLog(`🚨 Controller ${target.id} crashed! Only ${remaining.length}/3 voter online — Quorum lost (need 2/3).`, 'err');
        draw();
        updateTelemetry();
        return;
      }

      // Case B: Standby crashed, Leader still alive with 2/3 quorum
      if (!wasLeader) {
        cancelPoll(`voter:${target.id}`);
        cancelPoll(`voterWait:${target.id}`);
        pendingVoterFetches.delete(target.id);
        voterFetchInFlight.delete(target.id);
        voterFetchWaiters.delete(target.id);
        const leader = getLeader();
        setPhase('Degraded Quorum (2/3) · Operational', 'badge-amber');
        addLog(`⚠️ Standby Controller ${target.id} crashed. Quorum 2/3 intact — C${leader.id} still active.`, 'warn');
        draw();
        updateTelemetry();
        return;
      }

      // Case C: the leader is down but a majority of voters remains. An empty
      // FetchResponse is still success; here the already-outstanding Fetches
      // receive no response from the crashed leader.
      failureDetectionPending = true;
      busy = true;
      const timeoutMs = getQuorumFetchTimeoutMs();
      setPhase(`No FetchResponse · ${timeoutMs} ms timeout`, 'badge-amber');

      remaining.filter(c => c.status === 'standby').forEach(voter => {
        cancelPoll(`voterWait:${voter.id}`);
        pendingVoterFetches.delete(voter.id);
        cancelPoll(`voter:${voter.id}`);
        if (!voterFetchInFlight.has(voter.id)) {
          voterFetchInFlight.add(voter.id);
          sendPacket(routeCtrlPoints(voter.id, target.id), P.violet, 620, () => {
            if (!alive || voter.status !== 'standby') return;
            voterFetchStates.set(voter.id, 'NO RESPONSE');
            draw();
          }, { label: 'FetchRequest · no reply' });
        }
        voterFetchStates.set(voter.id, 'NO RESPONSE');
      });

      brokers.forEach(br => {
        cancelPoll(`brokerWait:${br.id}`);
        pendingBrokerFetches.delete(br.id);
        cancelPoll(`broker:${br.id}`);
        if (!brokerFetchInFlight.has(br.id)) {
          brokerFetchInFlight.add(br.id);
          sendPacket(brokerToLeaderPoints(br.id, target.id), P.cyan, 600, () => {
            if (!alive) return;
            brokerFetchStates.set(br.id, 'NO RESPONSE');
            draw();
          }, { label: 'Observer Fetch · no reply' });
        }
        brokerFetchStates.set(br.id, 'NO RESPONSE');
      });

      addLog(`🚨 C${target.id} crashed. The controllers' outstanding Fetches get no response; broker observers also lose the metadata leader but cannot vote.`, 'warn');
      draw();
      updateTelemetry();
      // This teaching run models both followers' Fetch timers expiring together.
      // Their first PreVote round is concurrent; PreVotes are non-binding, so
      // both Prospective voters may grant each other a PreVote. They can then
      // split the formal vote in the same epoch. Randomized election timers
      // desynchronize the retry; C2 is chosen as the illustrative first retry.
      const electionVoters = remaining.filter(c => c.status === 'standby').sort((a, b) => a.id - b.id);
      pendingFailoverTimeouts = 0;
      setPhase(`Simultaneous Fetch timeouts · ${timeoutMs} ms`, 'badge-amber');
      safeSchedule(() => runSimultaneousFailover(token, electionVoters), timeoutMs, token);
      updateTelemetry();
      draw();
    }


    // Deterministic teaching scenario for simultaneous follower timeouts.
    // It illustrates a valid KIP-996 path, not a guaranteed winner/order.
    function runSimultaneousFailover(token, voters) {
      if (!alive || token !== runToken || getLeader() || voters.length !== 2) return;
      const [c2, c3] = voters;
      const P = getThemePalette();
      voters.forEach(v => {
        voterFetchInFlight.delete(v.id);
        v.status = 'prospective';
        voterFetchStates.set(v.id, 'TIMEOUT · PROSPECTIVE');
      });
      failureDetectionPending = false;
      setPhase('1/4 · PreVote Requests (PreVote=true)', 'badge-cyan');
      addLog(`⏱️ Both followers' ${getQuorumFetchTimeoutMs()} ms Fetch timers expire together. C2 and C3 enter Prospective; epoch ${epoch} is unchanged.`, 'warn');
      addLog('⚡ Both Prospective voters send non-binding PreVote VoteRequests to each other.', 'info');
      draw();

      // Exchange 1: two PreVote requests, one in each direction.
      sendBidirectionalControllerPackets(P.cyan, 430,
        ['PreVote Req · C2→C3', 'PreVote Req · C3→C2'], () => {
          if (!alive || token !== runToken) return;
          setPhase('2/4 · PreVote Responses (VoteResponse, PreVote=true)', 'badge-emerald');
          addLog('📨 Both PreVote requests arrived. Each eligible Prospective voter grants the other a non-binding PreVote.', 'ok');
          draw();

          // Exchange 2: two positive VoteResponses with PreVote=true.
          sendBidirectionalControllerPackets(P.emerald, 430,
            ['PreVote Resp ✓ · C2→C3', 'PreVote Resp ✓ · C3→C2'], () => {
              if (!alive || token !== runToken) return;
              setPhase('3/4 · Standard VoteRequests (PreVote=false)', 'badge-amber');
              safeSchedule(() => {
                if (!alive || token !== runToken) return;
                epoch += 1;
                voters.forEach(v => { v.status = 'candidate'; v.epoch = epoch; v.votedFor = v.id; });
                addLog(`🗳️ Both PreVote replies arrived. Both have a PreVote majority; they become Candidates in epoch ${epoch}, vote for themselves, and send standard VoteRequests.`, 'info');
                draw();

                // Exchange 3: two formal VoteRequests in the new epoch.
                sendBidirectionalControllerPackets(P.amber, 430,
                  [`VoteReq E${epoch} · C2→C3`, `VoteReq E${epoch} · C3→C2`], () => {
                    if (!alive || token !== runToken) return;
                    setPhase('4/4 · Standard VoteResponses (PreVote=false)', 'badge-rose');
                    addLog('📨 Both formal VoteRequests arrived. Each Candidate has already voted for itself, so neither can grant the other a vote in this epoch.', 'warn');
                    draw();

                    // Exchange 4: two rejected formal VoteResponses.
                    sendBidirectionalControllerPackets(P.rose, 430,
                      ['VoteResp ✕ · C2→C3', 'VoteResp ✕ · C3→C2'], () => {
                        if (!alive || token !== runToken) return;
                        // The election timer conceptually began when both nodes became
                        // Candidates. This fixed visual interval represents the remaining
                        // randomized timer; it is not an exponential backoff.
                        setPhase('Remaining Randomized Election Timeout · C2 expires first', 'badge-rose');
                        addLog('⏳ Both formal responses are rejections; neither Candidate has a majority. The remaining randomized election timer desynchronizes the retry. This illustrative draw has C2 expire first.', 'warn');
                        draw();
                        safeSchedule(() => retryAsC2(token, c2, c3), 1050, token);
                      });
                  });
              }, 450, token);
            });
        });
    }

    function retryAsC2(token, c2, c3) {
      if (!alive || token !== runToken || getLeader()) return;
      c2.status = 'prospective';
      c2.votedFor = null;
      voterFetchStates.set(c2.id, 'ELECTION TIMEOUT · RETRY');
      setPhase('Randomized Election Timeout Expired · C2 retries PreVote', 'badge-cyan');
      addLog(`⏱️ C2's randomized election timer expires first in this illustrative run. C2 returns to Prospective; C3 remains Candidate.`, 'warn');
      draw();

      // Retry PreVote request: C2 -> C3.
      sendPacket(routeCtrlPoints(c2.id, c3.id), getThemePalette().cyan, 430, () => {
        if (!alive || token !== runToken) return;
        setPhase('Retry PreVote Response · C3 grants C2', 'badge-emerald');
        addLog('📨 C3 (still Candidate) grants C2 a non-binding PreVote. PreVotes do not consume C3’s formal vote for this epoch.', 'ok');

        // Retry PreVote response: C3 -> C2.
        sendPacket(routeCtrlPoints(c3.id, c2.id), getThemePalette().emerald, 430, () => {
          if (!alive || token !== runToken) return;
          epoch += 1;
          c2.status = 'candidate';
          c2.epoch = epoch;
          c2.votedFor = c2.id;
          setPhase(`C2 VoteRequest · Epoch ${epoch}`, 'badge-amber');
          addLog(`🗳️ After the PreVote grant, C2 becomes Candidate in higher epoch ${epoch}, votes for itself, and sends a standard VoteRequest to C3.`, 'info');
          draw();

          // Formal VoteRequest: C2 -> C3.
          sendPacket(routeCtrlPoints(c2.id, c3.id), getThemePalette().amber, 430, () => {
            if (!alive || token !== runToken) return;
            // A higher-epoch request moves C3 to Unattached before vote evaluation.
            c3.epoch = epoch;
            c3.status = 'unattached';
            c3.votedFor = null;
            setPhase('C3 Unattached · Standard VoteResponse', 'badge-emerald');
            draw();

            // Formal VoteResponse: C3 -> C2.
            sendPacket(routeCtrlPoints(c3.id, c2.id), getThemePalette().emerald, 430, () => {
              if (!alive || token !== runToken) return;
              c3.votedFor = c2.id;
              c2.status = 'leader';
              c2.votedFor = c2.id;
              c2.hw = Math.min(c2.leo, getCommittedHw());
              c3.status = 'standby';
              c3.hasFetchedFromLeader = false;
              resetLeaderReplicaReports(c2);
              addLog(`✅ C3 transitions to Unattached on higher epoch ${epoch} and grants C2's standard vote. C2 has 2/3 votes and becomes leader.`, 'ok');
              clearFetchCyclesForLeaderChange();
              setPhase(`C2 Elected Leader · Epoch ${epoch}`, 'badge-emerald');
              draw();
              safeSchedule(() => {
                if (!alive || token !== runToken) return;
                busy = false;
                failureDetectionPending = false;
                pendingFailoverTimeouts = 0;
                addLog('📡 C3 resumes Fetching from C2; broker observers discover the new metadata leader. The quorum is operational at 2/3.', 'info');
                draw();
                updateTelemetry();
                startAllFetchLoops();
              }, 900, token);
            }, { label: 'VoteResp ✓ · C3→C2' });
          }, { label: `VoteReq E${epoch} · C2→C3` });
        }, { label: 'PreVoteResp ✓ · C3→C2' });
      }, { label: 'PreVoteReq · C2→C3' });
    }

    function runElection(token, reasonText, candidateId) {
      const P = getThemePalette();
      const online = getOnlineControllers();
      const majority = Math.floor(controllers.length / 2) + 1;
      if (online.length < majority) {
        busy = false;
        setPhase('Quorum Lost · No Election Majority', 'badge-rose');
        addLog(`❌ Election cannot proceed: ${online.length}/3 voters online; majority ${majority} is required.`, 'err');
        draw();
        updateTelemetry();
        return;
      }

      // A failover timer identifies the voter whose own fetch timeout expired.
      // Recovery can still use the first available prospective voter.
      const candidate = candidateId
        ? online.find(c => c.id === candidateId && c.status === 'prospective')
        : online.find(c => c.status === 'prospective') || online.find(c => c.status === 'standby');
      if (!candidate) return;
      const peers = online.filter(c => c.id !== candidate.id);

      busy = true;
      updateTelemetry();

      // The caller has already moved this specific voter to Prospective. Kafka
      // sends PreVote immediately; the randomized election timer is a response
      // window, not a delay before this first request.
      candidate.status = 'prospective';
      setPhase(`C${candidate.id} Pre-Vote · Epoch ${epoch} unchanged`, 'badge-cyan');
      addLog(`⚡ ${reasonText}. C${candidate.id} is Prospective and immediately sends non-binding PreVote requests (no epoch bump).`, 'warn');
      draw();

      let preVotesGranted = 1; // the prospective voter counts itself
      let preVoteResponsesReceived = 0;

      const failPreVote = () => {
        // The prior leader is still known, so this node returns to Follower.
        // A new FollowerState has not yet fetched successfully from that leader;
        // it may therefore grant a later PreVote (KIP-996).
        candidate.status = 'standby';
        candidate.hasFetchedFromLeader = false;
        candidate.votedFor = null;
        voterFetchStates.set(candidate.id, 'NO RESPONSE');
        busy = pendingFailoverTimeouts > 0;
        setPhase(pendingFailoverTimeouts > 0
          ? `C${candidate.id} PreVote rejected · next follower timer pending`
          : 'Pre-Vote Failed · No Majority', pendingFailoverTimeouts > 0 ? 'badge-amber' : 'badge-rose');
        addLog(`❌ C${candidate.id} received only ${preVotesGranted}/${majority} required Pre-Votes; epoch remains ${epoch}. It returns to Follower. Because it has not fetched successfully from the old leader since that transition, it may grant a later PreVote.`, 'err');
        draw();
        updateTelemetry();
      };

      const completeElection = (votesGranted) => {
        if (!alive || token !== runToken || candidate.status !== 'candidate') return;
        if (votesGranted < majority) {
          // KIP-996: a Candidate that loses/times out returns to Prospective,
          // rather than doing another immediate disruptive epoch bump.
          candidate.status = 'prospective';
          busy = false;
          setPhase('Election Failed · Return to Prospective', 'badge-rose');
          addLog(`❌ C${candidate.id} received only ${votesGranted}/${majority} formal votes. It returns to Prospective without immediately increasing the epoch again.`, 'err');
          draw();
          updateTelemetry();
          return;
        }

        candidate.status = 'leader';
        const hw = getCommittedHw();
        candidate.hw = Math.min(candidate.leo, hw);
        candidate.votedFor = candidate.id;
        resetLeaderReplicaReports(candidate);
        clearFetchCyclesForLeaderChange();
        pulseCtrlIds.add(candidate.id);

        setPhase(`C${candidate.id} Elected Leader · Epoch ${epoch}`, 'badge-emerald');
        addLog(`👑 C${candidate.id} received a majority of formal votes (${votesGranted}/${controllers.length}) and becomes Active Controller in Epoch ${epoch}.`, 'ok');

        // Followers that are behind reconcile from the new leader before normal polling resumes.
        peers.forEach(peer => {
          peer.status = 'standby';
          peer.hasFetchedFromLeader = false;
          voterFetchStates.set(peer.id, 'WAITING FOR NEW LEADER');
          if (peer.leo < candidate.leo) {
            peer.status = 'catching_up';
            sendPacket(routeCtrlPoints(peer.id, candidate.id), P.violet, 560, () => {
              if (!alive || token !== runToken) return;
              sendPacket(routeCtrlPoints(candidate.id, peer.id), P.emerald, 560, () => {
                if (!alive || token !== runToken) return;
                peer.leo = candidate.leo;
                peer.hw = candidate.hw;
                peer.status = 'standby';
                peer.hasFetchedFromLeader = true;
                draw();
              }, { label: 'FetchResponse · LogSync' });
            }, { label: 'FetchRequest · catch-up' });
          }
        });

        draw();
        // Brokers remain observers. Their regular Fetch loops restart below
        // and discover the new leader without a duplicate one-off request.

        safeSchedule(() => {
          if (!alive || token !== runToken) return;
          pulseCtrlIds.clear();
          pulseBrokerIds.clear();
          busy = false;
          failureDetectionPending = false;
          pendingFailoverTimeouts = 0;
          const currOnline = getOnlineControllers().length;
          setPhase(currOnline === 3 ? 'Quorum Healthy · 3/3' : 'Failover Complete · 2/3 Active', currOnline === 3 ? 'badge-emerald' : 'badge-amber');
          addLog(`📡 Controller voters resume Fetch loops; brokers resume non-voting observer Fetches from C${candidate.id}.`, 'info');
          draw();
          updateTelemetry();
          startAllFetchLoops();
        }, 1350, token);
      };

      const beginFormalVote = () => {
        if (!alive || token !== runToken || candidate.status !== 'prospective') return;
        if (preVotesGranted < majority) {
          failPreVote();
          return;
        }

        epoch += 1;
        candidate.status = 'candidate';
        candidate.epoch = epoch;
        candidate.votedFor = candidate.id; // every Candidate votes for itself
        setPhase(`Standard Vote · Epoch ${epoch}`, 'badge-amber');
        addLog(`✅ Pre-Vote majority (${preVotesGranted}/${majority}). C${candidate.id} becomes Candidate, votes for itself, bumps epoch to ${epoch}, and sends standard VoteRequests.`, 'info');
        draw();

        let votesGranted = 1; // candidate's self-vote
        let voteResponsesReceived = 0;
        const onVoteResponse = (peer, granted) => {
          if (!alive || token !== runToken || candidate.status !== 'candidate') return;
          if (granted) votesGranted++;
          voteResponsesReceived++;
          addLog(granted
            ? `✅ C${peer.id} grants C${candidate.id}'s standard vote in epoch ${epoch}.`
            : `⛔ C${peer.id} rejects C${candidate.id}'s standard vote in epoch ${epoch} (already voted or log not up-to-date).`, granted ? 'ok' : 'warn');
          if (voteResponsesReceived === peers.length) completeElection(votesGranted);
        };

        if (peers.length === 0) {
          completeElection(votesGranted);
          return;
        }
        peers.forEach(peer => {
          sendPacket(routeCtrlPoints(candidate.id, peer.id), P.amber, 520, () => {
            if (!alive || token !== runToken || candidate.status !== 'candidate') return;
            // Kafka first moves a voter to Unattached on a higher epoch, then
            // evaluates whether it can grant this epoch's one standard vote.
            if (peer.epoch < epoch) {
              peer.epoch = epoch;
              peer.status = 'unattached';
              peer.votedFor = null;
            }
            const granted = peer.status === 'unattached' && !peer.votedFor && candidate.leo >= peer.leo;
            if (granted) peer.votedFor = candidate.id;
            draw(); // show the receiver's higher-epoch Unattached transition before its VoteResponse
            sendPacket(routeCtrlPoints(peer.id, candidate.id), granted ? P.emerald : P.rose, 520, () => {
              onVoteResponse(peer, granted);
            }, { label: granted ? 'VoteResp ✓' : 'VoteResp ✕' });
          }, { label: `VoteReq E${epoch}` });
        });
      };

      const onPreVoteResponse = (peer, granted) => {
        if (!alive || token !== runToken || candidate.status !== 'prospective') return;
        if (granted) preVotesGranted++;
        preVoteResponsesReceived++;
        addLog(granted
          ? `✅ C${peer.id} grants C${candidate.id}'s non-binding PreVote (eligible state; log is up-to-date).`
          : `⛔ C${peer.id} rejects C${candidate.id}'s PreVote (it has fetched successfully from its known leader, or the candidate log is stale).`, granted ? 'ok' : 'warn');
        if (preVoteResponsesReceived === peers.length) beginFormalVote();
      };

      if (peers.length === 0) {
        beginFormalVote();
        return;
      }
      peers.forEach(peer => {
        // KIP-996 grant rules: Leader rejects; Unattached/Prospective/Candidate
        // can grant a non-binding PreVote; Follower grants only before it has
        // successfully fetched from its known leader in that FollowerState.
        const eligibleState = ['prospective', 'candidate', 'unattached'].includes(peer.status) ||
          (peer.status === 'standby' && peer.hasFetchedFromLeader === false);
        const granted = eligibleState && candidate.leo >= peer.leo;
        sendPacket(routeCtrlPoints(candidate.id, peer.id), P.cyan, 500, () => {
          if (!alive || token !== runToken || candidate.status !== 'prospective') return;
          sendPacket(routeCtrlPoints(peer.id, candidate.id), granted ? P.emerald : P.rose, 500, () => {
            onPreVoteResponse(peer, granted);
          }, { label: granted ? 'PreVoteResp ✓' : 'PreVoteResp ✕' });
        }, { label: `PreVoteReq C${candidate.id}` });
      });
    }

    // ==================== ACTION 3: RECOVER CONTROLLER ====================
    function recoverController(targetId) {
      if (busy || animationPaused) return;
      const target = targetId
        ? controllers.find(c => c.id === targetId && c.status === 'offline')
        : getOfflineControllers()[0];
      if (!target) return;

      const P = getThemePalette();
      const token = runToken;
      const leader = getLeader();

      // If no active leader existed (was Quorum Lost) and recovering restores majority (2/3)
      if (!leader) {
        target.status = 'standby';
        target.hasFetchedFromLeader = false;
        const online = getOnlineControllers();
        if (online.length >= 2) {
          // Keep one nominee in Prospective and the other voters Unattached,
          // so the normal PreVote -> higher-epoch standard-vote path is valid.
          const nominee = [...online].sort((a, b) => (b.leo - a.leo) || (a.id - b.id))[0];
          online.forEach(voter => {
            voter.status = voter.id === nominee.id ? 'prospective' : 'unattached';
            voter.hasFetchedFromLeader = false;
            voterFetchStates.set(voter.id, voter.id === nominee.id ? 'TIMEOUT · PROSPECTIVE' : 'UNATTACHED · READY TO VOTE');
          });
          addLog(`🔧 Controller ${target.id} recovered → Majority restored (${online.length}/3); C${nominee.id} begins PreVote while the other online voter is Unattached and can respond.`, 'ok');
          draw();
          runElection(token, `Quorum restored by C${target.id}`, nominee.id);
        } else {
          addLog(`🔧 Controller ${target.id} online (${online.length}/3) — recover one more voter for quorum.`, 'warn');
          draw();
          updateTelemetry();
        }
        return;
      }

      // Active leader exists: rejoin and catch up missed __cluster_metadata records
      const hw = getCommittedHw();
      const targetLeo = leader.leo; // exclusive next-offset boundary
      const needsCatchup = target.leo < targetLeo;
      target.status = needsCatchup ? 'catching_up' : 'standby';
      target.epoch = epoch;
      target.hasFetchedFromLeader = false;

      busy = true;
      updateTelemetry();
      draw();

      if (needsCatchup) {
        const oldLeo = target.leo;
        const lastMissingOffset = targetLeo - 1;
        setPhase(`C${target.id} Catching Up (${oldLeo}→${targetLeo})`, 'badge-cyan');
        addLog(`🔧 Controller ${target.id} rejoined — fetching missing records #${oldLeo}..#${lastMissingOffset} from C${leader.id}...`, 'info');

        sendPacket(routeCtrlPoints(target.id, leader.id), P.cyan, 440, () => {
          if (!alive || token !== runToken) return;
          target.leaderReportedLeo = Math.max(
            Number.isFinite(target.leaderReportedLeo) ? target.leaderReportedLeo : -1,
            oldLeo
          );
          sendPacket(routeCtrlPoints(leader.id, target.id), P.emerald, 480, () => {
            if (!alive || token !== runToken) return;
            target.leo = targetLeo;
            target.hw = leader.hw;
            target.status = 'standby';
            target.hasFetchedFromLeader = true;
            pulseCtrlIds.add(target.id);
            draw();
            pulseCtrlIds.clear();
            busy = false;
            setPhase('Quorum Restored · 3/3 In-Sync', 'badge-emerald');
            addLog(`✅ Controller ${target.id} received offsets #${oldLeo}..#${lastMissingOffset}, learned HW=${leader.hw}, and rejoined as Hot Standby.`, 'ok');
            draw();
            updateTelemetry();
            startAllFetchLoops();
          }, { label: `Sync #${oldLeo}..#${lastMissingOffset}` });
        }, { label: `CatchUp Fetch from #${oldLeo}` });
      } else {
        target.status = 'standby';
        target.hw = leader.hw;
        pulseCtrlIds.add(target.id);
        setPhase(`C${target.id} Rejoined · Hot Standby`, 'badge-emerald');
        addLog(`✅ Controller ${target.id} rejoined in-sync at HW=${hw} as Hot Standby.`, 'ok');
        draw();

        safeSchedule(() => {
          pulseCtrlIds.clear();
          busy = false;
          draw();
          updateTelemetry();
          startAllFetchLoops();
        }, 420, token);
      }
    }

    // ==================== RESET ====================
    function resetState() {
      runToken++;
      clearAllPollTimers();
      busy = false;
      failureDetectionPending = false;
      pendingFailoverTimeouts = 0;
      voterFetchStates.clear();
      brokerFetchStates.clear();
      epoch = 1;
      eventIdx = 0;
      pulseBrokerIds.clear();
      pulseCtrlIds.clear();
      cancelPackets();

      logEntries = [
        { offset: 0, op: 'ClusterInit', detail: 'kraft-v4', committed: true, epoch: 1 },
        { offset: 1, op: 'RegBrokers', detail: 'B1, B2, B3', committed: true, epoch: 1 },
        { offset: 2, op: 'CreateTopic', detail: 'orders (p=6)', committed: true, epoch: 1 }
      ];

      controllers = [
        { id: 1, status: 'leader', leo: 3, hw: 3, epoch: 1, leaderReportedLeo: 3, hasFetchedFromLeader: true, votedFor: 1 },
        // Both followers have fetched through LEO=3; C1 initially knows both offsets.
        { id: 2, status: 'standby', leo: 3, hw: 3, epoch: 1, leaderReportedLeo: 3, hasFetchedFromLeader: true, votedFor: null },
        { id: 3, status: 'standby', leo: 3, hw: 3, epoch: 1, leaderReportedLeo: 3, hasFetchedFromLeader: true, votedFor: null }
      ];

      brokers = [
        { id: 1, cacheOffset: 3, leaderId: 1, lastOp: 'CreateTopic' },
        { id: 2, cacheOffset: 3, leaderId: 1, lastOp: 'CreateTopic' },
        { id: 3, cacheOffset: 3, leaderId: 1, lastOp: 'CreateTopic' }
      ];

      addLog('🟢 KRaft quorum ready: C1 Active Controller, C2 & C3 Hot Standbys (Epoch 1, HW=3).', 'ok');
      addLog('📡 Voters and broker observers repeatedly Fetch from C1 (pull/long-poll loop).', 'info');
      addLog('💡 FetchResponse Ø (zero records) is still a successful liveness response; only no response until the fetch timeout triggers failure detection.', 'info');
      setPhase('Ready · Continuous Fetch Loops Active', 'badge-cyan');
      draw();
      updateTelemetry();
      startAllFetchLoops();
    }

    // Bind Controls
    appendBtn && appendBtn.addEventListener('click', appendMetadataEvent);
    failoverBtn && failoverBtn.addEventListener('click', () => {
      const leader = getLeader();
      if (leader) crashController(leader.id);
    });
    crashStandbyBtn && crashStandbyBtn.addEventListener('click', () => {
      const standbys = getStandbyControllers();
      if (standbys.length > 0) crashController(standbys[standbys.length - 1].id);
    });
    recoverBtn && recoverBtn.addEventListener('click', () => recoverController());
    resetBtn && resetBtn.addEventListener('click', resetState);
    pauseBtn && pauseBtn.addEventListener('click', () => setAnimationPaused(!animationPaused));

    resetState();
  }

  /* ==================== SLIDE 8 SIM ==================== */
  function initSlide9() {
    const svg = document.getElementById('s9Svg');
    const consoleBox = document.getElementById('s9Console'); // Optional: the visible event console was removed from Slide 8.
    if (!svg) return;

    const P = getThemePalette();
    const { staticLayer } = ensureLayers(svg);

    let mode = 'atleast';
    let injectCrash = true;
    let committedOffset = 42; // Kafka commits the NEXT offset to consume.
    let visibleOutputs = 0;
    let busy = false;
    let alive = true;
    let runToken = 0;
    let animations = [];
    let animationPaused = false;
    const pauseBtn = document.getElementById('s9PauseBtn');
    const pauseController = { isPaused: () => animationPaused };

    registerCleanup(() => {
      alive = false;
      runToken++;
      animations.forEach(cancel => { try { cancel(); } catch (_) {} });
      animations = [];
    });

    const $ = id => document.getElementById(id);
    const modeButtons = ['s9AtMost', 's9AtLeast'];

    function syncPlaybackControls() {
      const locked = animationPaused || busy;
      modeButtons.forEach(id => { $(id).disabled = locked; });
      $('s9Process').disabled = locked;
      $('s9FaultToggle').disabled = locked;
    }

    function setAnimationPaused(value) {
      if (animationPaused === value) return;
      animationPaused = value;
      if (pauseBtn) {
        pauseBtn.textContent = animationPaused ? '▶ Resume' : '⏸ Pause';
        pauseBtn.setAttribute('aria-pressed', animationPaused ? 'true' : 'false');
        pauseBtn.classList.toggle('active', animationPaused);
      }
      syncPlaybackControls();
    }

    function log(msg, cls = 'info') {
      // Keep the internal event hook harmless now that Slide 8's verbose console is removed.
      if (!consoleBox) return;
      const d = document.createElement('div');
      d.className = `console-line ${cls}`;
      d.textContent = msg;
      consoleBox.prepend(d);
    }

    function setPhase(label, text, badgeClass = 'protocol-step-pill') {
      // The protocol strip is intentionally omitted from the simplified slide.
      const phase = $('s9Phase');
      const protocolText = $('s9ProtocolText');
      if (phase) {
        phase.textContent = label;
        phase.className = badgeClass;
      }
      if (protocolText) protocolText.textContent = text;
    }

    function draw() {
      staticLayer.innerHTML = '';
      const outputSub = `${visibleOutputs} database row${visibleOutputs === 1 ? '' : 's'} written`;
      const offsetSub = `payments-worker · next offset ${committedOffset}`;
      const processStep = mode === 'atmost' ? '2 · process + DB write' : '1 · process + DB write';
      const commitStep = mode === 'atmost' ? '1 · commit next offset 43' : '2 · commit next offset 43';
      const commitColor = mode === 'atmost' ? P.rose : P.amber;

      drawLine(staticLayer, 220, 115, 335, 115, P.cyan);
      drawLine(staticLayer, 580, 103, 770, 82, P.emerald);
      drawLine(staticLayer, 580, 130, 770, 165, commitColor);

      drawLabel(staticLayer, 278, 97, 'FetchRecord(offset 42)', P.cyan, 9);
      drawLabel(staticLayer, 677, 70, processStep, P.emerald, 8.7);
      drawLabel(staticLayer, 680, 177, commitStep, commitColor, 8.7);

      drawNode(staticLayer, 25, 76, 195, 78,
        'orders · partition 0', 'record at offset 42', P.cyan, P.bgCard);
      drawNode(staticLayer, 335, 70, 245, 90,
        'Consumer / Processor', 'group: payments-worker', P.violet, P.bgCard);
      drawNode(staticLayer, 770, 48, 190, 68,
        'Processed Payments Database', outputSub, visibleOutputs > 0 ? P.emerald : P.amber, P.bgCard);
      drawNode(staticLayer, 770, 132, 190, 68,
        'Group Coordinator', offsetSub, committedOffset > 42 ? P.emerald : commitColor, P.bgCard);

      if (injectCrash && mode === 'atmost') {
        drawLabel(staticLayer, 410, 226, 'CRASH AFTER OFFSET COMMIT → WORK SKIPPED', P.rose, 8.0);
      } else if (injectCrash && mode === 'atleast') {
        drawLabel(staticLayer, 410, 226, 'CRASH AFTER DATABASE WRITE → INPUT REPLAYED', P.rose, 8.0);
      }
    }

    function updateMetrics(result, resultColor, detail) {
      $('s9OffsetValue').textContent = String(committedOffset);
      $('s9OutputValue').textContent = String(visibleOutputs);
      $('s9ResultValue').textContent = result;
      $('s9ResultValue').style.color = resultColor || P.text;
      $('s9ResultSub').textContent = detail || '';
      $('s9OffsetSub').textContent = 'payments-worker · orders-0';
      $('s9OutputSub').textContent = 'Processed Payments Database · visible writes';
      draw();
    }

    function updateModeCopy() {
      if (mode === 'atmost') {
        $('s9StoryKicker').textContent = 'COMMIT FIRST';
        $('s9StoryTitle').textContent = 'Offset advances before work';
        $('s9StoryText').textContent = 'The consumer commits next offset 43 before writing the payment result to the Processed Payments Database. A crash in between means the replacement skips record 42, so the database write is lost.';
        $('s9OrderLine').textContent = '1. Commit next offset 43 → 2. Write to database';
        $('s9ModeTitle').textContent = 'At-Most-Once · commit offset before processing';
      } else {
        $('s9StoryKicker').textContent = 'PROCESS FIRST';
        $('s9StoryTitle').textContent = 'Work completes before offset commit';
        $('s9StoryText').textContent = 'The consumer writes the payment result to the Processed Payments Database, then commits next offset 43. A crash in between leaves offset 42 uncommitted, so the record is replayed and the same database write may happen twice.';
        $('s9OrderLine').textContent = '1. Write to database → 2. Commit next offset 43';
        $('s9ModeTitle').textContent = 'At-Least-Once · process before offset commit';
      }
    }

    function setMode(nextMode) {
      if (busy || animationPaused) return;
      mode = nextMode;
      resetDemo(true);
      updateModeCopy();
      modeButtons.forEach(id => $(id).classList.remove('active'));
      $(mode === 'atmost' ? 's9AtMost' : 's9AtLeast').classList.add('active');
      draw();
    }

    function resetDemo(clearLog = true) {
      runToken++;
      animations.forEach(cancel => { try { cancel(); } catch (_) {} });
      animations = [];
      busy = false;
      committedOffset = 42;
      visibleOutputs = 0;
      if (clearLog) {
        if (consoleBox) consoleBox.innerHTML = '';
        log('Ready: orders-0 record 42 is next; the consumer group stores next offset 42.', 'info');
      }
      updateModeCopy();
      syncPlaybackControls();
      $('s9OutcomeBadge').textContent = 'Ready · next offset = 42';
      $('s9OutcomeBadge').className = 'badge badge-cyan';
      updateMetrics('Not run', P.textMuted, injectCrash ? 'Crash injection is enabled' : 'No crash injected');
      setPhase('READY', 'Choose a commit order, then process offset 42. The injected crash occurs in the vulnerable gap.');
    }

    function finish(result, color, detail, badgeText, badgeClass, phaseText) {
      busy = false;
      updateMetrics(result, color, detail);
      $('s9OutcomeBadge').textContent = badgeText;
      $('s9OutcomeBadge').className = `badge ${badgeClass}`;
      setPhase('COMPLETE', phaseText, 'protocol-step-pill emerald');
      syncPlaybackControls();
    }

    function animate(points, color, callback, label) {
      const cancel = animatePacket(svg, points, color, 430, callback, {
        ...(label ? { label } : {}),
        pauseController
      });
      animations.push(cancel);
    }

    function runAtMost(token) {
      log('poll() returned orders-0 @ offset 42.', 'info');
      animate([[455, 130], [770, 165]], P.rose, () => {
        if (!alive || token !== runToken) return;
        committedOffset = 43;
        draw();
        log('OffsetCommit({ orders-0: 43 }) completed BEFORE the processing work.', 'warn');
        if (injectCrash) {
          log('💥 Worker crashes before writing to the Processed Payments database.', 'err');
          log('After restart, the group resumes at next offset 43. Record 42 is skipped: its work is LOST.', 'err');
          finish('LOST WORK', P.rose, '0 database rows · offset 42 skipped', 'AT-MOST-ONCE · LOSS', 'badge-rose', 'Offset 43 was committed first; restart skips record 42.');
        } else {
          animate([[580, 103], [770, 82]], P.emerald, () => {
            if (!alive || token !== runToken) return;
            visibleOutputs = 1;
            log('Processing completed and one row was written to the Processed Payments database. No failure occurred in the commit/work gap.', 'ok');
            finish('Processed once', P.emerald, '1 database row · no replay', 'COMPLETED', 'badge-emerald', 'Offset was committed before the work; the run completed normally.');
          }, 'process');
        }
      }, 'commit 43');
    }

    function runAtLeast(token) {
      log('poll() returned orders-0 @ offset 42.', 'info');
      animate([[580, 103], [770, 82]], P.emerald, () => {
        if (!alive || token !== runToken) return;
        visibleOutputs = 1;
        draw();
        log('The processor wrote one row to the Processed Payments database.', 'ok');
        if (!injectCrash) {
          animate([[455, 130], [770, 165]], P.amber, () => {
            if (!alive || token !== runToken) return;
            committedOffset = 43;
            log('Processing succeeded; the consumer now commits next offset 43.', 'ok');
            finish('Processed once', P.emerald, '1 database row · offset advanced', 'COMPLETED', 'badge-emerald', 'Output was written first, then next offset 43 was committed.');
          }, 'commit 43');
          return;
        }
        log('💥 Worker crashes AFTER the output write but BEFORE OffsetCommit(43).', 'err');
        log('Committed next offset is still 42. A replacement consumer must replay record 42.', 'warn');
        animate([[220, 115], [335, 115]], P.amber, () => {
          if (!alive || token !== runToken) return;
          log('Restarted consumer fetches orders-0 @ offset 42 again.', 'warn');
          animate([[580, 103], [770, 82]], P.amber, () => {
            if (!alive || token !== runToken) return;
            visibleOutputs = 2;
            draw();
            log('The same database side effect is applied again: a second processed-payment row now exists.', 'warn');
            animate([[455, 130], [770, 165]], P.emerald, () => {
              if (!alive || token !== runToken) return;
              committedOffset = 43;
              log('The replay completes and next offset 43 is finally committed.', 'ok');
              finish('DUPLICATE DB WRITE', P.amber, '2 database rows · same input processed twice', 'AT-LEAST-ONCE · DUPLICATE POSSIBLE', 'badge-amber', 'The input was not lost; replay prevented loss but repeated the side effect.');
            }, 'commit 43');
          }, 'replay @42');
        }, 'replay');
      }, 'write database');
    }

    function runDemo() {
      if (busy || !alive || animationPaused) return;
      busy = true;
      const token = ++runToken;
      syncPlaybackControls();
      $('s9OutcomeBadge').textContent = 'Processing offset 42…';
      $('s9OutcomeBadge').className = 'badge badge-cyan';
      setPhase('RUNNING', 'Following record 42 through the selected processing and offset-commit sequence.');
      log(`Mode: ${mode === 'atmost' ? 'at-most-once' : 'at-least-once'}. Crash injection: ${injectCrash ? 'ON' : 'OFF'}.`, 'info');
      animate([[220, 115], [335, 115]], P.cyan, () => {
        if (!alive || token !== runToken) return;
        if (mode === 'atmost') runAtMost(token);
        else runAtLeast(token);
      }, 'offset 42');
    }

    $('s9AtMost').addEventListener('click', () => setMode('atmost'));
    $('s9AtLeast').addEventListener('click', () => setMode('atleast'));
    $('s9Process').addEventListener('click', runDemo);
    $('s9Reset').addEventListener('click', () => resetDemo(true));
    pauseBtn && pauseBtn.addEventListener('click', () => setAnimationPaused(!animationPaused));

    const faultBtn = $('s9FaultToggle');
    faultBtn.addEventListener('click', () => {
      if (busy || animationPaused) return;
      injectCrash = !injectCrash;
      faultBtn.classList.toggle('active', injectCrash);
      faultBtn.classList.toggle('btn-rose', injectCrash);
      faultBtn.classList.toggle('btn-emerald', !injectCrash);
      faultBtn.textContent = injectCrash ? '⚡ Inject Crash: ON' : '✓ No Crash: OFF';
      $('s9ResultSub').textContent = injectCrash ? 'Crash injection is enabled' : 'No crash injected';
      draw();
    });

    $('s9AtLeast').classList.add('active');
    updateModeCopy();
    updateMetrics('Not run', P.textMuted, 'Crash injection is enabled');
    setPhase('READY', 'Choose a commit order, then process offset 42. The injected crash occurs in the vulnerable gap.');
    log('Ready: orders-0 record 42 is next; the consumer group stores next offset 42.', 'info');
    draw();
  }

  /* ==================== SLIDE 9 SIM ==================== */
  function initSlide10() {
    const body = document.getElementById('s10Body');
    if (!body) return;

    const P = getThemePalette();

    function showCompact() {
      let phase = 0;
      const items = [
        { k: 'user:1', v: 'Cairo', cls: 'key-a', keep: false },
        { k: 'user:2', v: 'Amman', cls: 'key-b', keep: false },
        { k: 'user:1', v: 'Riyadh', cls: 'key-a', keep: false },
        { k: 'user:3', v: 'Dubai', cls: 'key-c', keep: true },
        { k: 'user:2', v: 'null (Tombstone)', cls: 'poison', keep: false, tombstone: true },
        { k: 'user:1', v: 'London', cls: 'key-a', keep: true }
      ];
      // This record is in the active tail segment and is never compacted while active.
      const activeTail = { off: 6, k: 'user:4', v: 'Seoul' };

      function render() {
        const buttonLabel = phase === 0
          ? '🗜️ Compact eligible closed segment'
          : phase === 1
            ? '⏩ Advance 24 hours + run next pass'
            : '↺ Reset Compaction Demo';
        const callout = phase === 0
          ? '<strong>Before compaction:</strong> Older values and the <code>user:2</code> tombstone are still retained. Run a compaction pass on the closed segment.'
          : phase === 1
            ? '<strong>First compaction pass:</strong> Superseded values are removed from the eligible closed segment. The <code>user:2</code> tombstone remains; Kafka retains it for at least <code>delete.retention.ms</code> (24 hours by default) so consumers can observe the deletion.'
            : '<strong>After retention + a later compaction pass:</strong> The eligible tombstone can now be removed. The active tail segment is still untouched and will only be considered after it is rolled/closed.';

        body.innerHTML = `
          <div class="panel-title">
            <span>Log Compaction (cleanup.policy=compact) — Closed Segments Only</span>
            <button class="btn btn-emerald" id="s10RunCompact">${buttonLabel}</button>
          </div>
          <p style="font-size:0.84rem; color:var(--text-muted)">
            Compaction is asynchronous and operates on eligible <strong>closed segments</strong>. Superseded values can be removed first; a tombstone is retained for <code>delete.retention.ms</code> (default 24 h) before a later eligible pass can remove it.
          </p>
          <div style="display:flex;align-items:center;gap:8px;margin:7px 0 5px;font-size:0.78rem;font-weight:700;color:var(--text-muted)">
            <span>Closed segment · eligible for compaction</span>
            <span style="height:1px;flex:1;background:var(--border)"></span>
            <span>log offsets 0–5</span>
          </div>
          <div class="log-strip" style="min-height:86px; gap:10px;">
            ${items.map((it, idx) => {
              const removed = phase >= 1 && (!it.keep && !it.tombstone);
              const tombstoneRemoved = phase >= 2 && !!it.tombstone;
              const gone = removed || tombstoneRemoved;
              const valueLabel = it.tombstone && phase < 2 ? '→ null · retained' : `→ ${it.v}`;
              return `
                <div class="log-cell ${it.cls} ${gone ? 'compacted' : ''}" style="min-width:118px;padding:10px;${gone ? 'opacity:.24;text-decoration:line-through;' : ''}">
                  <span class="log-offset">off:${idx}</span>
                  <strong>${it.k}</strong>
                  <div style="margin-top:3px;color:var(--text-soft);">${gone ? 'removed' : valueLabel}</div>
                </div>
              `;
            }).join('')}
          </div>
          <div class="callout" style="margin-top:10px;">${callout}</div>
          <div style="display:flex;align-items:center;gap:8px;margin:14px 0 5px;font-size:0.78rem;font-weight:700;color:var(--text-muted)">
            <span>Active tail segment · not compacted</span>
            <span style="height:1px;flex:1;background:var(--border)"></span>
            <span>offset ${activeTail.off}</span>
          </div>
          <div class="log-strip" style="min-height:72px;gap:10px;">
            <div class="log-cell" style="min-width:150px;padding:10px;border:1px dashed var(--amber);background:var(--bg-card);">
              <span class="log-offset">off:${activeTail.off}</span>
              <strong>${activeTail.k}</strong>
              <div style="margin-top:3px;color:var(--text-soft);">→ ${activeTail.v}</div>
            </div>
            <span style="align-self:center;color:var(--text-muted);font-size:.8rem;">This record stays unchanged while its segment is active.</span>
          </div>
        `;
        document.getElementById('s10RunCompact').addEventListener('click', () => {
          phase = phase >= 2 ? 0 : phase + 1;
          render();
        });
      }
      render();
    }

    function showStreams() {
      body.innerHTML = `
        <div class="panel-title">
          <span>End-to-End Streaming Pipeline: Kafka Connect + Kafka Streams</span>
          <button class="btn btn-cyan" id="s10StreamFire">⚡ Stream DB Change Event</button>
        </div>
        <div class="sim-canvas" style="flex:1; min-height:230px;">
          <svg id="s10StreamSvg" class="sim-svg" viewBox="0 0 1120 230"></svg>
        </div>
        <div class="callout">
          <strong>Architecture distinction:</strong> Debezium Source (Kafka Connect) writes changes to <code>raw.orders</code>. Kafka Streams consumes that input and writes transformed records to <code>orders.enriched</code>. A Kafka Connect Sink Connector consumes the output topic and delivers records to Elasticsearch / S3.
        </div>
      `;
      const svg = document.getElementById('s10StreamSvg');
      // Five distinct stages: source DB, input topic, Streams app, output topic, sink.
      drawLine(svg, 170, 115, 220, 115, P.cyan);
      drawLine(svg, 380, 115, 425, 115, P.emerald);
      drawLine(svg, 600, 115, 650, 115, P.violet);
      drawLine(svg, 825, 115, 870, 115, P.amber);
      drawNode(svg, 10, 78, 160, 74, 'Postgres DB', 'Debezium Source', P.cyan, P.bgCard);
      drawNode(svg, 220, 78, 160, 74, 'raw.orders', 'Input Kafka Topic', P.emerald, P.bgCard);
      drawNode(svg, 425, 70, 175, 90, 'Kafka Streams', 'Embedded App · Transform', P.violet, P.tintViolet(0.14));
      drawNode(svg, 650, 78, 175, 74, 'orders.enriched', 'Output Kafka Topic', P.amber, P.bgCard);
      drawNode(svg, 870, 78, 230, 74, 'Elasticsearch / S3', 'Kafka Connect Sink', P.cyan, P.bgCard);

      document.getElementById('s10StreamFire').addEventListener('click', () => {
        animatePacket(svg, [[170, 115], [220, 115]], P.cyan, 380, () => {
          animatePacket(svg, [[380, 115], [425, 115]], P.emerald, 420, () => {
            animatePacket(svg, [[600, 115], [650, 115]], P.violet, 440, () => {
              animatePacket(svg, [[825, 115], [870, 115]], P.amber, 420, null, { label: 'Sink reads output topic' });
            }, { label: 'Produce to orders.enriched' });
          }, { label: 'Streams consumes raw.orders' });
        }, { label: 'Debezium publishes change' });
      });
    }

    function showDlq() {
      let okCount = 0, dlqCount = 0;
      body.innerHTML = `
        <div class="panel-title">
          <span>Dead Letter Queue (DLQ) — Client / Connect Poison-Pill Pattern</span>
          <div style="display:flex; gap:8px;">
            <button class="btn btn-emerald" id="s10SendGood">✅ Pull Valid Event</button>
            <button class="btn btn-rose" id="s10SendBad">☠️ Pull Corrupted Payload</button>
          </div>
        </div>
        <div class="sim-canvas" style="flex:1; min-height:220px;">
          <svg id="s10DlqSvg" class="sim-svg" viewBox="0 0 1120 220"></svg>
        </div>
        <div class="metrics-row">
          <div class="metric-box"><div class="metric-label">Processed Cleanly</div><div class="metric-value" style="color:var(--emerald)" id="s10Ok">0</div></div>
          <div class="metric-box"><div class="metric-label">Quarantined in DLQ</div><div class="metric-value" style="color:var(--rose)" id="s10Bad">0</div></div>
        </div>
      `;
      const svg = document.getElementById('s10DlqSvg');
      drawLine(svg, 210, 110, 420, 110, P.cyan);
      drawLine(svg, 620, 110, 860, 56, P.emerald);
      drawLine(svg, 620, 110, 860, 166, P.rose, true);

      drawNode(svg, 30, 76, 180, 68, 'orders.events', 'Main Topic', P.cyan, P.bgCard);
      drawNode(svg, 420, 72, 200, 76, 'Order Consumer', 'Pull + Validate + Route', P.violet, P.bgCard);
      drawNode(svg, 860, 24, 220, 64, 'Database / Downstream', 'Valid Events', P.emerald, P.bgCard);
      drawNode(svg, 860, 134, 220, 64, 'orders.DLQ', 'Isolated Poison Pills', P.rose, P.tintRose(0.14));

      document.getElementById('s10SendGood').addEventListener('click', () => {
        animatePacket(svg, [[420, 110], [210, 110]], P.emerald, 280, () => {
          animatePacket(svg, [[210, 110], [420, 110]], P.emerald, 320, () => {
            animatePacket(svg, [[620, 110], [860, 56]], P.emerald, 350, () => {
              okCount++;
              document.getElementById('s10Ok').textContent = okCount;
            });
          });
        }, { label: 'Fetch' });
      });

      document.getElementById('s10SendBad').addEventListener('click', () => {
        animatePacket(svg, [[420, 110], [210, 110]], P.rose, 280, () => {
          animatePacket(svg, [[210, 110], [420, 110]], P.rose, 320, () => {
            animatePacket(svg, [[620, 110], [860, 166]], P.rose, 420, () => {
              dlqCount++;
              document.getElementById('s10Bad').textContent = dlqCount;
            }, { label: 'Produce DLQ' });
          });
        }, { label: 'Fetch' });
      });
    }

    const t1 = document.getElementById('s10TabCompact');
    const t2 = document.getElementById('s10TabStreams');
    const t3 = document.getElementById('s10TabDlq');
    function setTab(active, fn) {
      [t1, t2, t3].forEach(b => b.classList.remove('active'));
      active.classList.add('active');
      fn();
    }
    t1.addEventListener('click', () => setTab(t1, showCompact));
    t2.addEventListener('click', () => setTab(t2, showStreams));
    t3.addEventListener('click', () => setTab(t3, showDlq));

    showCompact();
  }

  /* ==================== SLIDE 10 SIM (LIVE WORKBENCH) ==================== */
  function initSlide11() {
    const partBox = document.getElementById('s11Partitions');
    const prodLog = document.getElementById('s11ProdLog');
    const consLog = document.getElementById('s11ConsLog');
    if (!partBox) return;

    const partitions = [[], [], []];
    const committed = [0, 0, 0];
    let stickyPart = 0;
    let stickyCount = 0;
    let totalStored = 0;
    let hasConsumerB = false;
    let autoPoll = true;

    function addLog(box, msg, cls = 'info') {
      const d = document.createElement('div');
      d.className = `console-line ${cls}`;
      d.textContent = msg;
      box.prepend(d);
    }

    function ownerOf(p) {
      if (!hasConsumerB) return 'Consumer-A';
      return p < 2 ? 'Consumer-A' : 'Consumer-B';
    }

    function renderPartitions() {
      partBox.innerHTML = '';
      partitions.forEach((arr, idx) => {
        const owner = ownerOf(idx);
        const row = document.createElement('div');
        row.className = 'partition-row';
        row.innerHTML = `
          <div class="partition-label" style="border-color:${owner === 'Consumer-A' ? 'rgba(var(--emerald-rgb),0.55)' : 'rgba(var(--violet-rgb),0.55)'}">
            P${idx} · ${owner.replace('Consumer-', 'C-')}
            <div style="font-size:0.65rem; color:var(--text-muted)">commit:${committed[idx]}</div>
          </div>
          <div class="log-strip">
            ${arr.length === 0 ? '<span style="font-size:0.74rem;color:var(--text-muted)">Empty</span>' : arr.map(m => `
              <div class="log-cell ${m.off < committed[idx] ? 'consumed' : 'key-a'}">
                <span class="log-offset">@${m.off}</span>
                <strong>${m.key}</strong>
              </div>
            `).join('')}
          </div>
        `;
        partBox.appendChild(row);
      });
      document.getElementById('s11BrokerCount').textContent = `${totalStored} msgs stored`;
      document.getElementById('s11OwnerInfo').textContent = hasConsumerB
        ? 'Consumer-A owns P0, P1 | Consumer-B owns P2'
        : 'Consumer-A owns P0, P1, P2';
    }

    function produce(keyStr, valStr) {
      const cleanKey = (keyStr || '').trim();
      let target;
      if (cleanKey) {
        target = simpleHash(cleanKey) % 3;
      } else {
        target = stickyPart % 3;
        stickyCount++;
        if (stickyCount >= 3) {
          stickyPart = (stickyPart + 1) % 3;
          stickyCount = 0;
        }
      }
      const off = partitions[target].length;
      partitions[target].push({ off, key: cleanKey || 'null', val: valStr });
      totalStored++;
      addLog(prodLog, `SENT key=${cleanKey || 'null'} → P${target} @offset ${off}`, 'info');
      renderPartitions();
    }

    function pollOne() {
      let polled = false;
      for (let p = 0; p < 3; p++) {
        if (committed[p] < partitions[p].length) {
          const msg = partitions[p][committed[p]];
          const owner = ownerOf(p);
          committed[p]++;
          addLog(consLog, `[${owner}] P${p} @${msg.off} key=${msg.key} val=${msg.val}`, owner === 'Consumer-A' ? 'ok' : 'warn');
          polled = true;
        }
      }
      if (polled) renderPartitions();
    }

    let s11Active = true;
    registerCleanup(() => { s11Active = false; });
    function tickS11() {
      if (!s11Active) return;
      if (autoPoll) pollOne();
      schedule(tickS11, 1500);
    }
    schedule(tickS11, 1200);

    document.getElementById('s11SendOne').addEventListener('click', () => {
      produce(document.getElementById('s11KeyInput').value, document.getElementById('s11ValInput').value);
    });

    document.getElementById('s11SendBatch').addEventListener('click', () => {
      const samples = [
        ['user-11', '{"item":"Keyboard","price":120}'],
        ['user-22', '{"item":"Monitor","price":380}'],
        ['user-11', '{"item":"Mouse","price":65}'],
        ['', '{"item":"USB-C Hub","price":45}'],
        ['user-33', '{"item":"Headset","price":210}']
      ];
      samples.forEach(([k, v], i) => schedule(() => produce(k, v), i * 420));
    });

    document.getElementById('s11PollBtn').addEventListener('click', pollOne);

    const autoBtn = document.getElementById('s11AutoBtn');
    autoBtn.addEventListener('click', () => {
      autoPoll = !autoPoll;
      autoBtn.classList.toggle('active', autoPoll);
      autoBtn.textContent = autoPoll ? 'Auto-Poll: ON' : 'Auto-Poll: OFF';
    });

    const c2Btn = document.getElementById('s11ToggleC2');
    c2Btn.addEventListener('click', () => {
      hasConsumerB = !hasConsumerB;
      c2Btn.textContent = hasConsumerB ? '− Stop Consumer-B' : '+ Start Consumer-B';
      c2Btn.className = hasConsumerB ? 'btn btn-rose' : 'btn btn-emerald';
      addLog(consLog, hasConsumerB
        ? 'REBALANCE: Consumer-B joined group "fulfillment" → Assigned P2'
        : 'REBALANCE: Consumer-B left → Consumer-A reclaimed P2', 'warn');
      renderPartitions();
    });

    document.getElementById('s11ToggleCode').addEventListener('click', () => {
      document.getElementById('s11CodeDrawer').classList.toggle('hidden');
    });

    renderPartitions();
    addLog(prodLog, 'Producer connected to localhost:9092 (topic: orders)', 'ok');
    addLog(consLog, 'Consumer-A subscribed to "orders" (group: fulfillment)', 'ok');
  }

  /* ==================== SLIDE 11 SIM ==================== */
  function initSlide12() {
    const list = document.getElementById('s12Scenarios');
    if (!list) return;

    const scenarios = [
      {
        title: 'High-Throughput Event Streaming & Telemetry',
        sub: 'Clickstreams, IoT sensors, Uber location pings, real-time analytics',
        badge: 'IDEAL FOR KAFKA',
        badgeCls: 'badge-emerald',
        desc: 'Kafka was engineered for massive append-only streams where multiple downstream teams need the same data at different speeds.',
        bullets: [
          'High write throughput comes from sequential log appends, batching, and page-cache behavior; sendfile-based zero-copy can reduce copies on the consumer read path when TLS/SSL is not in use.',
          'Multiple consumer groups (ML, BI, Billing) consume independently without impacting producers.',
          'Replayability lets new analytics pipelines backfill historical data.'
        ]
      },
      {
        title: 'Decoupled E-Commerce Microservices',
        sub: 'Order placed → Inventory, Billing, Shipping, Notifications',
        badge: 'STRONG FIT',
        badgeCls: 'badge-cyan',
        desc: 'When multiple services react to domain events and must survive downstream outages without failing the checkout request.',
        bullets: [
          'Acts as a durable shock absorber during flash sales and traffic spikes.',
          'Keying by orderId guarantees chronological event order per order.',
          'Supports Outbox Pattern + CDC (Debezium) for reliable database-to-Kafka publishing.'
        ]
      },
      {
        title: 'Simple Synchronous Request/Reply (Login API)',
        sub: 'User clicks "Sign In" and needs an immediate JWT token',
        badge: 'USE HTTP / gRPC',
        badgeCls: 'badge-rose',
        desc: 'Kafka is asynchronous by design. For direct user-facing request/response calls that need an instant answer, stick to REST or gRPC.',
        bullets: [
          'Adding Kafka for simple sync request/reply introduces unnecessary latency and correlation complexity.',
          'Use HTTP/gRPC for the immediate response, then emit a LoginSucceeded event to Kafka for audit/fraud.'
        ]
      },
      {
        title: 'Complex Per-Message Priority Queues & Routing',
        sub: 'Small volume background jobs with ad-hoc routing keys or per-item delays',
        badge: 'CONSIDER RABBITMQ / SQS',
        badgeCls: 'badge-amber',
        desc: 'Kafka partitions are strictly FIFO logs. If you need complex topic exchanges, per-message TTL/priority, or tiny operational overhead, a traditional broker may be simpler.',
        bullets: [
          'RabbitMQ offers mature exchange-based routing and per-message delivery controls. Kafka 4.2+ share groups also support per-record acknowledgements, so acknowledgements alone are not a unique RabbitMQ advantage.',
          'Managed queues like AWS SQS require near-zero cluster sizing for modest task workloads.'
        ]
      }
    ];

    function select(idx) {
      const s = scenarios[idx];
      document.querySelectorAll('#s12Scenarios .decision-card').forEach((el, i) => {
        el.classList.toggle('selected', i === idx);
      });
      document.getElementById('s12VerdictTitle').textContent = s.title;
      const b = document.getElementById('s12VerdictBadge');
      b.textContent = s.badge;
      b.className = `badge ${s.badgeCls}`;
      document.getElementById('s12VerdictDesc').textContent = s.desc;
      document.getElementById('s12VerdictBullets').innerHTML = s.bullets
        .map(txt => `<div style="background:var(--canvas-bg); border:1px solid var(--border); padding:9px 12px; border-radius:9px; font-size:0.83rem; color:var(--text-soft);">• ${txt}</div>`)
        .join('');
    }

    list.innerHTML = scenarios.map((s, i) => `
      <div class="decision-card" data-idx="${i}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <strong style="font-size:0.88rem;">${s.title}</strong>
          <span class="badge ${s.badgeCls}" style="font-size:0.65rem;">${s.badge}</span>
        </div>
        <div style="font-size:0.76rem; color:var(--text-muted); margin-top:4px;">${s.sub}</div>
      </div>
    `).join('');

    list.querySelectorAll('.decision-card').forEach(card => {
      card.addEventListener('click', () => select(Number(card.dataset.idx)));
    });

    select(0);
  }

  const INIT_MAP = {
    'intro': initSlide1,
    'rpc-vs-kafka': initSlide2,
    'core-log': initSlide3,
    'partitions-keys': initSlide4,
    'consumer-groups': initSlide5,
    'replication-failover': initSlide6,
    'kraft-quorum': initSlide8,
    'delivery-semantics': initSlide9,
    'ecosystem-advanced': initSlide10,
    'live-demo': initSlide11,
    'summary': initSlide12
  };

  window.KafkaDeck.clearSimulations = clearSimulations;
  window.KafkaDeck.initSimulation = function (slideId) {
    clearSimulations();
    const fn = INIT_MAP[slideId];
    if (fn) fn();
  };
})();
