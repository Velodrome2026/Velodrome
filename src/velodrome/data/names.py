"""Matching the typed rider names in the team forms (gs_* tables) to rider ids.

The forms name riders as free text, 252 spellings for about 55 riders, in five shapes:
"First Last", "SURNAME First", "Surname, I" (lab tests), a surname alone, and names whose accents
were lost ("?lvaro Garc?a") or quotes doubled ("D''Hollander"). Some entries are not riders at all
(team names in race results, staff).

The confirmed matches live in `rider_names.csv` next to this file (reviewed by a person; see
docs/data/rider-names.md). The app joins team-form rows to riders only through that file, never by name.
"""

from __future__ import annotations

import csv
import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date
from difflib import SequenceMatcher
from pathlib import Path
from typing import Literal

NAMES_FILE = Path(__file__).with_name("rider_names.csv")

Status = Literal["auto", "confirmed", "review", "not_a_rider", "no_match"]
# Rows with these statuses are used by the app (with a rider id).
USED_STATUSES: frozenset[str] = frozenset({"auto", "confirmed"})

CSV_FIELDS = (
    "name", "rider_id", "rider_name", "status", "method", "rows", "tables", "first_date", "last_date",
    "rider_team_seasons", "note",
)

# Team names that appear in the race-results "rider" column, and staff entries. Whole words only.
NOT_A_RIDER = re.compile(
    r"\(staff\)|\bstaff\b|^admin$|\b(jumbo|visma|ineos|grenadiers|quick-?step|uae|bora|movistar|team)\b", re.I
)


def normalise(name: str) -> str:
    """Lowercase ASCII words: accents removed, quotes and punctuation dropped, spaces collapsed."""
    text = unicodedata.normalize("NFKD", name)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.replace("''", "'").replace("'", "").replace("’", "")
    text = re.sub(r"[^A-Za-z?,\s-]", " ", text)
    text = text.replace("-", " ")
    return " ".join(text.lower().split())


def tokens(name: str) -> tuple[str, ...]:
    return tuple(sorted(normalise(name).replace(",", " ").split()))


@dataclass(frozen=True)
class Candidate:
    """A rider who was on one of our rosters."""

    id: int
    name: str
    seasons: tuple[int, ...]

    @property
    def tokens(self) -> tuple[str, ...]:
        return tokens(self.name)


@dataclass
class Spelling:
    """One distinct name as typed in the forms, with where and when it appears."""

    name: str
    rows: int = 0
    tables: set[str] = field(default_factory=set)
    first: date | None = None
    last: date | None = None


@dataclass
class Match:
    rider: Candidate | None
    status: Status
    method: str
    note: str = ""


def _seasons_fit(spelling: Spelling, rider: Candidate) -> bool:
    """The name is used while the rider was with us (a season of slack either side)."""
    if not spelling.first or not spelling.last or not rider.seasons:
        return True
    return spelling.first.year <= max(rider.seasons) + 1 and spelling.last.year >= min(rider.seasons) - 1


def _unique(found: Sequence[Candidate]) -> Candidate | None:
    return found[0] if len(found) == 1 else None


