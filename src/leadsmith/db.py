"""The pipeline store: one SQLite file shared by every agent.

Signals are stored as observations (one row per fact, with source and URL)
rather than columns, so a new kind of signal never needs a migration and
every claim in an email can be traced back to where it came from.
"""

from __future__ import annotations

import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Iterator

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
    domain        TEXT PRIMARY KEY,
    name          TEXT,
    industry      TEXT,
    employees     INTEGER,
    location      TEXT,
    linkedin_url  TEXT,
    summary       TEXT,
    fit_score     INTEGER,
    intent_score  INTEGER,
    why_now       TEXT,
    angle         TEXT,
    research      TEXT,
    status        TEXT NOT NULL DEFAULT 'new',
    source        TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS signals (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    domain       TEXT NOT NULL,
    type         TEXT NOT NULL,
    title        TEXT NOT NULL,
    detail       TEXT,
    url          TEXT,
    source       TEXT,
    observed_at  TEXT,
    created_at   TEXT NOT NULL,
    UNIQUE (domain, type, title)
);

CREATE TABLE IF NOT EXISTS contacts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    domain        TEXT NOT NULL,
    first_name    TEXT,
    last_name     TEXT,
    title         TEXT,
    email         TEXT,
    email_status  TEXT,
    linkedin_url  TEXT,
    persona       TEXT,
    notes         TEXT,
    source        TEXT,
    status        TEXT NOT NULL DEFAULT 'new',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_email ON contacts(lower(email)) WHERE email IS NOT NULL AND email != '';

CREATE TABLE IF NOT EXISTS drafts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id       INTEGER NOT NULL REFERENCES contacts(id),
    step             INTEGER NOT NULL DEFAULT 1,
    channel          TEXT NOT NULL DEFAULT 'email',
    subject          TEXT,
    body             TEXT NOT NULL,
    send_after_days  INTEGER NOT NULL DEFAULT 0,
    attach_deck      INTEGER NOT NULL DEFAULT 0,
    status           TEXT NOT NULL DEFAULT 'draft',
    lint             TEXT,
    message_id       TEXT,
    sent_at          TEXT,
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    UNIQUE (contact_id, step, channel)
);

CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id  INTEGER,
    domain      TEXT,
    type        TEXT NOT NULL,
    detail      TEXT,
    at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppression (
    value       TEXT PRIMARY KEY,
    reason      TEXT,
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decks (
    domain      TEXT PRIMARY KEY,
    title       TEXT,
    slides      TEXT NOT NULL,
    pdf_path    TEXT,
    error       TEXT,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    kind         TEXT NOT NULL,
    title        TEXT NOT NULL,
    prompt       TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'queued',
    log          TEXT NOT NULL DEFAULT '',
    result       TEXT,
    cost_usd     REAL,
    started_at   TEXT,
    finished_at  TEXT,
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ideas (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL,
    letter      TEXT NOT NULL,
    title       TEXT NOT NULL,
    pitch       TEXT,
    why         TEXT,
    format      TEXT,
    status      TEXT NOT NULL DEFAULT 'offered',
    picked_by   INTEGER,
    picked_at   TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS step_templates (
    step        INTEGER PRIMARY KEY,
    mode        TEXT NOT NULL DEFAULT 'ai',
    subject     TEXT,
    body        TEXT,
    instruction TEXT,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cache (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rejected (
    domain      TEXT PRIMARY KEY,
    name        TEXT,
    reason      TEXT NOT NULL,
    created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'draft',
    config      TEXT NOT NULL DEFAULT '{}',
    proposal    TEXT,
    launched_at TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
"""

ACCOUNT_STATUSES = ("new", "researched", "ready", "contacted", "replied", "meeting", "won", "lost", "disqualified")
CONTACT_STATUSES = ("new", "drafted", "contacted", "replied", "meeting", "bounced", "unsubscribed", "disqualified")
DRAFT_STATUSES = ("draft", "approved", "sent", "rejected", "cancelled")


def now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def normalize_domain(value: str) -> str:
    value = (value or "").strip().lower()
    value = re.sub(r"^[a-z]+://", "", value)
    value = value.split("/")[0].split("?")[0].split("#")[0].split(":")[0]
    if value.startswith("www."):
        value = value[4:]
    return value


_ready: set[str] = set()

# column -> DDL, for databases created by an older version
MIGRATIONS = {
    ("drafts", "attach_deck"): "ALTER TABLE drafts ADD COLUMN attach_deck INTEGER NOT NULL DEFAULT 0",
    ("contacts", "last_reply"): "ALTER TABLE contacts ADD COLUMN last_reply TEXT",
    ("accounts", "timezone"): "ALTER TABLE accounts ADD COLUMN timezone TEXT",
    ("accounts", "feedback"): "ALTER TABLE accounts ADD COLUMN feedback TEXT",
    ("accounts", "feedback_reason"): "ALTER TABLE accounts ADD COLUMN feedback_reason TEXT",
    ("accounts", "feedback_at"): "ALTER TABLE accounts ADD COLUMN feedback_at TEXT",
    ("contacts", "reply_pick"): "ALTER TABLE contacts ADD COLUMN reply_pick TEXT",
    ("contacts", "reply_kind"): "ALTER TABLE contacts ADD COLUMN reply_kind TEXT",
    ("contacts", "last_reply_id"): "ALTER TABLE contacts ADD COLUMN last_reply_id TEXT",
    ("drafts", "kind"): "ALTER TABLE drafts ADD COLUMN kind TEXT NOT NULL DEFAULT 'sequence'",
    ("jobs", "engine"): "ALTER TABLE jobs ADD COLUMN engine TEXT",
    ("jobs", "session_id"): "ALTER TABLE jobs ADD COLUMN session_id TEXT",
    ("accounts", "fit_reason"): "ALTER TABLE accounts ADD COLUMN fit_reason TEXT",
    ("accounts", "brief"): "ALTER TABLE accounts ADD COLUMN brief TEXT",
    ("contacts", "extra_emails"): "ALTER TABLE contacts ADD COLUMN extra_emails TEXT",
    ("contacts", "resume_after"): "ALTER TABLE contacts ADD COLUMN resume_after TEXT",
    ("drafts", "tags"): "ALTER TABLE drafts ADD COLUMN tags TEXT",
    ("accounts", "campaign_id"): "ALTER TABLE accounts ADD COLUMN campaign_id INTEGER",
    ("jobs", "campaign_id"): "ALTER TABLE jobs ADD COLUMN campaign_id INTEGER",
}


MAX_EXTRA_EMAILS = 5


def extra_emails(contact: dict[str, Any] | None) -> list[str]:
    """The other addresses a person's emails also go to (e.g. the company inbox next to the founder)."""
    raw = (contact or {}).get("extra_emails") or ""
    return [e for e in (x.strip().lower() for x in raw.split(",")) if e]


def set_extra_emails(contact_id: int, emails: list[str]) -> list[str]:
    """Replace the extra recipients of a person's emails. Duplicates, the main address and blanks are dropped."""
    contact = get_contact(contact_id)
    if not contact:
        raise ValueError("Unknown person")
    main = (contact.get("email") or "").lower()
    clean: list[str] = []
    for email in (e.strip().lower() for e in emails):
        if email and email != main and email not in clean:
            clean.append(email)
    if len(clean) > MAX_EXTRA_EMAILS:
        raise ValueError(f"Up to {MAX_EXTRA_EMAILS} extra addresses per person.")
    with connect() as conn:
        conn.execute("UPDATE contacts SET extra_emails = ?, updated_at = ? WHERE id = ?",
                     (",".join(clean) or None, now(), contact_id))
    return clean


def set_brief(domains: list[str], brief: str) -> None:
    """Remember the user's search brief (what to offer, to whom) on the accounts it found, so every later deck,
    email and rewrite pitches that offer. An account keeps the brief it was first found for."""
    brief = (brief or "").strip()
    if not brief or not domains:
        return
    with connect() as conn:
        conn.executemany("UPDATE accounts SET brief = ? WHERE domain = ? AND (brief IS NULL OR brief = '')",
                         [(brief[:4000], normalize_domain(d)) for d in domains])


def _migrate(conn: sqlite3.Connection) -> None:
    path = str(config.DB_PATH)
    if path in _ready:
        return
    conn.execute("PRAGMA journal_mode = WAL")
    conn.executescript(SCHEMA)
    for (table, column), ddl in MIGRATIONS.items():
        cols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        if column not in cols:
            conn.execute(ddl)
    conn.commit()
    _ready.add(path)


NO_WEBSITE = ".no-website"
FREE_MAIL = {"gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "live.com",
             "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "yandex.com", "zoho.com",
             "zohomail.in", "mail.com", "rediffmail.com"}


def no_website_key(name: str) -> str:
    """A stable key for a business that has no website (e.g. a shop that only uses Gmail)."""
    slug = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:60]
    return f"{slug or 'unnamed'}{NO_WEBSITE}"


def has_website(domain: str) -> bool:
    return bool(domain) and not domain.endswith(NO_WEBSITE)


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    config.HOME.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    _migrate(conn)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def rows(cursor: sqlite3.Cursor) -> list[dict[str, Any]]:
    return [dict(r) for r in cursor.fetchall()]


def one(cursor: sqlite3.Cursor) -> dict[str, Any] | None:
    row = cursor.fetchone()
    return dict(row) if row else None


# ── cache ────────────────────────────────────────────────────────────────

def cache_get(key: str) -> Any | None:
    with connect() as conn:
        row = one(conn.execute("SELECT value, expires_at FROM cache WHERE key = ?", (key,)))
    if not row or row["expires_at"] < now():
        return None
    return json.loads(row["value"])


def cache_set(key: str, value: Any, ttl_hours: float) -> None:
    expires = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).replace(microsecond=0).isoformat()
    with connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)",
            (key, json.dumps(value), expires),
        )


# ── accounts and signals ─────────────────────────────────────────────────

ACCOUNT_FIELDS = (
    "name", "industry", "employees", "location", "timezone", "linkedin_url", "summary", "fit_score", "fit_reason",
    "intent_score", "why_now", "angle", "research", "status", "source",
)

# One fixed set of discovery-source labels for every workspace, so "which sources get replies" means something.
SOURCE_LABELS = ("yc", "hn-hiring", "wellfound", "betalist", "product-hunt", "f6s", "launch-directories",
                 "funding-news", "leadership-news", "launch-news", "job-boards", "youtube",
                 "instagram-search", "x-search", "linkedin-search", "reddit-search", "local-listings",
                 "company-registers", "directories", "lookalike", "web-search", "import", "manual")


def normalize_source(raw: str | None) -> str | None:
    """The fixed label for a source an agent or an older version wrote ("websearch", "LinkedIn: founders Berlin").
    None when it can't be matched to a label."""
    if not raw or not raw.strip():
        return None
    key = re.split(r"[\s:(+,]", raw.strip().lower())[0].strip() or ""
    key = SOURCE_ALIASES.get(key, key)
    return key if key in SOURCE_LABELS else None


def upsert_account(domain: str, **fields: Any) -> tuple[dict[str, Any], bool]:
    domain = normalize_domain(domain)
    if not domain:
        raise ValueError("domain is required")
    values = {k: v for k, v in fields.items() if k in ACCOUNT_FIELDS and v not in (None, "")}
    if "status" in values and values["status"] not in ACCOUNT_STATUSES:
        raise ValueError(f"status must be one of {ACCOUNT_STATUSES}")
    stamp = now()
    with connect() as conn:
        existing = one(conn.execute("SELECT domain FROM accounts WHERE domain = ?", (domain,)))
        if existing:
            if values:
                sets = ", ".join(f"{k} = ?" for k in values)
                conn.execute(
                    f"UPDATE accounts SET {sets}, updated_at = ? WHERE domain = ?",
                    (*values.values(), stamp, domain),
                )
        else:
            cols = ["domain", *values.keys(), "created_at", "updated_at"]
            conn.execute(
                f"INSERT INTO accounts ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                (domain, *values.values(), stamp, stamp),
            )
        account = one(conn.execute("SELECT * FROM accounts WHERE domain = ?", (domain,)))
    return account or {}, not existing


def add_signal(domain: str, type: str, title: str, detail: str | None = None, url: str | None = None,
               source: str | None = None, observed_at: str | None = None) -> bool:
    domain = normalize_domain(domain)
    with connect() as conn:
        if not one(conn.execute("SELECT domain FROM accounts WHERE domain = ?", (domain,))):
            stamp = now()
            conn.execute(
                "INSERT INTO accounts (domain, source, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (domain, source, stamp, stamp),
            )
        cur = conn.execute(
            "INSERT OR IGNORE INTO signals (domain, type, title, detail, url, source, observed_at, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (domain, type.strip().lower(), title.strip(), detail, url, source, observed_at, now()),
        )
        return cur.rowcount > 0


_SECOND_LEVEL = {"co", "com", "org", "net", "gov", "ac", "edu"}
_NAME_NOISE = re.compile(r"\(.*?\)|\b(inc|ltd|llc|gmbh|pvt|hq|labs|co|corp|limited|the|official|academy|app)\b")


def registrable(domain: str) -> str:
    """acme.co.uk -> acme.co.uk, quest.finology.in -> finology.in"""
    parts = normalize_domain(domain).split(".")
    if len(parts) > 2 and parts[-2] in _SECOND_LEVEL and len(parts[-1]) == 2:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:]) if len(parts) >= 2 else ".".join(parts)


def _brand(domain: str) -> str:
    return registrable(domain).split(".")[0]


