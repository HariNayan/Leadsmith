"""The business profile: four markdown files every agent reads before acting."""

from __future__ import annotations

import re
from pathlib import Path

from . import config

BRAIN_FILES = ("company", "icp", "personas", "voice")


def _path(name: str) -> Path:
    if name not in BRAIN_FILES:
        raise ValueError(f"brain file must be one of {BRAIN_FILES}")
    return config.BRAIN_DIR / f"{name}.md"


def read_brain() -> dict[str, dict[str, object]]:
    config.ensure_home()
    result: dict[str, dict[str, object]] = {}
    for name in BRAIN_FILES:
        path = _path(name)
        content = path.read_text(encoding="utf-8") if path.exists() else ""
        todos = content.count("TODO")
        result[name] = {"path": str(path), "complete": bool(content.strip()) and todos == 0,
                        "todos_left": todos, "content": content}
    return result


def write_brain(name: str, content: str) -> Path:
    path = _path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content.strip() + "\n", encoding="utf-8")
    return path


# ── offers and the proof behind each ────────────────────────────────────

_STOP = {"the", "and", "for", "with", "that", "this", "our", "your", "their", "from", "into", "who", "are", "find",
         "potential", "clients", "client", "startup", "startups", "companies", "company", "based", "help", "helps",
         "interested", "launching", "through", "other", "platforms", "social", "services", "service", "offer"}


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z][a-z0-9-]{2,}", (text or "").lower()) if w not in _STOP}


def offers() -> dict[str, object]:
    """The offers written in company.md ('## Offers': a 'Lead offer:' line and one '### name' block each), with the
    proof the user wrote for each. Proof that is missing, 'none yet' or a TODO counts as no proof."""
    company = str(read_brain()["company"]["content"])
    m = re.search(r"^##\s*Offers[^\n]*\n(.*?)(?=^##\s(?!#)|\Z)", company, re.M | re.S)
    found: list[dict[str, object]] = []
    lead = None
    if m:
        lead_m = re.search(r"^\s*-\s*Lead offer:\s*(.+)$", m.group(1), re.M | re.I)
        lead = _clean(lead_m.group(1)) if lead_m else None
        for block in re.split(r"^###\s*", m.group(1), flags=re.M)[1:]:
            title, _, rest = block.partition("\n")
            name = re.sub(r"^offer\s*\d+\s*[:.-]\s*", "", title.strip(), flags=re.I)
            if not name or "TODO" in name:
                continue
            fields = {k.strip().lower(): v.strip() for k, v in re.findall(r"^\s*-\s*([^:\n]+):\s*(.*)$", rest, re.M)}
            proof = fields.get("proof for this offer") or ""
            no_proof = not proof or "TODO" in proof or bool(re.match(r"(?i)\s*(none|n/?a|no proof|-)\b", proof))
            found.append({"name": name, "gets": _clean(fields.get("what the client gets")),
                          "result": _clean(fields.get("result for their customers")),
                          "proof": None if no_proof else proof, "first": _clean(fields.get("smallest first project"))})
    proof_items = _section_items(company, "Proof")
    return {"offers": found, "lead": lead, "has_offers": bool(found), "general_proof": proof_items}


_GOAL_RE = re.compile(
    r"\b(?:interested in|looking (?:for|to)|who (?:need|want)|that (?:need|want)|in need of|ready for|to buy|wanting)\s+"
    r"(?:help (?:with|to)\s+)?(.+?)(?:\.\s|\.$|\n|$)", re.I)
_CUT_RE = re.compile(r"\s+(?:on|for|in|with|across|via|through|using|from|to|that|so)\s+|,|\(", re.I)


def _plain(text: str) -> str:
    return re.sub(r"[*_`#>]+", "", text or "").strip()


