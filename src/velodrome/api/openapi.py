"""Writes the API contract to frontend/openapi.json: python -m velodrome.api.openapi

Run it after changing a request or response, then `npm run api-types` in frontend/ (docs/api-contract.md).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from velodrome.api.app import create_app

CONTRACT_FILE = Path(__file__).parents[3] / "frontend" / "openapi.json"


def render() -> str:
    return json.dumps(create_app(web_dist_dir="").openapi(), indent=2, ensure_ascii=False) + "\n"


def main() -> int:
    CONTRACT_FILE.write_text(render(), encoding="utf-8", newline="\n")
    print(f"Wrote {CONTRACT_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
