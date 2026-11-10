"""Health and equipment reports from the team forms: illnesses, injuries, crashes, equipment issues
(dbo.gs_rider_illnesses, gs_rider_injuries, gs_rider_crashes, gs_rider_equipments).

These are **daily reports**, not events: a rider with a sore throat for five days has five rows.
Reports of one kind (e.g. illness) on days at most two apart are grouped into one episode, listing
what was reported (a fever with chills and vomiting is one illness episode, not three).

Found in the data (2026-11-10):
- The form changed in autumn 2022 (last old row 16 Oct, first new row 2 Dec). The two versions
  differ in three ways:
  - Items: old "soreThroat", "shoulderRight"; new "Sore Throat", "Right Shoulder". Normalised to
    one name ("Sore throat", "Right shoulder").
  - **Score direction**: in the old form 10 means recovered (the score rises during 201 of 243
    illness episodes; a broken rib goes 4 → 10 over a month); in the new form 10 means worst (it
    falls during 248 of 348). Old scores are turned around (10 − score) so severity is 10 = worst.
  - "Did it disrupt training?" exists only in the new form (blank before).
- Score 0: no symptoms that day (new form). One illness score is 20: left out.
- Crashes: one row per crash ("Crash"). The score's direction can't be checked (no episodes), so
  it isn't shown.
- Equipment: no score; `resolved` and `disrupt` yes/no.
- Many items are free text, some with medical detail. Show them only to staff (see docs).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal

Kind = Literal["illness", "injury", "crash", "equipment"]
KINDS: tuple[Kind, ...] = ("illness", "injury", "crash", "equipment")

NEW_FORM_FROM = date(2022, 11, 15)  # between the last old-form row and the first new-form row
NEW_FORM_FIRST_DAY = date(2022, 12, 2)  # first report on the new form (asks about disruption)
SCORE_RANGE = (0.0, 10.0)
EPISODE_GAP_DAYS = 2  # reports up to 2 days apart are one episode

# Same thing, different words (keys are normalised lower-case text).
SYNONYMS = {
    "headaches": "headache",
    "coughing": "cough",
    "coughs": "cough",
    "caughing": "cough",
    "covid": "covid-19",
    "covid 19": "covid-19",
    "coronavirus": "covid-19",
    "positive covid": "covid-19",
    "covid positive test": "covid-19",
    "covid test positive": "covid-19",
    "epstein barr": "ebv",
    "flu symptoms": "flu",
    "ears": "ear pain",
    "ear": "ear pain",
    "low back": "lower back",
    "left low back": "left lower back",
    "right low back": "right lower back",
}
DISPLAY = {"covid-19": "Covid-19", "ebv": "EBV (Epstein–Barr)"}

_CAMEL = re.compile(r"(?<=[a-z])(?=[A-Z])")
_SIDE_LAST = re.compile(r"^(?P<part>.+?)\s+(?P<side>left|right)$")


def normalise_item(text: str) -> str:
    """'soreThroat' -> 'sore throat'; 'shoulderRight' -> 'right shoulder'; trims and lower-cases."""
    s = " ".join(str(text).split())
    if " " not in s:
        s = _CAMEL.sub(" ", s)
    s = s.lower()
    m = _SIDE_LAST.match(s)
    if m:
        s = f"{m['side']} {m['part']}"
    s = re.sub(r"\s+", " ", s).strip(" .")
    return SYNONYMS.get(s, s)


def display_item(key: str) -> str:
    if key in DISPLAY:
        return DISPLAY[key]
    return key[:1].upper() + key[1:]


def severity(score: Any, day: date) -> float | None:
    """The form's score as severity, 0 none – 10 worst, whichever form version it came from."""
    if score is None:
        return None
    value = float(score)
    if not SCORE_RANGE[0] <= value <= SCORE_RANGE[1]:
        return None
    return value if day >= NEW_FORM_FROM else round(10 - value, 1)


def yes_no(value: Any) -> bool | None:
    v = str(value or "").strip().lower()
    return True if v == "yes" else False if v == "no" else None


@dataclass
class Report:
    kind: Kind
    day: date
    item: str  # normalised key
    severity: float | None
    disrupted: bool | None
    resolved: bool | None = None


@dataclass
class Episode:
    kind: Kind
    items: list[str]  # display names, worst first
    start: date
    end: date
    reports: int  # days reported
    peak: float | None  # highest severity reported (None: not scored)
    disrupted: bool | None  # any day "yes"; None when the form didn't ask
    resolved: bool | None  # equipment: were all its items resolved by the last report


def read_report(kind: Kind, row: Mapping[str, Any]) -> Report:
    day = row["day"]
    return Report(
        kind=kind,
        day=day,
        item="crash" if kind == "crash" else normalise_item(row.get("item") or ""),
        severity=None if kind in ("crash", "equipment") else severity(row.get("score"), day),
        disrupted=yes_no(row.get("disrupt")),
        resolved=yes_no(row.get("resolved")) if kind == "equipment" else None,
    )


def episodes(reports: Iterable[Report]) -> list[Episode]:
    """Group reports of one kind at most EPISODE_GAP_DAYS apart. Newest first."""
    by_kind: dict[str, list[Report]] = {}
    for r in reports:
        by_kind.setdefault(r.kind, []).append(r)
    out: list[Episode] = []
    for kind, rs in by_kind.items():
        rs.sort(key=lambda r: r.day)
        group: list[Report] = []
        for r in rs:
            if group and (r.day - group[-1].day).days > EPISODE_GAP_DAYS:
                out.append(_episode(kind, group))
                group = []
            group.append(r)
        if group:
            out.append(_episode(kind, group))
    out.sort(key=lambda e: (e.start, KINDS.index(e.kind)), reverse=True)
    return out


def _episode(kind: str, group: list[Report]) -> Episode:
    worst: dict[str, float] = {}
    for r in group:
        worst[r.item] = max(worst.get(r.item, -1.0), r.severity if r.severity is not None else -1.0)
    items = sorted(worst, key=lambda i: (-worst[i], i))
    scores = [r.severity for r in group if r.severity is not None]
    answers = [r.disrupted for r in group if r.disrupted is not None]
    last: dict[str, bool | None] = {}
    for r in group:  # in date order: keeps each item's latest answer
        last[r.item] = r.resolved
    resolved = None if kind != "equipment" or any(v is None for v in last.values()) else all(last.values())
    return Episode(
        kind=kind,  # type: ignore[arg-type]
        items=[display_item(i) for i in items],
        start=group[0].day,
        end=group[-1].day,
        reports=len({r.day for r in group}),
        peak=max(scores) if scores else None,
        disrupted=any(answers) if answers else None,
        resolved=resolved,
    )
