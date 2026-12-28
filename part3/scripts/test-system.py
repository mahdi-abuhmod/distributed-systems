#!/usr/bin/env python3
"""Run against locally built bin/coordinator and bin/worker. Uses only the standard library."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
BIN = Path(os.environ.get("POW_BIN_DIR", ROOT / "bin"))


def until(read, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = read()
        if result:
            return result
        time.sleep(0.02)
    raise AssertionError(f"timed out waiting for {read}")


class Cluster:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.processes = []

    def start(self, program, label, *args):
        path = self.directory / (label + ".log")
        with path.open("w") as log:
            process = subprocess.Popen([str(BIN / program), *args],
                                       stdout=log, stderr=subprocess.STDOUT)
        self.processes.append(process)
        return process, path

    def coordinator(self, size):
        _, self.log = self.start("coordinator", f"coordinator-{size}",
                                 "-http", "127.0.0.1:0", "-grpc", "127.0.0.1:0",
                                 "-range-size", str(size), "-heartbeat-timeout", "1500ms")
        match = until(lambda: re.search(r"coordinator http=(\S+) grpc=(\S+)", self.log.read_text()))
        self.http = "http://" + match[1]
        self.grpc = match[2]

    def worker(self, name):
        process, path = self.start("worker", name, "-id", name, "-coordinator", self.grpc,
                                   "-progress", "15ms", "-heartbeat", "100ms")
        until(lambda: any(w["worker_id"] == name and w["alive"] for w in self.api("/workers")))
        return process, path

    def api(self, path, method="GET", body=None, expected=200):
        data = None if body is None else json.dumps(body).encode()
        request = Request(self.http + path, data=data, method=method,
                          headers={"Content-Type": "application/json"})
        try:
            response = urlopen(request, timeout=4)
        except HTTPError as exc:
            response = exc
        with response:
            assert response.status == expected, (path, response.status, response.read())
            return json.load(response)

    def submit(self, data, difficulty):
        reply = self.api("/jobs", "POST", {"data": data, "difficulty": difficulty}, 202)
        return "/jobs/" + reply["job_id"]

    def found(self, path, data, difficulty):
        def final():
            view = self.api(path)
            return view if view["status"] == "FOUND" else None
        result = until(final, timeout=90)
        verify_proof(result, data, difficulty)
        return result

    def close(self):
        for process in reversed(self.processes):
            if process.poll() is None:
                process.kill()  # Also cleans up SIGSTOP'ed workers on failed assertions.
            process.wait()


def verify_proof(result, data, difficulty):
    digest = hashlib.sha256((data + str(result["nonce"])).encode()).hexdigest()
    assert digest == result["hash"] and digest.startswith("0" * difficulty), result


def small_ranges(c):
    c.coordinator(4)
    data = "range-test"
    c.worker("small")
    path = c.submit(data, 2)
    final = c.found(path, data, 2)
    starts = list(map(int, re.findall(r"assign job=\S+ worker=small attempt=\d+ start=(\d+)",
                                      c.log.read_text())))
    assert len(starts) > 1 and starts == list(range(0, final["nonce"] + 1, 4)), starts
    assert final["nonces_checked"] == final["nonce"] + 1
    print(f"PASS range exhaustion: {len(starts)} adjacent ranges, nonce {final['nonce']}")


def distributed(c):
    size = 100_000_000
    c.coordinator(size)
    first, _ = c.worker("first")
    path = c.submit("hello", 6)
    job = path.rsplit("/", 1)[1]
    until(lambda: c.api(path)["nonces_checked"] > 0)
    os.kill(first.pid, signal.SIGSTOP)
    until(lambda: "heartbeat expired worker=first" in c.log.read_text())
    assert not next(w for w in c.api("/workers") if w["worker_id"] == "first")["alive"]
    second, secondlog = c.worker("second")
    until(lambda: "search started" in secondlog.read_text())
    second.kill()
    second.wait()
    until(lambda: re.search(rf"requeue job={job} worker=second ", c.log.read_text()))
    third, thirdlog = c.worker("third")
    final = c.found(path, "hello", 6)
    for name in ("first", "second", "third"):
        assert re.search(rf"assign job={job} worker={name} attempt=\d+ start=0 count={size} ", c.log.read_text())
    assert final["nonces_checked"] == final["nonce"] + 1
    print(f"PASS heartbeat expiry and broken Search: same range reassigned twice; verified nonce {final['nonce']}")

    fourth, fourthlog = c.worker("fourth")
    path = c.submit("cancel-multiple-workers", 8)
    job = path.rsplit("/", 1)[1]
    with urlopen(c.http + path + "/events", timeout=10) as stream:
        assert stream.headers.get_content_type() == "text/event-stream"
        snapshots = []
        for line in stream:
            if line.startswith(b"data: "):
                snapshots.append(json.loads(line[6:]))
                if snapshots[-1]["nonces_checked"] > 0:
                    break
        for log in (thirdlog, fourthlog):
            until(lambda: re.search(rf"search started worker=\w+ job={job} ", log.read_text()))
        assert c.api(path, "DELETE")["status"] == "CANCELLED"
        tail = stream.read().decode()
        assert "event: final" in tail and '"status":"CANCELLED"' in tail
    for log in (thirdlog, fourthlog):
        until(lambda: re.search(rf"search stopped worker=\w+ job={job} .*Canceled", log.read_text()))
    print("PASS live SSE progress, DELETE propagation to both workers, final event and EOF")

    # A live FOUND subscriber must see the winning proof before EOF; the loser must stop.
    path = c.submit("hello", 6)
    job = path.rsplit("/", 1)[1]
    with urlopen(c.http + path + "/events", timeout=45) as stream:
        events = stream.read().decode().strip().split("\n\n")
    assert events[0].startswith("event: progress") and events[-1].startswith("event: final")
    verify_proof(json.loads(events[-1].split("data: ", 1)[1]), "hello", 6)
    until(lambda: any(re.search(rf"search stopped worker=\w+ job={job} .*Canceled", p.read_text())
                      for p in (thirdlog, fourthlog)))
    print("PASS winner cancelled sibling search and delivered a live terminal FOUND event")

    # Queue all three jobs while there is no capacity. This avoids timing-dependent
    # assertions about whether a low-difficulty job has already finished.
    for process in (third, fourth):
        process.terminate()
        process.wait()
    until(lambda: all(not w["alive"] for w in c.api("/workers")))
    inputs = [("concurrent-one", 6), ("concurrent-two", 5), ("concurrent-three", 4)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
        futures = [executor.submit(c.submit, data, d) for data, d in inputs]
        paths = [future.result() for future in futures]
    jobs = {v["job_id"]: v for v in c.api("/jobs")}
    assert all(jobs[p.rsplit("/", 1)[1]]["status"] == "RUNNING" for p in paths)
    # One worker per queued job allows overlapping searches.
    c.worker("fifth")
    c.worker("sixth")
    c.worker("seventh")
    for path, (data, difficulty) in zip(paths, inputs):
        c.found(path, data, difficulty)
        with urlopen(c.http + path + "/events", timeout=3) as stream:
            text = stream.read().decode()
            assert text.startswith("event: final") and '"status":"FOUND"' in text
    c.api(paths[0], "DELETE", expected=409)
    c.api("/jobs/missing", expected=404)
    c.api("/jobs", "POST", {"difficulty": 9}, 400)
    print("PASS three concurrent jobs, independently verified d=4/5/6 proofs, early cancellation, REST 400/404/409")


if __name__ == "__main__":
    for case in (small_ranges, distributed):
        with tempfile.TemporaryDirectory() as directory:
            cluster = Cluster(directory)
            try:
                case(cluster)
                for path in cluster.directory.glob("*.log"):
                    assert "WARNING: DATA RACE" not in path.read_text(), path
            except BaseException:
                for path in cluster.directory.glob("*.log"):
                    print(path.name, path.read_text()[-4000:])
                raise
            finally:
                cluster.close()

