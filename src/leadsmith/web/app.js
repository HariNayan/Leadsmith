/* Leadsmith dashboard. Plain JS, no build step. */
"use strict";

// ── helpers ────────────────────────────────────────────────────────────
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const main = $("#main");
const topbar = $("#topbar");
const state = { overview: null, page: null, jobsSeen: {}, selected: new Set(), reviewTab: "draft", reviewContact: null, reviewStep: {}, activeJob: null };
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const ICONS = {
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5h4v5"/>',
  rocket: '<path d="M5 15c-1.2 1-1.6 4-1.6 4s3-.4 4-1.6c.6-.7.6-1.8-.1-2.4A1.9 1.9 0 0 0 5 15z"/><path d="m10.5 14-2.5-2.5A19 19 0 0 1 9.8 8 11 11 0 0 1 19.5 3c.1 2.4-.6 6.2-5 9.2a19 19 0 0 1-3.3 1.8z"/><path d="M8 11.5H4.2s.5-2.6 1.7-3.4c1.4-.9 4.1 0 4.1 0"/><path d="M12.5 16v3.8s2.6-.5 3.4-1.7c.9-1.4 0-4.1 0-4.1"/>',
  building: '<rect x="4.5" y="3.5" width="15" height="17" rx="1.5"/><path d="M9 7.5h1M14 7.5h1M9 11h1M14 11h1M9 14.5h1M14 14.5h1M10.5 20.5v-3h3v3"/>',
  inbox: '<path d="M3.5 13h5l1.5 2.5h4l1.5-2.5h5"/><path d="M6 5h12l2.5 8v6a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-6z"/>',
  send: '<path d="M20.5 3.5 10 14"/><path d="m20.5 3.5-6.5 17-4-6.5-6.5-4z"/>',
  activity: '<path d="M3 12h4l2.5-6.5 5 13L17 12h4"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M5.5 16c.7-1.6 2-2.4 3.5-2.4s2.8.8 3.5 2.4M15 10h3.5M15 13.5h3.5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 15V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  download: '<path d="M12 4.5V15M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 15v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  sparkles: '<path d="m12 3.5 1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8-4.8-1.7 4.8-1.7z"/><path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  zap: '<path d="M13 3 5 13.5h6.5L10.5 21 19 10.5h-6.5z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".5"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M3 20c.7-3.4 3-5.3 6-5.3s5.3 1.9 6 5.3"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.9c1.8.7 3 2.5 3.5 5.1"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5z"/>',
  pin: '<path d="M12 21s6.5-6 6.5-11a6.5 6.5 0 0 0-13 0c0 5 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  alert: '<path d="M12 4.5 3 19.5h18z"/><path d="M12 10v4M12 16.8v.2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.2"/>',
  file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/>',
  refresh: '<path d="M19.5 11.5a7.5 7.5 0 1 0-2.2 5.3"/><path d="M19.5 4.5v7h-7"/>',
  external: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13"/><path d="M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  play: '<path d="M7 5v14l11-7z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
  reply: '<path d="M10 8 5 12.5 10 17"/><path d="M5 12.5h9a5 5 0 0 1 5 5V19"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  edit: '<path d="M4.5 19.5h4l10-10a2.1 2.1 0 0 0-4-4l-10 10z"/><path d="m13.5 6.5 4 4"/>',
};
const icon = (name, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
$$("[data-icon]").forEach((el) => (el.outerHTML = el.className ? `<span class="${el.className}">${icon(el.dataset.icon)}</span>` : icon(el.dataset.icon)));

const ENGINE_LABELS = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", gemini: "Gemini CLI" };

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method, headers: { "Content-Type": "application/json", "X-Leadsmith-Client": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {}, json = true;
  try { data = await res.json(); } catch { json = false; }
  // A 404 without Leadsmith's JSON error means the server doesn't know this route: it's running older code than
  // this page (updated while the dashboard was open).
  if (res.status === 404 && !json) throw new Error("The dashboard server is older than this page. Restart Leadsmith: close its terminal window, then start it again (Start Leadsmith.cmd or uv run leadsmith).");
  if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(message, type = "ok", ms = 4500) {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === "error" ? "alert" : "checkCircle")}<div>${message}</div>`;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), ms);
}
const fail = (e) => { if (!e?.silent) toast(esc(e.message || e), "error", 7000); };

function ago(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
const fullName = (c) => [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email || "Unknown";
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

function md(text) {
  const lines = esc(text || "").split(/\r?\n/);
  let html = "", inList = false;
  const inline = (s) => s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const isRule = (row) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(row);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // A pipe table: header row, then a |---|---| rule, then body rows.
    if (line.includes("|") && i + 1 < lines.length && isRule(lines[i + 1])) {
      if (inList) { html += "</ul>"; inList = false; }
      const head = cells(line);
      let body = "";
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) {
        const row = cells(lines[i]);
        body += `<tr>${head.map((_, c) => `<td>${inline(row[c] || "")}</td>`).join("")}</tr>`;
      }
      i--;
      html += `<div class="md-table"><table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
      continue;
    }
    const m = line.match(/^\s*[-*]\s+(.*)/);
    if (m) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${inline(m[1])}</li>`; continue; }
    if (inList) { html += "</ul>"; inList = false; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) html += `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  if (inList) html += "</ul>";
  return `<div class="md">${html}</div>`;
}

const AVATAR_COLORS =["#f97066", "#f79009", "#12b76a", "#2e90fa", "#7a5af8", "#ee46bc", "#06aed4", "#66c61c", "#6172f3", "#fb6514"];
function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
function avatar(name, cls = "") {
  const parts = String(name || "?").trim().split(/\s+/);
  const initials = ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  return `<span class="avatar ${cls}" style="background:${AVATAR_COLORS[hash(name) % AVATAR_COLORS.length]}" aria-hidden="true">${esc(initials)}</span>`;
}
const hasSite = (domain) => Boolean(domain) && !String(domain).endsWith(".no-website");
const siteLabel = (domain) => (hasSite(domain) ? esc(domain) : "No website");
function logo(domain, name, cls = "") {
  const letter = esc((name || domain || "?")[0].toUpperCase());
  if (!hasSite(domain)) domain = "";
  return `<span class="logo ${cls}" aria-hidden="true">${domain ? `<img src="https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${letter}'))">` : letter}</span>`;
}

const sourceUrl = (notes) => (String(notes || "").match(/https?:\/\/[^\s)]+/) || [])[0];
const sourceLink = (notes) => {
  const url = sourceUrl(notes);
  if (!url) return "";
  let host = url; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }
  return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(host)}</a>`;
};

const TONE = {
  new: "", researched: "blue", ready: "violet", contacted: "blue", replied: "green", meeting: "green", won: "green", lost: "red", disqualified: "red",
  draft: "", approved: "green", sent: "blue", rejected: "red", cancelled: "",
  drafted: "violet", bounced: "red", unsubscribed: "red",
  queued: "", running: "blue", done: "green", failed: "red",
  guessed: "amber", manual: "blue", public: "green", verified: "green", valid: "green", imported: "blue", invalid: "red",
  hiring: "blue", funding: "green", leadership_change: "violet", launch: "violet", expansion: "violet", news: "", tech_change: "amber", competitor: "red",
};
const badge = (status, label, dot = true) => `<span class="badge ${TONE[status] || ""}">${dot ? '<span class="dot"></span>' : ""}${esc(label || cap(String(status || "").replace(/_/g, " ")))}</span>`;
const score = (n) => (n === null || n === undefined ? '<span class="score">–</span>' : `<span class="score ${n >= 7 ? "hi" : n >= 4 ? "mid" : ""}">${n}</span>`);

function setTop(iconName, title, sub = "", actions = "") {
  topbar.innerHTML = `<div class="crumb">${icon(iconName)}${esc(title)}${sub ? `<span class="muted">· ${sub}</span>` : ""}</div><div class="actions">${actions}</div>`;
}

// ── modal ──────────────────────────────────────────────────────────────
function modal({ title, intro = "", art = "", body = "", confirm = "OK", cancel = "Cancel", wide = false, danger = false, onConfirm }) {
  const root = $("#modal-root");
  root.innerHTML = `
    <div class="backdrop">
      <div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">${art ? `<div class="art">${icon(art)}</div>` : ""}<div><h3>${esc(title)}</h3>${intro ? `<p>${intro}</p>` : ""}</div></div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot">
          ${cancel ? `<button class="btn" data-close>${esc(cancel)}</button>` : ""}
          ${confirm ? `<button class="btn ${danger ? "danger" : "primary"}" data-ok>${esc(confirm)}</button>` : ""}
        </div>
      </div>
    </div>`;
  const close = () => (root.innerHTML = "");
  $$("[data-close]", root).forEach((b) => (b.onclick = close));
  $(".backdrop", root).onclick = (e) => { if (e.target.classList.contains("backdrop")) close(); };
  const ok = $("[data-ok]", root);
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try { const keep = await onConfirm?.(root); if (keep !== true) close(); }
    catch (e) { fail(e); ok.disabled = false; }
  };
  const first = $("input, textarea, select", root) || ok;
  if (first) first.focus();
}

// Model: a dropdown of the connected engine's models, plus Default and "Other…" for anything not listed.
// The real setting lives in a hidden input so Save changes works as for every other field.
function modelPicker(engine, value) {
  const models = (engine.connected && engine.models) || [];
  const listed = models.some((m) => m.id === value);
  const other = Boolean(value) && !listed;
  const groups = {};
  models.forEach((m) => { const g = engine.key === "opencode" ? m.id.split("/")[0] : ""; (groups[g] = groups[g] || []).push(m); });
  const opts = Object.entries(groups).map(([g, list]) => {
    const items = list.map((m) => `<option value="${esc(m.id)}" ${m.id === value ? "selected" : ""}>${esc(engine.key === "opencode" ? m.id.slice(g.length + 1) : m.label)}</option>`).join("");
    return g ? `<optgroup label="${esc(g)}">${items}</optgroup>` : items;
  }).join("");
  return `<label class="field">Model
    <input type="hidden" data-key="AGENT_MODEL" value="${esc(value)}">
    <select id="model-select" ${engine.connected ? "" : "disabled"}>
      <option value="" ${!value ? "selected" : ""}>${engine.connected ? `Default (${esc(engine.label)} decides)` : "Connect an agent to pick a model"}</option>
      ${opts}
      <option value="__other" ${other ? "selected" : ""}>Other… (type a model name)</option>
    </select>
    <input type="text" id="model-other" placeholder="${esc(engine.model_hint || "model name")}" value="${other ? esc(value) : ""}" ${other ? "" : "hidden"}></label>`;
}

function wireModelPicker(root) {
  const sel = $("#model-select", root), other = $("#model-other", root), real = $('[data-key="AGENT_MODEL"]', root);
  if (!sel) return;
  const sync = () => {
    other.hidden = sel.value !== "__other";
    real.value = sel.value === "__other" ? other.value.trim() : sel.value;
  };
  sel.onchange = () => { sync(); if (!other.hidden) other.focus(); };
  other.oninput = sync;
}

function sessionLine(cur) {
  if (cur.session_mode === "continue" && cur.session_from) return `Continuing your session from ${ago(cur.session_from.at)}`;
  return cur.session_id ? "Session started in this connection" : "New session: starts with your next run";
}

function engineCards(list, current) {
  return `<div class="engines">${list.map((e) => {
    const on = current.connected && current.key === e.key;
    const last = !current.connected && current.key === e.key;
    const acct = (on ? current.account : null) || e.account;
    // Header row: name, tag and the button. Below it, the details get the card's full width.
    return `<div class="engine ${on ? "on" : ""} ${e.installed ? "" : "missing"}">
      <div class="engine-head"><b>${esc(e.label)}</b>${on ? '<span class="engine-tag">Connected</span>' : last ? '<span class="engine-tag last">Last used</span>' : ""}
        <span class="engine-act">${on ? `<button class="btn sm" data-disconnect>Disconnect</button>`
          : e.installed ? `<button class="btn sm ${last ? "primary" : ""}" data-connect="${e.key}">Connect</button>` : ""}</span></div>
      ${acct ? `<div class="engine-plan">${icon("card", "sm")}<span><span class="plan-name" title="${esc(acct.detail || "")}">${esc(acct.plan)}</span></span></div>` : ""}
      <div class="engine-state"><span class="dot ${on ? "green" : e.installed ? "grey" : "red"}"></span>${on ? esc(sessionLine(current)) : e.installed ? "Installed · not connected" : "Not installed"}</div>
      ${e.installed ? "" : `<div class="engine-help">${esc(e.install)}</div>`}
    </div>`;
  }).join("")}</div>`;
}

// Before connecting: start a new conversation, or pick up the last one this agent had in Leadsmith.
function chooseSession(e, onChosen, onCancel) {
  const prev = e.last_session;
  modal({
    title: `Connect ${e.label}`, art: "zap", confirm: "Connect", cancel: "Cancel",
    intro: `${e.account ? `Signed in with ${esc(e.account.plan)}. ` : ""}Runs in this connection share one conversation, so the agent remembers what it did in earlier runs.`,
    body: `<div class="session-pick" role="radiogroup" aria-label="Session">
      <label class="session-opt"><input type="radio" name="session" value="new" ${prev ? "" : "checked"}>
        <span><b>Start a new session</b><span>A fresh conversation. Uses less of your plan.</span></span></label>
      <label class="session-opt ${prev ? "" : "off"}"><input type="radio" name="session" value="continue" ${prev ? "checked" : "disabled"}>
        <span><b>Continue previous session</b><span>${prev ? `From ${esc(ago(prev.at))}: “${esc(prev.title)}”` : `No earlier ${esc(e.label)} session yet.`}</span></span></label>
    </div>`,
    onConfirm: async (root) => {
      const mode = ($('input[name="session"]:checked', root) || {}).value || "new";
      await onChosen(mode);
    },
  });
  if (onCancel) {
    const root = $("#modal-root");
    const watch = new MutationObserver(() => { if (!root.innerHTML) { watch.disconnect(); onCancel(); } });
    watch.observe(root, { childList: true });
  }
}

function wireEngineCards(root, list, after) {
  $$("[data-connect]", root).forEach((b) => (b.onclick = () => {
    const e = list.find((x) => x.key === b.dataset.connect) || { key: b.dataset.connect, label: b.dataset.connect };
    let connected = false;
    chooseSession(e, async (mode) => {
      await api("/api/engines/connect", { method: "POST", body: { engine: e.key, session: mode } });
      connected = true;
      toast(`${esc(e.label)} connected · ${mode === "continue" ? "continuing your previous session" : "new session"}`);
      after(true);  // before the dialog closes, so closing it isn't read as "cancelled"
    }, () => { if (!connected) after(null); });
  }));
  $$("[data-disconnect]", root).forEach((b) => (b.onclick = async () => {
    await api("/api/engines/disconnect", { method: "POST", body: {} });
    toast("Agent disconnected. Nothing runs until you connect one again.");
    after(false);
  }));
}

// "Enhance": turn a short request into a precise brief from the business profile (instant, no agent run).
// The original stays one click away (Undo), and the result is editable before running.
function wireEnhance(button, box, getCount) {
  if (!button || !box) return;
  button.onclick = async () => {
    const before = box.value;
    button.disabled = true;
    try {
      const r = await api("/api/enhance", { method: "POST", body: { text: before.trim() || box.placeholder, count: getCount ? getCount() : null } });
      box.value = r.text;
      box.rows = Math.min(12, Math.max(4, r.text.split("\n").length + 1));
      box.focus();
      toast(`${r.missing ? esc(r.missing) : "Enhanced from your business profile. Edit anything before you run."} <a href="#" data-undo-enhance>Undo</a>`, r.missing ? "error" : undefined, 7000);
      const undo = document.querySelector("[data-undo-enhance]");
      if (undo) undo.onclick = (e) => { e.preventDefault(); box.value = before; box.rows = 2; box.focus(); };
    } catch (e) { fail(e); } finally { button.disabled = false; }
  };
}

// Runs need a connected agent. If none is, ask which one to connect, then carry on.
function ensureEngine() {
  if (state.overview?.engine?.connected) return Promise.resolve(true);
  return new Promise(async (resolve) => {
    let data;
    try { data = await api("/api/engines"); } catch (e) { fail(e); return resolve(false); }
    let done = false;
    modal({
      title: "Connect an agent to run this", art: "zap", wide: true, confirm: null, cancel: "Cancel",
      intro: "Leadsmith only uses an agent you connect, one at a time. It stays connected until you disconnect it or restart the dashboard.",
      body: engineCards(data.engines, data.engine),
    });
    const root = $("#modal-root");
    wireEngineCards(root, data.engines, async (connected) => {
      if (connected === null) { if (!done) { done = true; resolve(false); } return; }  // closed the session choice
      if (!connected) return;
      done = true;
      await refreshOverview();
      root.innerHTML = "";
      resolve(true);
    });
    // Closing the prompt without connecting cancels the run.
    const watch = new MutationObserver(() => { if (!root.innerHTML && !done) { watch.disconnect(); resolve(false); } });
    watch.observe(root, { childList: true });
  });
}

const cancelled = Object.assign(new Error("cancelled"), { silent: true });

async function startJob(kind, params, { quiet = false } = {}) {
  if (!(await ensureEngine())) throw cancelled;
  const job = await api("/api/jobs", { method: "POST", body: { kind, ...params } });
  state.jobsSeen[job.id] = "running";
  if (!quiet) toast(`Started “${esc(job.title)}”. <a href="#/activity">View run</a>`);
  refreshOverview();
  return job;
}

// ── shell ──────────────────────────────────────────────────────────────
// When the local server stops (terminal closed, PC restarted), say so instead of failing silently.
function setOffline(off) {
  let bar = $("#offline");
  if (off && !bar) {
    bar = document.createElement("div");
    bar.id = "offline";
    bar.className = "callout red";
    bar.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:70;box-shadow:var(--shadow-lg);max-width:560px";
    bar.innerHTML = `${icon("alert")}<div><b>The dashboard server isn't running.</b> Open a terminal in the leadsmith folder and run <code>uv run leadsmith</code>, then keep that window open. This page reconnects by itself.</div>`;
    document.body.appendChild(bar);
  } else if (!off && bar) {
    bar.remove();
    render();
  }
  state.offline = off;
}

async function refreshOverview() {
  try {
    const o = await api("/api/overview");
    setOffline(false);
    state.overview = o;
    $("#count-leads").textContent = o.counts.accounts || "";
    $("#count-review").textContent = o.counts.drafts_by_status?.draft || "";
    $("#count-outreach").textContent = o.approved_queue || "";
    $("#count-jobs").innerHTML = o.jobs_running ? '<span class="spin" style="color:var(--primary)" aria-label="running"></span>' : "";
    const c = o.engine || {};
    const brainOk = Object.values(o.brain).every((b) => b.complete);
    $("#health").innerHTML = [
      `<a href="#/settings"><span class="dot ${c.connected ? "green" : "amber"}"></span>${c.connected ? `${esc(c.label)} connected` : "No agent connected"}</a>`,
      o.mail.paused ? `<a href="#/outreach" title="${esc(o.mail.paused)}"><span class="dot red"></span>Sending paused: bounces</a>`
        : `<a href="#/settings"><span class="dot ${o.mail.app_password_set ? (o.mail.send_enabled ? "green" : "amber") : "amber"}"></span>${o.mail.app_password_set ? (o.mail.send_enabled ? "Email connected · sending on" : "Email connected · sending paused") : "Email not connected"}</a>`,
      `<a href="#/business"><span class="dot ${brainOk ? "green" : "amber"}"></span>Profile ${brainOk ? "complete" : "incomplete"}</a>`,
      o.mail.test_recipient ? `<a href="#/settings" title="Every email goes to ${esc(o.mail.test_recipient)}"><span class="dot blue"></span>Test mode on</a>` : "",
    ].join("");
  } catch (e) {
    if (e instanceof TypeError) setOffline(true); // fetch couldn't reach the server at all
  }
}

async function pollJobs() {
  if (state.offline) return; // only the overview poll checks for the server coming back
  try {
    const { jobs } = await api("/api/jobs");
    for (const job of jobs) {
      const prev = state.jobsSeen[job.id];
      if (prev && prev !== job.status && ["done", "failed", "cancelled"].includes(job.status)) {
        const verb = { done: "Finished", failed: "Failed", cancelled: "Stopped" }[job.status];
        toast(`${verb}: “${esc(job.title)}”`, job.status === "failed" ? "error" : "ok", 7000);
        if (["home", "leads", "review", "business", "outreach"].includes(state.page)) render();
      }
      state.jobsSeen[job.id] = job.status;
    }
  } catch { /* ignore */ }
}

