"""JSON-lines protocol between the desktop app and the worker.

App -> worker (stdin), one JSON object per line:
  {"id": "j1", "op": "segment_photo", "params": {...}}
  {"op": "cancel", "id": "j1"}
Worker -> app (stdout):
  {"type": "ready", "pid": 123}
  {"id": "j1", "type": "progress", "progress": 0.4, "stage": "Removing the background"}
  {"id": "j1", "type": "result", "result": {...}}
  {"id": "j1", "type": "error", "code": "no_subject", "message": "..."}

Jobs run one at a time. The worker exits when stdin closes, so it never outlives the app.
"""
from __future__ import annotations

import argparse
import json
import os
import queue
import sys
import threading
import traceback

from .errors import Cancelled, WorkerError
from .ops import OPS, JobContext, Ops, WorkerConfig

MAX_LINE = 1 << 20


class Server:
    def __init__(self, ops: Ops, out, exit_on_eof: bool = False):
        self.ops = ops
        self.out = out
        self.exit_on_eof = exit_on_eof
        self.busy = False
        self.lock = threading.Lock()
        self.jobs: queue.Queue = queue.Queue()
        self.cancelled: set[str] = set()

    def send(self, msg: dict) -> None:
        line = json.dumps(msg, separators=(",", ":"))
        with self.lock:
            self.out.write(line + "\n")
            self.out.flush()

    def reader(self, stream) -> None:
        for raw in stream:
            if len(raw) > MAX_LINE:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            job_id = msg.get("id")
            if msg.get("op") == "cancel":
                if isinstance(job_id, str):
                    self.cancelled.add(job_id)
                continue
            if msg.get("op") == "shutdown":
                break
            self.jobs.put(msg)
        self.jobs.put(None)
        if self.exit_on_eof and self.busy:
            # The app closed or crashed mid-job: stop now instead of finishing work nobody wants.
            os._exit(0)

    def run_job(self, msg: dict) -> None:
        job_id = msg.get("id")
        if not isinstance(job_id, str) or not job_id:
            return
        op = msg.get("op")
        params = msg.get("params") or {}
        if op not in OPS or not isinstance(params, dict):
            self.send({"id": job_id, "type": "error", "code": "invalid_op", "message": "Unknown request."})
            return
        ctx = JobContext(
            progress=lambda p, stage: self.send({"id": job_id, "type": "progress", "progress": round(p, 4), "stage": stage}),
            cancelled=lambda: job_id in self.cancelled,
        )
        try:
            ctx.check()
            result = getattr(self.ops, op)(params, ctx)
            self.send({"id": job_id, "type": "result", "result": result})
        except Cancelled as err:
            self.send({"id": job_id, "type": "error", "code": err.code, "message": err.message})
        except WorkerError as err:
            self.send({"id": job_id, "type": "error", "code": err.code, "message": err.message})
        except MemoryError:
            self.send({"id": job_id, "type": "error", "code": "out_of_memory",
                       "message": "Not enough memory to finish. Close other apps, or choose a shorter or smaller clip."})
        except Exception as err:  # noqa: BLE001 - report, never crash the worker
            traceback.print_exc(file=sys.stderr)
            self.send({"id": job_id, "type": "error", "code": "internal",
                       "message": f"Processing failed unexpectedly ({type(err).__name__}). Try again."})
        finally:
            self.cancelled.discard(job_id)

    def serve(self, stream) -> int:
        t = threading.Thread(target=self.reader, args=(stream,), daemon=True)
        t.start()
        self.send({"type": "ready", "pid": os.getpid()})
        while True:
            msg = self.jobs.get()
            if msg is None:
                return 0
            self.busy = True
            try:
                self.run_job(msg)
            finally:
                self.busy = False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="mypet_worker")
    parser.add_argument("--model", required=True)
    parser.add_argument("--cache-dir")
    parser.add_argument("--root", action="append", default=[])
    parser.add_argument("--threads", type=int, default=0)
    parser.add_argument("--skip-model-check", action="store_true")
    args = parser.parse_args(argv)
    if not args.root:
        parser.error("at least one --root is required")

    # Protocol messages own stdout; anything a library prints goes to stderr (the app's log).
    protocol_out = os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr
    stdin = open(sys.stdin.fileno(), "r", encoding="utf-8", closefd=False)

    config = WorkerConfig(model_path=args.model, cache_dir=args.cache_dir, roots=args.root,
                          verify_model=not args.skip_model_check)
    if args.threads > 0:
        config.threads = args.threads
    return Server(Ops(config), protocol_out, exit_on_eof=True).serve(stdin)
