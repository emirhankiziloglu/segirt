"""Controlled HTTP file server for repeatable download benchmarks.

Serves one deterministic file with Range/206, a strong ETag and Content-Length,
and simulates a slow origin: every connection is limited to --rate bytes/s and
each response waits --latency ms before the first byte. It counts the payload
bytes it sends and the requests it answers, so re-downloaded data and extra
requests can be measured.

    python scripts/bench/server.py --size-mib 256 --rate-kib 2048 --latency-ms 40

GET /file.bin       the payload
GET /stats          {"bytes": ..., "requests": ..., "ranged": ...}
POST /stats/reset   clears the counters
GET /etag/<value>   changes the ETag (simulates a file that changed on the server)
"""
import argparse
import hashlib
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CHUNK = 64 * 1024
lock = threading.Lock()
stats = {"bytes": 0, "requests": 0, "ranged": 0, "max_parallel": 0, "refused": 0}
bucket = {"tokens": 0.0, "at": 0.0}
active = [0]


line = {"due": 0.0}


def build_payload(size):
    # Deterministic, incompressible-looking data: SHA-256 counter stream.
    out = bytearray()
    i = 0
    while len(out) < size:
        out += hashlib.sha256(i.to_bytes(8, "little")).digest() * 64
        i += 1
    return bytes(out[:size])


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path == "/stats/reset":
            with lock:
                for k in stats:
                    stats[k] = 0
            return self._json({"ok": True})
        self._json({"error": "not found"}, 404)

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head=False):
        srv = self.server
        if self.path == "/stats":
            with lock:
                return self._json(dict(stats))
        if self.path.startswith("/etag/"):
            srv.etag = '"' + self.path[len("/etag/"):] + '"'
            return self._json({"etag": srv.etag})
        if not self.path.startswith("/file.bin"):
            return self._json({"error": "not found"}, 404)
        data = srv.payload
        size = len(data)
        start, end = 0, size - 1
        rng = self.headers.get("Range")
        if_range = self.headers.get("If-Range")
        partial = False
        if rng and rng.startswith("bytes=") and (if_range is None or if_range == srv.etag):
            a, _, b = rng[6:].partition("-")
            if a:
                start = int(a)
                end = int(b) if b else size - 1
            else:
                start = max(0, size - int(b))
            end = min(end, size - 1)
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            partial = True
        if srv.req_rate:
            # nginx limit_req style: a token bucket of requests, 429 without Retry-After.
            with lock:
                now = time.perf_counter()
                bucket["tokens"] = min(srv.req_burst, bucket["tokens"] + (now - bucket["at"]) * srv.req_rate)
                bucket["at"] = now
                allowed = bucket["tokens"] >= 1
                if allowed:
                    bucket["tokens"] -= 1
                else:
                    stats["refused"] += 1
            if not allowed:
                body = b"Too Many Requests"
                self.send_response(429)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
        with lock:
            stats["requests"] += 1
            stats["ranged"] += 1 if partial else 0
            active[0] += 1
            stats["max_parallel"] = max(stats["max_parallel"], active[0])
        try:
            time.sleep(srv.latency)
            self.send_response(206 if partial else 200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("ETag", srv.etag)
            self.send_header("Last-Modified", "Sat, 05 Dec 2026 12:00:00 GMT")
            self.send_header("Content-Disposition", 'attachment; filename="file.bin"')
            if partial:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.send_header("Content-Length", str(end - start + 1))
            self.end_headers()
            if head:
                return
            pos = start
            t0 = time.perf_counter()
            sent = 0
            while pos <= end:
                n = min(CHUNK, end - pos + 1)
                self.wfile.write(data[pos:pos + n])
                pos += n
                sent += n
                with lock:
                    stats["bytes"] += n
                if srv.rate:
                    ahead = sent / srv.rate - (time.perf_counter() - t0)
                    if ahead > 0:
                        time.sleep(ahead)
                if srv.line:
                    # Shared line: every connection draws from one budget, like a home line or
                    # a server that gives one connection all of its bandwidth.
                    with lock:
                        line["due"] = max(line["due"], time.perf_counter()) + n / srv.line
                        wait = line["due"] - time.perf_counter()
                    if wait > 0:
                        time.sleep(wait)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass
        finally:
            with lock:
                active[0] -= 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8642)
    ap.add_argument("--size-mib", type=int, default=256)
    ap.add_argument("--rate-kib", type=int, default=2048, help="per connection, 0 = unlimited")
    ap.add_argument("--latency-ms", type=int, default=40)
    ap.add_argument("--req-rate", type=float, default=0, help="allowed requests per second, 0 = no limit")
    ap.add_argument("--req-burst", type=float, default=2)
    ap.add_argument("--line-kib", type=int, default=0, help="total for all connections together, 0 = unlimited")
    a = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    srv.daemon_threads = True
    srv.handle_error = lambda request, client_address: None  # aborted connections are expected
    srv.payload = build_payload(a.size_mib * 1024 * 1024)
    srv.etag = '"v1"'
    srv.rate = a.rate_kib * 1024
    srv.latency = a.latency_ms / 1000
    srv.req_rate = a.req_rate
    srv.line = a.line_kib * 1024
    srv.req_burst = a.req_burst
    bucket["tokens"] = a.req_burst
    bucket["at"] = time.perf_counter()
    print(json.dumps({"ready": True, "port": a.port, "sha256": hashlib.sha256(srv.payload).hexdigest(), "size": len(srv.payload)}), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
