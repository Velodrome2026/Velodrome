"""Which riders can we import? The coach account's TP athletes against our rosters.

`python -m velodrome.importer roster-check --csv <file>` (VM only: one live call, /v1/coach/athletes)
writes one row per TP athlete with:
  - the rider already linked in the DB by `cyclists.tp_id`, or name matches in `cyclists`,
  - the team seasons the public rosters put them on (PUBLIC_ROSTERS, from docs/data/tp-ingestion-spec.md),
  - a suggestion: import (on a roster we want), check (name match is ambiguous), skip.
It also lists public-roster riders with **no** TP athlete: their data cannot be imported until the
coaches get access in TP.

The reviewed CSV is the input for the roster migration (docs/data/tp-ingestion-spec.md, section 4).
The file holds names and TP ids: keep it on the VM / team storage, never in git.
"""

from __future__ import annotations

import csv
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection

from velodrome.data.names import normalise
from velodrome.importer.mapping import get

# Public rosters (cross-check, names only). Keys: (team, season); team is "main" or "dev".
# "D. Smith" = first initial + surname. Edit here when the spec's table changes.
PUBLIC_ROSTERS: dict[tuple[str, int], tuple[str, ...]] = {
    ("main", 2024): (
        "Ackermann", "Bennett", "Boivin", "Clarke", "Einhorn", "Frigo", "Froome", "Fuglsang", "Gee-West",
        "Hofstetter", "Hollyman", "Houle", "Kogut", "Neilands", "Pickrell", "Raisberg", "Riccitello", "Sagiv",
        "Schultz", "Schwarzmann", "Sheehan", "Stewart", "Strong", "Teuns", "Van Asbroeck", "Vernon",
        "Williams", "Woods", "Würtz Schmidt", "Zabel",
    ),
    ("main", 2025): (
        "Ackermann", "Bennett", "Blackmore", "Boivin", "Clarke", "Côté", "Einhorn", "Frigo", "Froome",
        "Fuglsang", "Gee", "Gilmore", "Hirt", "Hofstetter", "Houle", "Kogut", "Louvel", "Lutsenko", "Neilands",
        "Pickrell", "Raisberg", "Riccitello", "Schultz", "Schwarzmann", "Sheehan", "Stewart", "Strong",
        "Van Asbroeck", "Vernon", "Williams", "Woods",
    ),
    ("main", 2026): (
        "Askey", "Bennett", "Blackmore", "Boivin", "Clarke", "Côté", "Einhorn", "Frigo", "Gilmore", "Girmay",
        "Hirt", "Hofstetter", "Kogut", "Kretschy", "Louvel", "Lutsenko", "Martí", "Mullen", "Neilands",
        "Pinarello", "Raisberg", "Schultz", "Sheehan", "D. Smith", "Stewart", "Strong", "Tene",
        "Van Asbroeck", "Van Tricht", "Vernon", "Williams",
    ),
    ("dev", 2024): (
        "Bental", "Bibic", "Blackmore", "Côté", "D'Hollander", "Faingezicht", "García", "Gilmore", "Kretschy",
        "Kurits", "Lima", "Maris", "Martí", "Mattern", "Moore", "Peretz", "Tahar", "Tene", "Valenti",
        "Van Tricht", "Watts",
    ),
    ("dev", 2025): (
        "Bibic", "Casey", "Coleman", "Edinger", "Faingezicht", "García", "Gilmore", "Kretschy", "Kurits", "Lima",
        "Martí", "Moore", "Peretz", "Tarling", "Tene", "Valenti", "Van Tricht", "Verbrugghe", "Watts", "Woodliffe",
    ),
    ("dev", 2026): ("Amey", "Goold", "Kretschy", "Lewandowski", "Marriage", "Morin", "Peretz", "Tene"),
}

TEST_ACCOUNT = re.compile(r"example\s*client", re.I)

CSV_FIELDS = (
    "suggestion", "tp_id", "tp_name", "linked_cyclist_id", "linked_name", "name_match_cyclist_ids",
    "public_rosters", "note",
)


@dataclass(frozen=True)
class Athlete:
    tp_id: int
    first: str
    last: str

    @property
    def name(self) -> str:
        return f"{self.first} {self.last}".strip()


@dataclass(frozen=True)
class RosterName:
    """One entry of a public roster: a surname, optionally with a first initial."""

    team: str
    season: int
    entry: str

    @property
    def label(self) -> str:
        return f"{self.team} {self.season}"

    def matches(self, athlete: Athlete) -> bool:
        m = re.match(r"^([A-Za-z])\.\s+(.+)$", self.entry)
        initial, surname = (m.group(1).lower(), m.group(2)) if m else (None, self.entry)
        want = _words(surname)
        have = _words(athlete.name)
        if not want or not _contains(have, want):
            return False
        firsts = _words(athlete.first) or have[:1]
        return initial is None or (bool(firsts) and firsts[0].startswith(initial))