def brief_offer(brief: str | None) -> dict[str, object] | None:
    """What a search brief sells: its goal ("interested in launching creator marketing campaigns on ...") and the
    services it lists. The goal is the lead offer: idea A, the deck and email 1 pitch it, and the listed services
    are parts of it. None when the brief names neither."""
    text = _plain(brief or "")
    if not text:
        return None
    goal_m = _GOAL_RE.search(text.split("\n\n")[0]) or _GOAL_RE.search(text)
    goal = goal_m.group(1).strip(" .") if goal_m else ""
    services: list[str] = []
    m = re.search(r"services?[^\n]*\n((?:\s*(?:[-*•]|\d+\.)\s+.+\n?)+)", text, re.I) or \
        re.search(r"((?:^\s*(?:[-*•]|\d+\.)\s+.+\n?){2,})", text, re.M)
    if m:
        services = [re.sub(r"^\s*(?:[-*•]|\d+\.)\s+", "", ln).strip(" .") for ln in m.group(1).splitlines() if ln.strip()]
    aim = None
    if goal.lower().startswith("to ") and services:
        # "startups that want to enter the Indian market": that's the client's aim; the offer is the first service.
        aim, goal = goal, services[0]
    if not goal and services:
        goal = services[0]
    if not goal:
        return None
    core = _CUT_RE.split(goal)[0]
    core = re.sub(r"^(?:launching|running|starting|getting|doing|making|building|creating|improving|growing)\s+", "",
                  core, flags=re.I).strip()
    return {"goal": goal, "aim": aim, "core": core or goal, "terms": sorted(_terms(core or goal)), "services": services[:8]}


def _terms(text: str) -> set[str]:
    """The words that name an offer, reduced to a stem so "campaigns" matches "campaign"."""
    return {w.rstrip("s") for w in re.findall(r"[a-z][a-z-]{3,}", (text or "").lower()) if w not in _STOP}


def pitches(text: str, offer: dict[str, object] | None, need: int = 2) -> bool:
    """Does this text pitch the lead offer? At least two of its naming words (all, if it has fewer)."""
    if not offer or not offer.get("terms"):
        return True
    have = {w.rstrip("s") for w in re.findall(r"[a-z][a-z-]{3,}", (text or "").lower())}
    terms = set(offer["terms"])  # type: ignore[arg-type]
    return len(terms & have) >= min(need, len(terms))


def account_offer(account: dict | None) -> dict[str, object] | None:
    """The lead offer for one account: its campaign's offer, else its search brief's goal, else the lead offer in
    company.md's Offers."""
    if (account or {}).get("campaign_id"):
        from . import campaigns

        from_campaign = campaigns.offer_of(campaigns.get(account["campaign_id"]))
        if from_campaign:
            return from_campaign
    found = brief_offer((account or {}).get("brief"))
    if found:
        return found
    profile = offer_for()
    if profile.get("from_profile") and profile.get("offer"):
        name = str(profile["offer"])
        return {"goal": name, "aim": None, "core": name, "terms": sorted(_terms(name)), "services": []}
    return None


def offer_for(text: str | None = None) -> dict[str, object]:
    """Which offer a search brief (or, without one, the profile's lead offer) is about, and whether there's proof for
    it. Used to warn before a search and to tell the writer exactly what it may claim."""
    info = offers()
    found = info["offers"]
    lead = next((o for o in found if info["lead"] and o["name"].lower() in str(info["lead"]).lower()), found[0] if found else None)
    chosen = lead
    if text and found:
        brief = _words(text)
        scored = sorted(((len(brief & _words(f"{o['name']} {o['gets'] or ''}")), i, o) for i, o in enumerate(found)),
                        key=lambda t: (-t[0], t[1]))
        if scored and scored[0][0] > 0:
            chosen = scored[0][2]
    if chosen:
        return {"offer": chosen["name"], "proof": chosen["proof"], "has_proof": bool(chosen["proof"]),
                "first": chosen["first"], "from_profile": True}
    general = info["general_proof"]
    return {"offer": None, "proof": "; ".join(general) if general else None, "has_proof": bool(general),
            "first": None, "from_profile": False}


# ── questions: the user answers in plain words, an agent drafts the profile, the user saves it ─────────

FILE_LABELS = {"company": "Company & offer", "icp": "Ideal customer", "personas": "Personas", "voice": "Voice & rules"}