const PAGES = {};
const route = () => { const p = location.hash.replace(/^#\/?/, "").split("?")[0]; return PAGES[p] ? p : null; };
async function render() {
  const page = route() || "home";
  if (!route()) history.replaceState(null, "", `#/${page}`);
  state.page = page;
  $$("#nav a").forEach((a) => { a.classList.toggle("active", a.dataset.page === page); a.toggleAttribute("aria-current", a.dataset.page === page); });
  try { await PAGES[page](); } catch (e) { main.innerHTML = `<div class="page"><div class="callout red">${icon("alert")}${esc(e.message)}</div></div>`; }
}
window.addEventListener("hashchange", () => { closeDrawer(); render(); });
$("#quick-kbd").textContent = isMac ? "⌘K" : "Ctrl K";

// Appearance: light, dark, or follow the system. Remembered per browser.
function applyTheme(choice) {
  if (choice === "light" || choice === "dark") document.documentElement.dataset.theme = choice;
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem("leadsmith-theme", choice); } catch { /* storage blocked: still works for this visit */ }
  $$("[data-theme-set]").forEach((b) => { const on = b.dataset.themeSet === choice; b.classList.toggle("active", on); b.setAttribute("aria-checked", on); });
}
let savedTheme = "system";
try { savedTheme = localStorage.getItem("leadsmith-theme") || "system"; } catch { /* ignore */ }
applyTheme(savedTheme);
$$("[data-theme-set]").forEach((b) => (b.onclick = () => applyTheme(b.dataset.themeSet)));
$("#quick").onclick = () => { location.hash = "#/home"; setTimeout(() => $("#ask")?.focus(), 50); };
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#quick").click(); }
  if (e.key === "Escape") { closeDrawer(); $("#modal-root").innerHTML = ""; }
});

// ── Home ───────────────────────────────────────────────────────────────
PAGES.home = async () => {
  const [{ accounts }, { drafts }, { jobs }, homeSug] = await Promise.all([api("/api/accounts"), api("/api/drafts?status=draft"), api("/api/jobs"), getSuggestions()]);
  const o = state.overview || {};
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const toReview = new Set(drafts.map((d) => d.contact_id)).size;
  const sentLimit = o.mail?.daily_limit || 25;
  const setup = [];
  if (o.engine && !o.engine.connected) setup.push(["zap", "Connect an agent", "Claude Code, Codex, OpenCode or Gemini CLI. Nothing runs until you connect one.", "#/settings"]);
  if (o.brain && !Object.values(o.brain).every((b) => b.complete)) setup.push(["card", "Finish your business profile", "Agents use it to pick targets and write emails.", "#/business"]);
  if (!o.mail?.app_password_set) setup.push(["mail", "Connect your email", "Send approved emails and track replies.", "#/settings"]);
  setTop("home", "Home");
  main.innerHTML = `<div class="page" style="max-width:1080px">
    <div class="hello"><h1>${greet}</h1><p>${toReview ? `${plural(toReview, "sequence")} ${toReview === 1 ? "is" : "are"} waiting for your review.` : "Tell the agents who you want to reach."}</p></div>
    <div class="ask">
      <textarea id="ask" rows="2" placeholder="Find 10 seed-stage fintechs in India hiring their first sales rep and draft emails to the founders" aria-label="Ask the agents"></textarea>
      <div class="ask-foot">
        <span class="hint">${o.engine?.connected ? `Runs on ${esc(o.engine.label)} · ${esc(o.engine.plan)}` : "No agent connected yet: you'll pick one when you run"} · nothing is sent without you</span>
        ${(homeSug.suggestions.length ? homeSug.suggestions.slice(0, 3).map((x) => `<button class="suggest" data-suggest="Find 10 buyers: ${esc(x.query)}" title="${esc(x.query)}">${icon("sparkles", "sm")}${esc(x.label)}</button>`).join("")
          : `<button class="suggest" data-suggest="Find 10 B2B SaaS companies in the US that raised a Series A in the last 60 days and are hiring sales reps">${icon("zap", "sm")}Just raised + hiring</button>
        <button class="suggest" data-suggest="Find 10 YC companies hiring their first growth marketer">${icon("users", "sm")}YC, first marketer</button>`)}
        <button class="btn sm" id="ask-enhance" title="Rewrite your request into a precise brief from your business profile">${icon("zap", "sm")}Enhance</button>
        <button class="btn primary sm" id="ask-go">${icon("sparkles")}Run</button>
      </div>
    </div>
    <div class="stats">
      <div class="card stat"><div class="label">${icon("building", "sm")}Leads</div><div class="value">${o.counts?.accounts ?? 0}</div><div class="foot">${accounts.filter((a) => (a.intent_score || 0) >= 7).length} with strong intent</div></div>
      <div class="card stat"><div class="label">${icon("inbox", "sm")}To review</div><div class="value">${o.counts?.drafts_by_status?.draft || 0}</div><div class="foot">${plural(toReview, "person", "people")}</div></div>
      <div class="card stat"><div class="label">${icon("send", "sm")}Sent today</div><div class="value">${o.mail?.sent_today ?? 0}<small> / ${sentLimit}</small></div><div class="meter"><i style="width:${Math.min(100, ((o.mail?.sent_today || 0) / sentLimit) * 100)}%"></i></div></div>
      <div class="card stat"><div class="label">${icon("reply", "sm")}Replies</div><div class="value">${o.replied ?? 0}</div><div class="foot">${o.approved_queue || 0} approved, waiting to send</div></div>
    </div>
    <div class="two">
      <div class="card">
        <div class="card-head">${icon("target")}Top leads<div class="actions"><a class="btn ghost sm" href="#/leads">View all</a></div></div>
        <div class="list">${accounts.slice(0, 6).map((a) => `
          <a href="#/leads" data-open="${esc(a.domain)}">${logo(a.domain, a.name)}<div class="grow"><div style="font-weight:550">${esc(a.name || a.domain)}</div><div class="s" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.why_now) || siteLabel(a.domain)}</div></div>${score(a.fit_score)}${score(a.intent_score)}</a>`).join("") || `<div class="s">No leads yet. Ask above or <a href="#/leads">add companies</a>.</div>`}</div>
      </div>
      <div class="stack" style="display:grid;gap:16px;align-content:start">
        ${setup.length ? `<div class="card"><div class="card-head">${icon("checkCircle")}Get set up</div><div class="list">${setup.map(([ic, t, s, href]) => `<a href="${href}"><span class="logo">${icon(ic, "sm")}</span><div class="grow"><div style="font-weight:550">${t}</div><div class="s">${s}</div></div>${icon("chevron", "sm")}</a>`).join("")}</div></div>` : ""}
        <div class="card"><div class="card-head">${icon("activity")}Recent agent runs<div class="actions"><a class="btn ghost sm" href="#/activity">View all</a></div></div>
          <div class="list">${jobs.slice(0, 5).map((j) => `<a href="#/activity" data-job="${j.id}"><div class="grow"><div style="font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.title)}</div><div class="s">${ago(j.created_at)}${j.cost_usd ? ` · $${Number(j.cost_usd).toFixed(2)}` : ""}</div></div>${j.status === "running" ? '<span class="spin" style="color:var(--primary)"></span>' : badge(j.status)}</a>`).join("") || '<div class="s">No runs yet.</div>'}</div></div>
      </div>
    </div></div>`;
  const run = async () => {
    const prompt = $("#ask").value.trim();
    if (!prompt) return $("#ask").focus();
    try { const job = await startJob("custom", { prompt }, { quiet: true }); state.activeJob = job.id; location.hash = "#/activity"; } catch (e) { fail(e); }
  };
  $("#ask-go").onclick = run;
  wireEnhance($("#ask-enhance"), $("#ask"));
  $("#ask").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); run(); } };
  $$("[data-suggest]").forEach((b) => (b.onclick = () => { $("#ask").value = b.dataset.suggest; $("#ask").focus(); }));
  $$("[data-open]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); openAccount(a.dataset.open); }));
  $$("[data-job]").forEach((a) => (a.onclick = () => { state.activeJob = Number(a.dataset.job); }));
};

// ── Business profile ───────────────────────────────────────────────────
const BRAIN_TABS = [["company", "Company & offer", "building"], ["icp", "Ideal customer", "target"], ["personas", "Personas", "users"], ["voice", "Voice & rules", "mail"]];
PAGES.business = async () => {
  const tab = state.brainTab || "company";
  if (tab === "steps") return stepsPage();
  const [brain, { proposals }] = await Promise.all([api("/api/brain"), api("/api/profile/proposals")]);
  if (state.brainReview && proposals.length) return proposalsPage(proposals);
  state.brainReview = false;
  const todos = Object.values(brain).reduce((n, b) => n + (b.todos || 0), 0);
  setTop("card", "Business profile", "what every agent reads first", `
    <button class="btn" id="ask-questions">${icon("sparkles")}Answer questions</button>
    <input type="text" id="site" placeholder="yourcompany.com" style="width:190px;height:32px" aria-label="Your website">
    <button class="btn" id="autofill">${icon("globe")}Draft from website</button>
    <button class="btn primary" id="save-brain">Save</button>`);
  main.innerHTML = `
    ${brainTabs(tab, brain)}
    <div class="page" style="max-width:980px">
      ${proposals.length ? `<div class="callout green" style="margin-bottom:14px">${icon("sparkles")}<div style="flex:1"><b>Suggested changes are ready</b> for ${proposals.map((p) => esc(p.label)).join(", ")}. Nothing is saved until you check them.</div><button class="btn sm primary" id="open-proposals">Review changes</button></div>` : ""}
      <div class="callout blue" style="margin-bottom:14px">${icon("info")}<div>${todos ? `${plural(todos, "TODO")} left. <b>Answer questions</b> asks only what's missing and drafts the files for you to check, or replace each <b>TODO</b> here yourself.` : "Your profile is complete."} Agents quote your proof exactly and never invent their own.</div></div>
      <div class="card"><textarea id="brain-text" spellcheck="true" aria-label="${esc(tab)}" style="min-height:520px;border:0;box-shadow:none;font:13px/1.7 var(--mono);padding:18px 20px;border-radius:10px">${esc(brain[tab].content)}</textarea></div>
    </div>`;
  $$("[data-tab]").forEach((b) => (b.onclick = () => { state.brainTab = b.dataset.tab; render(); }));
  $("#save-brain").onclick = async () => {
    try {
      const r = await api(`/api/brain/${tab}`, { method: "PUT", body: { content: $("#brain-text").value } });
      toast(r.complete ? "Saved" : "Saved. Some TODOs are still open.");
      refreshOverview(); render();
    } catch (e) { fail(e); }
  };
  $("#autofill").onclick = async () => {
    const website = $("#site").value.trim();
    if (!website) { $("#site").focus(); return toast("Enter your website first.", "error"); }
    try { await startJob("autofill", { website }); } catch (e) { fail(e); }
  };
  $("#ask-questions").onclick = () => profileQuestions().catch(fail);
  if ($("#open-proposals")) $("#open-proposals").onclick = () => { state.brainReview = true; render(); };
};

// Answer questions: one at a time, in plain words. The answers go to an agent that suggests the profile files.
async function profileQuestions() {
  const { questions: all, missing } = await api("/api/profile/questions");
  const answers = (state.profileAnswers = state.profileAnswers || {});
  let at = 0;
  modal({
    title: "Tell us what you offer", art: "sparkles", wide: true, confirm: "Fill my profile",
    intro: `Six questions, in your own words; rough is fine and you can skip any. An agent turns your answers into your business profile${missing.length ? ` and fills whichever of your ${plural(missing.length, "open TODO")} they cover` : ""}. You check every file before anything is saved.`,
    body: `<div class="qa">
      <div class="qa-progress"><span data-qa-count></span><div class="meter"><i data-qa-meter></i></div></div>
      <label class="field qa-field"><span data-qa-question class="qa-question"></span><span data-qa-help class="help"></span>
        <textarea data-qa-answer rows="6"></textarea></label>
      <div class="qa-nav"><button type="button" class="btn sm" data-qa-back>${icon("chevron", "sm flip")}Back</button><span class="grow"></span>
        <span class="help" data-qa-kbd>${isMac ? "⌘" : "Ctrl"}+Enter for next</span>
        <button type="button" class="btn sm" data-qa-next>Next${icon("chevron", "sm")}</button></div>
    </div>`,
    onConfirm: async () => {
      keep();
      const list = all.filter((q) => (answers[q.id] || "").trim()).map((q) => ({ id: q.id, question: `${q.question} (${q.help})`, answer: answers[q.id] }));
      if (!list.length) throw new Error("Answer at least one question first.");
      try {
        await startJob("profile", { answers: list }, { quiet: true });
      } catch (e) {
        if (e === cancelled) toast("Your answers are kept. Connect an agent, then click Fill my profile again.", "error", 7000);
        throw e;  // the answers stay in state.profileAnswers for next time
      }
      state.profileAnswers = {};
      toast(`The agent is filling your profile, usually in a minute or two. <b>Review changes</b> appears here when it's done. <a href="#/activity">View run</a>`, "ok", 8000);
      render();
    },
  });
  const root = $("#modal-root");
  const box = $("[data-qa-answer]", root);
  const keep = () => { answers[all[at].id] = box.value; };
  const show = () => {
    const q = all[at];
    $("[data-qa-count]", root).textContent = `Question ${at + 1} of ${all.length}`;
    $("[data-qa-meter]", root).style.width = `${Math.round(((at + 1) / all.length) * 100)}%`;
    $("[data-qa-question]", root).textContent = q.question;
    $("[data-qa-help]", root).textContent = q.help;
    box.placeholder = q.placeholder || "Leave empty to skip";
    box.value = answers[q.id] || "";
    $("[data-qa-back]", root).disabled = at === 0;
    $("[data-qa-next]", root).disabled = at === all.length - 1;
    nextLabel();
    box.focus();
  };
  const nextLabel = () => { $("[data-qa-next]", root).innerHTML = `${box.value.trim() ? "Next" : "Skip"}${icon("chevron", "sm")}`; };
  const go = (step) => { keep(); at = Math.max(0, Math.min(all.length - 1, at + step)); show(); };
  $("[data-qa-back]", root).onclick = () => go(-1);
  $("[data-qa-next]", root).onclick = () => go(1);
  box.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (at < all.length - 1) go(1); else $("[data-ok]", root).click(); } };
  box.oninput = () => { keep(); nextLabel(); };
  show();
}

// Line-level before/after, so the user sees exactly what the agent changed.
function diffLines(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push([" ", a[i]]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(["-", a[i++]]);
    else out.push(["+", b[j++]]);
  }
  while (i < n) out.push(["-", a[i++]]);
  while (j < m) out.push(["+", b[j++]]);
  return out;
}

function proposalsPage(proposals) {
  setTop("card", "Business profile", "suggested changes", `<button class="btn" id="back-profile">${icon("chevron", "sm flip")}Back to profile</button>`);
  main.innerHTML = `<div class="page" style="max-width:1180px">
    <div class="callout blue" style="margin-bottom:14px">${icon("info")}<div>Green lines are added and red lines are removed. Edit the suggestion if you like, then <b>Save</b> each file. Nothing changes until you do.</div></div>
    ${proposals.map((p) => {
      const lines = diffLines(p.before.trimEnd(), p.after.trimEnd());
      const added = lines.filter((l) => l[0] === "+").length, removed = lines.filter((l) => l[0] === "-").length;
      return `<div class="card proposal" data-file="${esc(p.file)}" style="margin-bottom:14px">
        <div class="card-head">${icon("file", "sm")}${esc(p.label)}
          <span class="proposal-meta">${p.unchanged ? "no changes" : `+${added} −${removed} lines`} · TODOs ${p.todos_before} → ${p.todos_after}</span>
          <div class="actions"><button class="btn sm" data-p-edit>${icon("edit", "sm")}Edit</button><button class="btn sm" data-p-discard>Discard</button><button class="btn sm primary" data-p-save>${icon("check", "sm")}Save</button></div></div>
        <div class="card-body">
          <pre class="diff" data-p-diff>${lines.map(([k, t]) => `<span class="${k === "+" ? "ins" : k === "-" ? "del" : ""}">${k === " " ? "  " : k + " "}${esc(t) || " "}</span>`).join("")}</pre>
          <textarea data-p-text hidden spellcheck="true" aria-label="Suggested ${esc(p.label)}">${esc(p.after)}</textarea>
        </div></div>`;
    }).join("")}</div>`;
  $("#back-profile").onclick = () => { state.brainReview = false; render(); };
  $$(".proposal").forEach((card) => {
    const file = card.dataset.file, text = $("[data-p-text]", card);
    $("[data-p-edit]", card).onclick = () => {
      text.hidden = !text.hidden; $("[data-p-diff]", card).hidden = !text.hidden;
      if (!text.hidden) { text.style.height = `${Math.min(900, text.scrollHeight + 4)}px`; text.focus(); }
    };
    $("[data-p-save]", card).onclick = async () => {
      try {
        const r = await api(`/api/profile/proposals/${file}`, { method: "POST", body: { content: text.value } });
        toast(r.complete ? "Saved. That file is complete." : "Saved. Some TODOs are still open.");
        refreshOverview(); render();
      } catch (e) { fail(e); }
    };
    $("[data-p-discard]", card).onclick = async () => {
      try { await api(`/api/profile/proposals/${file}`, { method: "DELETE" }); toast("Suggestion discarded."); render(); } catch (e) { fail(e); }
    };
  });
}

function brainTabs(tab, brain) {
  return `<div class="tabs" role="tablist">${BRAIN_TABS.map(([k, label, ic]) => `<button role="tab" data-tab="${k}" class="${k === tab ? "active" : ""}" aria-selected="${k === tab}">${icon(ic, "sm")}${esc(label)}${!brain ? "" : brain[k].complete ? badge("done", "Done", false) : badge("guessed", `${brain[k].todos} to fill`, false)}</button>`).join("")}
    <button role="tab" data-tab="steps" class="${tab === "steps" ? "active" : ""}" aria-selected="${tab === "steps"}">${icon("file", "sm")}Email steps</button></div>`;
}

// Fill {placeholders} the same way the server does, for the live preview.
function fillTemplate(text, values) {
  return (text || "").replace(/\{([a-z_][a-z0-9_]*)\}/g, (m, key) => (key in values ? values[key] || `[${key}]` : `⟨${key}: the AI writes this⟩`));
}

