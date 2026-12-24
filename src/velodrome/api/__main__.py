"""Start the API for development: python -m velodrome.api

Listens on 127.0.0.1 only (not reachable from the network) and reloads when code changes.
API docs: http://localhost:8000/docs
"""

from __future__ import annotations

import argparse
import sys

import uvicorn


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m velodrome.api", description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-reload", action="store_true", help="don't restart when code changes")
    args = parser.parse_args(argv)
    uvicorn.run("velodrome.api.app:app", host="127.0.0.1", port=args.port, reload=not args.no_reload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
