"""The local dashboard: http://127.0.0.1:4600

Business → Leads → Review → Outreach, plus Activity and Settings. Buttons that
need thinking start a background Claude Code job (jobs.py). Approving and
sending only ever happen here, by a human click.
"""

from __future__ import annotations

import asyncio
import csv
import io
import json
import re
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from . import campaigns, compliance, config, db, decks, engines, jobs, lint, mailer, templates
from .brain import BRAIN_FILES, read_brain, suggest_searches, write_brain

WEB_DIR = Path(__file__).parent / "web"
FREE_MAIL = db.FREE_MAIL

# The engine the user connected in this dashboard session. Nothing is connected at start, and nothing is
# checked in the background: the user clicks Connect (or is asked to when they start a run).
_connected: dict[str, Any] = {"engine": None}
_scheduler: dict[str, Any] = {"last_run": None, "last_result": None}


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def ok(data: Any) -> JSONResponse:
    return JSONResponse(data)


async def body(request: Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except (ValueError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def engine_overview() -> dict[str, Any]:
    """The connected engine, or the last one used (not connected). Never starts an engine."""
    if _connected["engine"]:
        return {**_connected["engine"], "connected": True}
    last = engines.current()
    return {**last.info(), "connected": False, "logged_in": False,
            "help": "No agent connected. Connect one in Settings → Agent engine before running the agents."}


def _require_engine() -> str:
    if not _connected["engine"]:
        raise ApiError("Connect an agent first: Settings → Agent engine.", 409)
    return _connected["engine"]["key"]


# ── overview, brain ─────────────────────────────────────────────────────

async def overview(request: Request) -> Response:
    brain = read_brain()
    with db.connect() as conn:
        due = conn.execute("SELECT COUNT(*) FROM drafts WHERE status = 'approved'").fetchone()[0]
        running = conn.execute("SELECT COUNT(*) FROM jobs WHERE status IN ('queued', 'running')").fetchone()[0]
        replied = conn.execute("SELECT COUNT(*) FROM contacts WHERE status IN ('replied', 'meeting')").fetchone()[0]
    return ok({
        "workspace": str(config.HOME),
        "engine": engine_overview(),
        "mail": mailer.mail_status(),
        "brain": {k: {"complete": v["complete"], "todos": v["todos_left"]} for k, v in brain.items()},
        "counts": db.counts(),
        "approved_queue": due,
        "replied": replied,
        "jobs_running": running,
        "scheduler": _scheduler,
        "browser": bool(decks.find_browser()),
        "bettercontact": bool(config.get("BETTERCONTACT_API_KEY")),
    })


async def get_brain(request: Request) -> Response:
    return ok({k: {"content": v["content"], "complete": v["complete"], "todos": v["todos_left"]}
               for k, v in read_brain().items()})


async def suggestions(request: Request) -> Response:
    return ok(suggest_searches())


async def offer_check(request: Request) -> Response:
    """Before a search: which offer it's for and whether the profile has proof for it."""
    from .brain import offer_for, offers

    text = str((await body(request)).get("text") or "")
    return ok({**offer_for(text), "has_offers": offers()["has_offers"]})


async def profile_questions(request: Request) -> Response:
    from .brain import profile_questions as questions

    return ok(questions())


async def profile_proposals(request: Request) -> Response:
    from .brain import proposals

    return ok({"proposals": proposals()})


async def profile_proposal(request: Request) -> Response:
    from .brain import accept_proposal, discard_proposal

    name = request.path_params["name"]
    if name not in BRAIN_FILES:
        raise ApiError("Unknown brain file", 404)
    if request.method == "DELETE":
        return ok(discard_proposal(name))
    content = (await body(request)).get("content")
    return ok(accept_proposal(name, content if isinstance(content, str) and content.strip() else None))


async def put_brain(request: Request) -> Response:
    name = request.path_params["name"]
    if name not in BRAIN_FILES:
        raise ApiError("Unknown brain file", 404)
    content = (await body(request)).get("content", "")
    write_brain(name, content)
    return ok({"saved": name, "complete": read_brain()[name]["complete"]})


# ── leads ───────────────────────────────────────────────────────────────

async def list_accounts(request: Request) -> Response:
    status = request.query_params.get("status") or None
    q = (request.query_params.get("q") or "").lower().strip()
    accounts = db.pipeline(status, None, 1000)
    for a in accounts:
        a["region"] = compliance.region(a)
    if q:
        accounts = [a for a in accounts if q in (a.get("domain") or "") or q in (a.get("name") or "").lower()
                    or q in (a.get("why_now") or "").lower()]
    return ok({"accounts": accounts})


async def add_accounts(request: Request) -> Response:
    data = await body(request)
    raw = data.get("domains") or []
    if isinstance(raw, str):
        # One entry per line. Commas separate entries only in a plain list of domains
        # ("a.com, b.io"), never inside a business name ("Patel Tiles, Surat").
        lines = []
        for line in raw.splitlines():
            parts = [p.strip() for p in line.split(",")]
            lines += parts if all(p and " " not in p and "." in p for p in parts) else [line]
        raw = lines
    names: dict[str, str | None] = {}
    for line in (r.strip() for r in raw):
        if not line:
            continue
        if "@" in line:  # an email: use its company domain, unless it's Gmail/Yahoo etc.
            mail_domain = line.split("@")[-1].lower()
            key = db.no_website_key(line.split("@")[0]) if mail_domain in FREE_MAIL else db.normalize_domain(mail_domain)
            names[key] = None
        elif "." in line and " " not in line:
            names[db.normalize_domain(line)] = None
        else:  # a business name with no website, e.g. "Sharma Sweets Pune"
            names[db.no_website_key(line)] = line
    domains = list(names)
    if not domains:
        raise ApiError("Enter at least one website, business name or email.")
    if data.get("research"):
        _require_engine()  # before adding anything, so a missing agent doesn't leave half the work done
    known = db.known(domains, [names[d] for d in domains])
    added: list[str] = []
    repeats: list[dict[str, str]] = []
    for d in domains:
        if known[d]["suppressed"]:
            continue
        if known[d]["duplicate_of"] and known[d]["duplicate_of"]["domain"] != d:  # a different spelling of one you have
            repeats.append({"domain": d, "matches": known[d]["duplicate_of"]["domain"], "why": known[d]["duplicate_of"]["why"]})
            continue
        db.upsert_account(d, name=names[d], source="manual")
        added.append(d)
    job = jobs.start("research", {"domains": added, "extra": data.get("extra")}, _require_engine(),
                     _connected["engine"]) if data.get("research") and added else None
    return ok({"added": added, "skipped_suppressed": [d for d in domains if known[d]["suppressed"]],
               "skipped_duplicates": repeats, "job": job})


async def get_account(request: Request) -> Response:
    account = db.dossier(request.path_params["domain"])
    if not account:
        raise ApiError("Not found", 404)
    account["region"] = compliance.region(account)
    for contact in account["contacts"]:
        for d in contact["drafts"]:
            d["lint"] = json.loads(d["lint"]) if d.get("lint") else None
    return ok(account)


async def account_status(request: Request) -> Response:
    status = (await body(request)).get("status")
    db.set_status("account", request.path_params["domain"], status)
    db.log_event(f"status:{status}", "from dashboard", domain=request.path_params["domain"])
    return ok({"status": status})


async def add_contact(request: Request) -> Response:
    """Add a person by hand. Any email works, including @gmail.com test addresses."""
    data = await body(request)
    first = (data.get("first_name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    if not first:
        raise ApiError("Enter a first name.")
    if email and ("@" not in email or "." not in email.split("@")[-1]):
        raise ApiError("That email address doesn't look right.")
    if email and db.is_suppressed(email):
        raise ApiError(f"{email} is on your do-not-contact list.")
    contact, created = db.upsert_contact(
        request.path_params["domain"], first_name=first, last_name=(data.get("last_name") or "").strip() or None,
        title=(data.get("title") or "").strip() or None, email=email or None,
        email_status="manual" if email else None, source="added by hand",
    )
    return ok({"contact": contact, "created": created})


async def enhance(request: Request) -> Response:
    """Rewrite a short request into a precise brief from the business profile. Instant, no agent run."""
    from .brain import enhance_request

    data = await body(request)
    count = int(data["count"]) if str(data.get("count") or "").isdigit() else None
    return ok(enhance_request(str(data.get("text") or ""), count))


async def get_templates(request: Request) -> Response:
    sample = None
    with db.connect() as conn:
        row = conn.execute("SELECT c.id FROM contacts c JOIN ideas i ON i.domain = c.domain WHERE c.email IS NOT NULL"
                           " ORDER BY c.id DESC LIMIT 1").fetchone() or conn.execute(
            "SELECT id FROM contacts WHERE email IS NOT NULL ORDER BY id DESC LIMIT 1").fetchone()
        if row:
            contact = dict(conn.execute("SELECT * FROM contacts WHERE id = ?", (row[0],)).fetchone())
            account = dict(conn.execute("SELECT * FROM accounts WHERE domain = ?", (contact["domain"],)).fetchone() or {})
            ideas = db.rows(conn.execute("SELECT letter, title, pitch, status FROM ideas WHERE domain = ? ORDER BY letter",
                                         (contact["domain"],)))
            sample = {"who": f"{contact.get('first_name') or contact.get('email')} at {account.get('name') or contact['domain']}",
                      "values": templates.values_for(contact, account, ideas)}
    return ok({"steps": templates.all_steps(), "placeholders": templates.PLACEHOLDERS, "sample": sample,
               "style": (config.get("EMAIL_STYLE") or "idea_menu").strip(), "deck_pdf": bool(decks.find_browser()),
               "ask": lint.ask_setting(), "asks": lint.ASKS})


async def put_template(request: Request) -> Response:
    data = await body(request)
    step = int(request.path_params["step"])
    if step not in templates.STEPS:
        raise ApiError("Unknown step", 404)
    subject, changed_s = templates.normalize_placeholders(data.get("subject"))
    body_text, changed_b = templates.normalize_placeholders(data.get("body"))
    try:
        saved = db.save_step_template(step, data.get("mode") or "ai", subject, body_text, data.get("instruction"))
        # What was rewritten into {name} style, so the user can see it (e.g. [First Name] → {first_name}).
        saved["converted"] = [{"from": a, "to": b, "ai": b.strip("{}") not in templates.PLACEHOLDERS}
                              for a, b in changed_s + [c for c in changed_b if c not in changed_s]]
        return ok(saved)
    except ValueError as e:
        raise ApiError(str(e)) from e


async def what_works(request: Request) -> Response:
    return ok(await asyncio.to_thread(db.email_stats))


async def sources(request: Request) -> Response:
    return ok({"sources": db.source_stats(), "learning": db.results_so_far(limit=3)["learning"]})


async def account_feedback(request: Request) -> Response:
    data = await body(request)
    return ok(db.set_feedback(request.path_params["domain"], data.get("verdict") or None, data.get("reason")))


async def suppress(request: Request) -> Response:
    value = (await body(request)).get("value") or request.path_params.get("domain")
    if not value:
        raise ApiError("Nothing to suppress")
    return ok({"suppressed": db.suppress(value, (await body(request)).get("reason") or "dashboard")})


def _pick(row: dict[str, str], *names: str) -> str:
    for name in names:
        value = row.get(name)
        if value and value.strip():
            return value.strip()
    return ""


HEADER_WORDS = ("email", "first name", "firstname", "last name", "company", "name", "domain", "website", "title",
                "position", "url", "linkedin")


def csv_body(text: str) -> str:
    """The CSV from its header row on. Exports such as LinkedIn's Connections.csv put a few "Notes:" lines above
    the header; those would otherwise be read as the column names."""
    lines = text.lstrip("﻿").splitlines()
    for index, line in enumerate(lines[:15]):
        cells = [c.strip().strip('"').lower().replace("_", " ") for c in line.split(",")]
        if len(cells) >= 2 and sum(c in HEADER_WORDS for c in cells) >= 2:
            return "\n".join(lines[index:])
    return "\n".join(lines)


async def import_csv(request: Request) -> Response:
    text = (await body(request)).get("csv") or ""
    if not text.strip():
        raise ApiError("The file is empty.")
    reader = csv.DictReader(io.StringIO(csv_body(text)))
    accounts, contacts, skipped = set(), 0, 0
    for raw in reader:
        row = {(k or "").strip().lower().replace("_", " "): (v or "") for k, v in raw.items()}
        # A LinkedIn profile link (LinkedIn's export calls the column "URL") is the person's profile, not a website.
        profile = next((v.strip() for k, v in row.items() if "linkedin.com/" in (v or "").lower()), "")
        for key in [k for k, v in row.items() if "linkedin.com/" in (v or "").lower()]:
            row[key] = ""
        email = _pick(row, "email", "email address", "work email", "e-mail").lower()
        domain = db.normalize_domain(_pick(row, "domain", "website", "company domain", "company website", "url",
                                           "company url", "website url"))
        company = _pick(row, "company", "company name", "business", "business name", "organization", "organisation",
                        "account", "account name", "shop", "store")
        first, last = _pick(row, "first name", "firstname", "given name"), _pick(row, "last name", "lastname", "surname")
        full = _pick(row, "name", "full name", "contact", "contact name", "owner", "owner name")
        email_domain = email.split("@")[1] if "@" in email else ""
        if not domain and email_domain and email_domain not in FREE_MAIL:
            domain = email_domain
        if not domain and (company or full or email):
            # No website (common for small businesses on Gmail): keep the lead, keyed by its name.
            domain = db.no_website_key(company or full or email.split("@")[0])
        if not domain or "." not in domain or (email and db.is_suppressed(email)) or db.known([domain])[domain]["suppressed"]:
            skipped += 1
            continue
        db.upsert_account(domain, name=company or full or None, source="import")
        accounts.add(domain)
        if full and not first:
            first, _, last = full.partition(" ")
        if first or email:
            db.upsert_contact(
                domain, first_name=first or email.split("@")[0], last_name=last or None,
                title=_pick(row, "title", "job title", "position", "role") or None, email=email or None,
                email_status="imported" if email else None,
                linkedin_url=profile or None,
                source="import",
            )
            contacts += 1
    return ok({"accounts": len(accounts), "contacts": contacts, "skipped": skipped, "domains": sorted(accounts)})


# ── review ──────────────────────────────────────────────────────────────

async def list_drafts(request: Request) -> Response:
    status = request.query_params.get("status") or None
    domain = request.query_params.get("domain") or None
    drafts = db.drafts(status, 2000, domain)
    with db.connect() as conn:
        deck_domains = {r[0]: r[1] for r in conn.execute("SELECT domain, updated_at FROM decks WHERE pdf_path IS NOT NULL")}
        accounts = {r["domain"]: r for r in db.rows(conn.execute(
            "SELECT domain, why_now, fit_score, intent_score, location, timezone FROM accounts"))}
    ideas = _ideas_by_domain({d["domain"] for d in drafts})
    with db.connect() as conn:
        # Follow-ups reply in email 1's thread, even when email 1 is already sent and not in this list.
        first_subjects = {r["contact_id"]: r["subject"] for r in db.rows(conn.execute(
            "SELECT contact_id, subject FROM drafts WHERE step = 1 AND channel = 'email'"
        ))}
    for d in drafts:
        d["has_deck"] = d["domain"] in deck_domains
        d["deck_updated"] = deck_domains.get(d["domain"])
        d["why_now"] = (accounts.get(d["domain"]) or {}).get("why_now")
        d["first_subject"] = first_subjects.get(d["contact_id"])
        d["region"] = compliance.region(accounts.get(d["domain"]) or {"domain": d["domain"]}, d.get("email"))
        d["shared_inbox"] = db.is_role_address(d.get("email"))
    return ok({"drafts": drafts, "ideas": ideas})


def _ideas_by_domain(domains: set[str]) -> dict[str, list[dict[str, Any]]]:
    if not domains:
        return {}
    marks = ",".join("?" * len(domains))
    with db.connect() as conn:
        found = db.rows(conn.execute(
            f"SELECT id, domain, letter, title, pitch, why, format, status, picked_by FROM ideas WHERE domain IN ({marks}) ORDER BY letter",
            tuple(domains),
        ))
    out: dict[str, list[dict[str, Any]]] = {}
    for idea in found:
        out.setdefault(idea["domain"], []).append(idea)
    return out


async def pick_idea(request: Request) -> Response:
    data = await body(request)
    contact_id = int(data["contact_id"]) if data.get("contact_id") else None
    idea = db.pick_idea(int(request.path_params["id"]), contact_id)
    if not idea:
        raise ApiError("Idea not found", 404)
    if contact_id:
        with db.connect() as conn:
            conn.execute("UPDATE contacts SET reply_pick = ? WHERE id = ?", (idea["letter"], contact_id))
    return ok({"picked": idea})


async def update_draft(request: Request) -> Response:
    draft_id = int(request.path_params["id"])
    data = await body(request)
    with db.connect() as conn:
        draft = db.one(conn.execute("SELECT * FROM drafts WHERE id = ?", (draft_id,)))
        if not draft:
            raise ApiError("Draft not found", 404)
        if draft["status"] == "sent":
            raise ApiError("This email was already sent.")
        contact = db.one(conn.execute("SELECT * FROM contacts WHERE id = ?", (draft["contact_id"],))) or {}
        account = db.one(conn.execute("SELECT name FROM accounts WHERE domain = ?", (contact.get("domain"),))) or {}
        subject = data.get("subject", draft["subject"])
        text = data.get("body", draft["body"])
        attach = int(bool(data.get("attach_deck", draft["attach_deck"])))
        attached = bool(attach) and decks.pdf_ready(contact.get("domain") or "")
        result = lint.check(subject, text, draft["step"], account.get("name"), contact.get("first_name"),
                            kind=draft.get("kind") or "sequence", attached=attached)
        content_changed = subject != draft["subject"] or text != draft["body"]
        status = "draft" if content_changed else draft["status"]
        conn.execute("UPDATE drafts SET subject = ?, body = ?, attach_deck = ?, lint = ?, status = ?, updated_at = ?"
                     " WHERE id = ?", (subject, text, attach, json.dumps(result), status, db.now(), draft_id))
    return ok({"id": draft_id, "lint": result, "status": status})


async def draft_action(request: Request) -> Response:
    draft_id = int(request.path_params["id"])
    action = request.path_params["action"]
    if action == "test":
        return ok(await asyncio.to_thread(mailer.send_test, draft_id))
    return ok(_review([draft_id], action))


async def bulk_drafts(request: Request) -> Response:
    data = await body(request)
    ids = [int(i) for i in data.get("ids") or []]
    return ok(_review(ids, data.get("action", "")))


def _review(ids: list[int], action: str) -> dict[str, Any]:
    if action not in ("approve", "reject", "reopen"):
        raise ApiError("Unknown action")
    target = {"approve": "approved", "reject": "rejected", "reopen": "draft"}[action]
    done, refused, deck_added = [], [], []
    for draft in db.drafts(None, 100_000):
        if draft["id"] not in ids:
            continue
        if action == "approve" and draft["lint"] and not draft["lint"].get("ok", True):
            refused.append({"id": draft["id"], "reason": "Fix the red issues first."})
        elif action == "approve" and lint.claims_attachment(draft["body"]) and not (
                draft.get("attach_deck") and decks.pdf_ready(draft["domain"])):
            refused.append({"id": draft["id"], "reason": "It says a deck is attached, but none is. Tick Attach deck or edit the line."})
        elif action == "approve" and not draft.get("email") and draft["channel"] == "email":
            refused.append({"id": draft["id"], "reason": "This contact has no email address."})
        elif draft["status"] in ("sent", "cancelled"):
            refused.append({"id": draft["id"], "reason": f"Already {draft['status']}."})
        else:
            if (action == "approve" and draft["step"] == 1 and draft["channel"] == "email"
                    and (draft.get("kind") or "sequence") == "sequence"
                    and not draft.get("attach_deck") and decks.pdf_ready(draft["domain"])):
                # A first email always carries the deck made for that lead: approving it ticks Attach deck, so a deck
                # built after the email was written (or a flag that was lost) can't send the email without it.
                with db.connect() as conn:
                    conn.execute("UPDATE drafts SET attach_deck = 1, updated_at = ? WHERE id = ?", (db.now(), draft["id"]))
                deck_added.append(draft["id"])
            db.set_status("draft", draft["id"], target)
            done.append(draft["id"])
    return {"done": done, "refused": refused, "deck_added": deck_added}


# ── outreach ────────────────────────────────────────────────────────────

async def outreach(request: Request) -> Response:
    with db.connect() as conn:
        rows = db.rows(conn.execute("""
            SELECT c.id, c.first_name, c.last_name, c.title, c.email, c.email_status, c.status, c.domain,
                   c.last_reply, c.reply_pick, c.reply_kind, c.resume_after, a.name AS company
            FROM contacts c LEFT JOIN accounts a ON a.domain = c.domain
            WHERE EXISTS (SELECT 1 FROM drafts d WHERE d.contact_id = c.id AND d.status IN ('approved', 'sent'))
               OR c.status IN ('contacted', 'replied', 'meeting', 'bounced')
            ORDER BY c.updated_at DESC
        """))
        for row in rows:
            steps = db.rows(conn.execute(
                "SELECT id, step, kind, subject, status, sent_at, send_after_days FROM drafts"
                " WHERE contact_id = ? AND channel = 'email' ORDER BY step", (row["id"],)
            ))
            first_sent = next((s["sent_at"] for s in steps if s["step"] == 1 and s["sent_at"]), None)
            for s in steps:
                if first_sent and s["status"] == "approved" and s["step"] > 1:
                    s["due"] = (datetime.fromisoformat(first_sent) + timedelta(days=s["send_after_days"] or 3)).date().isoformat()
            row["steps"] = steps
            row["last_sent"] = max((s["sent_at"] for s in steps if s["sent_at"]), default=None)
            # Replies read before automatic answers were recognised: offer to resume the sequence.
            row["looks_auto"] = (row["status"] == "replied" and row.get("reply_kind") in (None, "reply")
                                 and bool(row.get("last_reply")) and mailer.classify_reply(row["last_reply"]) == "auto")
    return ok({"contacts": rows, "ideas": _ideas_by_domain({r["domain"] for r in rows}),
               "mail": mailer.mail_status(), "scheduler": _scheduler})


async def send(request: Request) -> Response:
    data = await body(request)
    limit = int(data.get("limit") or 25)
    if bool(data.get("dry_run", True)):
        return ok(await asyncio.to_thread(mailer.send_approved, limit, True))
    if mailer.paused_reason():
        raise ApiError(f"Sending is paused: {mailer.paused_reason()}", 409)
    # Real sends are spaced out (default one a minute), so they run in the background.
    return ok(mailer.start_background_send(limit))


async def send_status(request: Request) -> Response:
    return ok({k: v for k, v in mailer.PROGRESS.items()})


async def send_stop(request: Request) -> Response:
    return ok({"stopping": mailer.stop_send()})


async def send_resume(request: Request) -> Response:
    return ok(mailer.resume_sending())


async def replies(request: Request) -> Response:
    return ok(await asyncio.to_thread(mailer.check_replies, int((await body(request)).get("days") or 14)))


async def verify_contact(request: Request) -> Response:
    """One BetterContact lookup for one person. Only from a click; a pending lookup is resumed, never resubmitted."""
    from .providers import bettercontact

    if not bettercontact.enabled():
        raise ApiError("Add a BetterContact API key in Settings first.")
    contact_id = int(request.path_params["id"])
    contact = db.get_contact(contact_id)
    if not contact:
        raise ApiError("Unknown person", 404)
    with db.connect() as conn:
        account = db.one(conn.execute("SELECT name FROM accounts WHERE domain = ?", (contact["domain"],))) or {}
    key = f"bettercontact:{contact_id}"
    pending = db.cache_get(key)
    try:
        if pending:
            result = await asyncio.to_thread(bettercontact.fetch, pending) or {
                "done": False, "request_id": pending, "note": "BetterContact is still working on it. Try again in a minute."}
        else:
            result = await asyncio.to_thread(
                bettercontact.find_email, contact.get("first_name") or "", contact.get("last_name") or "",
                contact["domain"] if db.has_website(contact["domain"]) else None, account.get("name"),
                contact.get("linkedin_url"))
    except (RuntimeError, ValueError) as e:
        raise ApiError(str(e)) from e
    except httpx.HTTPError as e:
        raise ApiError(f"Couldn't reach BetterContact: {e}") from e
    if not result["done"]:
        db.cache_set(key, result["request_id"], 24)
        return ok(result)
    db.cache_set(key, "", -1)
    if result["verified"] and result["email"]:
        if db.is_suppressed(result["email"]):
            raise ApiError(f"BetterContact found {result['email']}, but it's on your do-not-contact list.")
        try:
            db.set_contact_email(contact_id, result["email"], "verified", f"Verified by BetterContact ({result['status']})")
        except ValueError as e:
            raise ApiError(str(e)) from e
    else:
        db.log_event("email:unverified", f"BetterContact: {result['status']}", contact_id, contact["domain"])
    return ok(result)


EMAIL_RE = re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I)


async def edit_contact_email(request: Request) -> Response:
    """The user typed the right address. It's trusted ('manual'); approved unsent emails go back to review,
    because they were approved for a different recipient."""
    contact_id = int(request.path_params["id"])
    email = str((await body(request)).get("email") or "").strip().lower()
    if not EMAIL_RE.fullmatch(email):
        raise ApiError("That doesn't look like an email address.")
    contact = db.get_contact(contact_id)
    if not contact:
        raise ApiError("Unknown person", 404)
    if email == (contact.get("email") or "").lower():
        return ok({"email": email, "paused": 0, "unchanged": True})
    if db.is_suppressed(email):
        raise ApiError(f"{email} is on your do-not-contact list.")
    try:
        updated = db.set_contact_email(contact_id, email, "manual", f"Email changed by you from {contact.get('email') or 'none'}")
    except ValueError as e:
        raise ApiError(str(e)) from e
    with db.connect() as conn:
        paused = conn.execute("UPDATE drafts SET status = 'draft', updated_at = ? WHERE contact_id = ? AND status = 'approved'",
                              (db.now(), contact_id)).rowcount
        if contact.get("status") == "bounced":  # a new address deserves a new try
            conn.execute("UPDATE contacts SET status = 'drafted' WHERE id = ?", (contact_id,))
    return ok({"email": updated.get("email"), "paused": paused})


async def edit_contact_recipients(request: Request) -> Response:
    """Extra addresses that get this person's emails too (same email, same thread). Approved unsent emails go back
    to review, because they were approved for different recipients."""
    contact_id = int(request.path_params["id"])
    raw = (await body(request)).get("emails") or []
    emails = [str(e).strip().lower() for e in (raw if isinstance(raw, list) else str(raw).split(",")) if str(e).strip()]
    bad = [e for e in emails if not EMAIL_RE.fullmatch(e)]
    if bad:
        raise ApiError(f"{bad[0]} doesn't look like an email address.")
    blocked = [e for e in emails if db.is_suppressed(e)]
    if blocked:
        raise ApiError(f"{blocked[0]} is on your do-not-contact list.")
    before = db.extra_emails(db.get_contact(contact_id))
    try:
        saved = db.set_extra_emails(contact_id, emails)
    except ValueError as e:
        raise ApiError(str(e)) from e
    paused = 0
    if saved != before:
        with db.connect() as conn:
            paused = conn.execute("UPDATE drafts SET status = 'draft', updated_at = ? WHERE contact_id = ? AND status = 'approved'",
                                  (db.now(), contact_id)).rowcount
        db.log_event("recipients", ", ".join(saved) or "only the main address", contact_id)
    return ok({"extra_emails": saved, "paused": paused})


async def contact_back_to_review(request: Request) -> Response:
    """Outreach → Back to review: this person's approved, unsent emails return to Review (nothing is deleted)."""
    contact_id = int(request.path_params["id"])
    if not db.get_contact(contact_id):
        raise ApiError("Unknown person", 404)
    with db.connect() as conn:
        moved = conn.execute("UPDATE drafts SET status = 'draft', updated_at = ? WHERE contact_id = ? AND status = 'approved'",
                             (db.now(), contact_id)).rowcount
    if moved:
        db.log_event("back_to_review", f"{moved} approved email(s) moved back to review", contact_id)
    return ok({"moved": moved})


async def contact_apply_templates(request: Request) -> Response:
    """Review → Use my template: rewrite this person's unsent emails from the user's saved templates.

    A step whose template only uses lead fields is filled right here and saved as a draft (so it needs approving
    again). A template with a placeholder only the AI can fill, like {personal_line}, is returned in `needs_ai` for
    the caller to hand to the rewrite run. Steps with no saved template are left alone. Sent emails are never touched.
    """
    contact_id = int(request.path_params["id"])
    contact = db.get_contact(contact_id)
    if not contact:
        raise ApiError("Unknown person", 404)
    fixed = {t["step"] for t in templates.customised() if t["mode"] == "fixed"}
    if not fixed:
        raise ApiError("You haven't saved an email template yet. Add one in Settings, under Email templates.")
    with db.connect() as conn:
        account = db.one(conn.execute("SELECT name FROM accounts WHERE domain = ?", (contact["domain"],))) or {}
        drafts = db.rows(conn.execute(
            "SELECT * FROM drafts WHERE contact_id = ? AND channel = 'email' AND kind = 'sequence'"
            " AND status IN ('draft', 'approved', 'rejected') ORDER BY step", (contact_id,)))
    if not drafts:
        raise ApiError("This person has no unsent emails to rewrite.")
    applied, needs_ai, skipped, empty = [], [], [], {}
    for draft in drafts:
        step = draft["step"]
        if step not in fixed:
            skipped.append(step)
            continue
        out = templates.render(contact_id, step)
        if out["fill_these"]:
            needs_ai.append(step)
            continue
        subject = out["subject"] if step == 1 and out["subject"] else draft["subject"]
        attached = bool(draft["attach_deck"]) and decks.pdf_ready(contact["domain"])
        result = lint.check(subject, out["body"], step, account.get("name"), contact.get("first_name"),
                            kind="sequence", attached=attached)
        with db.connect() as conn:
            conn.execute("UPDATE drafts SET subject = ?, body = ?, lint = ?, status = 'draft', updated_at = ? WHERE id = ?",
                         (subject, out["body"], json.dumps(result), db.now(), draft["id"]))
        applied.append(step)
        if out["empty"]:
            empty[step] = out["empty"]
    if applied:
        db.log_event("template:applied", f"steps {', '.join(map(str, applied))} rewritten from your templates",
                     contact_id, contact["domain"])
    return ok({"applied": applied, "needs_ai": needs_ai, "skipped": skipped, "empty": empty})


# ── campaigns ───────────────────────────────────────────────────────────

def _campaign_view(campaign: dict[str, Any]) -> dict[str, Any]:
    """One campaign for the page: its fields, what's still missing, its results, and its document-fill run."""
    with db.connect() as conn:
        fill = db.one(conn.execute(
            "SELECT id, status, substr(result, 1, 600) AS result FROM jobs WHERE kind = 'campaign' AND campaign_id = ?"
            " ORDER BY id DESC LIMIT 1", (campaign["id"],)))
    return {**campaign, "stats": campaigns.stats(campaign["id"]),
            "problems": campaigns.problems(campaign["name"], campaign["config"]), "fill": fill}


def _campaign(request: Request) -> dict[str, Any]:
    found = campaigns.get(int(request.path_params["id"]))
    if not found:
        raise ApiError("Unknown campaign", 404)
    return found


async def list_campaigns(request: Request) -> Response:
    return ok({"campaigns": campaigns.listing()})


async def create_campaign(request: Request) -> Response:
    data = await body(request)
    return ok(_campaign_view(campaigns.create(str(data.get("name") or ""), data.get("config"))))


async def get_campaign(request: Request) -> Response:
    return ok(_campaign_view(_campaign(request)))


async def put_campaign(request: Request) -> Response:
    current = _campaign(request)
    data = await body(request)
    return ok(_campaign_view(campaigns.save(current["id"], data.get("name"), data.get("config", current["config"]))))


async def delete_campaign(request: Request) -> Response:
    campaigns.delete(_campaign(request)["id"])
    return ok({"deleted": True})


async def duplicate_campaign(request: Request) -> Response:
    return ok(_campaign_view(campaigns.duplicate(_campaign(request)["id"])))


async def launch_campaign(request: Request) -> Response:
    """Find leads for the campaign, then build their decks and write their emails with the campaign's own playbook.
    Nothing is sent: every email waits in Review for you."""
    campaign = _campaign(request)
    missing = campaigns.problems(campaign["name"], campaign["config"])
    if missing:
        raise ApiError(" ".join(missing))
    key = _require_engine()
    data = await body(request)
    try:
        count = max(1, min(100, int(data.get("count") or campaign["config"]["count"])))
    except (TypeError, ValueError):
        raise ApiError("How many leads must be a number.") from None
    job = jobs.start("find_buyers", {"count": count, "focus": campaigns.brief(campaign["name"], campaign["config"]),
                                     "campaign_id": campaign["id"]}, key, _connected["engine"])
    campaigns.mark_launched(campaign["id"])
    return ok({"job": job, "count": count})


async def fill_campaign(request: Request) -> Response:
    """An agent reads the user's own document and suggests the form's fields; the user reviews them."""
    campaign = _campaign(request)
    key = _require_engine()
    data = await body(request)
    campaigns.clear_proposal(campaign["id"])
    job = jobs.start("campaign", {"campaign_id": campaign["id"], "document": data.get("document")}, key,
                     _connected["engine"])
    return ok({"job": job})


async def clear_campaign_proposal(request: Request) -> Response:
    campaigns.clear_proposal(_campaign(request)["id"])
    return ok({"cleared": True})


async def contact_reply_kind(request: Request) -> Response:
    """Correct how a reply was read: an automatic answer (the sequence resumes, via Review) or a real person."""
    kind = str((await body(request)).get("kind") or "")
    return ok(await asyncio.to_thread(mailer.mark_reply, int(request.path_params["id"]), kind))


async def contact_status(request: Request) -> Response:
    status = (await body(request)).get("status")
    contact_id = int(request.path_params["id"])
    db.set_status("contact", contact_id, status)
    contact = db.get_contact(contact_id) or {}
    db.log_event(f"status:{status}", "from dashboard", contact_id, contact.get("domain"))
    if status in ("meeting", "replied", "unsubscribed", "disqualified", "bounced"):
        with db.connect() as conn:
            conn.execute("UPDATE drafts SET status = 'cancelled' WHERE contact_id = ? AND status IN ('draft', 'approved')",
                         (contact_id,))
    if status == "meeting" and contact.get("domain"):
        db.set_status("account", contact["domain"], "meeting")
    if status == "unsubscribed" and contact.get("email"):
        db.suppress(contact["email"], "unsubscribed")
    return ok({"status": status})


# ── jobs, settings, files ───────────────────────────────────────────────

async def list_jobs(request: Request) -> Response:
    return ok({"jobs": jobs.recent(40)})


async def create_job(request: Request) -> Response:
    data = await body(request)
    key = _require_engine()
    kind = data.pop("kind", "")
    if kind == "rewrite":
        # Take this person's approved, unsent emails out of the send queue first, so an automatic follow-up can't
        # go out while the agent is rewriting it. The new versions come back as drafts for review.
        contact_id = int(data.get("contact_id") or 0)
        job = jobs.start(kind, data, key, _connected["engine"])  # validates the person first
        with db.connect() as conn:
            paused = conn.execute("UPDATE drafts SET status = 'draft', updated_at = ? WHERE contact_id = ? AND status = 'approved'"
                                  " AND kind = 'sequence'", (db.now(), contact_id)).rowcount
        db.log_event("regenerate", f"{paused} approved email(s) back to review", contact_id)
        return ok({**job, "paused": paused})
    return ok(jobs.start(kind, data, key, _connected["engine"]))


async def connect_engine(request: Request) -> Response:
    """Check one engine's sign-in (this starts its CLI once) and use it for this session."""
    data = await body(request)
    key = str(data.get("engine") or "").strip().lower()
    mode = data.get("session") or "new"
    if mode not in ("new", "continue"):
        raise ApiError("Choose a new session or continue the previous one.")
    engine = engines.ENGINES.get(key)
    if not engine:
        raise ApiError(f"Unknown agent {key}.")
    status = await asyncio.to_thread(engine.status)
    if not status["installed"]:
        raise ApiError(f"{engine.label} isn't installed. {engine.install}")
    if not status["logged_in"]:
        raise ApiError(f"{engine.label} is installed but signed out. {engine.sign_in}")
    status["models"] = await asyncio.to_thread(engine.models)
    previous = jobs.last_session(key) if mode == "continue" else None
    if mode == "continue" and not previous:
        raise ApiError(f"There's no previous {engine.label} session to continue yet. Start a new one.")
    # The connection holds one conversation: runs continue it, and each run updates its id.
    status.update(session_mode=mode, session_id=previous["session_id"] if previous else None,
                  session_from=previous)
    _connected["engine"] = status
    if engines.current().key != key:
        config.save_env({"AGENT_ENGINE": key, "AGENT_MODEL": ""})  # model names differ between engines
    return ok({**status, "connected": True})


async def disconnect_engine(request: Request) -> Response:
    _connected["engine"] = None
    return ok(engine_overview())


def _engine_list() -> list[dict[str, Any]]:
    return [{**e.info(), "last_session": jobs.last_session(e.key)} for e in engines.ENGINES.values()]


async def list_engines(request: Request) -> Response:
    return ok({"engines": _engine_list(), "engine": engine_overview()})


async def rerun_job(request: Request) -> Response:
    """Run a failed or stopped task again on the agent that's connected now (the user may have just switched)."""
    key = _require_engine()
    old = jobs.get(int(request.path_params["id"]))
    if old and old["kind"] == "rewrite":  # same safety as the first run: nothing goes out while it's rewritten
        contact_id = next((int(m) for m in re.findall(r"contact id (\d+)", old["prompt"])), 0)
        with db.connect() as conn:
            conn.execute("UPDATE drafts SET status = 'draft', updated_at = ? WHERE contact_id = ? AND status = 'approved'"
                         " AND kind = 'sequence'", (db.now(), contact_id))
    try:
        return ok(jobs.rerun(int(request.path_params["id"]), key, _connected["engine"]))
    except ValueError as e:
        raise ApiError(str(e)) from e


async def get_job(request: Request) -> Response:
    job = jobs.get(int(request.path_params["id"]))
    if not job:
        raise ApiError("Not found", 404)
    return ok(job)


async def cancel_job(request: Request) -> Response:
    return ok({"cancelled": jobs.cancel(int(request.path_params["id"]))})


async def get_settings(request: Request) -> Response:
    return ok({"settings": config.public_settings(), "engine": engine_overview(),
               "engines": _engine_list(),
               "browser": decks.find_browser(), "workspace": str(config.HOME), "env_file": str(config.ENV_FILE)})


async def put_settings(request: Request) -> Response:
    data = await body(request)
    updates: dict[str, str] = {}
    for key, value in data.items():
        if key not in config.SETTINGS:
            continue
        kind = config.SETTINGS[key][1]
        if kind == "secret" and not str(value).strip():
            continue
        if kind == "bool":
            value = "true" if value in (True, "true", "on", "1", 1) else "false"
        if kind == "int":
            try:
                value = str(max(0, int(value)))
            except (TypeError, ValueError):
                raise ApiError(f"{config.SETTINGS[key][0]} must be a number.")
        if key == "MAIL_PROVIDER" and value not in config.MAIL_PROVIDERS:
            raise ApiError(f"Choose an email provider from the list: {', '.join(config.MAIL_PROVIDERS)}.")
        if key == "REPLY_CHECK" and value not in ("auto", "manual"):
            raise ApiError("Replies must be auto or manual.")
        if key == "EMAIL_STYLE" and value not in ("idea_menu", "personal_pitch"):
            raise ApiError("Email style must be idea_menu or personal_pitch.")
        if key == "EMAIL_ASK" and value not in lint.ASKS:
            raise ApiError(f"The ask must be one of: {', '.join(lint.ASKS)}.")
        if key == "AGENT_ENGINE":
            value = str(value).strip().lower()
            if value not in engines.ENGINES:
                raise ApiError(f"Unknown engine {value}. Choose one of: {', '.join(engines.ENGINES)}.")
        if key == "DECK_ENGINE":
            value = str(value).strip().lower() or "opencode"
            if value not in engines.ENGINES:
                raise ApiError(f"Unknown deck engine {value}. Choose one of: {', '.join(engines.ENGINES)}.")
        if key == "AGENT_MODEL" and (data.get("AGENT_ENGINE") or engines.current().key) == "claude":
            value = config.normalize_model(str(value))
        updates[key] = str(value).strip()
    config.save_env(updates)
    return ok({"saved": sorted(updates)})


async def test_gmail(request: Request) -> Response:
    return ok({"result": await asyncio.to_thread(mailer.test_login)})


async def deck_file(request: Request) -> Response:
    deck = decks.get(request.path_params["domain"])
    if not deck:
        raise ApiError("No deck yet", 404)
    if deck.get("pdf_path") and Path(deck["pdf_path"]).exists():
        return FileResponse(deck["pdf_path"], media_type="application/pdf")
    html_path = config.DECK_DIR / f"{db.normalize_domain(request.path_params['domain'])}.html"
    if html_path.exists():
        return FileResponse(html_path, media_type="text/html")
    raise ApiError("Deck file missing", 404)


async def deck_preview(request: Request) -> Response:
    """The deck's pages as small thumbnails, for the Review screen."""
    from starlette.responses import HTMLResponse

    page = decks.preview_html(request.path_params["domain"])
    if page is None:
        raise ApiError("No deck yet", 404)
    return HTMLResponse(page, headers={"Cache-Control": "no-cache"})


async def export(request: Request) -> Response:
    from .server import export_csv

    kind = request.path_params["kind"]
    if kind not in ("sequences", "contacts", "accounts"):
        raise ApiError("Unknown export", 404)
    result = export_csv(kind, request.query_params.get("status") or None)
    if not result.get("path"):
        raise ApiError("Nothing to export yet.")
    return FileResponse(result["path"], media_type="text/csv", filename=Path(result["path"]).name)


async def index(request: Request) -> Response:
    """Serve the page with versioned asset URLs, so a browser never keeps an old app.js after an update."""
    from starlette.responses import HTMLResponse

    html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    for asset in ("app.js", "app.css"):
        version = int((WEB_DIR / asset).stat().st_mtime)
        html = html.replace(f"/static/{asset}", f"/static/{asset}?v={version}")
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


# ── app ─────────────────────────────────────────────────────────────────

def _wrap(handler):
    async def run(request: Request) -> Response:
        try:
            return await handler(request)
        except ApiError as exc:
            return JSONResponse({"error": str(exc)}, status_code=exc.status)
        except ValueError as exc:
            return JSONResponse({"error": str(exc)}, status_code=400)
    return run


class LocalOnly:
    """Block DNS-rebinding and cross-site requests: this app holds your Gmail session."""

    def __init__(self, app, port: int):
        self.app = app
        self.hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
            bad_host = headers.get("host") not in self.hosts
            unsafe = scope["method"] not in ("GET", "HEAD") and headers.get("x-leadsmith-client") != "1"
            if bad_host or unsafe:
                await JSONResponse({"error": "Forbidden"}, status_code=403)(scope, receive, send)
                return
        await self.app(scope, receive, send)


AUTO_MAX_OVERDUE_DAYS = 2  # automatic follow-ups never send anything later than this


async def _scheduler_loop() -> None:
    """While the dashboard is open: detect replies and send due follow-ups every 30 minutes."""
    # Give you time to look first: after the dashboard was closed for days, nothing goes out unseen.
    await asyncio.sleep(5 * 60)
    while True:
        status = mailer.mail_status()
        # Never automatic when replies are manual: nothing would stop a follow-up to someone who already answered.
        if (config.get_bool("AUTO_FOLLOWUPS", True) and status["send_enabled"] and status["app_password_set"]
                and not status["replies_manual"]):
            try:
                found = await asyncio.to_thread(mailer.check_replies, 14)
                sent = await asyncio.to_thread(mailer.send_approved, 25, False, True, AUTO_MAX_OVERDUE_DAYS)
                _scheduler.update(last_run=db.now(), last_result={
                    "replies": len(found.get("replies", [])), "bounces": len(found.get("bounces", [])),
                    "followups_sent": len(sent.get("sent", [])), "overdue_waiting": len(sent.get("overdue", [])), "error": found.get("error") or sent.get("error"),
                })
            except Exception as exc:  # noqa: BLE001 - keep the loop alive, show the error
                _scheduler.update(last_run=db.now(), last_result={"error": str(exc)})
        await asyncio.sleep(30 * 60)


def create_app(port: int = 4600):
    routes = [
        Route("/", index),
        Route("/api/overview", _wrap(overview)),
        Route("/api/brain", _wrap(get_brain)),
        Route("/api/brain/{name}", _wrap(put_brain), methods=["PUT"]),
        Route("/api/suggestions", _wrap(suggestions)),
        Route("/api/profile/questions", _wrap(profile_questions)),
        Route("/api/profile/offer-check", _wrap(offer_check), methods=["POST"]),
        Route("/api/profile/proposals", _wrap(profile_proposals)),
        Route("/api/profile/proposals/{name}", _wrap(profile_proposal), methods=["POST", "DELETE"]),
        Route("/api/sources", _wrap(sources)),
        Route("/api/what-works", _wrap(what_works)),
        Route("/api/templates", _wrap(get_templates)),
        Route("/api/templates/{step}", _wrap(put_template), methods=["PUT"]),
        Route("/api/accounts", _wrap(list_accounts)),
        Route("/api/accounts", _wrap(add_accounts), methods=["POST"]),
        Route("/api/accounts/{domain}", _wrap(get_account)),
        Route("/api/accounts/{domain}/status", _wrap(account_status), methods=["POST"]),
        Route("/api/accounts/{domain}/suppress", _wrap(suppress), methods=["POST"]),
        Route("/api/accounts/{domain}/contacts", _wrap(add_contact), methods=["POST"]),
        Route("/api/accounts/{domain}/feedback", _wrap(account_feedback), methods=["POST"]),
        Route("/api/suppress", _wrap(suppress), methods=["POST"]),
        Route("/api/import", _wrap(import_csv), methods=["POST"]),
        Route("/api/drafts", _wrap(list_drafts)),
        Route("/api/drafts/bulk", _wrap(bulk_drafts), methods=["POST"]),
        Route("/api/drafts/{id:int}", _wrap(update_draft), methods=["PUT"]),
        Route("/api/drafts/{id:int}/{action}", _wrap(draft_action), methods=["POST"]),
        Route("/api/outreach", _wrap(outreach)),
        Route("/api/ideas/{id:int}/pick", _wrap(pick_idea), methods=["POST"]),
        Route("/api/send", _wrap(send), methods=["POST"]),
        Route("/api/send/status", _wrap(send_status)),
        Route("/api/send/stop", _wrap(send_stop), methods=["POST"]),
        Route("/api/send/resume", _wrap(send_resume), methods=["POST"]),
        Route("/api/replies", _wrap(replies), methods=["POST"]),
        Route("/api/contacts/{id:int}/verify", _wrap(verify_contact), methods=["POST"]),
        Route("/api/contacts/{id:int}/email", _wrap(edit_contact_email), methods=["PUT"]),
        Route("/api/contacts/{id:int}/recipients", _wrap(edit_contact_recipients), methods=["PUT"]),
        Route("/api/contacts/{id:int}/review", _wrap(contact_back_to_review), methods=["POST"]),
        Route("/api/contacts/{id:int}/apply-templates", _wrap(contact_apply_templates), methods=["POST"]),
        Route("/api/contacts/{id:int}/status", _wrap(contact_status), methods=["POST"]),
        Route("/api/contacts/{id:int}/reply-kind", _wrap(contact_reply_kind), methods=["POST"]),
        Route("/api/campaigns", _wrap(list_campaigns)),
        Route("/api/campaigns", _wrap(create_campaign), methods=["POST"]),
        Route("/api/campaigns/{id:int}", _wrap(get_campaign)),
        Route("/api/campaigns/{id:int}", _wrap(put_campaign), methods=["PUT"]),
        Route("/api/campaigns/{id:int}", _wrap(delete_campaign), methods=["DELETE"]),
        Route("/api/campaigns/{id:int}/duplicate", _wrap(duplicate_campaign), methods=["POST"]),
        Route("/api/campaigns/{id:int}/launch", _wrap(launch_campaign), methods=["POST"]),
        Route("/api/campaigns/{id:int}/fill", _wrap(fill_campaign), methods=["POST"]),
        Route("/api/campaigns/{id:int}/proposal", _wrap(clear_campaign_proposal), methods=["DELETE"]),
        Route("/api/enhance", _wrap(enhance), methods=["POST"]),
        Route("/api/engines", _wrap(list_engines)),
        Route("/api/engines/connect", _wrap(connect_engine), methods=["POST"]),
        Route("/api/engines/disconnect", _wrap(disconnect_engine), methods=["POST"]),
        Route("/api/jobs", _wrap(list_jobs)),
        Route("/api/jobs", _wrap(create_job), methods=["POST"]),
        Route("/api/jobs/{id:int}", _wrap(get_job)),
        Route("/api/jobs/{id:int}/rerun", _wrap(rerun_job), methods=["POST"]),
        Route("/api/jobs/{id:int}/cancel", _wrap(cancel_job), methods=["POST"]),
        Route("/api/settings", _wrap(get_settings)),
        Route("/api/settings", _wrap(put_settings), methods=["PUT"]),
        Route("/api/settings/test-gmail", _wrap(test_gmail), methods=["POST"]),
        Route("/api/decks/{domain}", _wrap(deck_file)),
        Route("/api/decks/{domain}/preview", _wrap(deck_preview)),
        Route("/api/export/{kind}", _wrap(export)),
        Mount("/static", StaticFiles(directory=WEB_DIR), name="static"),
    ]

    @asynccontextmanager
    async def lifespan(app):
        jobs.mark_orphans()
        with db.connect() as conn:  # a send interrupted mid-way goes back to the queue for you to check
            stuck = conn.execute("UPDATE drafts SET status = 'approved' WHERE status = 'sending'").rowcount
        if stuck:
            db.log_event("recovered", f"{stuck} interrupted send(s) back in the queue; check your Sent folder before sending again")
        task = asyncio.create_task(_scheduler_loop())
        try:
            yield
        finally:
            task.cancel()

    app = Starlette(routes=routes, lifespan=lifespan)
    return LocalOnly(app, port)


def run(port: int = 4600, open_browser: bool = True) -> None:
    import threading
    import webbrowser

    import uvicorn

    config.load_env()
    config.ensure_home()
    url = f"http://127.0.0.1:{port}"
    print(f"Leadsmith dashboard: {url}   (workspace {config.HOME})  Ctrl+C to stop")
    if open_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run(create_app(port), host="127.0.0.1", port=port, log_level="warning")