# The only questions asked, in this order. Between them they cover every TODO in the profile templates, and the
# agent fills each open TODO the answers cover. Written for any business: no industry in them.
CORE_QUESTIONS = [
    {"id": "offers", "question": "What do you sell?",
     "help": "Each offer: what the client gets, what changes for their customers, how long it takes, the smallest "
             "first project and the rough price. Put the one emails should pitch first at the top.",
     "placeholder": "e.g. 1) X (lead offer): they get ..., so their customers ... 2 weeks, from $2k. Smallest first "
                    "project: ...\n2) Y: ..."},
    {"id": "proof", "question": "What can emails say you've done?",
     "help": "Past clients, results in numbers, links, and which offer each one proves. Emails quote these exactly "
             "and never invent others, so anything you leave out is never mentioned.",
     "placeholder": "e.g. Client A (offer X): result in numbers. Client B (offer Y): what we made, link."},
    {"id": "who", "question": "Who is it for?",
     "help": "The kind of company, its size, where it is, what it's doing when it needs you (launching, hiring, "
             "raising money...), and who to skip.",
     "placeholder": "e.g. 5-50 person companies in the UK and US that just launched. Skip agencies and enterprises."},
    {"id": "decider", "question": "Who do you write to?",
     "help": "The job title of the person who decides, what they care about, and what they usually object to, "
             "with your honest answer.",
     "placeholder": "e.g. The founder at small companies. They care about ... They say \"we'll do it in-house\"; "
                    "we answer ..."},
    {"id": "why", "question": "Why you?",
     "help": "What buyers use instead of you (other firms, in-house, doing nothing) and why they pick you.",
     "placeholder": "e.g. Usually freelancers. We win because ..."},
    {"id": "voice", "question": "How should your emails sound?",
     "help": "Your name and sign-off, words you never want used, and one email you'd be happy to send (or one that "
             "got a reply).",
     "placeholder": "e.g. Sign as Sam. Never say 'synergy'. An email that worked: ..."},
]


_IMPERATIVE = re.compile(r"^(add|paste|list|confirm|write|name|describe|give)\b", re.I)


def _todo_question(line: str, section: str = "") -> tuple[str, str] | None:
    """(question, hint) from a template line, e.g. '- Sign-off: TODO (e.g. "Priya")' gives ('Sign-off?', 'e.g. "Priya"')
    and '- "We already use X" → TODO' gives ('Your honest answer to "We already use X"', '')."""
    text = re.sub(r"<!--.*?-->", "", line).strip().lstrip("-*0123456789. —–").strip()
    if "TODO" not in text:
        return None
    for arrow in ("→", "->"):
        if arrow in text:  # an objection and its answer
            objection, _, answer = text.partition(arrow)
            objection = re.sub(r"\bTODO\b\s*", "", objection).strip()
            hint = re.sub(r"\s*TODO\s*", " ", answer).strip(" ();.")
            return f"Your honest answer to {objection}", (f"Now: {hint}" if hint else "")
    label, sep, rest = text.partition(":")
    if "TODO" not in label and sep:
        return label.strip().rstrip("?") + "?", re.sub(r"^\s*TODO\s*", "", rest).strip(" ()")
    # "- TODO e.g. Fewer than 5 employees", "- TODO real results in numbers (views...); the site publishes none"
    hint = re.sub(r"\bTODO\b\s*", "", text).strip(" .")
    if not hint:
        return (section.rstrip("?") + "?", "") if section else None
    if hint.lower().startswith("e.g."):
        return (section.rstrip("?") + "?" if section else hint), hint
    m = re.match(r"([^(;]*)(.*)", hint, re.S)  # the question, then any "(examples)" or "; note" as the hint
    head, tail = m.group(1).strip(), m.group(2)
    head = head[:1].upper() + head[1:]
    question = head.rstrip(".") + ("." if _IMPERATIVE.match(head) else "?")
    return question, tail.replace("(", "").replace(")", "").strip(" ;.")


def profile_questions() -> dict[str, object]:
    """The core questions, plus one short question per TODO still open in the profile."""
    missing, seen = [], set()
    for name, info in read_brain().items():
        section, label = "", ""
        content = re.sub(r"<!--.*?-->", "", str(info["content"]), flags=re.S)  # template notes span lines
        for line in content.splitlines():
            if line.startswith("#"):
                # "## Persona 1: TODO name (e.g. ...)" shows as "Persona 1"
                section = re.split(r":?\s*\bTODO\b", line.lstrip("# ").strip())[0].strip()
                label = ""
                continue
            bare = re.fullmatch(r"\s*(?:[-*]|\d+\.)\s*TODO\s*", line)
            if line.strip().endswith(":") and "TODO" not in line:
                label = line.strip().lstrip("-* ").rstrip(":")  # "- Top 3 pains we solve for them:" heads a list
                continue
            found = _todo_question(line, label or section) if not (bare and label) else (label + "?", "")
            if not found:
                continue
            question, hint = found
            key = (name, question.lower())
            if key in seen:
                continue
            seen.add(key)
            missing.append({"id": f"todo:{name}:{len(missing)}", "file": name,
                            "question": question[:1].upper() + question[1:],
                            "help": f"{FILE_LABELS[name]} · {section}" + (f" · {hint}" if hint else ""),
                            "line": line.strip()})
    return {"questions": CORE_QUESTIONS, "missing": missing}


