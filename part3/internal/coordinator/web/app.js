"use strict";

const byId = id => document.getElementById(id);
const jobs = new Map();
let selected = null;
let source = null;
let submitting = false;

function parseReply(text) {
  try {
    return JSON.parse(text, (key, value, context) => {
      if ((key === "nonce" || key === "nonces_checked") && !Number.isSafeInteger(value)) {
        // Preserve large uint64 values when the browser exposes the original JSON token.
        if (!context?.source || !/^\d+$/.test(context.source)) {
          throw new Error("This browser cannot display this integer accurately.");
        }
        return context.source;
      }
      return value;
    });
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("The coordinator returned invalid JSON.");
    throw error;
  }
}

async function request(path, options) {
  let response, text;
  try {
    response = await fetch(path, { ...options, cache: "no-store" });
    text = await response.text();
  } catch {
    throw new Error("Could not reach the coordinator. Check your connection and try again.");
  }
  const body = parseReply(text);
  if (!response.ok) {
    const error = new Error(body.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return { status: response.status, body };
}

function streamStatus(text, live = false) {
  byId("connection").textContent = text;
  byId("connection").classList.toggle("live", live);
}

function closeStream() {
  if (source) source.close();
  source = null;
}

function controls() {
  const sameActiveSearch = selected && !selected.finished && !selected.missing &&
    selected.data === byId("data").value && selected.difficulty === byId("difficulty").valueAsNumber;
  byId("start").disabled = submitting || Boolean(sameActiveSearch);
  byId("cancel").disabled = !selected || selected.finished || selected.missing || selected.cancelling;
}

function display(job, view) {
  if (job !== selected || view.job_id !== job.id || job.finished) return;
  if (!["RUNNING", "FOUND", "CANCELLED"].includes(view.status)) {
    throw new Error("The coordinator returned an unknown job status.");
  }
  byId("status").textContent = view.status;
  byId("status").dataset.state = view.status;
  byId("checked").textContent = BigInt(view.nonces_checked).toLocaleString("en-US");
  byId("elapsed").textContent = view.elapsed_seconds.toFixed(3);
  byId("level").textContent = view.difficulty;
  byId("proof").hidden = view.status !== "FOUND";
  if (view.status === "FOUND") {
    byId("nonce").textContent = String(view.nonce);
    byId("hash").textContent = view.hash;
  }
  if (view.status !== "RUNNING") {
    job.finished = true;
    closeStream();
    streamStatus("Stream closed");
    byId("retry").hidden = true;
  }
  controls();
}

function missingJob(job) {
  if (selected !== job) return;
  job.missing = true;
  closeStream();
  streamStatus("Job not found on the coordinator");
  byId("status").textContent = "Unavailable";
  delete byId("status").dataset.state;
  byId("retry").hidden = true;
  controls();
}

function watch(job) {
  closeStream();
  const url = "/jobs/" + encodeURIComponent(job.id);
  const stream = new EventSource(url + "/events");
  source = stream;
  byId("retry").hidden = true;
  streamStatus("Connecting…");
  stream.onopen = () => {
    if (source === stream) streamStatus("Stream connected", true);
  };
  // The coordinator sends a named progress or final event even for the first snapshot.
  function update(event) {
    if (source !== stream) return;
    try {
      display(job, parseReply(event.data));
    } catch (error) {
      closeStream();
      streamStatus("Could not read the job update");
      byId("job-error").textContent = error.message;
      byId("retry").hidden = false;
    }
  }
  stream.addEventListener("progress", update);
  stream.addEventListener("final", update);
  stream.onerror = async () => {
    if (source !== stream) return;
    const closed = stream.readyState === EventSource.CLOSED;
    streamStatus(closed ? "Stream disconnected" : "Reconnecting…");
    byId("retry").hidden = !closed;
    // EventSource hides the HTTP status. Resolve a missing job or a missed final snapshot.
    try {
      const { body } = await request(url);
      if (source === stream && body.status !== "RUNNING") display(job, body);
    } catch (error) {
      if (source === stream && error.status === 404) missingJob(job);
    }
  };
}

function selectJob(id) {
  closeStream();
  selected = jobs.get(id);
  selected.finished = false;
  selected.missing = false;
  byId("jobs").value = id;
  byId("job-id").textContent = id;
  byId("level").textContent = selected.difficulty;
  for (const field of ["checked", "elapsed"]) byId(field).textContent = "—";
  byId("status").textContent = "Waiting for status";
  delete byId("status").dataset.state;
  byId("proof").hidden = true;
  byId("job-error").textContent = "";
  controls();
  watch(selected);
}

// Native validation messages otherwise follow the browser's language.
const difficultyInput = byId("difficulty");
function validateDifficulty() {
  difficultyInput.setCustomValidity("");
  if (!difficultyInput.validity.valid) {
    difficultyInput.setCustomValidity("Enter a whole number from 1 to 8.");
  }
}
difficultyInput.addEventListener("input", validateDifficulty);
difficultyInput.addEventListener("invalid", validateDifficulty);
byId("form").addEventListener("input", controls);
byId("form").addEventListener("submit", async event => {
  event.preventDefault();
  if (byId("start").disabled || !byId("form").reportValidity()) return;
  const data = byId("data").value;
  const difficulty = byId("difficulty").valueAsNumber;
  submitting = true;
  controls();
  byId("form-error").textContent = "";
  try {
    const result = await request("/jobs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, difficulty })
    });
    const id = result.body.job_id;
    if (result.status !== 202 || typeof id !== "string" || !id.trim()) {
      throw new Error("The coordinator did not return a valid job ID.");
    }
    jobs.set(id, { id, data, difficulty, cancelling: false });
    byId("jobs").add(new Option(id, id));
    byId("history").hidden = jobs.size < 2;
    selectJob(id);
  } catch (error) {
    byId("form-error").textContent = "Could not start the search. " + error.message;
  } finally {
    submitting = false;
    controls();
  }
});

byId("cancel").addEventListener("click", async () => {
  if (byId("cancel").disabled) return;
  const job = selected;
  const url = "/jobs/" + encodeURIComponent(job.id);
  job.cancelling = true;
  controls();
  byId("job-error").textContent = "";
  try {
    let result;
    try {
      result = await request(url, { method: "DELETE" });
    } catch (error) {
      if (error.status !== 409) throw error;
      result = await request(url);
    }
    display(job, result.body);
  } catch (error) {
    if (selected === job && !job.finished) {
      if (error.status === 404) missingJob(job);
      else byId("job-error").textContent = "Could not confirm cancellation. " + error.message;
    }
  } finally {
    job.cancelling = false;
    controls();
  }
});

byId("jobs").addEventListener("change", () => selectJob(byId("jobs").value));
byId("retry").addEventListener("click", () => {
  byId("job-error").textContent = "";
  watch(selected);
});
window.addEventListener("pagehide", closeStream);
window.addEventListener("pageshow", () => {
  if (selected && !selected.finished && !selected.missing && !source) watch(selected);
});

