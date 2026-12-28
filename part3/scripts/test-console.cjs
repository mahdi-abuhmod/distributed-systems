// Optional client-state tests. The production page needs only a browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const app = readFileSync(path.join(__dirname, "../internal/coordinator/web/app.js"), "utf8");

function fixture() {
  const nodes = new Map();
  const streams = [];
  const requests = [];
  const responses = [];
  class Events {
    constructor() { this.listeners = {}; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    fire(name, event = {}) { return this.listeners[name](event); }
  }
  class Stream extends Events {
    static CLOSED = 2;
    constructor(url) { super(); this.url = url; streams.push(this); }
    close() { this.readyState = Stream.CLOSED; }
  }
  function node(id) {
    if (!nodes.has(id)) {
      nodes.set(id, Object.assign(new Events(), {
        value: "", valueAsNumber: 5, dataset: {}, classList: { toggle() {} },
        add() {}, reportValidity() { return true; }
      }));
    }
    return nodes.get(id);
  }
  vm.runInNewContext(app, {
    document: { getElementById: node }, window: new Events(),
    EventSource: Stream, Option: class {},
    async fetch(url, options) {
      requests.push([options.method || "GET", url]);
      assert.ok(responses.length, "unexpected request");
      const next = await responses.shift();
      return { status: next.status, ok: next.status < 400, text: async () => JSON.stringify(next.body) };
    }
  });
  function reply(status, body) { responses.push({ status, body }); }
  function submit() { return node("form").fire("submit", { preventDefault() {} }); }
  async function start(id) { reply(202, { job_id: id }); await submit(); return streams.at(-1); }
  return { node, streams, requests, responses, start, submit, reply };
}

function view(id, status) {
  return { job_id: id, status, difficulty: 5, elapsed_seconds: 0.1, nonces_checked: 1,
    ...(status === "FOUND" ? { nonce: 0, hash: "0".repeat(64) } : {}) };
}

test("duplicate submit and terminal close, including terminal first event", async () => {
  const f = fixture();
  let resolve;
  f.responses.push(new Promise(r => { resolve = r; }));
  const first = f.submit();
  await f.submit();
  resolve({ status: 202, body: { job_id: "a" } });
  await first;
  assert.equal(f.requests.length, 1);
  assert.equal(f.streams[0].url, "/jobs/a/events");
  f.streams[0].fire("final", { data: JSON.stringify(view("a", "FOUND")) });
  assert.equal(f.streams[0].readyState, 2);
  assert.equal(f.node("nonce").textContent, "0");
});

test("duplicate DELETE and 409 reconcile against the real job status", async () => {
  const f = fixture();
  const stream = await f.start("a");
  f.reply(409, { error: "job already finished" });
  f.reply(200, view("a", "FOUND"));
  await Promise.all([f.node("cancel").fire("click"), f.node("cancel").fire("click")]);
  assert.deepEqual(f.requests, [["POST","/jobs"],["DELETE","/jobs/a"],["GET","/jobs/a"]]);
  assert.equal(f.node("status").textContent, "FOUND");
  assert.equal(stream.readyState, 2);
});

test("switching jobs closes the old stream and ignores delayed updates", async () => {
  const f = fixture();
  const old = await f.start("a");
  f.node("data").value = "another input";
  f.node("form").fire("input");
  const current = await f.start("b");
  old.fire("final", { data: JSON.stringify(view("a","FOUND")) });
  current.fire("progress", { data: JSON.stringify(view("b","RUNNING")) });
  assert.equal(old.readyState, 2);
  assert.equal(f.node("job-id").textContent,"b");
  assert.equal(f.node("status").textContent,"RUNNING");
  f.reply(200,view("b","CANCELLED"));
  await f.node("cancel").fire("click");
  assert.equal(f.node("proof").hidden,true);
  assert.equal(current.readyState,2);
});

test("interruption uses native reconnect, a missing job closes the subscription", async () => {
  const f = fixture();
  const s = await f.start("a");
  f.reply(200,view("a","RUNNING"));
  await s.onerror();
  assert.equal(f.node("connection").textContent,"Reconnecting…");
  assert.equal(f.streams.length,1);
  s.onopen();
  assert.equal(f.node("connection").textContent,"Stream connected");
  f.reply(404,{error:"unknown job"});
  await s.onerror();
  assert.equal(f.node("cancel").disabled,true);
  assert.equal(s.readyState,2);
});

test("POST errors and missing job IDs leave the form usable", async () => {
  const f = fixture();
  for (const [status,body] of [[400,{error:"bad request"}],[202,{}]]) {
    f.reply(status,body);
    await f.submit();
    assert.ok(f.node("form-error").textContent);
    assert.equal(Boolean(f.node("start").disabled),false);
    assert.equal(f.streams.length,0);
  }
});

