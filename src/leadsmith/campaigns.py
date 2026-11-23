"""Email campaigns: one offer, one audience and the user's own wording, run as a unit.

A campaign is data the user types in (or has an agent pull out of their own playbook); nothing about any business is
built in here. It holds the offer, who to find, any number of first-email angles (each a subject and body pattern with
the situation it fits), up to two follow-ups, the proof the writer may cite, the asks it may use, subjects to avoid
and free-text rules. Launching runs the usual find -> deck -> write chain for it; every lead that run saves is tagged
with the campaign, and the writer is given `playbook()` instead of the generic defaults.
"""
from __future__ import annotations

import json
from typing import Any

from . import db

MAX_ANGLES = 6
MAX_FOLLOW_UPS = 2          # a sequence is email 1 plus two follow-ups
MAX_LIST = 20
DEFAULT_WAIT_DAYS = {1: 3, 2: 7}   # follow-up number -> days after email 1, when the user gives none
EMPTY: dict[str, Any] = {"offer": "", "audience": "", "count": 10, "angles": [], "follow_ups": [], "proof": [],
                         "asks": [], "avoid_subjects": [], "rules": ""}


def _text(value: Any, limit: int) -> str:
    return str(value or "").replace("\r\n", "\n").strip()[:limit]


def _lines(value: Any, limit: int = 300) -> list[str]:
    """A list from either a list or text with one entry per line (leading bullets dropped)."""
    items = value if isinstance(value, list) else str(value or "").splitlines()
    out = []
    for item in items:
        line = _text(item, limit).lstrip("-*• ").strip()
        if line and line not in out:
            out.append(line)
    return out[:MAX_LIST]


def normalize(raw: Any) -> dict[str, Any]:
    """The campaign's fields cleaned and capped. Anything missing is empty; unknown keys are dropped."""
    raw = raw if isinstance(raw, dict) else {}
    try:
        count = max(1, min(100, int(raw.get("count") or 10)))
    except (TypeError, ValueError):
        count = 10
    angles = []
    for item in (raw.get("angles") if isinstance(raw.get("angles"), list) else [])[:MAX_ANGLES]:
        if not isinstance(item, dict):
            continue
        angle = {"name": _text(item.get("name"), 80), "fits": _text(item.get("fits"), 300),
                 "subject": _text(item.get("subject"), 200), "body": _text(item.get("body"), 3000)}
        if angle["subject"] or angle["body"]:
            angle["name"] = angle["name"] or f"Angle {len(angles) + 1}"
            angles.append(angle)
    follow_ups = []
    for item in (raw.get("follow_ups") if isinstance(raw.get("follow_ups"), list) else [])[:MAX_FOLLOW_UPS]:
        if not isinstance(item, dict) or not _text(item.get("body"), 3000):
            continue
        try:
            wait = max(1, min(60, int(item.get("wait_days") or DEFAULT_WAIT_DAYS[len(follow_ups) + 1])))
        except (TypeError, ValueError):
            wait = DEFAULT_WAIT_DAYS[len(follow_ups) + 1]
        follow_ups.append({"name": _text(item.get("name"), 80) or f"Follow-up {len(follow_ups) + 1}",
                           "body": _text(item.get("body"), 3000), "wait_days": wait})
    return {"offer": _text(raw.get("offer"), 600), "audience": _text(raw.get("audience"), 2000), "count": count,
            "angles": angles, "follow_ups": follow_ups, "proof": _lines(raw.get("proof")),
            "asks": _lines(raw.get("asks")), "avoid_subjects": _lines(raw.get("avoid_subjects"), 120),
            "rules": _text(raw.get("rules"), 4000)}


def problems(name: str, cfg: dict[str, Any]) -> list[str]:
    """What's still missing before the campaign can launch, in plain words."""
    out = []
    if not (name or "").strip():
        out.append("Give the campaign a name.")
    if not cfg.get("offer"):
        out.append("Say what you're offering, in one plain sentence.")
    if not cfg.get("audience"):
        out.append("Describe who to find: the kind of lead, where, and what shows they could use it.")
    angles = cfg.get("angles") or []
    if not angles:
        out.append("Add at least one first-email angle (a subject and a body).")
    elif not any(a.get("subject") and a.get("body") for a in angles):
        out.append("An angle needs both a subject and a body.")
    return out


# ── storage ───────────────────────────────────────────────────────────────

def _row(row: dict[str, Any] | None) -> dict[str, Any] | None:
    if not row:
        return None
    row["config"] = normalize(json.loads(row.get("config") or "{}"))
    row["proposal"] = normalize(json.loads(row["proposal"])) if row.get("proposal") else None
    return row


def get(campaign_id: int) -> dict[str, Any] | None:
    with db.connect() as conn:
        return _row(db.one(conn.execute("SELECT * FROM campaigns WHERE id = ?", (campaign_id,))))