async function stepsPage() {
  const { steps, placeholders, sample, style, deck_pdf, ask } = await api("/api/templates");
  const values = sample ? sample.values : Object.fromEntries(Object.keys(placeholders).map((k) => [k, `[${k}]`]));
  setTop("card", "Business profile", "what every agent reads first", `<button class="btn primary" id="save-steps">Save</button>`);
  main.innerHTML = `
    ${brainTabs("steps", null)}
    <div class="page" style="max-width:980px">
      <div class="card" style="margin-bottom:14px">
        <div class="card-head">${icon("mail", "sm")}Email style<span style="font-weight:400;color:var(--text-2);margin-left:6px">how the writer opens with every lead</span></div>
        <div class="card-body"><div class="styles" role="radiogroup" aria-label="Email style">
          ${[["idea_menu", "Idea menu", "Three ideas made for them. They reply with one letter.",
              "Hi Omar,\n\nLumen's trial sends one welcome email, then nothing. Three things I could write for you:\nA) A five-email onboarding sequence\nB) A day-12 upgrade email\nC) A win-back email for lapsed trials\n\nWhich one should I start with?"],
             ["personal_pitch", "Personal pitch + deck", "The gap you noticed, the exact offer, a deck made for them with a sample inside, one easy ask.",
              "Hi Omar,\n\nLumen's 14-day trial sends one welcome email and then nothing, while your pricing page says most teams decide in their first week.\n\nBrightline writes onboarding sequences for SaaS trials, so new teams reach their first win before they forget the tab.\n\nI've attached a short deck for Lumen with the first three subject lines.\n\nWould this help before the next cohort?"]]
            .map(([key, name, about, sampleText]) => `<label class="style-opt ${style === key ? "on" : ""}">
              <span class="style-top"><input type="radio" name="email-style" value="${key}" ${style === key ? "checked" : ""}><b>${name}</b></span>
              <span class="style-about">${esc(about)}</span>
              <pre class="style-sample">${esc(sampleText)}</pre></label>`).join("")}
        </div>
        ${!deck_pdf ? `<p class="help" style="margin:10px 0 0">${icon("alert", "sm")} Personal pitch attaches a PDF deck, which needs Chrome or Edge installed. Without one, the writer leaves the deck line out.</p>` : ""}
        <p class="help" style="margin:10px 0 0">With personal pitch, the writer builds the deck before writing and attaches it; an email that says "attached" can't be approved or sent unless the deck really is.</p></div>
      </div>
      <div class="card" style="margin-bottom:14px">
        <div class="card-head">${icon("reply", "sm")}The ask<span style="font-weight:400;color:var(--text-2);margin-left:6px">how every first email ends</span></div>
        <div class="card-body"><div class="seg asks" role="radiogroup" aria-label="The ask">
          ${[["interest", "Is it useful?", "Would this help before the launch?"], ["call", "A short call", "Would a short call this week help?"], ["sample", "Make the first piece", "Want me to make the first 30 seconds so you can see it?"]]
            .map(([key, name, line]) => `<button type="button" data-ask="${key}" class="${ask === key ? "active" : ""}" aria-pressed="${ask === key}" title="${esc(line)}">${esc(name)}</button>`).join("")}
        </div>
        <p class="help" style="margin:10px 0 0" data-ask-line></p></div>
      </div>
      <div class="callout blue" style="margin-bottom:14px">${icon("info")}<div>For each step, let the AI write a fresh email (with an extra instruction if you like) or use <b>your own template</b>. Templates fill in the lead's details; any <code>{name}</code> that isn't listed below, like <code>{personal_line}</code>, is written by the AI as one sourced sentence. Signature and opt-out line are added at send time.</div></div>
      ${steps.map((t) => `
      <div class="card step-card" data-step="${t.step}" style="margin-bottom:14px">
        <div class="card-head">${icon("mail", "sm")}Step ${t.step} · ${esc(t.name)}
          <div class="actions"><div class="seg" role="radiogroup" aria-label="Who writes step ${t.step}">
            <button type="button" data-mode="ai" class="${t.mode === "ai" ? "active" : ""}" aria-pressed="${t.mode === "ai"}">AI writes it</button>
            <button type="button" data-mode="fixed" class="${t.mode === "fixed" ? "active" : ""}" aria-pressed="${t.mode === "fixed"}">My template</button>
          </div></div></div>
        <div class="card-body">
          <div class="mode-ai" ${t.mode === "fixed" ? "hidden" : ""}>
            <label class="field">Extra instruction <span class="help">Optional. Added on top of your Voice & rules for this step only.</span>
              <textarea data-k="instruction" rows="2" placeholder="${t.step === 1 ? "e.g. Mention we've made 40+ launch videos for SaaS teams" : t.step === 2 ? "e.g. Include a one-line case study from company.md" : "e.g. Keep it to two sentences"}">${esc(t.instruction || "")}</textarea></label>
          </div>
          <div class="mode-fixed" ${t.mode === "fixed" ? "" : "hidden"}>
            ${t.step === 1 ? `<label class="field">Subject<input type="text" data-k="subject" value="${esc(t.subject || "")}" placeholder="ideas for {company}"></label>` : `<p class="help" style="margin:0 0 10px">Sent as a reply in the same thread, so it keeps step 1's subject.</p>`}
            <label class="field">Body<textarea data-k="body" rows="8" style="font:13px/1.6 var(--mono)" placeholder="${t.step === 1 ? "Hi {first_name},\n\n{personal_line}\n\nThree things I could make for {company}:\n{ideas}\n\nWhich one should I start with?" : "Hi {first_name}, ..."}">${esc(t.body || "")}</textarea></label>
            <div class="ph-chips">${Object.entries(placeholders).map(([k, d]) => `<button type="button" class="ph" data-ph="${k}" title="${esc(d)}">{${k}}</button>`).join("")}<button type="button" class="ph custom" data-ph="personal_line" title="Not a lead field: the AI writes one sourced sentence here">{personal_line}</button></div>
            <div class="step-preview"><div class="label">${icon("mail", "sm")}Preview${sample ? ` with ${esc(sample.who)}` : " (no leads yet, so showing field names)"}</div><div class="pv-subject"></div><pre class="pv-body"></pre></div>
          </div>
        </div>
      </div>`).join("")}
    </div>`;
  $$("[data-tab]").forEach((b) => (b.onclick = () => { state.brainTab = b.dataset.tab; render(); }));
  $$('input[name="email-style"]').forEach((r) => (r.onchange = async () => {
    try {
      await api("/api/settings", { method: "PUT", body: { EMAIL_STYLE: r.value } });
      $$(".style-opt").forEach((l) => l.classList.toggle("on", l.contains(r)));
      toast(r.value === "personal_pitch" ? "Personal pitch on: new drafts open with the gap you noticed and attach a deck made for them."
        : "Idea menu on: new drafts offer three ideas to pick from.");
    } catch (e) { fail(e); }
  }));
  const ASK_NOTES = {
    interest: "e.g. “Would this help before the launch?” The easiest yes for a stranger: data from 300,000+ cold emails shows interest asks book about twice as many meetings as asking for a call.",
    call: "e.g. “Would a short call this week help?” A bigger ask for someone who doesn't know you yet.",
    sample: "e.g. “Want me to draft the first one so you can see it?” Offers the smallest first project from your Offers.",
  };
  const askLine = (key) => { $("[data-ask-line]").textContent = ASK_NOTES[key] || ""; };
  askLine(ask);
  $$("[data-ask]").forEach((b) => (b.onclick = async () => {
    try {
      await api("/api/settings", { method: "PUT", body: { EMAIL_ASK: b.dataset.ask } });
      $$("[data-ask]").forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
      askLine(b.dataset.ask);
      toast("Saved. New first emails end with this ask.");
    } catch (e) { fail(e); }
  }));
  const preview = (card) => {
    const subj = $('[data-k="subject"]', card);
    $(".pv-subject", card).textContent = subj ? fillTemplate(subj.value, values) : "";
    $(".pv-body", card).textContent = fillTemplate($('[data-k="body"]', card).value, values) || "Write your template above.";
  };
  $$(".step-card").forEach((card) => {
    $$("[data-mode]", card).forEach((b) => (b.onclick = () => {
      $$("[data-mode]", card).forEach((x) => { x.classList.toggle("active", x === b); x.setAttribute("aria-pressed", x === b); });
      $(".mode-ai", card).hidden = b.dataset.mode !== "ai";
      $(".mode-fixed", card).hidden = b.dataset.mode !== "fixed";
    }));
    let last = $('[data-k="body"]', card);
    $$("input[data-k], textarea[data-k]", card).forEach((el) => {
      el.addEventListener("focus", () => { if (el.dataset.k !== "instruction") last = el; });
      el.addEventListener("input", () => preview(card));
    });
    $$("[data-ph]", card).forEach((b) => (b.onclick = () => {
      const el = last, tag = `{${b.dataset.ph}}`, at = el.selectionStart ?? el.value.length;
      el.value = el.value.slice(0, at) + tag + el.value.slice(el.selectionEnd ?? at);
      el.focus(); el.selectionStart = el.selectionEnd = at + tag.length; preview(card);
    }));
    preview(card);
  });
  $("#save-steps").onclick = async () => {
    try {
      for (const card of $$(".step-card")) {
        const val = (k) => ($(`[data-k="${k}"]`, card) || {}).value || "";
        await api(`/api/templates/${card.dataset.step}`, { method: "PUT", body: {
          mode: $("[data-mode].active", card).dataset.mode, subject: val("subject"), body: val("body"), instruction: val("instruction") } });
      }
      toast("Saved. The writer uses these for every new draft.");
    } catch (e) { fail(e); }
  };
}

function regionChip(region) {
  return region ? ` <span class="region-chip" title="${esc(region.label)}: ${esc(region.rule)}">${esc(region.code)}</span>` : "";
}

// One paid BetterContact lookup per click, with the cost stated up front.
function wireVerify(root, after) {
  $$("[data-verify]", root).forEach((b) => (b.onclick = () => modal({
    title: "Verify this email with BetterContact?", art: "checkCircle",
    intro: "BetterContact checks many email providers for this person. It charges your BetterContact credits only if it finds a usable address; not-found costs nothing. This can take up to two minutes.",
    confirm: "Verify",
    onConfirm: async () => {
      toast("Checking with BetterContact…");
      try {
        const r = await api(`/api/contacts/${b.dataset.verify}/verify`, { method: "POST" });
        const left = r.credits_left != null ? ` ${r.credits_left} credits left.` : "";
        if (!r.done) toast(r.note);
        else if (r.verified) toast(`Verified: ${r.email}.${left}`);
        else toast(`No verified email found (${String(r.status).replace(/_/g, " ")}). Nothing was charged for that.${left}`, "error");
        after();
      } catch (e) { fail(e); }
    },
  })));
}