def _name_key(name: str | None) -> str:
    return re.sub(r"[^a-z0-9]", "", _NAME_NOISE.sub("", (name or "").lower()))


def linkedin_key(url: str | None) -> str:
    """One form for every way a LinkedIn profile or page link is written: "in/priya-sharma" or "company/acme".
    Search results mix www., country subdomains (in., uk.), http/https, trailing slashes and tracking parameters."""
    from urllib.parse import unquote

    match = re.search(r"linkedin\.com/(in|company|school|showcase)/([^/?#\s]+)", unquote(url or ""), re.I)
    if match:
        return f"{match.group(1).lower()}/{match.group(2).lower()}"
    return (url or "").strip().rstrip("/").lower()


def find_duplicate(domain: str, name: str | None = None, linkedin_url: str | None = None) -> dict[str, Any] | None:
    """The company in the pipeline that this is probably the same as, with the reason, or None.
    Catches the same domain, a subdomain of it, the same LinkedIn page, the same company name, and the same
    brand on a different domain ending (acme.com / acme.in)."""
    domain = normalize_domain(domain)
    no_site = domain.endswith(NO_WEBSITE)
    key, brand, reg = _name_key(name), _brand(domain), registrable(domain)
    linkedin = linkedin_key(linkedin_url)
    with connect() as conn:
        accounts = rows(conn.execute("SELECT domain, name, linkedin_url, status FROM accounts"))
    near: dict[str, Any] | None = None
    for a in accounts:
        other = a["domain"]
        if other == domain:
            return {**a, "why": "the same domain"}
        if near:
            continue
        reason = None
        if linkedin and linkedin_key(a.get("linkedin_url")) == linkedin:
            reason = "the same LinkedIn page"
        elif not no_site and not other.endswith(NO_WEBSITE) and registrable(other) == reg:
            reason = f"the same website ({other} and {domain})"
        else:
            other_key = _name_key(a.get("name"))
            if key and len(key) >= 4 and key == other_key:
                reason = "the same company name"
            elif (not no_site and not other.endswith(NO_WEBSITE) and len(brand) >= 5 and _brand(other) == brand
                  and (not key or not other_key or key in other_key or other_key in key)):
                reason = f"the same brand on another domain ({other} and {domain})"
        if reason:
            near = {**a, "why": reason}
    return near


def known_domains(limit: int = 250) -> list[str]:
    """Every company already in the pipeline, most recent first, so agents can avoid finding them again."""
    with connect() as conn:
        return [r["domain"] for r in rows(conn.execute("SELECT domain FROM accounts ORDER BY updated_at DESC LIMIT ?", (limit,)))
                if not r["domain"].endswith(NO_WEBSITE)]


def known(domains: list[str], names: list[str | None] | None = None) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    names = names or []
    with connect() as conn:
        for index, raw in enumerate(domains):
            domain = normalize_domain(raw)
            account = one(conn.execute(
                "SELECT status, fit_score, intent_score, updated_at FROM accounts WHERE domain = ?", (domain,)
            ))
            suppressed = one(conn.execute("SELECT reason FROM suppression WHERE value = ?", (domain,)))
            duplicate = find_duplicate(domain, names[index] if index < len(names) else None)
            rejected = one(conn.execute("SELECT reason, created_at FROM rejected WHERE domain = ? AND created_at >= ?",
                                        (domain, _days_ago(REJECTED_DAYS))))
            result[domain] = {
                "in_pipeline": bool(account) or bool(duplicate),
                "duplicate_of": {"domain": duplicate["domain"], "name": duplicate["name"], "why": duplicate["why"]} if duplicate else None,
                "status": account["status"] if account else None,
                "suppressed": bool(suppressed),
                "suppressed_reason": suppressed["reason"] if suppressed else None,
                "rejected": bool(rejected),
                "rejected_reason": f"{rejected['reason']} (checked {rejected['created_at'][:10]})" if rejected else None,
            }
    return result


REJECTED_DAYS = 120  # a screened-out candidate is skipped this long; businesses change, so it's checked again after


def _days_ago(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).replace(microsecond=0).isoformat()


def save_rejected(domain: str, name: str | None, reason: str) -> dict[str, Any]:
    """Remember a candidate that was screened and isn't a fit, so later runs don't spend time on it again."""
    domain = normalize_domain(domain)
    if not domain or not (reason or "").strip():
        raise ValueError("domain and reason are required")
    with connect() as conn:
        if one(conn.execute("SELECT 1 FROM accounts WHERE domain = ?", (domain,))):
            return {"saved": False, "note": f"{domain} is in the pipeline: disqualify it there instead."}
        conn.execute("INSERT OR REPLACE INTO rejected (domain, name, reason, created_at) VALUES (?, ?, ?, ?)",
                     (domain, name, reason.strip()[:300], now()))
    return {"saved": True}


def pipeline(status: str | None = None, min_score: int | None = None, limit: int = 50) -> list[dict[str, Any]]:
    sql = """
        SELECT a.domain, a.name, a.status, a.fit_score, a.intent_score, a.why_now, a.updated_at, a.feedback, a.source,
               a.location, a.timezone,
               (SELECT COUNT(*) FROM signals s WHERE s.domain = a.domain) AS signals,
               (SELECT COUNT(*) FROM contacts c WHERE c.domain = a.domain) AS contacts,
               (SELECT COUNT(*) FROM drafts d JOIN contacts c ON c.id = d.contact_id
                 WHERE c.domain = a.domain AND d.status = 'draft') AS drafts_to_review
        FROM accounts a WHERE 1 = 1
    """
    params: list[Any] = []
    if status:
        sql += " AND a.status = ?"
        params.append(status)
    if min_score is not None:
        sql += " AND COALESCE(a.fit_score, 0) + COALESCE(a.intent_score, 0) >= ?"
        params.append(min_score)
    sql += " ORDER BY COALESCE(a.fit_score, 0) + COALESCE(a.intent_score, 0) DESC, a.updated_at DESC LIMIT ?"
    params.append(limit)
    with connect() as conn:
        return rows(conn.execute(sql, params))