def _proposal_path(name: str) -> Path:
    _path(name)  # validates the name
    return config.BRAIN_DIR / ".proposed" / f"{name}.md"


def propose(name: str, content: str) -> Path:
    """Save an agent's suggested version of one profile file. The real file only changes when the user saves it."""
    if not (content or "").strip():
        raise ValueError("The suggested file is empty.")
    path = _proposal_path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content.strip() + "\n", encoding="utf-8")
    return path


def proposals() -> list[dict[str, object]]:
    current = read_brain()
    out = []
    for name in BRAIN_FILES:
        path = _proposal_path(name)
        if path.exists():
            after = path.read_text(encoding="utf-8")
            before = str(current[name]["content"])
            out.append({"file": name, "label": FILE_LABELS[name], "before": before, "after": after,
                        "todos_before": before.count("TODO"), "todos_after": after.count("TODO"),
                        "unchanged": before.strip() == after.strip()})
    return out


def accept_proposal(name: str, content: str | None = None) -> dict[str, object]:
    """The user's Save: the (possibly edited) suggestion becomes the profile file."""
    path = _proposal_path(name)
    if content is None:
        if not path.exists():
            raise ValueError("There's no suggestion for this file.")
        content = path.read_text(encoding="utf-8")
    write_brain(name, content)
    path.unlink(missing_ok=True)
    return {"saved": name, "complete": read_brain()[name]["complete"]}


def discard_proposal(name: str) -> dict[str, object]:
    _proposal_path(name).unlink(missing_ok=True)
    return {"discarded": name}


# ── search suggestions ──────────────────────────────────────────────────

def _clean(value: str | None) -> str | None:
    """A profile value, minus template hints. None if it's still a TODO."""
    if not value or "TODO" in value:
        return None
    value = re.sub(r"\s*\((?:e\.g\.|eg|titles?:)[^)]*\)", "", value, flags=re.I)  # drop "(e.g. ...)" hints
    value = re.sub(r"<!--.*?-->", "", value).strip(" .;-")
    return value or None


def _field(text: str, label: str) -> str | None:
    m = re.search(rf"^\s*-\s*{re.escape(label)}[^:\n]*:\s*(.+)$", text, re.I | re.M)
    return _clean(m.group(1)) if m else None


def _brief(value: str | None, max_items: int = 0) -> str:
    """Drop bracketed notes and, optionally, keep only the first few comma-separated items."""
    text = re.sub(r"\s*\([^)]*\)", "", value or "").strip(" .;,-")
    if max_items:
        items = [i.strip() for i in re.split(r",|\bor\b|/", text) if i.strip()]
        text = ", ".join(items[:max_items])
    return text


def _lower_first(text: str) -> str:
    """'Raised funding recently' -> 'raised funding recently', but keep 'AI', 'YC' etc."""
    return text if len(text) > 1 and text[:2].isupper() else text[:1].lower() + text[1:]


def _signals(icp: str) -> list[tuple[int, str]]:
    out = []
    for weight, text in re.findall(r"^\s*-\s*([1-5])\s*[—–-]+\s*(.+)$", icp, re.M):
        text = _clean(text)
        if text:
            out.append((int(weight), re.split(r"\s*\(", text)[0].strip()))
    return sorted(out, key=lambda s: -s[0])


def _section_items(text: str, heading: str) -> list[str]:
    """The filled-in bullet points under a '## heading' (TODO lines and template hints left out)."""
    m = re.search(rf"^##\s*{re.escape(heading)}[^\n]*\n(.*?)(?=^##|\Z)", text, re.I | re.M | re.S)
    items = [_clean(line) for line in re.findall(r"^\s*-\s*(.+)$", m.group(1), re.M)] if m else []
    return [i for i in items if i]