// ── Leads ──────────────────────────────────────────────────────────────
PAGES.leads = async () => {
  const status = state.leadStatus || "";
  const q = state.leadQuery || "";
  const { accounts } = await api(`/api/accounts?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);
  state.selected = new Set([...state.selected].filter((d) => accounts.some((a) => a.domain === d)));
  const statuses = ["", "new", "researched", "ready", "contacted", "replied", "meeting", "won", "lost", "disqualified"];
  setTop("building", "Leads", "", `
    <button class="btn" id="import">${icon("upload")}Import CSV</button>
    <button class="btn" id="add">${icon("plus")}Add companies</button>
    <button class="btn primary" id="find">${icon("sparkles")}Find buyers</button>`);
  const filtered = Boolean(status || q);
  main.innerHTML = `
    <div class="toolbar">
      <select id="status" aria-label="Stage">${statuses.map((s) => `<option value="${s}" ${s === status ? "selected" : ""}>${s ? cap(s) : "All companies"}</option>`).join("")}</select>
      <div class="input-icon">${icon("search")}<input type="search" id="q" placeholder="Search companies or signals" value="${esc(q)}" aria-label="Search"></div>
      <div class="right">${plural(accounts.length, "company", "companies")}<button class="btn sm" id="sources">${icon("activity", "sm")}Sources</button></div>
    </div>
    <div id="bulk"></div>
    ${accounts.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr>
        <th><input type="checkbox" id="all" aria-label="Select all"></th>
        <th><span class="h">${icon("building", "sm")}Company</span></th>
        <th title="Match with your ideal customer, out of 10"><span class="h">${icon("target", "sm")}Fit</span></th>
        <th title="Strength and recency of buying signals, out of 10"><span class="h">${icon("zap", "sm")}Intent</span></th>
        <th><span class="h">${icon("sparkles", "sm")}Why now</span></th>
        <th><span class="h">${icon("users", "sm")}People</span></th>
        <th><span class="h">${icon("tag", "sm")}Stage</span></th>
        <th class="col-upd"><span class="h">${icon("clock", "sm")}Updated</span></th>
      </tr></thead>
      <tbody>${accounts.map((a) => `
        <tr class="click ${state.selected.has(a.domain) ? "selected" : ""}" data-domain="${esc(a.domain)}">
          <td data-stop><input type="checkbox" data-sel="${esc(a.domain)}" ${state.selected.has(a.domain) ? "checked" : ""} aria-label="Select ${esc(a.name || a.domain)}"></td>
          <td><div class="company">${logo(a.domain, a.name)}<div style="min-width:0"><div class="name">${esc(a.name || a.domain)}${a.feedback === "good" ? ` <span class="fb-mark good" title="You marked this a good fit">${icon("check", "sm")}</span>` : a.feedback === "bad" ? ` <span class="fb-mark bad" title="You marked this not a fit">${icon("x", "sm")}</span>` : ""}${regionChip(a.region)}</div>${a.name ? `<div class="domain">${siteLabel(a.domain)}</div>` : ""}</div></div></td>
          <td>${score(a.fit_score)}</td>
          <td>${score(a.intent_score)}</td>
          <td class="wrap">${a.why_now ? esc(a.why_now) : '<span style="color:var(--text-3)">Not researched yet</span>'}</td>
          <td>${a.contacts ? `<span class="row" style="display:inline-flex;gap:6px;align-items:center">${plural(a.contacts, "person", "people")}${a.drafts_to_review ? ` ${badge("drafted", `${a.drafts_to_review} to review`, false)}` : ""}</span>` : '<span style="color:var(--text-3)">–</span>'}</td>
          <td>${badge(a.status)}</td>
          <td class="col-upd" style="color:var(--text-2)">${ago(a.updated_at)}</td>
        </tr>`).join("")}</tbody>
    </table></div>` : `
    <div class="empty"><div class="art">${icon(filtered ? "search" : "building")}</div>
      <h3>${filtered ? "No matches" : "No leads yet"}</h3>
      <p>${filtered ? "Try a different search or stage." : "Describe who you're after and the agents find companies with a reason to buy now. Or bring a list you already have."}</p>
      ${filtered ? "" : `<div class="actions" style="justify-content:center"><button class="btn primary" data-act="find">${icon("sparkles")}Find buyers</button><button class="btn" data-act="add">${icon("plus")}Add companies</button><button class="btn" data-act="import">${icon("upload")}Import CSV</button></div>`}
    </div>`}`;
  const renderBulk = () => {
    const n = state.selected.size;
    $("#bulk").innerHTML = n ? `
      <div class="selbar"><b>${n} selected</b>
        <button class="btn sm" data-bulk="research">${icon("sparkles", "sm")}Research & write</button>
        <button class="btn sm" data-bulk="write">${icon("mail", "sm")}Write emails</button>
        <button class="btn sm" data-bulk="emails">${icon("search", "sm")}Find published emails</button>
        <button class="btn sm" data-bulk="deck">${icon("file", "sm")}Build decks</button>
        <button class="btn sm danger" data-bulk="disqualify">${icon("ban", "sm")}Disqualify</button>
        <button class="btn sm ghost" data-bulk="clear">Clear</button></div>` : "";
    $$("[data-bulk]").forEach((b) => (b.onclick = () => bulkLeads(b.dataset.bulk)));
  };
  renderBulk();
  $("#q").oninput = debounce((e) => { state.leadQuery = e.target.value; render(); }, 350);
  $("#status").onchange = (e) => { state.leadStatus = e.target.value; render(); };
  $("#find").onclick = findBuyersModal; $("#add").onclick = addCompaniesModal; $("#import").onclick = importModal;
  $("#sources").onclick = sourcesModal;
  $$("[data-act]").forEach((b) => (b.onclick = { find: findBuyersModal, add: addCompaniesModal, import: importModal }[b.dataset.act]));
  $$("[data-sel]").forEach((c) => (c.onchange = () => { c.checked ? state.selected.add(c.dataset.sel) : state.selected.delete(c.dataset.sel); c.closest("tr").classList.toggle("selected", c.checked); renderBulk(); }));
  const all = $("#all");
  if (all) all.onchange = () => { $$("[data-sel]").forEach((c) => { c.checked = all.checked; c.closest("tr").classList.toggle("selected", all.checked); all.checked ? state.selected.add(c.dataset.sel) : state.selected.delete(c.dataset.sel); }); renderBulk(); };
  $$("tr.click").forEach((tr) => (tr.onclick = (e) => { if (!e.target.closest("[data-stop]")) openAccount(tr.dataset.domain); }));
  if (q) { const input = $("#q"); input.focus(); input.setSelectionRange(q.length, q.length); }
};

async function bulkLeads(action) {
  const domains = [...state.selected];
  try {
    if (action === "clear") { state.selected.clear(); return render(); }
    if (action === "disqualify") {
      for (const d of domains) await api(`/api/accounts/${encodeURIComponent(d)}/status`, { method: "POST", body: { status: "disqualified" } });
      toast(`Disqualified ${plural(domains.length, "company", "companies")}`);
    } else {
      await startJob(action, { domains });
    }
    state.selected.clear(); render();
  } catch (e) { fail(e); }
}

async function getSuggestions() {
  try { return await api("/api/suggestions"); } catch { return { suggestions: [], missing: null }; }
}

function suggestionBlock(sug) {
  if (sug.suggestions.length) {
    return `<div class="field" style="gap:8px"><span style="display:flex;align-items:center;gap:6px;font-weight:500">${icon("sparkles", "sm")}Suggested from your business profile</span>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${sug.suggestions.map((x, i) => `<button type="button" class="suggest" data-sugg="${i}" title="${esc(x.query)}">${esc(x.label)}</button>`).join("")}</div></div>`;
  }
  return sug.missing ? `<div class="callout blue">${icon("info")}<div>${esc(sug.missing)} <a href="#/business" data-close-modal>Open Business profile</a></div></div>` : "";
}

async function sourcesModal() {
  const { sources, learning } = await api("/api/sources");
  const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
  const learningNote = learning ? `<div class="callout blue" style="margin-bottom:12px">${icon("info")}<div><b>Still learning.</b> With only a few replies and verdicts so far, searches follow your business profile. Mark leads good or not a fit on the Leads page and the scout starts finding more like your best ones.</div></div>` : "";
  modal({
    title: "Where your leads come from", art: "activity", wide: true, confirm: null, cancel: "Close",
    intro: "Which sources produced leads you liked and that replied. The scout reads this and leans on what works.",
    body: learningNote + (sources.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th style="padding-left:12px;width:auto;border-right:1px solid var(--border)">Source</th><th>Leads</th><th>Good / not a fit</th><th>Contacted</th><th>Replied</th><th>Reply rate</th><th>Meetings</th></tr></thead>
      <tbody>${sources.map((r) => `<tr><td style="padding-left:12px;width:auto;border-right:1px solid var(--border)"><b>${esc(r.source)}</b></td>
        <td>${r.leads}</td><td>${r.good ? `<span style="color:var(--green)">${r.good}</span>` : 0} / ${r.bad ? `<span style="color:var(--red)">${r.bad}</span>` : 0}</td>
        <td>${r.contacted}</td><td>${r.replied}</td><td>${pct(r.reply_rate)}</td><td>${r.meetings}</td></tr>`).join("")}</tbody></table></div>`
      : `<p style="color:var(--text-2)">No leads yet.</p>`),
  });
}

async function findBuyersModal() {
  const [sug, brain] = await Promise.all([getSuggestions(), api("/api/brain").catch(() => ({}))]);
  const first = sug.suggestions[0]?.query || "";
  // A vague profile gives vague leads: say which parts are still blank before the search starts.
  const gaps = Object.entries(brain).filter(([, f]) => f && f.todos > 0).map(([name, f]) => `${name} (${f.todos})`);
  const gapNote = gaps.length ? `<div class="callout">${icon("alert")}<div><b>Your business profile has gaps:</b> ${esc(gaps.join(", "))} still to fill in. Agents find and judge leads from it, so blanks mean vaguer leads. <a href="#/business" data-close-modal>Fill them in</a> first for better results.</div></div>` : "";
  modal({
    title: "Find buyers", art: "sparkles",
    intro: "Agents find companies with a reason to buy now, research them, find the right people, build a deck for each and draft emails for your review.",
    confirm: "Start search",
    body: `
      ${gapNote}
      ${suggestionBlock(sug)}
      <label class="field">Who are you looking for?<span class="help">${sug.suggestions.length ? "Pick a suggestion above, edit it, or write your own." : "Leave empty to use your business profile."}</span>
        <textarea id="f-focus" rows="3" placeholder="${esc(first || "Seed to Series A fintechs in India hiring their first sales rep")}">${esc(first)}</textarea>
        <span class="enhance-row"><button type="button" class="btn sm" id="f-enhance">${icon("zap", "sm")}Enhance</button><span class="help">Turns a short request into a precise brief from your business profile. Edit it before you start.</span></span></label>
      <div id="f-proof"></div>
      <label class="field">Number of companies<input type="number" id="f-count" min="1" max="50" value="10" style="width:100px"></label>
      <div class="callout blue">${icon("info")}<div>Uses free sources picked for your kind of customer: startup sites (Wellfound, BetaList, Product Hunt, F6S, YC, Hacker News), job boards, news, YouTube, LinkedIn, local listings, company registers and web search. Nothing is sent.</div></div>`,
    onConfirm: async (root) => { await startJob("find_buyers", { count: Number($("#f-count", root).value) || 10, focus: $("#f-focus", root).value }); },
  });
  wireEnhance($("#f-enhance"), $("#f-focus"), () => $("#f-count").value);
  // Which offer this search is for, and whether the profile has proof for it.
  const checkProof = debounce(async () => {
    const box = $("#f-proof");
    if (!box) return;
    try {
      const r = await api("/api/profile/offer-check", { method: "POST", body: { text: $("#f-focus")?.value || "" } });
      box.innerHTML = !r.has_offers ? `<div class="callout blue" style="margin-bottom:12px">${icon("info")}<div>Add your offers with <a href="#/business" data-close-modal>Answer questions</a> on Business profile, so Leadsmith knows which proof fits which offer.</div></div>`
        : !r.has_proof ? `<div class="callout" style="margin-bottom:12px">${icon("alert")}<div><b>No proof for “${esc(r.offer)}” in your profile.</b> The emails will claim no clients or results for it and sell the plan instead. Add proof on <a href="#/business" data-close-modal>Business profile</a> to make them stronger.</div></div>`
        : `<div class="help" style="margin:-4px 0 12px;font-size:12.5px;color:var(--text-2)">${icon("checkCircle", "sm")} Pitches <b>${esc(r.offer)}</b>, with this proof: ${esc(String(r.proof).slice(0, 140))}</div>`;
      $$("[data-close-modal]", box).forEach((a) => (a.onclick = () => { $("#modal-root").innerHTML = ""; }));
    } catch { box.innerHTML = ""; }
  }, 400);
  $("#f-focus").addEventListener("input", checkProof);
  checkProof();
  const root = $("#modal-root");
  $$("[data-sugg]", root).forEach((b) => (b.onclick = () => {
    const box = $("#f-focus", root);
    box.value = sug.suggestions[Number(b.dataset.sugg)].query;
    $$("[data-sugg]", root).forEach((x) => x.classList.toggle("active", x === b));
    box.focus();
  }));
  if (sug.suggestions.length) $("[data-sugg='0']", root)?.classList.add("active");
  $$("[data-close-modal]", root).forEach((a) => (a.onclick = () => (root.innerHTML = "")));
}

function addCompaniesModal() {
  modal({
    title: "Add companies", art: "plus", intro: "One per line: a website, a business name (for businesses without a website) or an email.", confirm: "Add companies",
    body: `<textarea id="a-domains" rows="7" placeholder="acme.com&#10;Sharma Sweets, Pune&#10;owner.bakery@gmail.com" aria-label="Companies"></textarea>
      <label class="check"><input type="checkbox" id="a-research" checked> Research them and draft emails now</label>`,
    onConfirm: async (root) => {
      const research = $("#a-research", root).checked;
      const domains = $("#a-domains", root).value;
      if (research && !(await ensureEngine())) throw cancelled;
      const r = await api("/api/accounts", { method: "POST", body: { domains, research } });
      toast(`Added ${plural(r.added.length, "company", "companies")}${r.skipped_suppressed.length ? `, skipped ${r.skipped_suppressed.length} on your do-not-contact list` : ""}${(r.skipped_duplicates || []).length ? `, skipped ${plural(r.skipped_duplicates.length, "repeat")} (${r.skipped_duplicates.slice(0, 2).map((d) => `${esc(d.domain)} is already ${esc(d.matches)}`).join("; ")}${r.skipped_duplicates.length > 2 ? "…" : ""})` : ""}`);
      render();
    },
  });
}

function importModal() {
  modal({
    title: "Import from CSV", art: "upload", intro: "From Apollo, Sales Navigator, Clay, your CRM or a spreadsheet.", confirm: "Import",
    body: `<input type="file" id="i-file" accept=".csv,text/csv" aria-label="CSV file">
      <div class="callout blue">${icon("info")}<div>Columns are matched by name: company, website or domain, first and last name (or name), title, email, linkedin. Businesses without a website and Gmail addresses are fine.</div></div>
      <label class="check"><input type="checkbox" id="i-research"> Research the imported companies and draft emails now</label>`,
    onConfirm: async (root) => {
      const file = $("#i-file", root).files[0];
      if (!file) throw new Error("Choose a CSV file.");
      const r = await api("/api/import", { method: "POST", body: { csv: await file.text() } });
      toast(`Imported ${plural(r.accounts, "company", "companies")} and ${plural(r.contacts, "person", "people")}${r.skipped ? `. Skipped ${plural(r.skipped, "row")} without a company domain` : ""}`);
      if ($("#i-research", root).checked && r.domains.length) await startJob("research", { domains: r.domains });
      render();
    },
  });
}

// ── record drawer ──────────────────────────────────────────────────────
function closeDrawer() { const d = $("#drawer"); d.hidden = true; d.innerHTML = ""; }

async function openAccount(domain) {
  const d = $("#drawer");
  d.hidden = false;
  d.innerHTML = `<div class="drawer-top"><span style="color:var(--text-2)">Loading…</span></div>`;
  try {
    const a = await api(`/api/accounts/${encodeURIComponent(domain)}`);
    const statuses = ["new", "researched", "ready", "contacted", "replied", "meeting", "won", "lost", "disqualified"];
    const prop = (ic, k, v) => `<div class="k">${icon(ic, "sm")}${k}</div><div>${v || '<span style="color:var(--text-3)">Empty</span>'}</div>`;
    d.innerHTML = `
      <div class="drawer-top">${icon("building")}<span style="font-weight:600">Company</span>
        <span style="margin-left:auto"></span>
        ${a.deck && a.deck.pdf_path ? `<a class="btn sm" href="/api/decks/${encodeURIComponent(a.domain)}" target="_blank">${icon("file", "sm")}Deck</a>` : ""}
        <button class="btn sm" data-deck-regen>${icon("file", "sm")}${a.deck ? "Regenerate deck" : "Make deck"}</button>
        <button class="btn sm primary" data-job="research">${icon("sparkles", "sm")}Research & write</button>
        <button class="btn ghost icon" data-x aria-label="Close">${icon("x")}</button></div>
      <div class="drawer-body">
        <div class="rec-head">${logo(a.domain, a.name, "lg")}<div><h2>${esc(a.name || a.domain)}</h2>${hasSite(a.domain) ? `<a href="https://${esc(a.domain)}" target="_blank" rel="noopener" style="display:inline-flex;gap:4px;align-items:center">${esc(a.domain)}${icon("external", "sm")}</a>` : '<span style="color:var(--text-2)">No website · researched from listings and social pages</span>'}</div></div>
        <div class="feedback-row">
          <span>Is this a good lead?</span>
          <button class="btn sm ${a.feedback === "good" ? "fb-on-good" : ""}" data-fb="good">${icon("check", "sm")}Good fit</button>
          <button class="btn sm ${a.feedback === "bad" ? "fb-on-bad" : ""}" data-fb="bad">${icon("x", "sm")}Not a fit</button>
          ${a.feedback_reason ? `<span class="fb-reason">“${esc(a.feedback_reason)}”</span>` : ""}
        </div>
        ${a.region ? `<div class="callout region-note" style="margin-top:14px">${icon("info")}<div><b>${esc(a.region.label)}.</b> ${esc(a.region.rule)}</div></div>` : ""}
        ${a.why_now ? `<div class="context">${icon("sparkles")}<div><b>Why now.</b> ${esc(a.why_now)}${a.angle ? `<br><b>Angle.</b> ${esc(a.angle)}` : ""}</div></div>` : ""}
        <div class="props">
          ${prop("tag", "Stage", `<select id="d-status" style="width:auto;height:28px;padding-top:0;padding-bottom:0" aria-label="Stage">${statuses.map((s) => `<option value="${s}" ${s === a.status ? "selected" : ""}>${cap(s)}</option>`).join("")}</select>`)}
          ${prop("target", "Fit", a.fit_score != null ? score(a.fit_score) : "")}
          ${prop("zap", "Intent", a.intent_score != null ? score(a.intent_score) : "")}
          ${prop("hash", "Industry", esc(a.industry || ""))}
          ${prop("users", "Employees", esc(a.employees || ""))}
          ${prop("pin", "Location", esc(a.location || ""))}
          ${prop("globe", "Source", esc(a.source || ""))}
        </div>
        ${a.deck && a.deck.error ? `<div class="callout" style="margin-top:14px">${icon("alert")}${esc(a.deck.error)}</div>` : ""}
        <div class="sect">${icon("sparkles", "sm")}Ideas offered <span class="n">${(a.ideas || []).length}</span><button class="btn sm" data-job="ideas" style="margin-left:auto">${icon("refresh", "sm")}${(a.ideas || []).length ? "New ideas" : "Write ideas"}</button></div>
        ${(a.ideas || []).length ? ideaCards(a.ideas, { showPick: true }) : '<div style="color:var(--text-2)">No ideas yet. The writer creates three when it drafts emails.</div>'}
        <div class="sect">${icon("file", "sm")}Research</div>
        ${a.research ? md(a.research) : `<div style="color:var(--text-2)">Not researched yet. Click Research & write.</div>`}
        <div class="sect">${icon("zap", "sm")}Signals <span class="n">${a.signals.length}</span></div>
        ${a.signals.length ? `<div class="feed">${a.signals.map((s) => `<div>${badge(s.type, null, false)}<div style="min-width:0"><div class="t">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</div><div class="s">${[s.detail, s.source, s.observed_at && day(s.observed_at)].filter(Boolean).map(esc).join(" · ")}</div></div></div>`).join("")}</div>` : '<div style="color:var(--text-2)">None saved yet.</div>'}
        <div class="sect">${icon("users", "sm")}People <span class="n">${a.contacts.length}</span><button class="btn sm" data-add-person style="margin-left:auto">${icon("plus", "sm")}Add person</button></div>
        ${a.contacts.length ? `<div class="feed">${a.contacts.map((c) => `<div>${avatar(fullName(c), "lg")}<div style="min-width:0;flex:1"><div class="t">${esc(fullName(c))} <span class="s">${esc(c.title || "")}</span></div>
          <div class="s">${c.email ? esc(c.email) : "No email"}${c.email && c.email_status === "public" && sourceUrl(c.notes) ? ` · found on ${sourceLink(c.notes)}` : c.email_status === "guessed" ? " · guessed from the company's email pattern" : ""}${c.linkedin_url ? ` · <a href="${esc(c.linkedin_url)}" target="_blank" rel="noopener">LinkedIn</a>` : ""}</div></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${c.email_status ? badge(c.email_status, `${cap(c.email_status)} email`, false) : ""}${badge(c.status)}${state.overview?.bettercontact && c.email_status !== "verified" && c.email_status !== "public" && c.last_name ? `<button class="btn sm" data-verify="${c.id}" title="Paid: BetterContact charges only if it finds a usable email">${icon("checkCircle", "sm")}Verify</button>` : ""}</div></div>`).join("")}</div>` : '<div style="color:var(--text-2)">Nobody yet.</div>'}
        ${a.contacts.some((c) => c.drafts.some((x) => x.status === "draft")) ? `<div style="margin-top:12px"><a class="btn primary sm" href="#/review" data-review="${a.contacts.find((c) => c.drafts.some((x) => x.status === "draft")).id}">${icon("inbox", "sm")}Review drafts</a></div>` : ""}
        ${a.events.length ? `<div class="sect">${icon("clock", "sm")}History</div><div class="feed">${a.events.map((e) => `<div><div class="s" style="width:56px;flex:none">${day(e.at)}</div><div>${esc(e.type)} <span class="s">${esc(e.detail || "")}</span></div></div>`).join("")}</div>` : ""}
        <div style="margin-top:28px"><button class="btn sm danger" data-suppress>${icon("ban", "sm")}Never contact ${esc(a.name || a.domain)}</button></div>
      </div>`;
    $("[data-x]", d).onclick = closeDrawer;
    wirePicks(d, () => openAccount(a.domain));
    wireVerify(d, () => openAccount(a.domain));
    $$("[data-fb]", d).forEach((b) => (b.onclick = () => {
      const verdict = b.dataset.fb;
      if (a.feedback === verdict) {  // clicking the active one clears it
        return api(`/api/accounts/${encodeURIComponent(a.domain)}/feedback`, { method: "POST", body: { verdict: null } }).then(() => { openAccount(a.domain); if (state.page === "leads") render(); });
      }
      modal({
        title: verdict === "good" ? "Good fit: why?" : "Not a fit: why?", art: verdict === "good" ? "check" : "x",
        intro: "Optional, but a reason teaches the agents the most. They read every verdict before looking for new leads.",
        body: `<input type="text" id="fb-reason" placeholder="${verdict === "good" ? "e.g. exactly the size and stage we sell to" : "e.g. too big, already has an in-house video team"}">`,
        confirm: verdict === "good" ? "Save: good fit" : "Save: not a fit",
        onConfirm: async (root) => {
          await api(`/api/accounts/${encodeURIComponent(a.domain)}/feedback`, { method: "POST", body: { verdict, reason: $("#fb-reason", root).value } });
          toast(verdict === "good" ? "Noted: the agents will look for more like this." : "Noted: removed from your active leads, and the agents will avoid this pattern.");
          openAccount(a.domain); if (state.page === "leads") render();
        },
      });
    }));
    $("#d-status", d).onchange = async (e) => {
      try { await api(`/api/accounts/${encodeURIComponent(a.domain)}/status`, { method: "POST", body: { status: e.target.value } }); toast("Stage updated"); if (state.page === "leads") render(); } catch (err) { fail(err); }
    };
    $$("[data-job]", d).forEach((b) => (b.onclick = async () => { try { await startJob(b.dataset.job, { domains: [a.domain] }); } catch (e) { fail(e); } }));
    const deckBtn = $("[data-deck-regen]", d);
    if (deckBtn) deckBtn.onclick = () => deckModal(a.domain, a.name, Boolean(a.deck));
    $("[data-add-person]", d).onclick = () => addPersonModal(a);
    const rv = $("[data-review]", d);
    if (rv) rv.onclick = () => { state.reviewTab = "draft"; state.reviewContact = Number(rv.dataset.review); };
    $("[data-suppress]", d).onclick = () => modal({
      title: `Never contact ${a.name || a.domain}?`, art: "ban", intro: "Adds the whole domain to your do-not-contact list and cancels its pending emails.", confirm: "Never contact", danger: true,
      onConfirm: async () => { await api(`/api/accounts/${encodeURIComponent(a.domain)}/suppress`, { method: "POST", body: {} }); toast("Added to your do-not-contact list"); closeDrawer(); render(); },
    });
  } catch (e) { d.innerHTML = `<div class="drawer-body"><div class="callout red">${icon("alert")}${esc(e.message)}</div></div>`; }
}

function addPersonModal(a) {
  modal({
    title: `Add a person at ${a.name || a.domain}`, art: "user", confirm: "Add person",
    intro: "Any email works, including a @gmail.com address you own for testing.",
    body: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <label class="field">First name<input type="text" id="p-first" autocomplete="off"></label>
        <label class="field">Last name<input type="text" id="p-last" autocomplete="off"></label>
      </div>
      <label class="field">Title<input type="text" id="p-title" placeholder="Head of Growth" autocomplete="off"></label>
      <label class="field">Email<input type="email" id="p-email" placeholder="name@gmail.com" autocomplete="off"></label>
      <label class="check"><input type="checkbox" id="p-write" checked> Draft an email sequence for them now</label>`,
    onConfirm: async (root) => {
      await api(`/api/accounts/${encodeURIComponent(a.domain)}/contacts`, { method: "POST", body: {
        first_name: $("#p-first", root).value, last_name: $("#p-last", root).value,
        title: $("#p-title", root).value, email: $("#p-email", root).value,
      } });
      toast("Person added");
      if ($("#p-write", root).checked) await startJob("write", { domains: [a.domain] });
      openAccount(a.domain);
      if (state.page === "leads") render();
    },
  });
}

// ── ideas (the menu a prospect picks from) ──────────────────────────────
// "…static images (https://www.producthunt.com/products/x)" -> "…static images · producthunt.com" (a link)
function sourcesAsLinks(text) {
  return esc(text).replace(/\s*\(?(https?:\/\/[^\s)]+)\)?/g, (_, url) => {
    let host = url;
    try { host = new URL(url.replace(/&amp;/g, "&")).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }
    return ` · <a href="${url}" target="_blank" rel="noopener">${host}</a>`;
  });
}

function ideaCards(ideas, { pickFor = null, showPick = false } = {}) {
  return `<div class="ideas-grid">${ideas.map((i) => `
    <div class="idea ${i.status === "picked" ? "picked" : ""}">
      <div class="idea-top"><span class="idea-letter">${esc(i.letter)}</span><b>${esc(i.title)}</b>${i.status === "picked" ? badge("approved", "Picked", false) : ""}</div>
      ${i.pitch ? `<div class="idea-pitch">${esc(i.pitch)}</div>` : ""}
      ${i.why ? `<div class="idea-why">${icon("zap", "sm")}<span>${sourcesAsLinks(i.why)}</span></div>` : ""}
      <div class="idea-foot">${i.format ? `<span class="badge">${esc(i.format)}</span>` : ""}
        ${showPick && i.status !== "picked" ? `<button class="btn sm" data-pick-idea="${i.id}" ${pickFor ? `data-pick-contact="${pickFor}"` : ""}>${icon("check", "sm")}Mark as picked</button>` : ""}</div>
    </div>`).join("")}</div>`;
}

function wirePicks(root, after) {
  $$("[data-pick-idea]", root).forEach((b) => (b.onclick = async () => {
    try {
      const r = await api(`/api/ideas/${b.dataset.pickIdea}/pick`, { method: "POST", body: { contact_id: b.dataset.pickContact || null } });
      toast(`Marked idea ${esc(r.picked.letter)} as picked: “${esc(r.picked.title)}”`);
      after?.();
    } catch (e) { fail(e); }
  }));
}

// ── Review: inbox + composer ───────────────────────────────────────────
PAGES.review = async () => {
  const tab = state.reviewTab;
  const { drafts, ideas } = await api(`/api/drafts?status=${tab}`);
  state.reviewIdeas = ideas || {};
  const groups = new Map();
  for (const d of drafts) {
    if (!groups.has(d.contact_id)) groups.set(d.contact_id, []);
    groups.get(d.contact_id).push(d);
  }
  if (!groups.has(state.reviewContact)) state.reviewContact = groups.keys().next().value ?? null;
  const passing = drafts.filter((d) => d.status === "draft" && (!d.lint || d.lint.ok) && d.email);
  setTop("inbox", "Review", "", tab === "draft" && passing.length ? `<button class="btn" id="approve-all">${icon("check")}Approve ${plural(passing.length, "clean email")}</button>` : "");
  const tabs = [["draft", "To review"], ["approved", "Approved"], ["rejected", "Rejected"], ["sent", "Sent"]];
  main.innerHTML = `
    <div class="split">
      <div class="queue">
        <div class="queue-tabs"><div class="seg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-rtab="${k}" class="${k === tab ? "active" : ""}" aria-selected="${k === tab}">${l}</button>`).join("")}</div></div>
        ${[...groups.values()].map((steps) => {
          const c = steps[0];
          const issues = steps.reduce((n, s) => n + (s.lint?.fails || 0), 0);
          const warns = steps.reduce((n, s) => n + (s.lint?.warnings || 0), 0);
          return `<div class="qitem ${c.contact_id === state.reviewContact ? "active" : ""}" data-contact="${c.contact_id}" tabindex="0" role="button">
            ${avatar(fullName(c), "lg")}
            <div class="who">${esc(fullName(c))}</div>
            <div>${issues ? badge("rejected", `${issues} to fix`, false) : warns ? badge("guessed", plural(warns, "tip"), false) : badge("approved", plural(steps.length, "email"), false)}</div>
            <div class="co">${logo(c.domain, c.company)}${esc(c.company || c.domain)}</div>
            <div class="subj">${esc((steps.find((s) => s.step === 1) || steps[0]).subject || (steps[0].body || "").slice(0, 60))}</div>
          </div>`;
        }).join("") || `<div class="empty" style="padding:48px 16px"><div class="art">${icon("inbox")}</div><h3>${tab === "draft" ? "All caught up" : "Nothing here"}</h3><p>${tab === "draft" ? "New sequences appear here when the agents finish writing." : ""}</p></div>`}
      </div>
      <div class="composer" id="composer"></div>
    </div>`;
  $$("[data-rtab]").forEach((b) => (b.onclick = () => { state.reviewTab = b.dataset.rtab; state.reviewContact = null; render(); }));
  $$(".qitem").forEach((el) => {
    const open = () => { state.reviewContact = Number(el.dataset.contact); $$(".qitem").forEach((q) => q.classList.toggle("active", q === el)); renderComposer(groups.get(state.reviewContact)); };
    el.onclick = open;
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
  const all = $("#approve-all");
  if (all) all.onclick = () => modal({
    title: `Approve ${plural(passing.length, "email")}?`, art: "check", intro: "Only emails without issues to fix are included. They wait on the Outreach page until you send them.", confirm: "Approve",
    onConfirm: async () => { const r = await api("/api/drafts/bulk", { method: "POST", body: { ids: passing.map((d) => d.id), action: "approve" } }); toast(`Approved ${plural(r.done.length, "email")}`); refreshOverview(); render(); },
  });
  renderComposer(groups.get(state.reviewContact));
};

function checksHtml(lint) {
  if (!lint) return "";
  const issues = lint.issues || [];
  const rows = issues.map((i) => `<div class="row ${i.level}">${icon(i.level === "FAIL" ? "x" : "alert", "sm")}<span>${esc(i.message)}</span></div>`).join("");
  return `${rows || `<div class="row OK">${icon("check", "sm")}<span>Reads clean: no spam triggers, AI phrases or formatting issues.</span></div>`}<div class="meta">${lint.words} words</div>`;
}

function renderComposer(steps) {
  const box = $("#composer");
  if (!box) return;
  if (!steps) { box.innerHTML = `<div class="empty"><div class="art">${icon("mail")}</div><h3>Select a person</h3><p>Their email sequence opens here.</p></div>`; return; }
  const c = steps[0];
  const stepKey = state.reviewStep[c.contact_id];
  const s = steps.find((x) => x.id === stepKey) || steps[0];
  const subject1 = (steps.find((x) => x.step === 1) || {}).subject || c.first_subject || "";
  const editable = s.status !== "sent";
  const pending = steps.filter((x) => x.status === "draft");
  box.innerHTML = `<div class="composer-inner">
    <div class="comp-head">${avatar(fullName(c), "lg")}
      <div><h2>${esc(fullName(c))}</h2><div class="meta">${esc(c.title || "")}${c.title ? " at" : ""} ${logo(c.domain, c.company)} ${esc(c.company || c.domain)}</div></div>
      <div class="actions"><button class="btn sm" data-open="${esc(c.domain)}">${icon("building", "sm")}Company</button>
        ${c.has_deck ? `<a class="btn sm" href="/api/decks/${encodeURIComponent(c.domain)}" target="_blank" rel="noopener">${icon("file", "sm")}View deck</a>`
          : `<button class="btn sm" data-deck-regen title="Write a deck made for this company">${icon("file", "sm")}Make deck</button>`}
        ${steps.some((x) => x.channel === "email" && x.kind !== "reply" && x.status !== "sent") ? `<button class="btn sm" data-use-template title="Rewrite this person's unsent emails from your saved email templates">${icon("edit", "sm")}Use my template</button>` : ""}
        ${pending.length > 1 ? `<button class="btn sm" data-approve-all>${icon("check", "sm")}Approve all ${pending.length}</button>` : ""}</div>
    </div>
    ${c.why_now ? `<div class="context">${icon("sparkles")}<div><b>Why now.</b> ${esc(c.why_now)}</div></div>` : '<div style="height:14px"></div>'}
    ${(() => {
      const ideas = (state.reviewIdeas || {})[c.domain] || [];
      return `<div class="ideas-block">
        <div class="ideas-head">${icon("sparkles", "sm")}<b>Ideas offered</b><span>${ideas.length ? "they reply with a letter, then you make it" : "no ideas yet for this company"}</span>
          <button class="btn sm" data-new-ideas style="margin-left:auto">${icon("refresh", "sm")}${ideas.length ? "New ideas" : "Write ideas"}</button></div>
        ${ideas.length ? ideaCards(ideas) : ""}
      </div>`;
    })()}
    ${c.has_deck ? `<div class="deck-strip">
      <div class="deck-strip-head">${icon("file", "sm")}<b>Deck for ${esc(c.company || c.domain)}</b><span>what they'll open with the first email</span>
        <button class="btn sm" data-deck-regen style="margin-left:auto">${icon("refresh", "sm")}Regenerate deck</button>
        <a class="btn sm ghost" href="/api/decks/${encodeURIComponent(c.domain)}" target="_blank" rel="noopener">${icon("external", "sm")}Open PDF</a></div>
      <iframe src="/api/decks/${encodeURIComponent(c.domain)}/preview?v=${encodeURIComponent(c.deck_updated || "")}" title="Deck pages for ${esc(c.company || c.domain)}" loading="lazy" tabindex="-1"></iframe>
    </div>` : ""}
    <div class="steps" role="tablist">${steps.map((x) => `<button role="tab" data-step="${x.id}" class="${x.id === s.id ? "active" : ""}" aria-selected="${x.id === s.id}">${x.kind === "reply" ? "Your reply" : x.channel === "linkedin" ? "LinkedIn note" : `Email ${x.step}`}<span class="day">${x.kind === "reply" ? "answer" : x.channel === "linkedin" ? "manual" : x.step === 1 ? "Day 0" : `Day ${x.send_after_days}`}</span>${x.status !== "draft" ? badge(x.status, null, false) : ""}</button>`).join("")}</div>
    <div class="mail" data-draft="${s.id}">
      ${s.channel === "email" ? `
        <div class="mail-row to-row"><span class="k">To</span><span class="chip-person" style="white-space:nowrap">${avatar(fullName(c))}${esc(fullName(c))}</span>
          <span class="to-view" style="display:contents"><span style="color:var(--text-2)">${esc(c.email || "no email")}</span>${c.email_status ? badge(c.email_status, c.email_status === "manual" ? "Entered by you" : `${cap(c.email_status)} email`, false) : ""}
            <button class="btn sm ghost" data-edit-email title="Change this person's email address">${c.email ? "Edit" : "Add email"}</button></span>
          <span class="to-edit" hidden><input type="email" data-email-input value="${esc(c.email || "")}" placeholder="name@company.com" aria-label="Email address">
            <button class="btn sm primary" data-email-save>Save</button><button class="btn sm" data-email-cancel>Cancel</button></span></div>
        ${c.email ? (() => {
          const extras = String(c.extra_emails || "").split(",").map((x) => x.trim()).filter(Boolean);
          return `<div class="mail-row also-row"><span class="k">Also to</span>
            <span class="also-list">${extras.map((e) => `<span class="also-chip">${esc(e)}<button class="also-x" data-extra-remove="${esc(e)}" title="Stop sending to ${esc(e)}" aria-label="Remove ${esc(e)}">×</button></span>`).join("")}
              <span class="also-add" ${extras.length >= 5 ? "hidden" : ""}><button class="btn sm ghost" data-extra-add title="Send this person's emails to another address too (same email, same thread)">+ Add address</button></span>
              <span class="also-edit" hidden><input type="email" data-extra-input placeholder="another@company.com" aria-label="Another email address">
                <button class="btn sm primary" data-extra-save>Add</button><button class="btn sm" data-extra-cancel>Cancel</button></span></span></div>`;
        })() : ""}
        ${c.region ? `<div class="mail-row mail-note">${icon("info", "sm")}<span><b>${esc(c.region.label)}:</b> ${esc(c.region.rule)}</span></div>` : ""}
        ${c.email && !c.shared_inbox && c.email_status === "public" && sourceUrl(c.contact_notes) ? `<div class="mail-row mail-note">${icon("checkCircle", "sm")}<span>Published address, found on ${sourceLink(c.contact_notes)}</span></div>`
          : c.shared_inbox ? `<div class="mail-row mail-note warn">${icon("alert", "sm")}<span>A shared inbox, so this reads as bulk mail. A named person's own address gets far more replies.</span><button class="btn sm" data-find-email style="margin-left:auto">${icon("search", "sm")}Find a person's email</button></div>`
          : c.email_status === "guessed" ? `<div class="mail-row mail-note warn">${icon("alert", "sm")}<span>Guessed from the company's email pattern, so it may bounce.</span><button class="btn sm" data-find-email style="margin-left:auto">${icon("search", "sm")}Look for a published email</button>${state.overview?.bettercontact ? `<button class="btn sm" data-verify="${c.contact_id}" title="Paid: BetterContact charges only if it finds a usable email">${icon("checkCircle", "sm")}Verify (BetterContact)</button>` : ""}</div>` : ""}
        <div class="mail-row"><span class="k">Subject</span>${s.step === 1 ? `<input type="text" data-subject value="${esc(s.subject || "")}" placeholder="Subject" aria-label="Subject" ${editable ? "" : "disabled"}>` : `<span style="font-weight:600">Re: ${esc(subject1)}</span><span style="color:var(--text-2);margin-left:auto;font-size:12px">same thread</span>`}</div>`
        : `<div class="mail-row"><span class="k">LinkedIn</span><span>Connection note to ${esc(fullName(c))}. Send it yourself.</span></div>`}
      <textarea data-body aria-label="Email body" ${editable ? "" : "disabled"}>${esc(s.body)}</textarea>
      <div class="mail-foot">
        ${c.has_deck && s.channel === "email" ? `<label class="check" style="font-size:12.5px"><input type="checkbox" data-attach ${s.attach_deck ? "checked" : ""} ${editable ? "" : "disabled"}>${icon("file", "sm")}Attach deck</label>
          <a class="btn sm ghost" href="/api/decks/${encodeURIComponent(c.domain)}" target="_blank" rel="noopener" title="Open the deck that goes with this email">${icon("external", "sm")}View deck</a>` : ""}
        ${s.channel === "linkedin" ? `<button class="btn sm" data-copy>${icon("copy", "sm")}Copy</button>` : ""}
        <span class="grow"></span>
        ${s.channel === "email" && editable ? `<button class="btn sm ghost" data-test>${icon("send", "sm")}Send test to me</button>` : ""}
        ${s.status === "draft" ? `<button class="btn sm" data-reject>${icon("x", "sm")}Reject</button><button class="btn sm primary" data-approve>${icon("check", "sm")}Approve</button>` : ""}
        ${["approved", "rejected"].includes(s.status) ? `<button class="btn sm" data-reopen>${icon("refresh", "sm")}Back to draft</button>` : ""}
      </div>
    </div>
    <div class="checks" data-lint>${checksHtml(s.lint)}</div>
  </div>`;

  const el = $(".mail", box);
  const ta = $("[data-body]", el);
  const fit = () => { ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight + 2}px`; };
  fit(); ta.addEventListener("input", fit);
  const save = async (extra = {}) => {
    const body = { body: ta.value, ...extra };
    const subj = $("[data-subject]", el);
    if (subj) body.subject = subj.value;
    const r = await api(`/api/drafts/${s.id}`, { method: "PUT", body });
    s.body = body.body; if (subj) s.subject = body.subject;
    s.lint = r.lint;
    $("[data-lint]", box).innerHTML = checksHtml(r.lint);
    return r;
  };
  $$("[data-body], [data-subject]", el).forEach((input) => {
    input.onchange = async () => {
      try { const r = await save(); if (r.status === "draft" && s.status !== "draft") { toast("Edited, so it needs your approval again."); render(); } } catch (e) { fail(e); }
    };
  });
  const act = async (action) => {
    try {
      await save();
      const r = await api(`/api/drafts/${s.id}/${action}`, { method: "POST", body: {} });
      if (r.refused?.length) return toast(esc(r.refused[0].reason), "error");
      const next = steps.find((x) => x.status === "draft" && x.id !== s.id);
      if (next) state.reviewStep[c.contact_id] = next.id;
      refreshOverview(); render();
    } catch (e) { fail(e); }
  };
  const on = (sel, fn) => { const b = $(sel, box); if (b) b.onclick = fn; };
  on("[data-approve]", () => act("approve"));
  on("[data-reject]", () => act("reject"));
  on("[data-reopen]", () => act("reopen"));
  on("[data-copy]", () => { navigator.clipboard.writeText(ta.value); toast("Copied"); });
  on("[data-test]", async () => { try { await save(); const r = await api(`/api/drafts/${s.id}/test`, { method: "POST", body: {} }); toast(`Test sent to ${esc(r.sent_to)}`); } catch (e) { fail(e); } });
  on("[data-open]", () => openAccount(c.domain));
  $$("[data-deck-regen]", box).forEach((b) => (b.onclick = () => deckModal(c.domain, c.company, c.has_deck)));
  on("[data-use-template]", () => {
    const unsent = steps.filter((x) => x.channel === "email" && x.kind !== "reply" && x.status !== "sent");
    modal({
      title: `Rewrite ${fullName(c)}'s emails with your template?`, art: "mail", confirm: "Use my template",
      intro: `Your saved email template replaces ${unsent.length === 1 ? "the email" : `the ${unsent.length} emails`} that haven't gone out yet (${unsent.map((x) => `email ${x.step}`).join(", ")}). Steps without a template, and emails already sent, stay as they are.`,
      body: `<div class="callout" style="margin-bottom:12px">${icon("info")}<div>Any edits you made to those emails are replaced, and they come back to <b>To review</b> for you to approve again. Add or change a template in <a href="#/settings">Settings</a>.</div></div>
        <p class="help" style="margin:0">A template that uses a field only the AI can write, like <code>{personal_line}</code>, is handed to the agent for that step.</p>`,
      onConfirm: async () => {
        const r = await api(`/api/contacts/${c.contact_id}/apply-templates`, { method: "POST", body: {} });
        const parts = [];
        if (r.applied.length) parts.push(`Email ${r.applied.join(", ")} rewritten from your template`);
        if (r.needs_ai.length) {
          await startJob("rewrite", { contact_id: c.contact_id, extra:
            `Use my saved email template for step ${r.needs_ai.join(" and step ")}: call render_step_template, fill only the placeholders it lists, and don't reword the rest. Leave every other step exactly as it is.` }, { quiet: true });
          parts.push(`the agent is filling in email ${r.needs_ai.join(", ")} (<a href="#/activity">View run</a>)`);
        }
        if (!parts.length) parts.push("No template matched this person's emails, so nothing changed");
        const gaps = Object.entries(r.empty || {});
        toast(`${parts.join("; ")}.${gaps.length ? ` Check ${gaps.map(([s, f]) => `email ${s} (no ${f.join(", ")} for this lead)`).join(", ")}.` : ""}`, gaps.length ? "error" : "ok", 8000);
        state.reviewTab = "draft";
        refreshOverview(); render();
      },
    });
  });
  on("[data-new-ideas]", () => {
    const company = c.company || c.domain;
    const had = ((state.reviewIdeas || {})[c.domain] || []).length;
    modal({
      title: `${had ? "New" : "Write"} ideas for ${company}`, art: "sparkles", confirm: had ? "Get new ideas" : "Write ideas",
      intro: `The agent writes 3 ${had ? "fresh " : ""}ideas for ${esc(company)} and rewrites the emails that haven't gone out yet around them. Sent emails stay as they are.`,
      body: `<label class="field">Any suggestions? <span class="help">Optional. With a suggestion, the agent improves the current ideas and emails with it instead of starting over. For example: focus on their hiring push, one idea about onboarding videos, keep them cheaper to try.</span>
          <textarea id="ideas-extra" rows="3" placeholder="Leave empty and the agent picks"></textarea></label>`,
      onConfirm: async (root) => {
        const extra = $("#ideas-extra", root).value.trim();
        await startJob("ideas", { domains: [c.domain], extra });
      },
    });
  });
  on("[data-edit-email]", () => {
    $(".to-view", el).style.display = "none"; $(".to-edit", el).hidden = false;
    const input = $("[data-email-input]", el); input.focus(); input.select();
  });
  on("[data-email-cancel]", () => { $(".to-edit", el).hidden = true; $(".to-view", el).style.display = "contents"; });
  const saveEmail = async () => {
    const email = $("[data-email-input]", el).value.trim();
    const sent = steps.some((x) => x.status === "sent");
    if (sent && !confirm(`Earlier emails already went to ${c.email}. Send the rest to ${email}?`)) return;
    try {
      const r = await api(`/api/contacts/${c.contact_id}/email`, { method: "PUT", body: { email } });
      if (r.unchanged) { $("[data-email-cancel]", el).click(); return; }
      toast(`Email updated to ${esc(r.email)}${r.paused ? `. ${plural(r.paused, "approved email")} moved back to review for the new address.` : "."}`);
      refreshOverview(); render();
    } catch (e) { fail(e); }
  };
  on("[data-email-save]", saveEmail);
  // Extra recipients: same email, same thread, for every step of this person's sequence.
  const extrasNow = () => String(c.extra_emails || "").split(",").map((x) => x.trim()).filter(Boolean);
  const saveExtras = async (emails, done) => {
    try {
      const r = await api(`/api/contacts/${c.contact_id}/recipients`, { method: "PUT", body: { emails } });
      c.extra_emails = r.extra_emails.join(",");
      toast(`${done}${r.paused ? `. ${plural(r.paused, "approved email")} moved back to review for the new recipients.` : "."}`);
      refreshOverview(); render();
    } catch (e) { fail(e); }
  };
  on("[data-extra-add]", () => {
    $(".also-add", el).hidden = true; $(".also-edit", el).hidden = false; $("[data-extra-input]", el).focus();
  });
  on("[data-extra-cancel]", () => { $(".also-edit", el).hidden = true; $(".also-add", el).hidden = false; });
  const addExtra = () => {
    const email = $("[data-extra-input]", el).value.trim().toLowerCase();
    if (!email) return;
    saveExtras([...extrasNow(), email], `Emails to ${esc(fullName(c))} also go to ${esc(email)}`);
  };
  on("[data-extra-save]", addExtra);
  const extraInput = $("[data-extra-input]", el);
  if (extraInput) extraInput.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addExtra(); } if (e.key === "Escape") $("[data-extra-cancel]", el).click(); };
  $$("[data-extra-remove]", el).forEach((b) => (b.onclick = () => {
    const email = b.dataset.extraRemove;
    saveExtras(extrasNow().filter((x) => x !== email), `Removed ${esc(email)}`);
  }));
  const emailInput = $("[data-email-input]", el);
  if (emailInput) emailInput.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); saveEmail(); } if (e.key === "Escape") $("[data-email-cancel]", el).click(); };
  on("[data-find-email]", async () => { try { await startJob("emails", { domains: [c.domain] }); } catch (e) { fail(e); } });
  wireVerify(el, () => render());
  on("[data-approve-all]", async () => {
    try {
      const r = await api("/api/drafts/bulk", { method: "POST", body: { ids: pending.map((x) => x.id), action: "approve" } });
      if (r.refused.length) toast(`${plural(r.refused.length, "email")} not approved: ${esc(r.refused[0].reason)}`, "error");
      refreshOverview(); render();
    } catch (e) { fail(e); }
  });
  const attach = $("[data-attach]", el);
  if (attach) attach.onchange = async () => { try { await save({ attach_deck: attach.checked }); s.attach_deck = attach.checked ? 1 : 0; toast(attach.checked ? "Deck will be attached" : "Deck removed"); } catch (e) { fail(e); } };
  $$("[data-step]", box).forEach((b) => (b.onclick = () => { state.reviewStep[c.contact_id] = Number(b.dataset.step); renderComposer(steps); }));
}