def dossier(domain: str) -> dict[str, Any] | None:
    domain = normalize_domain(domain)
    with connect() as conn:
        account = one(conn.execute("SELECT * FROM accounts WHERE domain = ?", (domain,)))
        if not account:
            return None
        account["signals"] = rows(conn.execute(
            "SELECT type, title, detail, url, source, observed_at FROM signals WHERE domain = ? ORDER BY observed_at DESC",
            (domain,),
        ))
        contacts = rows(conn.execute("SELECT * FROM contacts WHERE domain = ? ORDER BY id", (domain,)))
        for contact in contacts:
            contact["drafts"] = rows(conn.execute(
                "SELECT id, step, channel, subject, body, status, send_after_days, attach_deck, sent_at, lint FROM drafts"
                " WHERE contact_id = ? ORDER BY step", (contact["id"],),
            ))
        account["contacts"] = contacts
        account["deck"] = one(conn.execute("SELECT title, slides, pdf_path, error, updated_at FROM decks WHERE domain = ?", (domain,)))
        if account["deck"]:
            # What the writer may say about it: how many pages, and what the sample slide shows.
            try:
                slides = json.loads(account["deck"].pop("slides") or "[]")
            except ValueError:
                slides = []
            sample = next((s for s in slides if s.get("layout") == "sample" or s.get("frames")), None)
            account["deck"]["pages"] = len(slides)
            account["deck"]["sample"] = (f"{sample['heading']}: " + "; ".join(sample.get("frames", [])[:3])) if sample else None
        account["ideas"] = rows(conn.execute(
            "SELECT id, letter, title, pitch, why, format, status, picked_by, picked_at FROM ideas WHERE domain = ? ORDER BY letter",
            (domain,),
        ))
        account["events"] = rows(conn.execute(
            "SELECT type, detail, at FROM events WHERE domain = ? ORDER BY at DESC LIMIT 20", (domain,)
        ))
    return account


# ── contacts and drafts ──────────────────────────────────────────────────

CONTACT_FIELDS = ("first_name", "last_name", "title", "email", "email_status", "linkedin_url",
                  "persona", "notes", "source", "status")


def upsert_contact(domain: str, **fields: Any) -> tuple[dict[str, Any], bool]:
    domain = normalize_domain(domain)
    values = {k: v for k, v in fields.items() if k in CONTACT_FIELDS and v not in (None, "")}
    if "email" in values:
        values["email"] = values["email"].strip().lower()
    stamp = now()
    with connect() as conn:
        if not one(conn.execute("SELECT domain FROM accounts WHERE domain = ?", (domain,))):
            conn.execute(
                "INSERT INTO accounts (domain, created_at, updated_at) VALUES (?, ?, ?)", (domain, stamp, stamp)
            )
        existing = None
        if values.get("email"):
            existing = one(conn.execute("SELECT id FROM contacts WHERE lower(email) = ?", (values["email"],)))
        if not existing and values.get("first_name"):
            existing = one(conn.execute(
                "SELECT id FROM contacts WHERE domain = ? AND lower(first_name) = lower(?)"
                " AND lower(COALESCE(last_name, '')) = lower(?)",
                (domain, values["first_name"], values.get("last_name", "")),
            ))
        if existing:
            if values:
                sets = ", ".join(f"{k} = ?" for k in values)
                conn.execute(f"UPDATE contacts SET {sets}, updated_at = ? WHERE id = ?",
                             (*values.values(), stamp, existing["id"]))
            contact_id = existing["id"]
        else:
            cols = ["domain", *values.keys(), "created_at", "updated_at"]
            cur = conn.execute(
                f"INSERT INTO contacts ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                (domain, *values.values(), stamp, stamp),
            )
            contact_id = cur.lastrowid
        contact = one(conn.execute("SELECT * FROM contacts WHERE id = ?", (contact_id,)))
    return contact or {}, not existing


def set_contact_email(contact_id: int, email: str | None, status: str, note: str | None = None) -> dict[str, Any]:
    """Replace one person's email (e.g. after verification). Refuses an address another contact already has."""
    contact = get_contact(contact_id)
    if not contact:
        raise ValueError(f"No contact {contact_id}")
    email = (email or "").strip().lower() or contact.get("email")
    with connect() as conn:
        other = one(conn.execute("SELECT id FROM contacts WHERE lower(email) = ? AND id != ?", (email or "", contact_id)))
        if other:
            raise ValueError(f"{email} already belongs to another person in your leads.")
        notes = contact.get("notes") or ""
        if note:
            notes = f"{notes}\n{note}".strip()
        conn.execute("UPDATE contacts SET email = ?, email_status = ?, notes = ?, updated_at = ? WHERE id = ?",
                     (email, status, notes or None, now(), contact_id))
    log_event("email:" + status, note, contact_id, contact["domain"])
    return get_contact(contact_id) or {}


# Leads found before proof of need existed aren't failed for lacking it (compared with UTC created_at stamps).
NEED_REQUIRED_SINCE = "2026-11-06T19:30:00+00:00"


_UNPROVEN = re.compile(r"guess|unconfirmed|unverified|pattern|inferred|likely", re.I)


def is_guessed(email_status: str | None) -> bool:
    """An address nobody saw published: guessed from a pattern, or found but not confirmed. These aren't written to
    or sent unless the user allows guessed addresses (every reply so far came from a published address)."""
    return bool(_UNPROVEN.search(email_status or ""))


ROLE_LOCALS = {
    "info", "hello", "hi", "hey", "contact", "contacts", "team", "support", "help", "admin", "office", "sales", "mail",
    "email", "enquiries", "enquiry", "inquiries", "inquiry", "general", "marketing", "press", "media", "pr", "partners",
    "partnerships", "business", "biz", "careers", "jobs", "hr", "billing", "accounts", "finance", "orders", "shop",
    "store", "service", "customerservice", "care", "feedback", "community", "studio", "crew", "founders", "people",
    "collab", "collabs", "bookings", "booking", "reception", "noreply", "no-reply", "donotreply", "newsletter",
}


RECRUITING_LOCALS = {"hiring", "jobs", "job", "careers", "career", "recruiting", "recruitment", "recruit", "talent",
                     "hr", "people-ops", "peopleops", "join", "joinus", "join-us", "apply", "applications", "cv",
                     "resume", "resumes", "internships", "intern"}


def is_recruiting_address(email: str | None) -> bool:
    """The inbox for job applicants (hiring@, careers@, jobs@...). Never a place for a sales email."""
    local = (email or "").split("@")[0].strip().lower()
    return bool(local) and (local in RECRUITING_LOCALS or local.replace(".", "").replace("_", "") in RECRUITING_LOCALS)


def is_role_address(email: str | None) -> bool:
    """A shared inbox (team@, info@, hello@...) rather than a person's own address. A first email to one reads as
    bulk mail, so the person's own address is always worth finding."""
    local = (email or "").split("@")[0].strip().lower()
    return bool(local) and (local in ROLE_LOCALS or local.replace(".", "").replace("_", "") in ROLE_LOCALS
                            or is_recruiting_address(email))


