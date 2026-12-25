"""The Help page has its own copy of the rider class limits, because it asks the API for nothing."""

import re
from pathlib import Path

from velodrome.data.rider_class import LIMITS

CLASS_LIMITS_TS = Path(__file__).parents[2] / "frontend" / "src" / "pages" / "help" / "classLimits.ts"
LIMIT_LINE = re.compile(r"^  (\w+): \{ duration: '(\w+)', limit: ([\d.]+), unit: '([\w/]+)' \},$", re.MULTILINE)


def test_the_help_page_has_the_servers_class_limits():
    shown = [
        (name, f"power_{duration}_{unit.replace('/', '').lower()}", float(limit))
        for name, duration, limit, unit in LIMIT_LINE.findall(CLASS_LIMITS_TS.read_text(encoding="utf-8"))
    ]
    assert shown == list(LIMITS)