// ── Outreach ───────────────────────────────────────────────────────────
PAGES.outreach = async () => {
  const [{ contacts, mail, scheduler, ideas: outreachIdeas = {} }, works] = await Promise.all([api("/api/outreach"), api("/api/what-works").catch(() => null)]);
  const o = state.overview || {};
  const queued = contacts.reduce((n, c) => n + c.steps.filter((s) => s.status === "approved").length, 0);
  const sentTotal = contacts.reduce((n, c) => n + c.steps.filter((s) => s.status === "sent").length, 0);
  const stages = ["drafted", "contacted", "replied", "meeting", "bounced", "unsubscribed", "disqualified"];
  setTop("send", "Outreach", "", `
    <button class="btn" id="replies" ${mail.app_password_set && !mail.replies_manual ? "" : "disabled"} ${mail.replies_manual ? 'title="Replies are manual: set a person to Replied below"' : ""}>${icon("refresh")}Check replies</button>
    <button class="btn primary" id="send" ${queued && !mail.paused ? "" : "disabled"} ${mail.paused ? 'title="Sending is paused: see the note below"' : ""}>${icon("send")}Review & send</button>`);
  main.innerHTML = `<div class="page">
    <div id="send-progress"></div>
    ${!mail.app_password_set ? `<div class="callout" style="margin-bottom:16px">${icon("alert")}<div>Connect your email in <a href="#/settings">Settings</a> to send from here, or <a href="/api/export/sequences?status=approved">download approved sequences</a> for Instantly, Smartlead or Lemlist.</div></div>`
      : !mail.send_enabled ? `<div class="callout" style="margin-bottom:16px">${icon("alert")}<div>Sending is turned off (<code>SEND_ENABLED=false</code> in your Leadsmith .env file).</div></div>` : ""}
    ${mail.paused ? `<div class="callout red" style="margin-bottom:16px">${icon("ban")}<div style="flex:1"><b>Sending is paused.</b> ${esc(mail.paused)} Bounced people are marked <b>Bounced</b> below; fix or remove those addresses first.</div><button class="btn sm" id="resume-send">Resume sending</button></div>`
      : mail.bounces?.bounced ? `<div class="help" style="margin:-4px 0 12px;font-size:12.5px;color:var(--text-2)">${icon("info", "sm")} Bounces in the last two weeks: ${mail.bounces.bounced} of ${mail.bounces.sent} emails (${(mail.bounces.rate * 100).toFixed(1)}%). Sending pauses by itself above 2%.</div>` : ""}
    ${mail.replies_manual ? `<div class="callout" style="margin-bottom:16px">${icon("alert")}<div><b>Replies are manual.</b> Leadsmith can't read your inbox, so it doesn't see replies or bounces. Before sending follow-ups, set anyone who answered to <b>Replied</b> (or <b>Bounced</b>) below. Automatic follow-ups are off.</div></div>` : ""}
    ${mail.test_recipient ? `<div class="callout blue" style="margin-bottom:16px">${icon("info")}<div><b>Test mode is on.</b> Every email and follow-up goes to ${esc(mail.test_recipient)} instead of the prospect. Clear it in <a href="#/settings">Settings</a> to go live.</div></div>` : ""}
    <div class="stats">
      <div class="card stat"><div class="label">${icon("clock", "sm")}Waiting to send</div><div class="value">${queued}</div><div class="foot">approved emails and follow-ups</div></div>
      <div class="card stat"><div class="label">${icon("send", "sm")}Sent today</div><div class="value">${mail.sent_today}<small> / ${mail.daily_limit}</small></div>${mail.warmup && !mail.warmup.done ? `<div class="foot">warm-up day ${mail.warmup.day}: limit grows to ${mail.daily_limit_max}</div>` : ""}<div class="meter"><i style="width:${Math.min(100, (mail.sent_today / (mail.daily_limit || 1)) * 100)}%"></i></div></div>
      <div class="card stat"><div class="label">${icon("reply", "sm")}Replies</div><div class="value">${works ? works.replied : o.replied ?? 0}</div><div class="foot">${works?.sent ? `${(works.rate * 100).toFixed(1)}% of ${works.sent} first emails · people only` : sentTotal ? "" : "no emails sent yet"}</div></div>
      <div class="card stat"><div class="label">${icon("refresh", "sm")}Auto follow-ups</div><div class="value" style="font-size:16px;margin-top:10px">${scheduler.last_run ? `Checked ${ago(scheduler.last_run)}` : mail.send_enabled ? "Waiting" : "Off"}</div><div class="foot">${scheduler.last_result?.error ? esc(scheduler.last_result.error) : scheduler.last_result?.overdue_waiting ? `${scheduler.last_result.overdue_waiting} late follow-up(s) wait for you: use Review & send` : "every 30 min while open, never late ones"}</div></div>
    </div>
    ${whatWorks(works)}
    <div class="card" style="margin-top:16px;overflow:hidden">
      <div class="card-head">${icon("users")}People in sequence<div class="actions"><a class="btn ghost sm" href="/api/export/sequences?status=approved">${icon("download", "sm")}Export</a></div></div>
      ${contacts.length ? `<div class="table-wrap"><table class="grid seq-table">
        <thead><tr><th style="padding-left:16px;width:auto;border-right:1px solid var(--border)"><span class="h">${icon("user", "sm")}Person</span></th><th><span class="h">${icon("mail", "sm")}Sequence</span></th><th><span class="h">${icon("clock", "sm")}Last sent</span></th><th><span class="h">${icon("tag", "sm")}Stage</span></th><th class="act-col"><span class="sr-only">Actions</span></th></tr></thead>
        <tbody>${contacts.map((c) => `
          <tr>
            <td style="padding-left:16px;width:auto;border-right:1px solid var(--border);white-space:normal;max-width:460px"><div class="company">${avatar(fullName(c))}<div style="min-width:0"><div class="name">${esc(fullName(c))}</div><div class="domain">${esc(c.company || c.domain)} · ${esc(c.email || "")}</div></div></div>
              ${replyBlock(c, outreachIdeas[c.domain] || [])}</td>
            <td><div class="seq-chips">${c.steps.map((s) => { const n = s.kind === "reply" ? "Reply" : s.step; return s.status === "sent" ? badge("sent", `${n} · Sent ${day(s.sent_at)}`) : s.due ? badge("ready", `${n} · Due ${day(s.due)}`) : badge(s.status, `${n} · ${cap(s.status)}`); }).join("")}</div></td>
            <td style="color:var(--text-2)">${c.last_sent ? ago(c.last_sent) : "–"}</td>
            <td><select data-stage="${c.id}" style="width:auto;height:28px;padding-top:0;padding-bottom:0" aria-label="Stage for ${esc(fullName(c))}">${[c.status, ...stages.filter((s) => s !== c.status)].map((s) => `<option value="${s}">${cap(s)}</option>`).join("")}</select></td>
            <td class="act-col">${c.steps.some((s) => s.status === "approved") ? `<button class="btn sm ghost" data-back-review="${c.id}" data-name="${esc(fullName(c))}" title="Take the emails that haven't gone out yet off the send queue and back to Review" aria-label="Send ${esc(fullName(c))}'s emails back to review">${icon("inbox", "sm")}<span class="btn-label">Back to review</span></button>` : ""}${c.steps.some((s) => s.kind !== "reply" && s.status === "approved") ? `<button class="btn sm ghost" data-regen="${c.id}" data-name="${esc(fullName(c))}" title="Regenerate: rewrite the emails that haven't gone out yet" aria-label="Regenerate ${esc(fullName(c))}'s emails">${icon("refresh", "sm")}<span class="btn-label">Regenerate</span></button>` : ""}</td>
          </tr>`).join("")}</tbody></table></div>`
        : `<div class="empty"><div class="art">${icon("send")}</div><h3>Nothing queued</h3><p>Approve emails on the Review page and they wait here until you send them.</p><a class="btn" href="#/review">${icon("inbox")}Go to Review</a></div>`}
    </div></div>`;
  wirePicks(main, () => render());
  $$("[data-draft-reply]").forEach((b) => (b.onclick = async () => {
    try { await startJob("reply", { contact_id: Number(b.dataset.draftReply) }); b.disabled = true; b.textContent = "Drafting…"; } catch (e) { fail(e); }
  }));
  $$("[data-review-contact]").forEach((a) => (a.onclick = () => { state.reviewTab = "draft"; state.reviewContact = Number(a.dataset.reviewContact); }));
  $$("[data-reply-kind]").forEach((b) => (b.onclick = async () => {
    try {
      const r = await api(`/api/contacts/${b.dataset.replyContact}/reply-kind`, { method: "POST", body: { kind: b.dataset.replyKind } });
      toast(r.kind === "auto" ? `Follow-ups resume: ${plural(r.changed, "email")} back in Review for you to approve.` : `Marked as a real reply. ${plural(r.changed, "follow-up")} stopped.`);
      refreshOverview(); render();
    } catch (e) { fail(e); }
  }));
  $$("[data-back-review]").forEach((b) => (b.onclick = async () => {
    try {
      const id = Number(b.dataset.backReview);
      const r = await api(`/api/contacts/${id}/review`, { method: "POST", body: {} });
      toast(`${plural(r.moved, "email")} for ${esc(b.dataset.name)} moved back to Review. <a href="#/review" data-review-open="${id}">Open</a>`);
      state.reviewTab = "draft"; state.reviewContact = id;
      refreshOverview(); render();
    } catch (e) { fail(e); }
  }));
  $$("[data-regen]").forEach((b) => (b.onclick = () => {
    const contact = contacts.find((x) => x.id === Number(b.dataset.regen)) || { steps: [] };
    const unsent = contact.steps.filter((s) => s.kind !== "reply" && ["approved", "draft", "rejected"].includes(s.status));
    modal({
      title: `Regenerate ${b.dataset.name}'s emails?`, art: "refresh", confirm: "Regenerate",
      intro: `The agent rewrites ${unsent.length === 1 ? "the email" : `the ${unsent.length} emails`} that haven't gone out yet (${unsent.map((s) => `email ${s.step}`).join(", ")}). Sent emails stay as they are.`,
      body: `<label class="field">What should change? <span class="help">Optional. For example: shorter, lead with their new pricing page, warmer tone.</span>
          <textarea id="regen-extra" rows="3" placeholder="Leave empty for a fresh take"></textarea></label>
        <div class="callout" style="margin-top:12px">${icon("info")}<div>They come off the send queue now, so nothing goes out while the agent works. The new versions wait in <b>Review</b> until you approve them again.</div></div>`,
      onConfirm: async (root) => {
        const extra = $("#regen-extra", root).value.trim();
        const job = await startJob("rewrite", { contact_id: contact.id, extra }, { quiet: true });
        toast(`Regenerating ${esc(b.dataset.name)}'s emails${job.paused ? `; ${plural(job.paused, "email")} paused until you review` : ""}. <a href="#/activity">View run</a>`);
        render();
      },
    });
  }));
  $$("[data-stage]").forEach((s) => (s.onchange = async () => {
    try { await api(`/api/contacts/${s.dataset.stage}/status`, { method: "POST", body: { status: s.value } }); toast("Stage updated"); render(); } catch (e) { fail(e); }
  }));
  $("#replies").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const r = await api("/api/replies", { method: "POST", body: {} });
      const auto = r.replies.filter((x) => x.kind === "auto").length;
      toast(`${r.replies.length ? `${plural(r.replies.length, "new reply", "new replies")}: ${r.replies.map((x) => esc(x.name || x.email)).join(", ")}${auto ? ` (${auto} automatic; follow-ups stopped)` : ""}` : "No new replies"}${r.bounces?.length ? `. ${plural(r.bounces.length, "bounce")}` : ""}`);
      refreshOverview(); render();
    } catch (err) { fail(err); }
  };
  $("#send").onclick = sendFlow;
  if ($("#resume-send")) $("#resume-send").onclick = () => modal({
    title: "Resume sending?", art: "send", confirm: "Resume",
    intro: "Only resume once the bounced addresses are fixed or removed. Email providers can suspend a sender whose emails keep bouncing. The bounce count starts again from now.",
    onConfirm: async () => { await api("/api/send/resume", { method: "POST", body: {} }); toast("Sending resumed."); refreshOverview(); render(); },
  });
  watchSending();
};