def quality_report(domains: list[str]) -> dict[str, Any]:
    """What isn't genuine or specific enough yet, per account: unsourced signals, no reason to buy now, missing or
    guessed emails, drafts that fail lint or don't mention the company. Used by agents before they finish."""
    from . import lint  # local import: lint has no db dependency, and db must stay importable on its own

    issues: list[dict[str, str]] = []
    pitch = (config.get("EMAIL_STYLE") or "").strip() == "personal_pitch"
    with connect() as conn:
        for domain in [normalize_domain(d) for d in domains if d]:
            account = one(conn.execute("SELECT * FROM accounts WHERE domain = ?", (domain,)))
            if not account:
                issues.append({"domain": domain, "level": "FAIL", "issue": "Not saved. Call save_account first."})
                continue
            signals = rows(conn.execute("SELECT title, url, observed_at FROM signals WHERE domain = ?", (domain,)))
            sourced = [s for s in signals if s["url"]]
            if not sourced:
                issues.append({"domain": domain, "level": "FAIL", "issue": "No signal with a source URL. Find one, or drop this company."})
            undated = [s["title"] for s in sourced if not s["observed_at"]]
            if undated:
                issues.append({"domain": domain, "level": "WARN", "issue": f"{len(undated)} signal(s) have no date: {undated[0][:60]}"})
            if not (account.get("why_now") or "").strip():
                issues.append({"domain": domain, "level": "FAIL", "issue": "No why_now: say the specific reason to reach out now."})
            discovered = normalize_source(account.get("source")) not in ("import", "manual")
            if discovered and (account.get("created_at") or "") >= NEED_REQUIRED_SINCE:
                need = one(conn.execute("SELECT 1 FROM signals WHERE domain = ? AND type = 'need' AND url IS NOT NULL"
                                        " AND url != ''", (domain,)))
                if not need:
                    issues.append({"domain": domain, "level": "FAIL", "issue": "No proof of need: save a 'need' signal with "
                                   "the page showing one of the profile's buying signals, or drop this company."})
                if (account.get("fit_score") or 0) >= 8 and not (account.get("fit_reason") or "").strip():
                    issues.append({"domain": domain, "level": "WARN", "issue": "Fit 8+ with no fit_reason: list the ICP "
                                   "criteria met, missed and unknown, and re-score."})
            contacts = rows(conn.execute("SELECT id, first_name, email, email_status FROM contacts WHERE domain = ?", (domain,)))
            if not contacts:
                issues.append({"domain": domain, "level": "WARN", "issue": "No contact saved."})
            guessed_ok = config.get_bool("ALLOW_GUESSED_EMAILS", False)
            for c in contacts:
                who = c["first_name"] or c["email"] or f"contact {c['id']}"
                if not c["email"]:
                    issues.append({"domain": domain, "level": "WARN", "issue": f"{who} has no email."})
                elif is_recruiting_address(c["email"]):
                    issues.append({"domain": domain, "level": "FAIL", "issue": f"{c['email']} is the recruiting inbox: "
                                   "no sales email goes there. Find the founder or the person who owns this area."})
                elif is_role_address(c["email"]) and len(contacts) == 1:
                    issues.append({"domain": domain, "level": "WARN", "issue": f"{c['email']} is a shared inbox, so an email "
                                   "to it reads as bulk. Find a person there and their own address; keep the shared "
                                   "inbox only if nobody can be found."})
                elif is_guessed(c["email_status"]):
                    issues.append({"domain": domain, "level": "INFO" if guessed_ok else "WARN",
                                   "issue": f"{who}'s email is guessed; look for a published one." + (
                                       "" if guessed_ok else " Guessed addresses aren't written to or sent.")})
                for d in rows(conn.execute("SELECT step, subject, body, lint FROM drafts WHERE contact_id = ? AND status IN"
                                           " ('draft', 'approved') AND channel = 'email'", (c["id"],))):
                    result = json.loads(d["lint"]) if d["lint"] else {}
                    if result and not result.get("ok", True):
                        issues.append({"domain": domain, "level": "FAIL", "issue": f"{who} email {d['step']} fails lint: "
                                       + "; ".join(i["message"] for i in result.get("issues", []) if i["level"] == "FAIL")[:200]})
                    if d["step"] == 1 and pitch and lint.has_idea_menu(d["body"] or ""):
                        issues.append({"domain": domain, "level": "FAIL", "issue": f"{who} email 1 offers A/B/C options, but your "
                                       "email style is Personal pitch. Rewrite it as one specific pitch."})
                    if d["step"] == 1 and not lint.mentions_company((d["body"] or "") + " " + (d["subject"] or ""),
                                                                   account.get("name") or domain):
                        issues.append({"domain": domain, "level": "WARN", "issue": f"{who} email 1 never names the company: too generic."})
    fails = sum(1 for i in issues if i["level"] == "FAIL")
    return {"ok": fails == 0, "fails": fails, "issues": issues,
            "how_to_use": "Fix every FAIL (find a real source, write a specific why_now, rewrite the email) or drop that "
                          "company. Fix WARNs where you can. List anything you couldn't fix in your final summary."}


def get_contact(contact_id: int) -> dict[str, Any] | None:
    with connect() as conn:
        return one(conn.execute("SELECT * FROM contacts WHERE id = ?", (contact_id,)))


def upsert_draft(contact_id: int, step: int, subject: str | None, body: str, channel: str,
                 send_after_days: int, lint: dict[str, Any]) -> dict[str, Any]:
    stamp = now()
    with connect() as conn:
        existing = one(conn.execute(
            "SELECT id, status FROM drafts WHERE contact_id = ? AND step = ? AND channel = ?",
            (contact_id, step, channel),
        ))
        if existing and existing["status"] == "sent":
            raise ValueError(f"step {step} for this contact was already sent; it can't be rewritten")
        if existing:
            conn.execute(
                "UPDATE drafts SET subject = ?, body = ?, send_after_days = ?, lint = ?, status = 'draft',"
                " updated_at = ? WHERE id = ?",
                (subject, body, send_after_days, json.dumps(lint), stamp, existing["id"]),
            )
            draft_id = existing["id"]
        else:
            cur = conn.execute(
                "INSERT INTO drafts (contact_id, step, channel, subject, body, send_after_days, lint,"
                " created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (contact_id, step, channel, subject, body, send_after_days, json.dumps(lint), stamp, stamp),
            )
            draft_id = cur.lastrowid
        conn.execute(
            "UPDATE contacts SET status = 'drafted', updated_at = ? WHERE id = ? AND status = 'new'",
            (stamp, contact_id),
        )
        return one(conn.execute("SELECT * FROM drafts WHERE id = ?", (draft_id,))) or {}


def other_bodies(contact_id: int, step: int, channel: str = "email", limit: int = 150) -> list[str]:
    """The same step's most recent emails to other people, to catch one email copied across many."""
    with connect() as conn:
        return [r[0] for r in conn.execute(
            "SELECT body FROM drafts WHERE contact_id != ? AND step = ? AND channel = ? AND kind = 'sequence'"
            " AND status != 'rejected' ORDER BY updated_at DESC LIMIT ?", (contact_id, step, channel, limit))]


REPLY_STEP_BASE = 10  # replies are steps 10, 11, ... so they never collide with the sequence's 1-3


