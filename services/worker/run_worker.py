"""Entry point used by the desktop app: python -E -s -B run_worker.py"""
from mypet_worker.server import main

if __name__ == "__main__":
    raise SystemExit(main())