// Reply rates of first emails by how they open, how they end, the deck, and the month. People only.
const WORKS_LABELS = {
  opener: ["How it opens", { gap: "The gap", person: "About them", news: "Their news", other: "Other", untagged: "Before tagging" }],
  ask: ["How it ends", { interest: "Is it useful?", call: "A call", sample: "A first piece", none: "No question" }],
  deck: ["Deck", {}],
  month: ["Month", {}],
};
function whatWorks(w) {
  if (!w || !w.sent) return "";
  const top = Math.max(...Object.values(w.dimensions).flat().map((c) => c.rate || 0), 0.01);
  const monthName = (v) => { const d = new Date(`${v}-01T12:00:00`); return isNaN(d) ? v : d.toLocaleDateString(undefined, { month: "short", year: "numeric" }); };
  return `<div class="card works" style="margin-top:16px">
    <div class="card-head">${icon("activity")}What works<span class="works-sub">replies from people to first emails; automatic answers don't count</span></div>
    <div class="works-grid">${Object.entries(WORKS_LABELS).map(([dim, [title, names]]) => `
      <div class="works-col"><div class="works-title">${esc(title)}</div>
        ${(w.dimensions[dim] || []).map((c) => `<div class="works-row" title="${c.replied} of ${c.sent} replied">
          <span class="works-name">${esc(dim === "month" ? monthName(c.value) : names[c.value] || cap(c.value))}</span>
          <span class="works-bar"><i style="width:${Math.round(((c.rate || 0) / top) * 100)}%"></i></span>
          <span class="works-num">${((c.rate || 0) * 100).toFixed(1)}%</span>
          <span class="works-n ${c.enough ? "" : "thin"}">${c.sent}</span></div>`).join("")}
      </div>`).join("")}</div>
    <p class="help works-foot">${icon("info", "sm")} The grey number is how many were sent. Under ${w.min_sample} sends a rate is only a hint: a couple of replies either way can flip it.</p>
  </div>`;
}

// Make or regenerate one company's deck, with the user's own words for what it should say.
function deckModal(domain, company, hasDeck, { after } = {}) {
  modal({
    title: `${hasDeck ? "Regenerate the deck" : "Make a deck"} for ${company || domain}`, art: "file", wide: true,
    confirm: hasDeck ? "Regenerate deck" : "Make deck",
    intro: `The agent ${hasDeck ? "writes a new deck that replaces the current one" : "writes a deck made for them"}, from their research and your business profile. It never invents facts.`,
    body: `<label class="field">What should the deck say? <span class="help">Optional, in your own words. It wins over the usual slide plan. For example: lead with the TikTok launch plan, use their real product names, make the sample three creator profiles, keep it to four pages, a warmer tone.</span>
        <textarea id="deck-request" rows="4" placeholder="Leave empty for a fresh take"></textarea></label>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="deck-emails" checked>Also rewrite the unsent emails so they match the new deck</label>
      <p class="help" style="margin:6px 0 0">Rewritten emails go back to Review, even ones you'd approved. Sent emails stay as they are.</p>`,
    onConfirm: async (root) => {
      const extra = $("#deck-request", root).value.trim();
      const rewrite = $("#deck-emails", root).checked;
      await startJob("deck", { domains: [domain], rebuild: true, extra, rewrite_emails: rewrite }, { quiet: true });
      toast(`${hasDeck ? "Regenerating" : "Making"} the deck for ${esc(company || domain)}${rewrite ? ", then matching the emails to it" : ""}. <a href="#/activity">View run</a>`, "ok", 7000);
      after?.();
    },
  });
}

async function watchSending() {
  const box = $("#send-progress");
  if (!box || state.page !== "outreach") return;
  let p;
  try { p = await api("/api/send/status"); } catch { return; }
  if (p.running) {
    const done = (p.sent || 0) + (p.failed || 0);
    const secs = p.next_at ? Math.max(0, Math.round((new Date(p.next_at) - Date.now()) / 1000)) : null;
    box.innerHTML = `<div class="card send-progress">
      <div class="spread"><div style="display:flex;gap:8px;align-items:center"><span class="spin" style="color:var(--primary)"></span>
        <b>Sending ${p.total ? `${Math.min(done + 1, p.total)} of ${p.total}` : "…"}</b>
        <span style="color:var(--text-2)">${secs !== null ? `next email in ${secs}s` : "sending now"} · keep the dashboard window open</span></div>
        <button class="btn sm danger" id="stop-send">${icon("stop", "sm")}Stop</button></div>
      <div class="meter"><i style="width:${p.total ? Math.round((done / p.total) * 100) : 0}%"></i></div>
      ${p.last_error ? `<div style="color:var(--red);font-size:12.5px;margin-top:6px">${esc(p.last_error)}</div>` : ""}
    </div>`;
    $("#stop-send").onclick = async () => { await api("/api/send/stop", { method: "POST", body: {} }); toast("Stopping. The email in progress finishes; the rest stay approved."); };
    state.wasSending = true;
    setTimeout(watchSending, 1000);
  } else {
    box.innerHTML = p.finished_at && state.wasSending ? `<div class="callout ${p.last_error ? "red" : "blue"}" style="margin-bottom:16px">${icon(p.last_error ? "alert" : "checkCircle")}<div>${p.stopped ? "Stopped. " : "Done. "}Sent ${plural(p.sent || 0, "email")}${p.failed ? `, ${p.failed} failed` : ""}.${p.last_error ? ` ${esc(p.last_error)}` : ""}</div></div>` : "";
    if (state.wasSending) { state.wasSending = false; refreshOverview(); setTimeout(() => state.page === "outreach" && render(), 1500); }
  }
}

function replyBlock(c, ideas) {
  const picked = ideas.find((i) => i.status === "picked");
  if (!c.last_reply && !picked) return "";
  const guess = !picked && c.reply_pick ? ideas.find((i) => i.letter === c.reply_pick) : null;
  if (c.reply_kind === "optout") return `<div class="reply">${c.last_reply ? `<div class="reply-text">${icon("reply", "sm")}<span>${esc(c.last_reply.slice(0, 200))}</span></div>` : ""}<div class="reply-pick" style="color:var(--red)">${icon("ban", "sm")}Asked to stop: added to your do-not-contact list automatically.</div></div>`;
  if (c.reply_kind === "not_interested") return `<div class="reply">${c.last_reply ? `<div class="reply-text">${icon("reply", "sm")}<span>${esc(c.last_reply.slice(0, 200))}</span></div>` : ""}<div class="reply-pick">${icon("x", "sm")}Not interested: follow-ups stopped.</div></div>`;
  if (c.reply_kind === "auto" && c.status === "replied") return `<div class="reply">${c.last_reply ? `<div class="reply-text muted">${icon("clock", "sm")}<span>${esc(c.last_reply.slice(0, 160))}${c.last_reply.length > 160 ? "…" : ""}</span></div>` : ""}
    <div class="reply-pick">${icon("info", "sm")}<span>An automatic reply (out of office or a ticket). Marked as replied and the follow-ups are stopped.</span>
      <button class="btn sm" data-reply-kind="auto" data-reply-contact="${c.id}" title="The unsent follow-ups go back to Review for you to approve">Resume follow-ups</button></div></div>`;
  if (c.reply_kind === "auto" && c.status !== "replied") return `<div class="reply">${c.last_reply ? `<div class="reply-text muted">${icon("clock", "sm")}<span>${esc(c.last_reply.slice(0, 160))}${c.last_reply.length > 160 ? "…" : ""}</span></div>` : ""}
    <div class="reply-pick">${icon("info", "sm")}<span>Automatic answer (out of office or a ticket), not a person. Follow-ups ${c.resume_after ? `wait until <b>${esc(day(c.resume_after))}</b>` : "carry on"}.</span>
      <button class="btn sm ghost" data-reply-kind="reply" data-reply-contact="${c.id}" title="It was a real person: stop the follow-ups">It's a real reply</button></div></div>`;
  if (c.looks_auto) {
    const stopped = (c.steps || []).filter((s) => s.kind !== "reply" && s.status === "cancelled" && !s.sent_at).length;
    return `<div class="reply"><div class="reply-text muted">${icon("clock", "sm")}<span>${esc(c.last_reply.slice(0, 160))}${c.last_reply.length > 160 ? "…" : ""}</span></div>
    ${stopped ? `<div class="reply-pick warn">${icon("alert", "sm")}<span>This looks like an automatic answer, so ${plural(stopped, "follow-up")} stopped too early.</span>
      <button class="btn sm primary" data-reply-kind="auto" data-reply-contact="${c.id}" title="The unsent follow-ups go back to Review for you to approve">Resume follow-ups</button></div>`
      : `<div class="reply-pick">${icon("info", "sm")}<span>An automatic answer, not a person, so it isn't counted as a reply.</span></div>`}</div>`;
  }
  const replyDraft = (c.steps || []).find((s) => s.kind === "reply" && s.status !== "sent" && s.status !== "cancelled");
  const draftBtn = c.last_reply && c.reply_kind !== "optout"
    ? (replyDraft ? `<a class="btn sm" href="#/review" data-review-contact="${c.id}">${icon("inbox", "sm")}Review your reply</a>`
                  : `<button class="btn sm primary" data-draft-reply="${c.id}">${icon("sparkles", "sm")}Draft reply</button>`) : "";
  return `<div class="reply">
    ${c.last_reply ? `<div class="reply-text">${icon("reply", "sm")}<span>${esc(c.last_reply.slice(0, 280))}${c.last_reply.length > 280 ? "…" : ""}</span></div>` : ""}
    ${draftBtn ? `<div class="reply-pick">${draftBtn}</div>` : ""}
    ${picked ? `<div class="reply-pick ok">${icon("checkCircle", "sm")}<span>Picked <b>${esc(picked.letter)}) ${esc(picked.title)}</b>: this is the one to make</span></div>`
      : guess ? `<div class="reply-pick">${icon("sparkles", "sm")}Looks like they picked <b>${esc(guess.letter)}) ${esc(guess.title)}</b><button class="btn sm primary" data-pick-idea="${guess.id}" data-pick-contact="${c.id}">Confirm</button></div>`
      : ideas.length && c.last_reply ? `<div class="reply-pick">Which idea did they pick? ${ideas.map((i) => `<button class="btn sm" data-pick-idea="${i.id}" data-pick-contact="${c.id}" title="${esc(i.title)}">${esc(i.letter)}</button>`).join("")}</div>` : ""}
  </div>`;
}

async function sendFlow() {
  try {
    const preview = await api("/api/send", { method: "POST", body: { dry_run: true, limit: 50 } });
    const n = preview.sent.length;
    const mail = state.overview?.mail || {};
    const canSend = n && mail.send_enabled;
    modal({
      title: n ? `Send ${plural(n, "email")}` : "Nothing is due yet", art: "send", wide: true,
      intro: n ? `From ${esc(mail.gmail_address || "your Gmail")}. ${preview.daily_budget_left} left in today's limit. ${n > 1 ? `They go out one at a time, about ${Math.round((n - 1) * (mail.gap_seconds ?? 60) / 60)} min in total.` : ""} At most one email per person per send; follow-ups stay spaced out.${preview.sent.some((e) => e.days_late >= 1) ? " <b>Some follow-ups are late</b> because the dashboard was closed. Check they still make sense before sending." : ""}${mail.test_recipient ? ` <b>Test mode:</b> all of these go to ${esc(mail.test_recipient)}.` : ""}` : "Follow-ups wait for their day. Details below.",
      confirm: canSend ? `Send ${plural(n, "email")}` : null, cancel: canSend ? "Cancel" : "Close",
      body: `${preview.note ? `<div class="callout blue" style="margin-bottom:12px">${icon("info")}<div>${esc(preview.note)}</div></div>` : ""}${preview.sent.map((e) => `<div class="preview"><div class="mail-row"><span class="k">To</span><span>${esc(e.to)}</span>${e.test_mode ? `<span style="color:var(--text-2);font-size:12px">instead of ${esc(e.prospect)}</span>` : ""}${badge(e.test_mode ? "manual" : "", e.test_mode ? `Test · email ${e.step}` : `Email ${e.step}`, false)}${e.days_late >= 1 ? badge("guessed", `${Math.round(e.days_late)} days late`, false) : ""}</div><div class="mail-row"><span class="k">Subject</span><b>${esc(e.subject)}</b></div>${(e.attachments || []).length ? `<div class="mail-row"><span class="k">Attached</span><span>${icon("file", "sm")} ${e.attachments.map(esc).join(", ")}</span></div>` : ""}<pre>${esc(e.preview)}</pre></div>`).join("")}
        ${preview.skipped.length ? `<div><div class="sect" style="margin-top:0">${icon("clock", "sm")}Not now</div>${preview.skipped.map((s) => `<div style="color:var(--text-2);font-size:12.5px">${esc(s.to || "#" + s.draft_id)}: ${esc(s.reason || s.error)}</div>`).join("")}</div>` : ""}
        ${n && !mail.send_enabled ? `<div class="callout">${icon("alert")}<div>Sending is turned off (<code>SEND_ENABLED=false</code> in your Leadsmith .env file).</div></div>` : ""}`,
      onConfirm: async () => {
        const r = await api("/api/send", { method: "POST", body: { dry_run: false, limit: 50 } });
        if (!r.started) throw new Error(r.error || "Couldn't start sending.");
        const gap = Math.round(preview.gap_seconds ?? state.overview?.mail?.gap_seconds ?? 60);
        toast(`Sending ${plural(n, "email")}${gap ? `, one every ${gap} seconds` : ""}. Keep the dashboard window open until it finishes.`);
        location.hash = "#/outreach"; render();
      },
    });
  } catch (e) { fail(e); }
}