@dataclass
class Row:
    athlete: Athlete
    linked: tuple[int, str] | None = None
    name_matches: list[tuple[int, str]] = field(default_factory=list)
    rosters: list[RosterName] = field(default_factory=list)

    @property
    def suggestion(self) -> str:
        if TEST_ACCOUNT.search(self.athlete.name):
            return "skip"
        if not self.rosters:
            return "skip"
        if self.linked or len(self.name_matches) <= 1:
            return "import"
        return "check"

    @property
    def note(self) -> str:
        if TEST_ACCOUNT.search(self.athlete.name):
            return "test account"
        if not self.rosters:
            return "not on a public roster 2024-2026 (staff, other athlete, or a name to add)"
        if self.linked:
            return "already linked by tp_id"
        if not self.name_matches:
            return "new rider: add to cyclists"
        if len(self.name_matches) > 1:
            return "several cyclists with this name: pick one"
        return "set tp_id on the matched cyclist"

    def as_csv(self) -> dict[str, Any]:
        return {
            "suggestion": self.suggestion,
            "tp_id": self.athlete.tp_id,
            "tp_name": self.athlete.name,
            "linked_cyclist_id": self.linked[0] if self.linked else "",
            "linked_name": self.linked[1] if self.linked else "",
            "name_match_cyclist_ids": " ".join(f"{cid}" for cid, _ in self.name_matches),
            "public_rosters": "; ".join(sorted({r.label for r in self.rosters})),
            "note": self.note,
        }


@dataclass
class Result:
    rows: list[Row]
    missing: list[RosterName]  # public-roster entries with no TP athlete

    @property
    def to_import(self) -> list[Row]:
        return [r for r in self.rows if r.suggestion in ("import", "check")]


def parse_athletes(data: Any) -> list[Athlete]:
    """The /v1/coach/athletes body: a list of athletes (or {"Athletes": [...]})."""
    items = data if isinstance(data, list) else (get(data, "athletes", "items") or [])
    found: list[Athlete] = []
    for item in items:
        if not isinstance(item, Mapping):
            continue
        tp_id = get(item, "Id", "AthleteId")
        if tp_id is None:
            continue
        first = str(get(item, "FirstName") or "").strip()
        last = str(get(item, "LastName") or "").strip()
        if not first and not last:
            last = str(get(item, "Name", "FullName", "DisplayName") or "").strip()
        found.append(Athlete(int(tp_id), first, last))
    return found


def roster_names(rosters: Mapping[tuple[str, int], Sequence[str]] = PUBLIC_ROSTERS) -> list[RosterName]:
    return [RosterName(team, season, e) for (team, season), entries in rosters.items() for e in entries]


def check(
    athletes: Iterable[Athlete],
    linked_by_tp: Mapping[int, tuple[int, str]],
    cyclists_by_name: Mapping[str, list[tuple[int, str]]],
    names: Sequence[RosterName],
) -> Result:
    rows: list[Row] = []
    hit: set[RosterName] = set()
    for a in athletes:
        on = [] if TEST_ACCOUNT.search(a.name) else [n for n in names if n.matches(a)]
        hit.update(on)
        rows.append(Row(
            athlete=a,
            linked=linked_by_tp.get(a.tp_id),
            name_matches=[] if a.tp_id in linked_by_tp else cyclists_by_name.get(name_key(a.name), []),
            rosters=on,
        ))  # fmt: skip
    order = {"import": 0, "check": 1, "skip": 2}
    rows.sort(key=lambda r: (order[r.suggestion], r.athlete.last.lower(), r.athlete.first.lower()))
    missing = [n for n in names if n not in hit]
    return Result(rows, missing)


def name_key(name: str) -> str:
    return " ".join(sorted(_words(name)))


def load_db(conn: Connection) -> tuple[dict[int, tuple[int, str]], dict[str, list[tuple[int, str]]]]:
    """(cyclists linked by tp_id, all cyclists by name key)."""
    linked: dict[int, tuple[int, str]] = {}
    by_name: dict[str, list[tuple[int, str]]] = {}
    rows = conn.execute(text("SELECT cyclist_id, tp_id, full_name FROM dbo.cyclists ORDER BY cyclist_id"))
    for cid, tp_id, name in rows:
        name = name or ""
        if tp_id is not None and str(tp_id).strip().isdigit():
            linked.setdefault(int(str(tp_id).strip()), (int(cid), name))  # lowest cyclist_id wins (duplicates exist)
        by_name.setdefault(name_key(name), []).append((int(cid), name))
    return linked, by_name


def write_csv(result: Result, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=CSV_FIELDS)
        w.writeheader()
        for r in result.rows:
            w.writerow(r.as_csv())


def summary(result: Result) -> list[str]:
    counts = {"import": 0, "check": 0, "skip": 0}
    for r in result.rows:
        counts[r.suggestion] += 1
    lines = [
        f"TP coach account: {len(result.rows)} athletes. "
        f"On a public roster 2024-2026: {counts['import']} ready, {counts['check']} to check; {counts['skip']} skipped.",
    ]
    if result.missing:
        lines.append("On a public roster but no TP athlete found (cannot import until the coaches get access):")
        by_label: dict[str, list[str]] = {}
        for n in result.missing:
            by_label.setdefault(n.label, []).append(n.entry)
        for label in sorted(by_label, key=lambda s: (s.split()[1], s.split()[0]), reverse=True):
            lines.append(f"  {label}: {', '.join(by_label[label])}")
    return lines


def _words(name: str) -> list[str]:
    return normalise(name).replace(",", " ").replace("?", " ").split()


def _contains(have: list[str], want: list[str]) -> bool:
    n = len(want)
    return any(have[i : i + n] == want for i in range(len(have) - n + 1))