def enhance_request(text: str, count: int | None = None) -> dict[str, object]:
    """Turn a short request ("find me some leads") into a precise brief from the business profile, so the agents
    don't have to guess. No AI call: instant, and it only uses what the user wrote in their profile."""
    text = (text or "").strip()
    brain = {name: str(info["content"]) for name, info in read_brain().items()}
    icp, personas, company = brain["icp"], brain["personas"], brain["company"]
    found = re.search(r"\b(\d{1,3})\b", text)
    count = str(count) if count else (found.group(1) if found else None)
    fields = {
        "industries": _field(icp, "Industries"), "size": _field(icp, "Company size"), "where": _field(icp, "Locations"),
        "model": _field(icp, "Business model"), "tech": _field(icp, "Tech they use"),
        "titles": _field(personas, "Titles to search"), "product": _field(company, "Product / service"),
    }
    signals = _signals(icp)
    skip = _section_items(icp, "Disqualifiers")
    lines = [f"Goal: {text}" if text else f"Goal: find {count or 10} new leads that fit my ideal customer"]
    lines.append(f"How many: {count or 10} (fewer is fine if that's all that genuinely fit).")
    fit = [f"{k}: {_brief(v)}" for k, v in (("Industries", fields["industries"]), ("Size", fields["size"]),
                                             ("Locations", fields["where"]), ("Business model", fields["model"]),
                                             ("Uses", fields["tech"])) if v]
    if fit:
        lines.append("Must fit: " + "; ".join(fit) + ".")
    if signals:
        lines.append("Reason to buy now (strongest first, last 90 days): " + "; ".join(s for _, s in signals[:4]) + ".")
    if skip:
        lines.append("Skip: " + "; ".join(skip[:4]) + "; and anyone already in my pipeline.")
    if fields["titles"]:
        lines.append(f"People: find the {_brief(fields['titles'], 3)}, with a published email where possible.")
    if fields["product"]:
        lines.append(f"Why they'd care: we offer {_brief(fields['product'])}.")
    lines.append("Quality bar: only the kind of lead my goal and profile describe (never a different kind to reach the "
                 "number); real and verifiable; a source link and date for every signal; nothing invented. "
                 "Return fewer results rather than weak ones.")
    used = sum(bool(v) for v in fields.values()) + bool(signals) + bool(skip)
    return {"text": "\n".join(lines), "used_profile": used > 0,
            "missing": None if used else "Your Business profile is mostly empty, so there was little to add. "
                                         "Fill in Ideal customer and Personas for sharper results."}


def suggest_searches(limit: int = 4) -> dict[str, object]:
    """Ready-made Find-buyers searches built from the business profile. No AI call, instant."""
    brain = {name: str(info["content"]) for name, info in read_brain().items()}
    icp, personas, company = brain["icp"], brain["personas"], brain["company"]
    industries = _field(icp, "Industries")
    size = _field(icp, "Company size")
    where = _field(icp, "Locations")
    tech = _field(icp, "Tech they use")
    titles = _field(personas, "Titles to search")
    product = _field(company, "Product / service")
    signals = _signals(icp)

    # Profiles are written for agents, so they can be long. Searches should read like one sentence.
    segments = [_brief(s) for s in re.split(r";", industries or "") if _brief(s)]
    if not segments and product:
        segments = [f"companies that need {_brief(product)}"]
    if not segments:
        return {"suggestions": [], "missing": "Add your industries (Ideal customer) or what you sell (Company & offer) "
                                             "to your Business profile to get suggested searches."}
    size_range = re.search(r"\d+\s*[-–]\s*\d+|\d+\s*\+", size or "")
    where_s = f" in {_brief(where, 3)}" if where else ""
    size_s = f" with {size_range.group(0).replace(' ', '')} employees" if size_range else ""
    reach = f". Reach the {_brief(titles, 3)}" if titles else ""

    items: list[dict[str, str]] = []
    for i, (_, signal) in enumerate(signals[:3]):
        segment = segments[i % len(segments)]
        short = signal if len(signal) <= 42 else signal[:40].rstrip() + "…"
        items.append({"label": short, "query": f"{segment}{where_s}{size_s} showing: {_lower_first(signal)}{reach}"})
    if tech:
        items.append({"label": "Uses your target tech",
                      "query": f"{segments[0]}{where_s}{size_s} that use {_brief(tech, 3)}{reach}"})
    for segment in segments[1:3]:
        label = segment if len(segment) <= 42 else segment[:40].rstrip() + "…"
        items.append({"label": label, "query": f"{segment}{where_s}{size_s} that fit my ideal customer{reach}"})
    items.append({"label": "Best ICP fit", "query": f"{segments[0]}{where_s}{size_s} that fit my ideal customer best{reach}"})
    seen, unique = set(), []
    for item in items:
        if item["query"] not in seen:
            seen.add(item["query"])
            unique.append(item)
    return {"suggestions": unique[:limit], "missing": None}