def save_reply_draft(contact_id: int, body: str, lint: dict[str, Any]) -> dict[str, Any]:
    """Draft your answer to someone who replied. Reuses an unsent reply draft; otherwise the next reply step."""
    stamp = now()
    with connect() as conn:
        open_draft = one(conn.execute(
            "SELECT id FROM drafts WHERE contact_id = ? AND kind = 'reply' AND status IN ('draft', 'approved', 'rejected', 'cancelled')"
            " ORDER BY step DESC LIMIT 1", (contact_id,)))
        first = one(conn.execute("SELECT subject FROM drafts WHERE contact_id = ? AND step = 1 AND channel = 'email'", (contact_id,)))
        subject = (first or {}).get("subject")
        if open_draft:
            conn.execute("UPDATE drafts SET body = ?, subject = ?, lint = ?, status = 'draft', updated_at = ? WHERE id = ?",
                         (body, subject, json.dumps(lint), stamp, open_draft["id"]))
            draft_id = open_draft["id"]
        else:
            top = conn.execute("SELECT MAX(step) FROM drafts WHERE contact_id = ? AND kind = 'reply'", (contact_id,)).fetchone()[0]
            step = (top or REPLY_STEP_BASE - 1) + 1
            cur = conn.execute(
                "INSERT INTO drafts (contact_id, step, channel, kind, subject, body, send_after_days, lint, created_at, updated_at)"
                " VALUES (?, ?, 'email', 'reply', ?, ?, 0, ?, ?, ?)",
                (contact_id, step, subject, body, json.dumps(lint), stamp, stamp))
            draft_id = cur.lastrowid
        return one(conn.execute("SELECT * FROM drafts WHERE id = ?", (draft_id,))) or {}


def drafts(status: str | None = None, limit: int = 100, domain: str | None = None) -> list[dict[str, Any]]:
    sql = """
        SELECT d.id, d.step, d.channel, d.subject, d.body, d.status, d.send_after_days, d.lint, d.sent_at, d.kind,
               d.attach_deck, d.updated_at,
               c.id AS contact_id, c.first_name, c.last_name, c.title, c.email, c.email_status, c.domain,
               c.notes AS contact_notes, c.linkedin_url, c.extra_emails,
               a.name AS company
        FROM drafts d JOIN contacts c ON c.id = d.contact_id LEFT JOIN accounts a ON a.domain = c.domain
        WHERE 1 = 1
    """
    params: list[Any] = []
    if status:
        sql += " AND d.status = ?"
        params.append(status)
    if domain:
        sql += " AND c.domain = ?"
        params.append(normalize_domain(domain))
    sql += " ORDER BY c.domain, c.id, d.step LIMIT ?"
    params.append(limit)
    with connect() as conn:
        result = rows(conn.execute(sql, params))
    for row in result:
        row["lint"] = json.loads(row["lint"]) if row.get("lint") else None
    return result


def set_status(kind: str, ident: str | int, status: str) -> int:
    table, key, allowed = {
        "account": ("accounts", "domain", ACCOUNT_STATUSES),
        "contact": ("contacts", "id", CONTACT_STATUSES),
        "draft": ("drafts", "id", DRAFT_STATUSES),
    }[kind]
    if status not in allowed:
        raise ValueError(f"{kind} status must be one of {allowed}")
    if kind == "account":
        ident = normalize_domain(str(ident))
    with connect() as conn:
        if kind == "draft" and status != "sent":
            current = one(conn.execute("SELECT status FROM drafts WHERE id = ?", (ident,)))
            if current and current["status"] == "sent":
                raise ValueError(f"draft {ident} was already sent")
        cur = conn.execute(f"UPDATE {table} SET status = ?, updated_at = ? WHERE {key} = ?", (status, now(), ident))
        return cur.rowcount


def log_event(type: str, detail: str | None = None, contact_id: int | None = None, domain: str | None = None) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO events (contact_id, domain, type, detail, at) VALUES (?, ?, ?, ?, ?)",
            (contact_id, normalize_domain(domain) if domain else None, type, detail, now()),
        )


def suppress(value: str, reason: str | None = None) -> str:
    value = value.strip().lower()
    if "@" not in value:
        value = normalize_domain(value)
    with connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO suppression (value, reason, created_at) VALUES (?, ?, ?)",
            (value, reason, now()),
        )
        if "@" in value:
            conn.execute("UPDATE contacts SET status = 'unsubscribed' WHERE lower(email) = ?", (value,))
            conn.execute(
                "UPDATE drafts SET status = 'cancelled' WHERE status IN ('draft', 'approved') AND contact_id IN"
                " (SELECT id FROM contacts WHERE lower(email) = ?)", (value,),
            )
        else:
            conn.execute("UPDATE accounts SET status = 'disqualified' WHERE domain = ?", (value,))
            conn.execute(
                "UPDATE drafts SET status = 'cancelled' WHERE status IN ('draft', 'approved') AND contact_id IN"
                " (SELECT id FROM contacts WHERE domain = ? OR lower(email) LIKE ?)", (value, f"%@{value}"),
            )
    return value


def is_suppressed(email: str) -> bool:
    email = email.strip().lower()
    domain = email.split("@")[-1]
    with connect() as conn:
        return bool(one(conn.execute("SELECT 1 FROM suppression WHERE value IN (?, ?)", (email, domain))))


# ── ideas: the menu a prospect picks from ───────────────────────────────

IDEA_LETTERS = "ABCDE"