// ── Agent runs ─────────────────────────────────────────────────────────
PAGES.activity = async () => {
  const { jobs } = await api("/api/jobs");
  if (!jobs.some((j) => j.id === state.activeJob)) state.activeJob = jobs[0]?.id ?? null;
  setTop("activity", "Agent runs", "", `<button class="btn primary" id="new-run">${icon("sparkles")}New run</button>`);
  main.innerHTML = jobs.length ? `
    <div class="runs">
      <div class="run-list">${jobs.map((j) => `
        <div class="run ${j.id === state.activeJob ? "active" : ""}" data-job-id="${j.id}" tabindex="0" role="button">
          <div class="t">${esc(j.title)}</div>
          <div class="s">${j.status === "running" ? `<span class="spin" style="color:var(--primary)"></span>Running` : badge(j.status)}<span>${ago(j.created_at)}</span>${j.cost_usd ? `<span>· $${Number(j.cost_usd).toFixed(2)}</span>` : ""}</div>
        </div>`).join("")}</div>
      <div class="run-detail" id="job-detail"></div>
    </div>` : `<div class="empty"><div class="art">${icon("activity")}</div><h3>No runs yet</h3><p>Ask the agents something from Home, or use Find buyers on Leads.</p><a class="btn primary" href="#/home">${icon("sparkles")}Ask the agents</a></div>`;
  $("#new-run").onclick = () => { location.hash = "#/home"; setTimeout(() => $("#ask")?.focus(), 50); };
  $$("[data-job-id]").forEach((el) => {
    const open = () => { state.activeJob = Number(el.dataset.jobId); render(); };
    el.onclick = open;
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
  if (state.activeJob) loadJob(state.activeJob);
};

// The final summary is shown in its own card above, so don't repeat it at the end of the steps.
function stepsOnly(j) {
  const log = (j.log || "").trimEnd();
  const result = (j.result || "").trim();
  if (result && log.endsWith(result)) return log.slice(0, log.length - result.length).trimEnd();
  return log;
}

const limitHit = (j) => j.status === "failed" && /usage limit|rate.?limit|quota|\b429\b|high demand|\b503\b|overloaded/i.test(j.result || "");

// Run a failed or stopped task again: on the agent that ran it, or on another one the user picks.
async function rerunJob(j, pickAnother) {
  const go = async () => {
    const job = await api(`/api/jobs/${j.id}/rerun`, { method: "POST", body: {} });
    state.jobsSeen[job.id] = "running";
    state.activeJob = job.id;
    toast(`Running “${esc(job.title)}” again on ${esc(ENGINE_LABELS[job.engine] || job.engine)}`);
    refreshOverview(); render();
  };
  try {
    const cur = state.overview?.engine || {};
    if (!pickAnother) {
      if (cur.connected && cur.key === j.engine) return await go();
      // Same agent, but it isn't the connected one right now: connect it first (with the session choice).
      const data = await api("/api/engines");
      const e = data.engines.find((x) => x.key === j.engine);
      if (!e || !e.installed) return toast(`${esc(ENGINE_LABELS[j.engine] || j.engine)} isn't installed. Use Run with another agent.`, "error");
      return chooseSession(e, async (mode) => {
        await api("/api/engines/connect", { method: "POST", body: { engine: e.key, session: mode } });
        await refreshOverview();
        await go();
      });
    }
    const data = await api("/api/engines");
    const others = data.engines.filter((e) => e.installed && e.key !== j.engine);
    if (!others.length) return toast("No other agent is installed. Install Codex, OpenCode, Gemini CLI or Claude Code, then try again.", "error");
    modal({
      title: "Run this task with another agent", art: "zap", wide: true, confirm: null, cancel: "Cancel",
      intro: `“${esc(j.title)}” stopped on ${esc(ENGINE_LABELS[j.engine] || j.engine)}. Pick another agent: it picks up from what's already saved.`,
      body: engineCards(others, { ...data.engine, connected: data.engine.connected && data.engine.key !== j.engine }),
    });
    const root = $("#modal-root");
    // Connected already (and different from the failed one)? Its card offers Disconnect; offer "Use" instead.
    $$("[data-disconnect]", root).forEach((b) => {
      b.outerHTML = `<button class="btn sm primary" data-use-connected>Run on this agent</button>`;
    });
    const use = $("[data-use-connected]", root);
    if (use) use.onclick = async () => { root.innerHTML = ""; try { await go(); } catch (e) { fail(e); } };
    wireEngineCards(root, others, async (connected) => {
      if (!connected) return;
      root.innerHTML = "";
      await refreshOverview();
      try { await go(); } catch (e) { fail(e); }
    });
  } catch (e) { fail(e); }
}

// The exact task a run was given. The brief the user typed is shown first: it's what to check when a run
// searches for the wrong thing.
function viewPrompt(j) {
  const prompt = j.prompt || "";
  const brief = prompt.includes("Focus from the user:")
    ? prompt.split("Focus from the user:")[1].split("\nAlready in my pipeline")[0].trim() : "";
  modal({
    title: "Prompt given to the agent", art: "file", wide: true, confirm: "Copy prompt", cancel: "Close",
    intro: `${esc(j.title)}${j.created_at ? ` · ${esc(ago(j.created_at))}` : ""}`,
    body: `${brief ? `<div class="sect" style="margin-top:0">${icon("user", "sm")}Your brief</div><div class="prompt-box brief">${esc(brief)}</div>` : ""}
      <div class="sect"${brief ? "" : ' style="margin-top:0"'}>${icon("file", "sm")}${brief ? "Full task" : "Task"}</div>
      <div class="prompt-box">${esc(prompt)}</div>
      <p class="help" style="margin-top:10px">Leadsmith also gives every run its standard rules and agent playbooks; this is the task itself.</p>`,
    onConfirm: async () => {
      try { await navigator.clipboard.writeText(prompt); toast("Prompt copied"); } catch { toast("Couldn't copy: select the text instead", "error"); }
      return true;
    },
  });
}

async function loadJob(id) {
  const el = $("#job-detail");
  if (!el || state.page !== "activity" || state.activeJob !== id) return;
  try {
    const j = await api(`/api/jobs/${id}`);
    const running = ["queued", "running"].includes(j.status);
    const old = $(".log", el);
    const atBottom = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 40;
    el.innerHTML = `
      <div class="comp-head"><div><h2>${esc(j.title)}</h2><div class="meta">${running ? `<span class="spin" style="color:var(--primary)"></span>Running` : badge(j.status)}<span>${j.started_at ? `Started ${ago(j.started_at)}` : "Waiting to start"}${j.finished_at ? ` · finished ${ago(j.finished_at)}` : ""}${j.cost_usd ? ` · $${Number(j.cost_usd).toFixed(2)} of usage` : ""}${j.engine ? ` · ${esc(ENGINE_LABELS[j.engine] || j.engine)}` : ""}</span></div></div>
        <div class="actions"><button class="btn sm" data-view-prompt title="See exactly what this agent was asked to do">${icon("file", "sm")}View prompt</button>${running ? `<button class="btn sm danger" data-cancel>${icon("stop", "sm")}Stop</button>`
          : ["failed", "cancelled"].includes(j.status) ? `<button class="btn sm" data-rerun-same>${icon("refresh", "sm")}Run again</button><button class="btn sm primary" data-rerun-other>${icon("zap", "sm")}Run with another agent</button>` : ""}</div></div>
      ${j.result ? `<div class="${j.status === "failed" ? "callout red" : "context"}" style="margin:16px 0">${icon(j.status === "failed" ? "alert" : "sparkles")}<div>${md(j.result)}${limitHit(j) ? `<div class="rerun-hint">${esc(ENGINE_LABELS[j.engine] || "This agent")} has hit its limit. Finish this task with another agent: <button class="btn sm primary" data-rerun-other>${icon("zap", "sm")}Run with another agent</button></div>` : ""}</div></div>` : '<div style="height:16px"></div>'}
      <div class="sect">${icon("activity", "sm")}Steps</div>
      <div class="log">${esc(stepsOnly(j) || (running ? `Starting ${ENGINE_LABELS[j.engine] || "the agent"}…` : "No output."))}</div>`;
    const log = $(".log", el);
    if (atBottom) log.scrollTop = log.scrollHeight;
    $("[data-view-prompt]", el).onclick = () => viewPrompt(j);
    $$("[data-rerun-same]", el).forEach((b) => (b.onclick = () => rerunJob(j, false)));
    $$("[data-rerun-other]", el).forEach((b) => (b.onclick = () => rerunJob(j, true)));
    const cancel = $("[data-cancel]", el);
    if (cancel) cancel.onclick = async () => { await api(`/api/jobs/${id}/cancel`, { method: "POST", body: {} }); toast("Stopping…"); };
    if (running) setTimeout(() => loadJob(id), 2000);
  } catch (e) { el.innerHTML = `<div class="callout red">${icon("alert")}${esc(e.message)}</div>`; }
}

// ── Email templates in Settings: upload your own wording for a sequence step ──
// A file is read in the browser (.txt, .md, .html, .eml), turned into plain text and saved as that step's
// template through the same endpoint as the Business profile's Email steps tab.
const TEMPLATE_FILE_LIMIT = 200 * 1024;

function templateFromFile(name, raw) {
  let text = raw.replace(/\r\n?/g, "\n"), subject = "";
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (ext === "eml") {
    const cut = text.indexOf("\n\n");
    const head = cut === -1 ? text : text.slice(0, cut);
    const m = head.match(/^Subject:[ \t]*(.+)$/im);
    if (m) subject = m[1].trim();
    text = cut === -1 ? "" : text.slice(cut + 2);
  } else if (ext === "html" || ext === "htm") {
    const doc = new DOMParser().parseFromString(
      text.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n\n"), "text/html");
    doc.querySelectorAll("script, style, head").forEach((n) => n.remove());
    text = doc.body ? doc.body.textContent : "";
  }
  const first = text.match(/^\s*Subject:[ \t]*(.+)\n/i);
  if (first) { subject = subject || first[1].trim(); text = text.slice(first[0].length); }
  return { subject, body: text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() };
}

function templateModal({ steps, placeholders, step: startStep, onSaved }) {
  const byStep = Object.fromEntries(steps.map((t) => [t.step, t]));
  modal({
    title: "Add an email template", art: "mail", wide: true, confirm: "Save template",
    intro: "Upload a file or write one here. It becomes the wording for that email in every new sequence; the AI only fills in what you leave as a placeholder.",
    body: `
      <label class="field">Which email
        <select id="tpl-step">${steps.map((t) => `<option value="${t.step}" ${t.step === startStep ? "selected" : ""}>Step ${t.step} · ${esc(t.name)}${t.mode === "fixed" ? " (has your template)" : ""}</option>`).join("")}</select></label>
      <div class="field">Upload a file
        <input type="file" id="tpl-file" accept=".txt,.md,.html,.htm,.eml,text/plain,text/html">
        <span class="help">.txt, .md, .html or .eml, up to 200 KB. It's read in your browser and saved only on this computer. A first line like <code>Subject: ideas for {company}</code> becomes the subject. HTML is saved as plain text.</span></div>
      <label class="field" id="tpl-subject-row">Subject<input type="text" id="tpl-subject" placeholder="ideas for {company}"></label>
      <label class="field">Body<textarea id="tpl-body" rows="10" style="font:13px/1.6 var(--mono)" placeholder="Hi {first_name},&#10;&#10;..."></textarea></label>
      <p class="help" id="tpl-replace" hidden>${icon("alert", "sm")} This step already has your template. Saving replaces it.</p>
      <p class="help">Fields filled from the lead: ${Object.keys(placeholders).map((k) => `<code>{${k}}</code>`).join(" ")}. Any other <code>{name}</code>, like <code>{personal_line}</code>, is written by the AI as one sourced sentence. Your signature and opt-out line are added when sending.</p>`,
    onConfirm: async (root) => {
      const step = Number($("#tpl-step", root).value);
      const body = $("#tpl-body", root).value.trim();
      if (!body) throw new Error("Upload a file or write the template first.");
      const saved = await api(`/api/templates/${step}`, { method: "PUT", body: {
        mode: "fixed", subject: step === 1 ? $("#tpl-subject", root).value : "", body, instruction: byStep[step]?.instruction || "" } });
      const own = (saved.converted || []).filter((x) => !x.ai), ai = (saved.converted || []).filter((x) => x.ai);
      toast(`Saved as the template for step ${step}. The writer uses it for every new draft.${own.length ? ` Filled from the lead: ${own.map((x) => `${esc(x.from)} → ${esc(x.to)}`).join(", ")}.` : ""}${ai.length ? ` Written by the AI for each lead: ${ai.map((x) => `${esc(x.from)} → ${esc(x.to)}`).join(", ")}.` : ""}`, "ok", ai.length || own.length ? 12000 : 4500);
      onSaved();
    },
  });
  const root = $("#modal-root");
  const sync = () => {
    const step = Number($("#tpl-step", root).value), t = byStep[step];
    $("#tpl-subject-row", root).hidden = step !== 1;
    $("#tpl-replace", root).hidden = !(t && t.mode === "fixed");
  };
  const prefill = () => {
    const t = byStep[Number($("#tpl-step", root).value)];
    $("#tpl-subject", root).value = t && t.mode === "fixed" ? t.subject || "" : "";
    $("#tpl-body", root).value = t && t.mode === "fixed" ? t.body || "" : "";
    sync();
  };
  $("#tpl-step", root).onchange = prefill;
  prefill();
  $("#tpl-file", root).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > TEMPLATE_FILE_LIMIT) { e.target.value = ""; return toast("That file is over 200 KB. A template is usually a few paragraphs.", "error"); }
    try {
      const { subject, body } = templateFromFile(file.name, await file.text());
      if (!body) { e.target.value = ""; return toast("No text found in that file.", "error"); }
      $("#tpl-body", root).value = body;
      if (subject) $("#tpl-subject", root).value = subject;
      toast(`Loaded ${file.name}. Check it below, then save.`);
    } catch (err) { fail(err); }
  };
}

// ── Settings ───────────────────────────────────────────────────────────
// ── Campaigns: one offer, one audience and your own wording, launched as a unit ─────────────────────────
// Everything on this page is the user's own text. The server turns it into instructions for the writer; nothing
// about any business is built in.
const CAMPAIGN_LIMITS = { angles: 6, followUps: 2 };

function campaignMissing(w) {
  const out = [];
  if (!w.name.trim()) out.push("a name");
  if (!w.offer.trim()) out.push("what you're offering");
  if (!w.audience.trim()) out.push("who to find");
  if (!w.angles.some((a) => a.subject.trim() && a.body.trim())) out.push("one first-email angle with a subject and a body");
  return out;
}

const campaignSummary = (s) => [
  s.leads ? plural(s.leads, "lead") : "No leads yet",
  s.to_review ? `${s.to_review} to review` : "",
  s.sent ? `${s.sent} sent` : "",
  s.replied ? plural(s.replied, "reply", "replies") : "",
].filter(Boolean).join(" · ");

async function campaignList() {
  const { campaigns } = await api("/api/campaigns");
  setTop("rocket", "Campaigns", "", `<button class="btn primary" id="camp-new">${icon("plus", "sm")}New campaign</button>`);
  const newCampaign = () => modal({
    title: "New campaign", art: "rocket",
    intro: "A campaign is one offer for one kind of lead, with your own wording for the emails. You can fill it in by hand or paste your own playbook and let the agent fill the form.",
    body: `<label class="field">Campaign name<input type="text" id="cn-name" placeholder="e.g. Spring outreach to local clinics"></label>`,
    confirm: "Create campaign",
    onConfirm: async (root) => {
      const name = $("#cn-name", root).value.trim();
      if (!name) throw new Error("Give the campaign a name.");
      const c = await api("/api/campaigns", { method: "POST", body: { name } });
      location.hash = `#/campaigns?id=${c.id}`;
    },
  });
  main.innerHTML = campaigns.length ? `<div class="page"><div class="card"><div class="list">${campaigns.map((c) => `
      <a href="#/campaigns?id=${c.id}"><span class="logo">${icon("rocket", "sm")}</span>
        <div class="grow"><div style="font-weight:550">${esc(c.name)}</div><div class="s">${esc(c.config.offer || "No offer written yet")}</div></div>
        <div class="s" style="text-align:right">${esc(campaignSummary(c.stats))}</div>
        ${c.status === "launched" ? badge("running", "Launched", false) : c.ready ? badge("approved", "Ready", false) : badge("drafted", "Draft", false)}
        ${icon("chevron", "sm")}</a>`).join("")}</div></div></div>`
    : `<div class="page"><div class="empty"><div class="art">${icon("rocket")}</div><h3>Launch your first campaign</h3>
        <p>Describe the offer, who to find and how you like to write to them. Leadsmith finds the leads, builds their decks and writes each email in your own words. You review everything before it is sent.</p>
        <button class="btn primary" id="camp-new-2">${icon("plus", "sm")}New campaign</button></div></div>`;
  $("#camp-new").onclick = newCampaign;
  const second = $("#camp-new-2");
  if (second) second.onclick = newCampaign;
}

async function campaignEditor(id) {
  const c = await api(`/api/campaigns/${id}`);
  const cfg = c.config;
  // The working copy: every field is kept here as it's typed, so adding or removing a block never loses text.
  const w = {
    name: c.name, offer: cfg.offer, audience: cfg.audience, count: cfg.count, rules: cfg.rules,
    angles: cfg.angles.map((a) => ({ ...a })), followUps: cfg.follow_ups.map((f) => ({ ...f })),
    proof: cfg.proof.join("\n"), asks: cfg.asks.join("\n"), avoid: cfg.avoid_subjects.join("\n"),
  };
  let launched = c.status === "launched", proposal = c.proposal, fill = c.fill, stats = c.stats, timer = null;
  const payload = () => ({
    name: w.name,
    config: { offer: w.offer, audience: w.audience, count: Number(w.count) || 10, rules: w.rules, angles: w.angles,
              follow_ups: w.followUps, proof: w.proof, asks: w.asks, avoid_subjects: w.avoid },
  });
  const save = async () => {
    const r = await api(`/api/campaigns/${id}`, { method: "PUT", body: payload() });
    w.name = r.name; stats = r.stats;
    return r;
  };

  const angleBlock = (a, i) => `<div class="camp-item" data-block="angle-${i}">
      <div class="camp-item-head"><b>Angle ${i + 1}</b><button class="btn sm ghost" data-del-angle="${i}">${icon("x", "sm")}Remove</button></div>
      <label class="field">Name<input type="text" data-list="angles" data-i="${i}" data-k="name" value="${esc(a.name)}" placeholder="e.g. They post often"></label>
      <label class="field">Use it when<input type="text" data-list="angles" data-i="${i}" data-k="fits" value="${esc(a.fits)}" placeholder="the kind of lead this opening suits"></label>
      <label class="field">Subject<input type="text" data-list="angles" data-i="${i}" data-k="subject" value="${esc(a.subject)}" placeholder="your [specific topic]"></label>
      <label class="field">Email<textarea rows="9" data-list="angles" data-i="${i}" data-k="body" placeholder="Hi [First Name],&#10;&#10;...">${esc(a.body)}</textarea></label></div>`;
  const followBlock = (f, i) => `<div class="camp-item">
      <div class="camp-item-head"><b>Follow-up ${i + 1}</b><button class="btn sm ghost" data-del-follow="${i}">${icon("x", "sm")}Remove</button></div>
      <div class="two-fields"><label class="field">Name<input type="text" data-list="followUps" data-i="${i}" data-k="name" value="${esc(f.name)}" placeholder="e.g. A new idea"></label>
      <label class="field">Send after (days from email 1)<input type="number" min="1" max="60" data-list="followUps" data-i="${i}" data-k="wait_days" value="${esc(f.wait_days || "")}" placeholder="${i ? 7 : 3}"></label></div>
      <label class="field">Email<textarea rows="7" data-list="followUps" data-i="${i}" data-k="body">${esc(f.body)}</textarea></label></div>`;
  const set = (title, blurb, body) => `<div class="set"><div><h3>${title}</h3>${blurb ? `<p>${blurb}</p>` : ""}</div><div class="fields">${body}</div></div>`;
  const text = (key, label, help, rows = 3, ph = "") => `<label class="field">${label}${help ? `<span class="help">${help}</span>` : ""}<textarea rows="${rows}" data-key="${key}" placeholder="${esc(ph)}">${esc(w[key])}</textarea></label>`;

  const resultsCard = () => {
    const s = stats;
    if (!launched && !s.leads) return "";
    const stat = (label, value, foot = "") => `<div class="card stat"><div class="label">${label}</div><div class="value">${value}</div>${foot ? `<div class="foot">${foot}</div>` : ""}</div>`;
    const rate = s.sent ? `${Math.round((s.replied / s.sent) * 100)}% of sent` : "";
    const angles = s.by_angle.length ? `<div class="card" style="margin-top:12px"><div class="card-head">${icon("activity")}Replies by angle</div><div class="table-wrap"><table class="grid plain">
        <thead><tr><th>Angle</th><th class="tnum">Sent</th><th class="tnum">Replies</th><th class="tnum">Reply rate</th></tr></thead><tbody>${s.by_angle.map((a) => `<tr><td>${esc(a.angle)}</td><td class="tnum">${a.sent}</td><td class="tnum">${a.replied}</td><td class="tnum">${a.sent ? Math.round((a.replied / a.sent) * 100) : 0}%</td></tr>`).join("")}</tbody></table></div></div>` : "";
    return `<div class="camp-results"><div class="stats">${stat("Leads found", s.leads, plural(s.people, "person", "people"))}${stat("Emails to review", s.to_review, s.approved ? `${s.approved} approved` : "")}${stat("Sent", s.sent)}${stat("Replies", s.replied, rate)}</div>
      <p class="help" style="margin:10px 0 0">${s.opted_out ? plural(s.opted_out, "opt-out") + " · " : ""}${s.bounced ? plural(s.bounced, "bounce") + " · " : ""}${s.meetings ? plural(s.meetings, "meeting") + " · " : ""}Opens aren't counted; replies are what matter. <a href="#/review">Review emails</a></p>${angles}</div>`;
  };
  const banner = () => {
    if (proposal) {
      return `<div class="callout blue">${icon("sparkles")}<div><b>Your document is read.</b> The agent suggests ${plural(proposal.angles.length, "angle")}, ${plural(proposal.follow_ups.length, "follow-up")}${proposal.proof.length ? `, ${plural(proposal.proof.length, "proof line")}` : ""} and the offer and audience it found. Nothing is changed until you use it, and you can edit everything after.</div>
        <button class="btn" data-proposal="discard">Discard</button><button class="btn primary" data-proposal="use">Use the suggestion</button></div>`;
    }
    if (fill && ["queued", "running"].includes(fill.status)) return `<div class="callout blue"><span class="spin" aria-label="working"></span><div><b>Reading your document…</b> This takes a minute or two. You can keep editing; the suggestion appears here. <a href="#/activity">View run</a></div></div>`;
    if (fill && ["failed", "cancelled"].includes(fill.status)) return `<div class="callout red">${icon("alert")}<div><b>The agent couldn't read your document.</b> ${esc((fill.result || "").slice(0, 240))} Try again, or fill the form by hand.</div></div>`;
    return "";
  };

  const draw = () => {
    const y = main.scrollTop;
    const missing = campaignMissing(w);
    setTop("rocket", "Campaigns", esc(w.name),
      `<a class="btn ghost" href="#/campaigns"><span style="display:inline-flex;transform:rotate(180deg)">${icon("chevron", "sm")}</span>All campaigns</a><button class="btn" id="camp-dup">${icon("copy", "sm")}Duplicate</button><button class="btn danger" id="camp-del">${icon("x", "sm")}Delete</button><button class="btn" id="camp-save">Save changes</button><button class="btn primary" id="camp-launch">${icon("rocket", "sm")}${launched ? "Find more leads" : "Launch campaign"}</button>`);
    main.innerHTML = `<div class="page settings">
      <div id="camp-banner" style="display:grid;gap:10px">${banner()}</div>
      ${missing.length ? `<div class="callout">${icon("alert")}<div><b>To launch, add:</b> ${missing.map(esc).join(", ")}.</div></div>` : ""}
      ${resultsCard()}
      ${set("Campaign name", "", `<label class="field">Name<input type="text" data-key="name" value="${esc(w.name)}"></label>`)}
      ${set("Start from your own playbook", "Already have the wording written down? Paste it and an agent fills this form from it. You review the result and change anything.",
        `<label class="field">Paste your playbook, notes or example emails
            <textarea rows="6" id="camp-doc" placeholder="Paste text here. A .txt or .md file works too."></textarea></label>
          <div class="actions"><button class="btn" id="camp-file">${icon("upload", "sm")}Load a text file</button><input type="file" id="camp-file-input" accept=".txt,.md,.markdown,.html,.eml,text/plain" hidden>
          <button class="btn" id="camp-fill">${icon("sparkles", "sm")}Fill the form from this</button></div>
          <p class="help" style="margin:0">For a PDF, copy its text and paste it here.</p>`)}
      ${set("Your offer", "What the person gets, in one plain sentence. Every email and deck in this campaign sells this.",
        text("offer", "What are you offering?", "", 3, "e.g. We handle X for Y so they get Z"))}
      ${set("Who to find", "Describe the kind of lead, where they are and what shows they could use your offer. The agent searches free public sources for them.",
        `${text("audience", "Who should the agent look for?", "", 5, "The kind of lead, where, and what shows they need it")}
         <label class="field">How many leads to find<input type="number" min="1" max="100" data-key="count" value="${esc(w.count)}"></label>`)}
      ${set("First-email angles", "Different openings for different kinds of lead. Write the email the way you would, with [blanks] for what is specific to each person. The writer picks the angle that fits each lead and fills the blanks with a real detail about them, so no two emails are identical.",
        `${w.angles.map(angleBlock).join("")}<div class="actions"><button class="btn" id="camp-add-angle" ${w.angles.length >= CAMPAIGN_LIMITS.angles ? "disabled" : ""}>${icon("plus", "sm")}Add an angle</button></div>`)}
      ${set("Follow-ups", `Sent only when there has been no reply, and each should add something new. Up to ${CAMPAIGN_LIMITS.followUps}; an email sequence here is the first email plus two follow-ups.`,
        `${w.followUps.map(followBlock).join("")}<div class="actions"><button class="btn" id="camp-add-follow" ${w.followUps.length >= CAMPAIGN_LIMITS.followUps ? "disabled" : ""}>${icon("plus", "sm")}Add a follow-up</button></div>`)}
      ${set("Proof you can use", "Real clients, results or examples you can back up. The writer cites only these. Leave it empty and the emails claim no clients or results.",
        text("proof", "One per line", "", 4, "We created [what] for [client]"))}
      ${set("Asks and subjects", "How each email ends, and subject lines the writer must stay away from. The email check rejects an avoided subject.",
        `${text("asks", "Asks the writer can use (one per line)", "", 3, "Want 3 ideas based on your recent posts?")}${text("avoid", "Subjects to avoid (one per line)", "", 3, "Quick question")}`)}
      ${set("Rules for the writer", "Anything else the writer must follow: tone, a personalization checklist, what never to say.",
        text("rules", "Your rules", "", 5, ""))}
    </div>`;
    main.scrollTop = y;
    wire();
  };

  const collectText = () => { // what's typed in the document box isn't part of the campaign: keep it across a redraw
    const box = $("#camp-doc");
    return box ? box.value : "";
  };
  const redraw = () => { const doc = collectText(); draw(); if (doc) $("#camp-doc").value = doc; };

  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const watchFill = () => {
    stop();
    timer = setInterval(async () => {
      if (state.page !== "campaigns" || !$("#camp-banner")) return stop();
      try {
        const fresh = await api(`/api/campaigns/${id}`);
        proposal = fresh.proposal; fill = fresh.fill;
        $("#camp-banner").innerHTML = banner();
        wireBanner();
        if (proposal || !fill || !["queued", "running"].includes(fill.status)) stop();
      } catch { /* the server may be busy: try again next tick */ }
    }, 4000);
  };

  const useProposal = async () => {
    const p = proposal;
    for (const key of ["offer", "audience", "rules"]) if (p[key]) w[key] = p[key];
    if (p.angles.length) w.angles = p.angles.map((a) => ({ ...a }));
    if (p.follow_ups.length) w.followUps = p.follow_ups.map((f) => ({ ...f }));
    if (p.proof.length) w.proof = p.proof.join("\n");
    if (p.asks.length) w.asks = p.asks.join("\n");
    if (p.avoid_subjects.length) w.avoid = p.avoid_subjects.join("\n");
    await api(`/api/campaigns/${id}/proposal`, { method: "DELETE" });
    proposal = null;
    redraw();
    toast("Filled in from your document. Check it, then save.");
  };
  const wireBanner = () => $$("[data-proposal]").forEach((b) => (b.onclick = async () => {
    try {
      if (b.dataset.proposal === "use") return await useProposal();
      await api(`/api/campaigns/${id}/proposal`, { method: "DELETE" });
      proposal = null; $("#camp-banner").innerHTML = banner();
    } catch (e) { fail(e); }
  }));

  function wire() {
    // Every field writes straight into the working copy.
    main.oninput = (e) => {
      const t = e.target;
      if (t.dataset.list) w[t.dataset.list][Number(t.dataset.i)][t.dataset.k] = t.value;
      else if (t.dataset.key) w[t.dataset.key] = t.value;
    };
    $$("[data-del-angle]").forEach((b) => (b.onclick = () => { w.angles.splice(Number(b.dataset.delAngle), 1); redraw(); }));
    $$("[data-del-follow]").forEach((b) => (b.onclick = () => { w.followUps.splice(Number(b.dataset.delFollow), 1); redraw(); }));
    $("#camp-add-angle").onclick = () => { w.angles.push({ name: "", fits: "", subject: "", body: "" }); redraw(); };
    $("#camp-add-follow").onclick = () => { w.followUps.push({ name: "", body: "", wait_days: "" }); redraw(); };
    $("#camp-save").onclick = async () => { try { await save(); toast("Campaign saved."); redraw(); } catch (e) { fail(e); } };
    $("#camp-dup").onclick = async () => {
      try { await save(); const copy = await api(`/api/campaigns/${id}/duplicate`, { method: "POST" }); stop(); location.hash = `#/campaigns?id=${copy.id}`; toast("Copied. Change what you want to test."); } catch (e) { fail(e); }
    };
    $("#camp-del").onclick = () => modal({
      title: "Delete this campaign?", art: "x", danger: true, confirm: "Delete campaign",
      intro: "Its leads and emails stay where they are; they just no longer belong to a campaign. Emails already sent are not affected.",
      onConfirm: async () => { await api(`/api/campaigns/${id}`, { method: "DELETE" }); stop(); location.hash = "#/campaigns"; },
    });
    $("#camp-file").onclick = () => $("#camp-file-input").click();
    $("#camp-file-input").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { $("#camp-doc").value = await file.text(); toast(`Loaded ${esc(file.name)}. Press Fill the form.`); } catch (err) { fail(err); }
    };
    $("#camp-fill").onclick = async () => {
      const document_ = $("#camp-doc").value.trim();
      if (document_.length < 40) return fail(new Error("Paste your playbook, notes or an example email first."));
      try {
        if (!(await ensureEngine())) return;
        const r = await api(`/api/campaigns/${id}/fill`, { method: "POST", body: { document: document_ } });
        state.jobsSeen[r.job.id] = "running";
        proposal = null; fill = { id: r.job.id, status: "running" };
        $("#camp-banner").innerHTML = banner();
        watchFill(); refreshOverview();
      } catch (e) { fail(e); }
    };
    $("#camp-launch").onclick = async () => {
      const missing = campaignMissing(w);
      if (missing.length) return fail(new Error(`Add ${missing.join(", ")} first.`));
      try { await save(); } catch (e) { return fail(e); }
      modal({
        title: launched ? "Find more leads for this campaign" : "Launch this campaign", art: "rocket",
        intro: "The agent finds leads that fit, researches them, builds a deck for each and writes their emails in your angles. <b>Nothing is sent</b>: every email waits in Review for you.",
        body: `<label class="field">How many leads<input type="number" min="1" max="100" id="camp-count" value="${esc(w.count)}"></label>`,
        confirm: launched ? "Find more" : "Launch",
        onConfirm: async (root) => {
          if (!(await ensureEngine())) return true;
          const count = Number($("#camp-count", root).value) || 10;
          const r = await api(`/api/campaigns/${id}/launch`, { method: "POST", body: { count } });
          state.jobsSeen[r.job.id] = "running";
          launched = true;
          toast(`Started “${esc(r.job.title)}”. <a href="#/activity">View run</a>`, "ok", 7000);
          refreshOverview();
          redraw();
        },
      });
    };
    wireBanner();
  }

  draw();
  if (fill && ["queued", "running"].includes(fill.status)) watchFill();
}