def match_spelling(spelling: Spelling, riders: Sequence[Candidate]) -> Match:
    raw = spelling.name.strip()
    if not raw:
        return Match(None, "no_match", "empty")
    if NOT_A_RIDER.search(raw):
        return Match(None, "not_a_rider", "team or staff", "Looks like a team or staff name, not a rider.")

    norm = normalise(raw)
    words = tokens(raw)

    # 1. Same words in any order: "Chris Froome", "FROOME Chris", "Fredrik Hagen Carl".
    exact = _unique([r for r in riders if r.tokens == words])
    if exact:
        return _with_dates(spelling, exact, "auto", "same name")

    # 2. Lost accents written as "?": "?lvaro Garc?a".
    if "?" in norm:
        pattern = re.compile("^" + re.escape(" ".join(sorted(norm.split()))).replace(r"\?", ".") + "$")
        found = _unique([r for r in riders if pattern.match(" ".join(r.tokens))])
        if found:
            return _with_dates(spelling, found, "review", "accents lost", "Check: letters were lost in the spelling.")

    # 3. "Surname, I" (lab tests): surname plus first initial.
    if "," in norm:
        surname, _, initial = (p.strip() for p in norm.partition(","))
        found = _unique(
            [
                r
                for r in riders
                if " ".join(normalise(r.name).split()[1:]) == surname
                and (not initial or normalise(r.name).startswith(initial[0]))
            ]
        )
        if found:
            return _with_dates(spelling, found, "auto", "surname and initial")

    # 4. A surname alone: "Pozzovivo".
    if len(words) == 1:
        found = _unique([r for r in riders if normalise(r.name).split()[-1] == words[0]])
        if found:
            return _with_dates(spelling, found, "review", "surname only", "Check: only the surname was typed.")

    # 5. A shortened name: "Tom Van" for Tom Van Asbroeck (the typed words start the full name).
    if len(norm.split()) >= 2:
        found = _unique([r for r in riders if normalise(r.name).startswith(norm + " ")])
        if found:
            return _with_dates(spelling, found, "review", "shortened name", "Check: the name looks cut short.")

    # 6. Close spelling (typos, a missing middle name).
    scored = sorted(
        ((SequenceMatcher(None, " ".join(words), " ".join(r.tokens)).ratio(), r) for r in riders),
        key=lambda pair: pair[0],
        reverse=True,
    )
    if scored and scored[0][0] >= 0.85 and (len(scored) == 1 or scored[0][0] - scored[1][0] >= 0.05):
        return _with_dates(spelling, scored[0][1], "review", f"close spelling ({scored[0][0]:.2f})", "Check: spelled differently.")

    return Match(None, "no_match", "none", "No team rider with a matching name: maybe a guest, a new rider not in the database yet, or a typo.")


def _with_dates(spelling: Spelling, rider: Candidate, status: Status, method: str, note: str = "") -> Match:
    if not _seasons_fit(spelling, rider):
        span = f"{min(rider.seasons)}–{max(rider.seasons)}"
        return Match(rider, "review", method, f"Check: the name is used outside this rider's seasons with us ({span}).")
    return Match(rider, status, method, note)


# --- The reviewed file ---------------------------------------------------------------------


@dataclass
class NameRow:
    name: str
    rider_id: int | None
    rider_name: str
    status: str
    method: str
    rows: int
    tables: str
    first_date: str
    last_date: str
    rider_team_seasons: str
    note: str


def read_names(path: Path = NAMES_FILE) -> list[NameRow]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        out = []
        for row in csv.DictReader(f):
            rider_id = row.get("rider_id", "").strip()
            out.append(
                NameRow(
                    name=row["name"],
                    rider_id=int(rider_id) if rider_id else None,
                    rider_name=row.get("rider_name", ""),
                    status=row.get("status", "").strip(),
                    method=row.get("method", ""),
                    rows=int(row.get("rows") or 0),
                    tables=row.get("tables", ""),
                    first_date=row.get("first_date", ""),
                    last_date=row.get("last_date", ""),
                    rider_team_seasons=row.get("rider_team_seasons", ""),
                    note=row.get("note", ""),
                )
            )
        return out


def write_names(rows: Iterable[NameRow], path: Path = NAMES_FILE) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f, lineterminator="\n")  # LF, as in the repo
        writer.writerow(CSV_FIELDS)
        for r in rows:
            writer.writerow(
                [r.name, r.rider_id or "", r.rider_name, r.status, r.method, r.rows, r.tables, r.first_date,
                 r.last_date, r.rider_team_seasons, r.note]
            )


def name_map(path: Path = NAMES_FILE) -> dict[str, int]:
    """Typed name (exactly as in the forms, trimmed) -> rider id, for confirmed and automatic matches."""
    return {r.name.strip(): r.rider_id for r in read_names(path) if r.status in USED_STATUSES and r.rider_id}