def create(name: str, cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    name = _text(name, 120)
    if not name:
        raise ValueError("Give the campaign a name.")
    stamp = db.now()
    with db.connect() as conn:
        cur = conn.execute("INSERT INTO campaigns (name, config, created_at, updated_at) VALUES (?, ?, ?, ?)",
                           (name, json.dumps(normalize(cfg or EMPTY)), stamp, stamp))
        campaign_id = cur.lastrowid
    db.log_event("campaign:created", name)
    return get(campaign_id) or {}


def save(campaign_id: int, name: str | None, cfg: Any) -> dict[str, Any]:
    current = get(campaign_id)
    if not current:
        raise ValueError("Unknown campaign")
    name = _text(name, 120) if name is not None else current["name"]
    if not name:
        raise ValueError("Give the campaign a name.")
    with db.connect() as conn:
        conn.execute("UPDATE campaigns SET name = ?, config = ?, updated_at = ? WHERE id = ?",
                     (name, json.dumps(normalize(cfg)), db.now(), campaign_id))
    return get(campaign_id) or {}


def propose(campaign_id: int, fields: Any) -> dict[str, Any]:
    """An agent's suggestion for the form, kept until the user uses or discards it. Nothing is changed in the form."""
    if not get(campaign_id):
        raise ValueError("Unknown campaign")
    cfg = normalize(fields)
    with db.connect() as conn:
        conn.execute("UPDATE campaigns SET proposal = ?, updated_at = ? WHERE id = ?",
                     (json.dumps(cfg), db.now(), campaign_id))
    return cfg


def clear_proposal(campaign_id: int) -> None:
    with db.connect() as conn:
        conn.execute("UPDATE campaigns SET proposal = NULL WHERE id = ?", (campaign_id,))


def delete(campaign_id: int) -> None:
    """Remove the campaign. Its leads and emails stay; they just no longer belong to a campaign."""
    with db.connect() as conn:
        conn.execute("UPDATE accounts SET campaign_id = NULL WHERE campaign_id = ?", (campaign_id,))
        conn.execute("DELETE FROM campaigns WHERE id = ?", (campaign_id,))


def duplicate(campaign_id: int) -> dict[str, Any]:
    source = get(campaign_id)
    if not source:
        raise ValueError("Unknown campaign")
    return create(f"{source['name']} (copy)"[:120], source["config"])


def mark_launched(campaign_id: int) -> None:
    with db.connect() as conn:
        conn.execute("UPDATE campaigns SET status = 'launched', launched_at = COALESCE(launched_at, ?), updated_at = ?"
                     " WHERE id = ?", (db.now(), db.now(), campaign_id))
    db.log_event("campaign:launched", f"campaign {campaign_id}")


def tag(domains: list[str], campaign_id: int) -> int:
    """Put these accounts in the campaign. An account keeps the campaign it was first found for."""
    if not domains:
        return 0
    with db.connect() as conn:
        return conn.executemany("UPDATE accounts SET campaign_id = ? WHERE domain = ? AND campaign_id IS NULL",
                                [(campaign_id, db.normalize_domain(d)) for d in domains]).rowcount


# ── what the agents are told ──────────────────────────────────────────────

def brief(name: str, cfg: dict[str, Any]) -> str:
    """The search brief a launch runs with, and the one every found account carries."""
    return (f"Campaign: {name}\nWho to find: {cfg['audience']}\nWhat we offer them: {cfg['offer']}")


def playbook(campaign: dict[str, Any], part: str = "emails") -> str:
    """The campaign as writer instructions. `part` 'deck' is the short form (offer and proof) for deck builders."""
    cfg, name = campaign["config"], campaign["name"]
    proof = cfg["proof"]
    proof_text = ("Proof you may cite (these facts only; nothing else counts as proof):\n"
                  + "\n".join(f"- {p}" for p in proof) if proof else
                  "There is NO approved proof for this campaign: claim no clients, results, numbers or testimonials.")
    head = (f"\n\nCAMPAIGN \"{name}\": the user's own playbook for these accounts. It wins over default style choices "
            "where they differ. Every safety rule still applies: only true facts from this lead's saved signals and "
            "research, no invented names or numbers, and every FAIL from the linter fixed.\n"
            f"THE OFFER (say it in one plain sentence): {cfg['offer']}\n{proof_text}")
    if part == "deck":
        return head
    lines = [head, "FIRST EMAIL: choose the ONE angle below that fits this lead (never combine angles). The angle is a "
                   "pattern, not text to send: replace every [bracketed] blank with a true, specific detail from this "
                   "lead's own work, and rewrite any line that doesn't fit them. Save it with "
                   "save_draft(..., step=1, angle=\"<the angle's name exactly>\")."]
    for angle in cfg["angles"]:
        lines.append(f"Angle \"{angle['name']}\"" + (f" (use when: {angle['fits']})" if angle["fits"] else "") + ":\n"
                     f"  Subject pattern: {angle['subject']}\n  Body pattern:\n"
                     + "\n".join(f"    {ln}" for ln in angle["body"].splitlines()))
    if cfg["follow_ups"]:
        lines.append("FOLLOW-UPS (they go out only if there is no reply, and each must add a genuinely new detail "
                     "about this lead; same pattern rules):")
        for number, item in enumerate(cfg["follow_ups"], start=1):
            lines.append(f"Step {number + 1} \"{item['name']}\", save_draft(step={number + 1}, "
                         f"send_after_days={item['wait_days']}):\n"
                         + "\n".join(f"    {ln}" for ln in item["body"].splitlines()))
    else:
        lines.append("FOLLOW-UPS: none were written for this campaign; write short follow-ups in the same voice, each "
                     "adding something new.")
    if cfg["asks"]:
        lines.append("ASKS (end each email with exactly one of these, in your own words for this lead):\n"
                     + "\n".join(f"- {a}" for a in cfg["asks"]))
    if cfg["avoid_subjects"]:
        lines.append("SUBJECTS TO AVOID (the linter rejects a subject containing any of these):\n"
                     + "\n".join(f"- {s}" for s in cfg["avoid_subjects"]))
    if cfg["rules"]:
        lines.append(f"THE USER'S OTHER RULES FOR THIS CAMPAIGN:\n{cfg['rules']}")
    return "\n".join(lines)


def subject_problem(campaign: dict[str, Any] | None, subject: str | None) -> str | None:
    """The avoided phrase a subject contains, if any."""
    if not campaign or not subject:
        return None
    lower = subject.lower()
    return next((s for s in campaign["config"]["avoid_subjects"] if s.lower() in lower), None)


def offer_of(campaign: dict[str, Any] | None) -> dict[str, object] | None:
    """The campaign's offer in the form the email check uses (see brain.brief_offer)."""
    if not campaign or not campaign["config"]["offer"]:
        return None
    from .brain import _terms

    offer = campaign["config"]["offer"]  # a whole sentence: every word of it names the offer, not just its first clause
    return {"goal": offer, "aim": None, "core": offer, "terms": sorted(_terms(offer)), "services": []}


# ── results ───────────────────────────────────────────────────────────────

def stats(campaign_id: int) -> dict[str, Any]:
    """Where a campaign stands: leads, emails by state, replies, opt-outs, bounces, and the same by angle."""
    with db.connect() as conn:
        leads = conn.execute("SELECT COUNT(*) FROM accounts WHERE campaign_id = ?", (campaign_id,)).fetchone()[0]
        people = db.rows(conn.execute(
            "SELECT c.id, c.status, c.reply_kind FROM contacts c JOIN accounts a ON a.domain = c.domain"
            " WHERE a.campaign_id = ?", (campaign_id,)))
        drafts = db.rows(conn.execute(
            "SELECT d.contact_id, d.step, d.status, d.tags FROM drafts d JOIN contacts c ON c.id = d.contact_id"
            " JOIN accounts a ON a.domain = c.domain WHERE a.campaign_id = ? AND d.channel = 'email'"
            " AND d.kind = 'sequence'", (campaign_id,)))
    state = {p["id"]: p for p in people}
    first = [d for d in drafts if d["step"] == 1]
    sent_first = [d for d in first if d["status"] == "sent"]
    replied = lambda p: p and p["status"] in ("replied", "meeting") and p["reply_kind"] != "auto"  # noqa: E731
    by_angle: dict[str, dict[str, int]] = {}
    for d in sent_first:
        try:
            angle = (json.loads(d["tags"]) if d["tags"] else {}).get("angle") or "No angle recorded"
        except ValueError:
            angle = "No angle recorded"
        row = by_angle.setdefault(angle, {"sent": 0, "replied": 0})
        row["sent"] += 1
        row["replied"] += 1 if replied(state.get(d["contact_id"])) else 0
    return {
        "leads": leads, "people": len(people),
        "to_review": sum(1 for d in first if d["status"] == "draft"),
        "approved": sum(1 for d in first if d["status"] == "approved"),
        "sent": len(sent_first),
        "replied": sum(1 for p in people if replied(p)),
        "meetings": sum(1 for p in people if p["status"] == "meeting"),
        "opted_out": sum(1 for p in people if p["status"] == "unsubscribed"),
        "bounced": sum(1 for p in people if p["status"] == "bounced"),
        "by_angle": [{"angle": k, **v} for k, v in sorted(by_angle.items(), key=lambda kv: -kv[1]["sent"])],
    }


def listing() -> list[dict[str, Any]]:
    with db.connect() as conn:
        rows = db.rows(conn.execute("SELECT id FROM campaigns ORDER BY id DESC"))
    out = []
    for r in rows:
        c = get(r["id"])
        if c:
            c["stats"] = stats(c["id"])
            c["ready"] = not problems(c["name"], c["config"])
            out.append(c)
    return out