def save_ideas(domain: str, ideas: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Replace the offered ideas for an account. An idea someone already picked is kept."""
    domain = normalize_domain(domain)
    stamp = now()
    with connect() as conn:
        if not one(conn.execute("SELECT domain FROM accounts WHERE domain = ?", (domain,))):
            conn.execute("INSERT INTO accounts (domain, created_at, updated_at) VALUES (?, ?, ?)", (domain, stamp, stamp))
        picked = rows(conn.execute("SELECT letter FROM ideas WHERE domain = ? AND status = 'picked'", (domain,)))
        conn.execute("DELETE FROM ideas WHERE domain = ? AND status != 'picked'", (domain,))
        free = [l for l in IDEA_LETTERS if l not in {p["letter"] for p in picked}]
        for idea, letter in zip(ideas[: len(free)], free):
            title = str(idea.get("title") or "").strip()
            if not title:
                continue
            conn.execute(
                "INSERT INTO ideas (domain, letter, title, pitch, why, format, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (domain, letter, title[:140], idea.get("pitch"), idea.get("why"), idea.get("format"), stamp, stamp),
            )
        return rows(conn.execute("SELECT id, letter, title, pitch, why, format, status FROM ideas WHERE domain = ? ORDER BY letter", (domain,)))


def other_ideas(domain: str, limit: int = 300) -> list[dict[str, Any]]:
    """Recent ideas offered to other companies, for the swap test."""
    with connect() as conn:
        return rows(conn.execute(
            "SELECT i.domain, i.title, i.pitch, a.name FROM ideas i LEFT JOIN accounts a ON a.domain = i.domain"
            " WHERE i.domain != ? ORDER BY i.id DESC LIMIT ?", (normalize_domain(domain), limit)))


def pick_idea(idea_id: int, contact_id: int | None = None) -> dict[str, Any] | None:
    stamp = now()
    with connect() as conn:
        idea = one(conn.execute("SELECT * FROM ideas WHERE id = ?", (idea_id,)))
        if not idea:
            return None
        conn.execute("UPDATE ideas SET status = 'offered', picked_by = NULL, picked_at = NULL WHERE domain = ? AND status = 'picked'",
                     (idea["domain"],))
        conn.execute("UPDATE ideas SET status = 'picked', picked_by = ?, picked_at = ?, updated_at = ? WHERE id = ?",
                     (contact_id, stamp, stamp, idea_id))
    log_event("idea_picked", f"{idea['letter']}) {idea['title']}", contact_id, idea["domain"])
    return {**idea, "status": "picked"}


def guess_pick(reply_text: str, ideas: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Which offered idea does a reply choose? Looks for a lone letter ("B", "option b", "b)") or the idea's title."""
    text = (reply_text or "").strip()
    if not text or not ideas:
        return None
    letters = {i["letter"].upper(): i for i in ideas}
    lowered = text.lower()
    for idea in ideas:
        if idea["title"] and idea["title"].lower() in lowered:
            return idea
    head = text[:300]
    hits: set[str] = set()
    # explicit: "option b", "idea C", "go with B", "let's do c"
    hits |= {h.upper() for h in re.findall(r"(?i)\b(?:option|idea|choice|go with|let'?s do|pick|choose)\s+([a-e])\b", head)}
    # marked letter: "B)", "(c)", "B." "B!" "B," or a capital letter alone on a line
    hits |= set(re.findall(r"(?:^|[\s(\[])([A-E])(?:\)|\]|[.!,:](?=\s|$)|\s*$)", head, re.M))
    hits |= {h.upper() for h in re.findall(r"(?i)[(\[]([a-e])[)\]]", head)}
    # a short reply that starts with the letter: "B please", "c sounds great" (but not "A quick question about...")
    first = re.match(r"\s*([A-Ea-e])\b(.*)", head)
    if first and len(head.split()) <= 4 and not re.match(r"\s+[a-z]+\s+[a-z]+\s+[a-z]+", first.group(2)):
        hits.add(first.group(1).upper())
    hits &= set(letters)
    return letters[hits.pop()] if len(hits) == 1 else None


def set_feedback(domain: str, verdict: str | None, reason: str | None = None) -> dict[str, Any]:
    """Your verdict on a lead: 'good', 'bad', or None to clear. 'bad' also takes it out of the active list."""
    domain = normalize_domain(domain)
    if verdict not in ("good", "bad", None):
        raise ValueError("verdict must be good, bad or empty")
    stamp = now()
    with connect() as conn:
        conn.execute("UPDATE accounts SET feedback = ?, feedback_reason = ?, feedback_at = ?, updated_at = ? WHERE domain = ?",
                     (verdict, (reason or "").strip() or None, stamp if verdict else None, stamp, domain))
        if verdict == "bad":
            conn.execute("UPDATE accounts SET status = 'disqualified' WHERE domain = ? AND status IN ('new', 'researched', 'ready')",
                         (domain,))
            conn.execute("UPDATE drafts SET status = 'cancelled' WHERE status IN ('draft', 'approved') AND contact_id IN"
                         " (SELECT id FROM contacts WHERE domain = ?)", (domain,))
    log_event(f"feedback:{verdict or 'cleared'}", reason, domain=domain)
    return {"domain": domain, "feedback": verdict, "reason": reason}


def results_so_far(limit: int = 25) -> dict[str, Any]:
    """What has worked in this workspace (and only this one): accounts whose people replied, said they're not
    interested, or booked a meeting, plus the source stats. Agents look for more like the winners."""
    cols = "a.domain, a.name, a.industry, a.employees, a.location, a.source, a.fit_score, a.why_now"
    with connect() as conn:
        replied = rows(conn.execute(
            f"SELECT DISTINCT {cols}, a.status FROM accounts a JOIN contacts c ON c.domain = a.domain"
            " WHERE c.reply_kind = 'reply' OR c.status IN ('replied', 'meeting') OR a.status IN ('meeting', 'won')"
            " ORDER BY a.updated_at DESC LIMIT ?", (limit,)))
        declined = rows(conn.execute(
            f"SELECT DISTINCT {cols} FROM accounts a JOIN contacts c ON c.domain = a.domain"
            " WHERE c.reply_kind = 'not_interested' ORDER BY a.updated_at DESC LIMIT ?", (limit,)))
        verdicts = conn.execute("SELECT COUNT(*) FROM accounts WHERE feedback IS NOT NULL").fetchone()[0]
    learning = len(replied) < 3 and verdicts < 5
    return {
        "learning": learning,
        "how_to_use": ("Little history yet: rely on the business profile, and keep the results below in mind." if learning
                       else "Find more like `replied` (same kind of business, size, place, source) and fewer like "
                            "`declined`. Favour sources with replies."),
        "replied": replied, "declined": declined,
        "sources": [s for s in source_stats() if s["contacted"] or s["good"] or s["bad"]],
        "emails": _email_lessons(),
        "verdicts_given": verdicts,
    }


def _email_lessons() -> dict[str, Any]:
    """For the writer: reply rates by opening and by ask, with how much to trust them."""
    stats = email_stats()
    keep = lambda cells: [{k: c[k] for k in ("value", "sent", "replied", "rate", "enough")} for c in cells]  # noqa: E731
    return {"how_to_use": f"First-email reply rates in this workspace. A version needs about {MIN_SAMPLE} sends before "
                          "its rate means much: where `enough` is false, treat it as a hint only.",
            "by_opener": keep(stats["dimensions"]["opener"]), "by_ask": keep(stats["dimensions"]["ask"])}


def lead_feedback(limit: int = 40) -> list[dict[str, Any]]:
    """Recent verdicts the agents learn from: which kinds of companies the user wants, and which they don't."""
    with connect() as conn:
        return rows(conn.execute(
            "SELECT domain, name, industry, employees, location, source, why_now, feedback AS verdict, feedback_reason AS reason"
            " FROM accounts WHERE feedback IS NOT NULL ORDER BY feedback_at DESC LIMIT ?", (limit,)))


SOURCE_ALIASES = {"web": "web-search", "websearch": "web-search", "google": "web-search", "hn": "hn-hiring",
                  "ycombinator": "yc", "funding": "funding-news",
                  "linkedin": "linkedin-search", "linkedin-via-search": "linkedin-search", "li": "linkedin-search",
                  "reddit": "reddit-search", "r": "reddit-search", "instagram": "instagram-search", "ig": "instagram-search",
                  "insta": "instagram-search", "x": "x-search", "twitter": "x-search", "tweet": "x-search",
                  "threadreader": "x-search", "twitter-search": "x-search",
                  # labels earlier versions and agents used, mapped onto the fixed set
                  "hiring-boards": "job-boards", "jobs": "job-boards", "youtube-discovery": "youtube", "yt": "youtube",
                  "directory": "directories", "csv": "import", "imported": "import", "user-target": "manual",
                  "user": "manual", "dashboard": "manual", "maps": "local-listings", "google-maps": "local-listings",
                  "registry": "company-registers", "producthunt": "product-hunt", "ph": "product-hunt",
                  "product": "product-hunt", "angellist": "wellfound", "althunt": "launch-directories",
                  "launch-directory": "launch-directories"}


def source_stats() -> list[dict[str, Any]]:
    """How each discovery source performs: leads found, your verdicts, emails sent, replies, meetings.
    Sources are grouped by their first word ("yc", "hn-hiring", "funding news: fintech" -> "funding news")."""
    with connect() as conn:
        accounts = rows(conn.execute("SELECT domain, source, feedback, status FROM accounts"))
        contacted = {r["domain"] for r in rows(conn.execute(
            "SELECT DISTINCT c.domain FROM drafts d JOIN contacts c ON c.id = d.contact_id WHERE d.status = 'sent'"))}
        replied = {r["domain"] for r in rows(conn.execute(
            "SELECT DISTINCT domain FROM contacts WHERE status IN ('replied', 'meeting') OR reply_kind = 'reply'"))}
    stats: dict[str, dict[str, Any]] = {}
    for a in accounts:
        raw = (a["source"] or "unknown").strip().lower()
        key = normalize_source(raw) or (re.split(r"[\s:(+]", raw)[0].strip() or "unknown")
        row = stats.setdefault(key, {"source": key, "leads": 0, "good": 0, "bad": 0, "contacted": 0, "replied": 0, "meetings": 0})
        row["leads"] += 1
        row["good"] += a["feedback"] == "good"
        row["bad"] += a["feedback"] == "bad"
        row["contacted"] += a["domain"] in contacted
        row["replied"] += a["domain"] in replied
        row["meetings"] += a["status"] in ("meeting", "won")
    for row in stats.values():
        row["reply_rate"] = round(row["replied"] / row["contacted"], 2) if row["contacted"] else None
        rated = row["good"] + row["bad"]
        row["good_rate"] = round(row["good"] / rated, 2) if rated else None
    return sorted(stats.values(), key=lambda r: (-(r["replied"]), -(r["good"]), -r["leads"]))


MIN_SAMPLE = 150  # first emails per version before a difference in reply rate means much (at ~3% replies)


def email_stats() -> dict[str, Any]:
    """Reply rates of first emails by how they open, how they end, whether a deck went with them, and by month.
    Only people count as replies: automatic answers (out of office, tickets) don't, even ones stored before they
    were recognised."""
    from . import lint
    from .mailer import classify_reply

    with connect() as conn:
        sent = rows(conn.execute(
            "SELECT d.body, d.attach_deck, d.tags, d.sent_at, c.status, c.reply_kind, c.last_reply FROM drafts d"
            " JOIN contacts c ON c.id = d.contact_id WHERE d.step = 1 AND d.channel = 'email' AND d.kind = 'sequence'"
            " AND d.status = 'sent'"))
    dims: dict[str, dict[str, dict[str, Any]]] = {"opener": {}, "ask": {}, "deck": {}, "month": {}}
    total = replied_total = 0
    for row in sent:
        try:
            tags = json.loads(row["tags"]) if row["tags"] else {}
        except ValueError:
            tags = {}
        auto = row["reply_kind"] == "auto" or (row["last_reply"] and classify_reply(row["last_reply"]) == "auto")
        replied = not auto and (row["status"] in ("replied", "meeting") or row["reply_kind"] in ("reply", "not_interested"))
        positive = replied and row["reply_kind"] != "not_interested" and row["status"] != "disqualified"
        values = {"opener": tags.get("opener") or "untagged", "ask": lint.ask_kind(row["body"]) or "none",
                  "deck": "with deck" if row["attach_deck"] else "no deck", "month": (row["sent_at"] or "")[:7] or "unknown"}
        total += 1
        replied_total += replied
        for dim, value in values.items():
            cell = dims[dim].setdefault(value, {"value": value, "sent": 0, "replied": 0, "positive": 0})
            cell["sent"] += 1
            cell["replied"] += replied
            cell["positive"] += positive
    out = {}
    for dim, cells in dims.items():
        listed = sorted(cells.values(), key=(lambda c: c["value"]) if dim == "month" else (lambda c: -c["sent"]))
        for c in listed:
            c["rate"] = round(c["replied"] / c["sent"], 4) if c["sent"] else None
            c["enough"] = c["sent"] >= MIN_SAMPLE
        out[dim] = listed
    return {"dimensions": out, "sent": total, "replied": replied_total,
            "rate": round(replied_total / total, 4) if total else None, "min_sample": MIN_SAMPLE}


def step_templates() -> list[dict[str, Any]]:
    with connect() as conn:
        return rows(conn.execute("SELECT * FROM step_templates ORDER BY step"))


def save_step_template(step: int, mode: str, subject: str | None = None, body: str | None = None,
                       instruction: str | None = None) -> dict[str, Any]:
    if mode not in ("ai", "fixed"):
        raise ValueError("mode must be ai or fixed")
    if mode == "fixed" and not (body or "").strip():
        raise ValueError("A fixed template needs a body.")
    if len(body or "") > 20_000 or len(subject or "") > 500:
        raise ValueError("That template is too long. A template is usually a few paragraphs.")
    clean = lambda v: (v or "").strip() or None  # noqa: E731
    with connect() as conn:
        conn.execute(
            "INSERT INTO step_templates (step, mode, subject, body, instruction, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
            " ON CONFLICT(step) DO UPDATE SET mode = excluded.mode, subject = excluded.subject, body = excluded.body,"
            " instruction = excluded.instruction, updated_at = excluded.updated_at",
            (step, mode, clean(subject), clean(body), clean(instruction), now()))
    log_event("template:saved", f"step {step}: {mode}")
    return {"step": step, "mode": mode}


def counts() -> dict[str, Any]:
    with connect() as conn:
        return {
            "accounts": conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0],
            "signals": conn.execute("SELECT COUNT(*) FROM signals").fetchone()[0],
            "contacts": conn.execute("SELECT COUNT(*) FROM contacts").fetchone()[0],
            "drafts_by_status": {
                r["status"]: r["n"] for r in rows(conn.execute("SELECT status, COUNT(*) AS n FROM drafts GROUP BY status"))
            },
            "accounts_by_status": {
                r["status"]: r["n"] for r in rows(conn.execute("SELECT status, COUNT(*) AS n FROM accounts GROUP BY status"))
            },
        }