PAGES.campaigns = async () => {
  const id = Number(new URLSearchParams((location.hash.split("?")[1] || "")).get("id")) || null;
  return id ? campaignEditor(id) : campaignList();
};

PAGES.settings = async () => {
  const [s, tpl] = await Promise.all([api("/api/settings"), api("/api/templates")]);
  const f = s.settings;
  const templateList = (steps) => steps.map((t) => `<div class="toggle-row" data-tpl-row="${t.step}"><div>
      <div style="font-weight:500">Step ${t.step} · ${esc(t.name)}</div>
      <div style="color:var(--text-2);font-size:12.5px">${t.mode === "fixed" ? `Your template${t.subject ? `: “${esc(t.subject)}”` : ""}` : "The AI writes it fresh for each lead"}</div></div>
      <div class="actions">${t.mode === "fixed" ? `<button class="btn sm" data-tpl-edit="${t.step}">${icon("edit", "sm")}Replace</button><button class="btn sm" data-tpl-remove="${t.step}">${icon("x", "sm")}Remove</button>` : ""}</div></div>`).join("");
  const field = (key, extra = "") => {
    const x = f[key];
    if (!x) return "";  // the page is newer than the running server: restart Leadsmith to get this setting
    if (x.kind === "choice") return `<label class="field">${esc(x.label)}${x.help ? `<span class="help">${esc(x.help)}</span>` : ""}<select data-key="${key}">${x.options.map(([v, name]) => `<option value="${esc(v)}" ${v === x.value ? "selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
    if (x.kind === "bool") return `<div class="toggle-row"><div><div style="font-weight:500">${esc(x.label)}</div>${x.help ? `<div style="color:var(--text-2);font-size:12.5px">${esc(x.help)}</div>` : ""}</div>
      <label class="switch"><input type="checkbox" data-key="${key}" ${x.value === "true" ? "checked" : ""} aria-label="${esc(x.label)}"><span></span></label></div>`;
    if (x.kind === "textarea") return `<label class="field">${esc(x.label)}${x.help ? `<span class="help">${esc(x.help)}</span>` : ""}<textarea rows="3" data-key="${key}">${esc(x.value)}</textarea></label>`;
    const type = x.kind === "secret" ? "password" : x.kind === "int" ? "number" : "text";
    const ph = x.kind === "secret" ? (x.is_set ? "Saved. Type to replace" : "xxxx xxxx xxxx xxxx") : "";
    return `<label class="field">${esc(x.label)}${x.help ? `<span class="help">${esc(x.help)}</span>` : ""}<input type="${type}" data-key="${key}" value="${esc(x.value)}" ${ph ? `placeholder="${esc(ph)}"` : ""} ${type === "number" ? 'style="width:120px"' : ""} ${extra}></label>`;
  };
  const set = (title, blurb, body) => `<div class="set"><div><h3>${title}</h3>${blurb ? `<p>${blurb}</p>` : ""}</div><div class="fields">${body}</div></div>`;
  setTop("settings", "Settings", "", `<button class="btn primary" id="save-settings">Save changes</button>`);
  main.innerHTML = `<div class="page settings">
    ${set("Agent engine", "",
      `${engineCards(s.engines, s.engine)}
       ${modelPicker(s.engine, f.AGENT_MODEL.value)}
       ${field("USE_SUBAGENTS")}`)}
    ${set("Email account", "",
      `${field("MAIL_PROVIDER")}${field("REPLY_CHECK")}${field("GMAIL_ADDRESS")}${field("GMAIL_APP_PASSWORD", 'autocomplete="new-password"')}
       <div class="actions"><button class="btn sm" id="test-gmail">${icon("refresh", "sm")}Test connection</button><span id="gmail-result" style="color:var(--text-2);font-size:12.5px"></span></div>`)}
    ${set("Sending", "", `${field("TEST_RECIPIENT", 'placeholder="you+test@gmail.com"')}${field("ALLOW_GUESSED_EMAILS")}${field("AUTO_FOLLOWUPS")}${field("DAILY_SEND_LIMIT")}${field("WARMUP")}${field("WARMUP_START")}${field("WARMUP_STEP")}${field("SEND_GAP_SECONDS")}${field("SEND_HOURS", 'placeholder="9-17"')}${field("SEND_WEEKDAYS_ONLY")}${field("PROSPECT_TIMEZONE")}`)}
    ${set("Signature", "", `${field("SENDER_NAME")}${field("SENDER_SIGNATURE")}${field("POSTAL_ADDRESS")}${field("OPT_OUT_LINE")}`)}
    ${set("Email templates", "Your own wording for the emails in a sequence. Steps without one are written by the AI.",
      `<div id="tpl-list">${templateList(tpl.steps)}</div>
       <div class="actions"><button class="btn" id="tpl-add">${icon("upload", "sm")}Add email template</button></div>`)}
    ${set("Verified emails", "", field("BETTERCONTACT_API_KEY", 'autocomplete="off"'))}
    ${set("Decks", s.browser ? "" : "No Chrome or Edge found, so decks are saved as HTML.", `${field("DECK_ENGINE", 'placeholder="opencode"')}${field("DECK_MODEL")}${field("DECK_COLOR")}`)}
    ${set("Data", "",
      `<div class="field">Export CSV<div class="actions"><a class="btn sm" href="/api/export/sequences">${icon("download", "sm")}Sequences</a><a class="btn sm" href="/api/export/contacts">${icon("download", "sm")}People</a><a class="btn sm" href="/api/export/accounts">${icon("download", "sm")}Companies</a></div></div>
       <label class="field">Do-not-contact list
         <div style="display:flex;gap:8px"><input type="text" id="dnc" placeholder="person@company.com or company.com"><button class="btn" id="dnc-add">Add</button></div></label>`)}
  </div>`;
  $("#save-settings").onclick = async () => {
    // Send only what changed on this page, so a stale tab can't overwrite other settings.
    const body = {};
    $$("[data-key]").forEach((el) => {
      const value = el.type === "checkbox" ? el.checked : el.value;
      if (String(value) !== el.dataset.orig) body[el.dataset.key] = value;
    });
    if (!Object.keys(body).length) return toast("Nothing changed");
    try { await api("/api/settings", { method: "PUT", body }); toast("Settings saved"); refreshOverview(); render(); } catch (e) { fail(e); }
  };
  $$("[data-key]").forEach((el) => (el.dataset.orig = String(el.type === "checkbox" ? el.checked : el.value)));
  wireModelPicker(main);
  wireEngineCards(main, s.engines, (connected) => { if (connected !== null) { refreshOverview(); render(); } });
  // Email templates: re-read them after every change so the list always shows what the writer will use.
  const openTemplates = async (step) => {
    const fresh = await api("/api/templates");
    templateModal({ steps: fresh.steps, placeholders: fresh.placeholders, step: step || 1, onSaved: reloadTemplates });
  };
  const wireTemplates = (steps) => {
    $$("[data-tpl-edit]").forEach((b) => (b.onclick = () => openTemplates(Number(b.dataset.tplEdit)).catch(fail)));
    $$("[data-tpl-remove]").forEach((b) => (b.onclick = () => {
      const step = Number(b.dataset.tplRemove), t = steps.find((x) => x.step === step);
      modal({ title: `Remove your template for step ${step}?`, art: "mail", danger: true, confirm: "Remove",
        intro: "The AI will write this email fresh for each lead again. Your extra instruction for the step, if any, is kept.",
        onConfirm: async () => {
          await api(`/api/templates/${step}`, { method: "PUT", body: { mode: "ai", instruction: t?.instruction || "" } });
          toast(`Step ${step} goes back to the AI`);
          await reloadTemplates();
        } });
    }));
  };
  const reloadTemplates = async () => {
    const fresh = await api("/api/templates");
    $("#tpl-list").innerHTML = templateList(fresh.steps);
    wireTemplates(fresh.steps);
  };
  wireTemplates(tpl.steps);
  $("#tpl-add").onclick = () => openTemplates(tpl.steps.find((t) => t.mode !== "fixed")?.step || 1).catch(fail);
  $("#test-gmail").onclick = async () => {
    // Save a changed address or app password first: the test reads the saved settings.
    const body = {};
    ["MAIL_PROVIDER", "REPLY_CHECK", "GMAIL_ADDRESS", "GMAIL_APP_PASSWORD"].forEach((key) => {
      const el = $(`[data-key="${key}"]`);
      if (el && el.value !== el.dataset.orig) body[key] = el.value;
    });
    $("#gmail-result").textContent = Object.keys(body).length ? "Saving and testing…" : "Testing…";
    try {
      if (Object.keys(body).length) {
        await api("/api/settings", { method: "PUT", body });
        Object.keys(body).forEach((key) => { const el = $(`[data-key="${key}"]`); el.dataset.orig = el.value; });
        refreshOverview();
      }
      const r = await api("/api/settings/test-gmail", { method: "POST", body: {} });
      const msg = r.result === "ok" ? "Connected" : r.result === "not configured" ? "Enter your email address and app password first."
        : /535|Username and Password not accepted|BadCredentials|AUTHENTICATIONFAILED|Invalid credentials/i.test(r.result) && !/IMAP/.test(r.result) ? "The login was rejected. Check the email provider, and use an app password, not your normal password."
        : r.result;
      $("#gmail-result").textContent = msg;
      $("#gmail-result").style.color = r.result === "ok" ? "var(--green)" : "var(--red)";
    } catch (e) { fail(e); }
  };
  $("#dnc-add").onclick = async () => {
    const value = $("#dnc").value.trim();
    if (!value) return;
    try { const r = await api("/api/suppress", { method: "POST", body: { value } }); toast(`${esc(r.suppressed)} will never be contacted`); $("#dnc").value = ""; } catch (e) { fail(e); }
  };
};

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ── boot ───────────────────────────────────────────────────────────────
(async () => {
  await refreshOverview();
  try { const { jobs } = await api("/api/jobs"); jobs.forEach((j) => (state.jobsSeen[j.id] = j.status)); } catch { /* ignore */ }
  render();
  setInterval(refreshOverview, 8000);
  setInterval(pollJobs, 4000);
})();
