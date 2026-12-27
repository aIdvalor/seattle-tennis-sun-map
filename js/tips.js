// Player tips for the selected court.
// Tips come only from real players through the form. They are saved by the local
// server (scripts/serve.mjs) to site/data/player-tips.json, so every browser that
// opens this local map reads the same list. Tips never feed the sun, wind,
// lights, or glare answer.

import { TIPS_FORM } from "./tips-form-config.js";

const TIPS_URL = "./api/player-tips";
// Static copy of the saved tips. Used when the local tips API is not there,
// for example on a static host such as GitHub Pages.
const STATIC_TIPS_URL = "./data/player-tips.json";
const PUBLISHED_NOTE = "New tips can't be saved on this published page.";
function configuredFormUrl() {
  try {
    const u = new URL(TIPS_FORM.url);
    const google = u.hostname === "docs.google.com" && /^\/forms\/(?:u\/\d+\/)?d\/.+\/viewform\/?$/.test(u.pathname);
    const short = u.hostname === "forms.gle" && u.pathname.length > 1;
    return u.protocol === "https:" && (google || short) ? u : null;
  } catch {
    return null;
  }
}
const FORM_URL = configuredFormUrl();
const FORM_FAQ = "Yes. The Player tips section below the court map and court details shows the tips players already left for the selected court. You can send a short tip, a 1 to 5 star rating for court quality and playability, or both, through a Google Form. Tips are reviewed before they appear. They are player reports, not Seattle Parks facts, and they never change the sun, wind, lights, or glare answer.";
const PUBLISHED_FAQ = "Yes. The Player tips section below the court map and court details shows the tips players already left for the selected court. Tips can be read on this published page, but a new tip cannot be saved. They are player reports, not Seattle Parks facts, and they never change the sun, wind, lights, or glare answer.";
const REFRESH_MS = 15000;

const t = {
  panel: document.getElementById("player-tips"),
  chip: document.getElementById("tips-court-chip"),
  form: document.getElementById("tips-form"),
  formCourt: document.getElementById("tips-form-court"),
  text: document.getElementById("tip-text"),
  name: document.getElementById("tip-name"),
  picker: document.getElementById("star-picker"),
  submit: document.getElementById("tips-submit"),
  status: document.getElementById("tips-status"),
  clearStars: document.getElementById("star-clear"),
  unknown: document.getElementById("tips-unknown"),
  list: document.getElementById("tips-list"),
  published: document.getElementById("tips-published"),
  publishedText: document.getElementById("tips-published-text"),
  formLink: document.getElementById("tips-form-link"),
  faqShare: document.getElementById("faq-share-answer"),
  faqJson: document.getElementById("faq-jsonld"),
};

let tips = [];
let loadState = "loading"; // loading | ok | error
let staticMode = false; // true when tips came from the static file because the tips API is unavailable
let currentCourt = null; // { id, name } or null when no mapped court is selected
let hoverRating = 0;
let submitting = false;
let showEarlier = false; // "Read more" reveals tips older than the latest three
const LATEST_COUNT = 3;

function selectedRating() {
  const checked = t.form.querySelector('input[name="tip-rating"]:checked');
  return checked ? Number(checked.value) : 0;
}

function paintStars() {
  const chosen = selectedRating();
  if (t.clearStars) t.clearStars.hidden = !chosen;
  const shown = hoverRating || chosen;
  for (const label of t.picker.querySelectorAll(".star-opt")) {
    const value = Number(label.querySelector("input").value);
    label.classList.toggle("lit", value <= shown);
    label.classList.toggle("preview", hoverRating > 0 && hoverRating !== chosen);
  }
}

function setStatus(message, kind) {
  t.status.textContent = message || "";
  t.status.className = "tips-status" + (kind ? " " + kind : "");
}

function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function starText(rating) {
  const n = Math.max(0, Math.min(5, Number(rating) || 0));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function hasRating(tip) {
  const n = Number(tip?.rating);
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

function tipCard(tip) {
  const li = el("li", "tip-card");
  const top = el("div", "tip-top");
  // Stars only when the player gave a rating.
  if (hasRating(tip)) {
    const stars = el("span", "tip-stars", starText(tip.rating));
    stars.setAttribute("aria-label", "Court quality and playability: " + tip.rating + " out of 5 stars");
    top.appendChild(stars);
    top.appendChild(el("span", "tip-rating-num", tip.rating + "/5"));
  }
  const meta = el("span", "tip-meta");
  meta.appendChild(el("span", "tip-name", tip.name || "a player"));
  const date = formatDate(tip.createdAt);
  if (date) meta.appendChild(el("time", "tip-date", date));
  top.appendChild(meta);
  li.appendChild(top);
  // Tip text only when the player wrote one.
  const text = typeof tip.text === "string" ? tip.text.trim() : "";
  if (text) li.appendChild(el("p", "tip-text", text));
  li.appendChild(el("span", "tip-tag", hasRating(tip) && !text ? "Player rating" : "Player report"));
  return li;
}

function applyPublishedMode() {
  // Static page: hide the share form so nobody fills it in, and say up front
  // that new tips can't be saved here. The local server keeps the form.
  if (t.published) t.published.hidden = !staticMode;
  t.panel.classList.toggle("is-published", staticMode);
  if (!staticMode) return;
  const faq = FORM_URL ? FORM_FAQ : PUBLISHED_FAQ;
  if (FORM_URL) {
    const mapped = Boolean(currentCourt);
    t.publishedText.textContent = mapped
      ? "Played at " + currentCourt.name + "? Leave a tip, a star rating, or both in a Google Form. Tips are reviewed before they appear."
      : "Select one of the 56 mapped sites to share a tip.";
    if (mapped) {
      const url = new URL(FORM_URL.href);
      if (/^entry\.\d+$/.test(TIPS_FORM.courtEntry)) {
        url.searchParams.set("usp", "pp_url");
        url.searchParams.set(TIPS_FORM.courtEntry, currentCourt.name);
      }
      t.formLink.href = url.href;
      t.formLink.textContent = "Share a tip ↗";
      t.formLink.setAttribute("aria-label", "Share a tip for " + currentCourt.name + " on Google Forms (opens in a new tab)");
      t.formLink.hidden = false;
    } else {
      t.formLink.removeAttribute("href");
      t.formLink.hidden = true;
    }
  }
  if (t.faqShare) t.faqShare.textContent = faq;
  if (t.faqJson) {
    try {
      const data = JSON.parse(t.faqJson.textContent);
      for (const q of data.mainEntity || []) {
        if (q && q.name === "Can players share what they noticed at a court?" && q.acceptedAnswer) {
          q.acceptedAnswer.text = faq;
        }
      }
      t.faqJson.textContent = JSON.stringify(data, null, 2);
    } catch {
      // Leave the structured data as written if it cannot be parsed.
    }
  }
}

function renderTips() {
  applyPublishedMode();
  t.list.innerHTML = "";
  // Layout only: with no tips for this court, the band shows one compact row
  // (the short empty note beside the share form) instead of two columns.
  const hasTips = Boolean(currentCourt) && loadState === "ok" && tips.some((tip) => tip && tip.courtId === currentCourt.id);
  t.panel.classList.toggle("is-empty", !hasTips);
  const mapped = Boolean(currentCourt);
  // Keep the form hidden until we know whether tips can be saved here,
  // and keep it hidden on the published page.
  t.form.hidden = !mapped || staticMode || loadState === "loading";
  t.unknown.hidden = mapped;
  t.chip.textContent = mapped ? currentCourt.name : "No mapped site";
  t.formCourt.textContent = mapped ? currentCourt.name : "this court";
  if (!mapped) return;

  if (loadState === "loading") {
    t.list.appendChild(el("li", "tips-empty", "Loading player tips…"));
    return;
  }
  if (loadState === "error") {
    t.list.appendChild(el("li", "tips-empty tips-load-error", "Player tips could not be loaded right now. Please reload the page."));
    return;
  }

  const mine = tips
    .filter((tip) => tip && tip.courtId === currentCourt.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  if (!mine.length) {
    t.list.appendChild(el("li", "tips-empty", "No player tips yet for this court."));
    return;
  }

  // Progressive disclosure: latest three first, newest first. Earlier ones on "Read more".
  const latest = mine.slice(0, LATEST_COUNT);
  const earlier = mine.slice(LATEST_COUNT);
  for (const tip of latest) t.list.appendChild(tipCard(tip));

  if (earlier.length && showEarlier) {
    for (const tip of earlier) t.list.appendChild(tipCard(tip));
  }
  if (earlier.length) {
    const li = el("li", "tips-more-row");
    const btn = el("button", "tips-more", showEarlier ? "Show fewer" : "Read more");
    btn.type = "button";
    btn.setAttribute("aria-expanded", showEarlier ? "true" : "false");
    if (!showEarlier) btn.appendChild(el("span", "tips-more-count", ` (${earlier.length} earlier)`));
    btn.addEventListener("click", () => {
      showEarlier = !showEarlier;
      renderTips();
      const again = t.list.querySelector(".tips-more");
      if (again) again.focus();
    });
    li.appendChild(btn);
    t.list.appendChild(li);
  }
}

async function loadTips() {
  try {
    const res = await fetch(TIPS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!Array.isArray(data?.tips)) throw new Error("Unexpected tips response");
    tips = data.tips;
    staticMode = false;
    loadState = "ok";
  } catch {
    // No tips API (static host): show whatever is saved in the static file.
    try {
      const res = await fetch(STATIC_TIPS_URL, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const list = Array.isArray(data) ? data : Array.isArray(data?.tips) ? data.tips : null;
      if (!list) throw new Error("Unexpected tips file");
      tips = list;
      staticMode = true;
      loadState = "ok";
    } catch {
      loadState = "error";
      // The tips API is not here, so this is the published static page.
      staticMode = true;
    }
  }
  renderTips();
}

/** Called by app.js whenever the selected court (or unknown-address state) changes. */
export function syncTipsCourt(court, unknown) {
  const next = !unknown && court?.id ? { id: court.id, name: court.name } : null;
  const changed = (next?.id || null) !== (currentCourt?.id || null);
  currentCourt = next;
  if (changed) {
    setStatus("");
    showEarlier = false;
  }
  renderTips();
}

async function submitTip(e) {
  e.preventDefault();
  if (submitting || !currentCourt) return;
  const text = t.text.value.replace(/\s+/g, " ").trim();
  const rating = selectedRating();
  const name = t.name.value.replace(/\s+/g, " ").trim();

  // A tip, a star rating, or both. Only a submission with neither is rejected.
  if (!text && !rating) {
    setStatus("Write a short tip, choose stars for court quality and playability, or both. Nothing was saved.", "bad");
    t.text.focus();
    return;
  }

  if (staticMode) {
    setStatus(PUBLISHED_NOTE + " Nothing was saved.", "bad");
    return;
  }

  submitting = true;
  t.submit.disabled = true;
  setStatus("Saving…");
  const courtAtSubmit = currentCourt;
  try {
    const res = await fetch(TIPS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courtId: courtAtSubmit.id, text, rating: rating || null, name }),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || !data?.tip?.id) {
      if (res.status === 404 || res.status === 405 || res.status === 501 || !data) {
        // The tips API disappeared or is not available on this host.
        staticMode = true;
        renderTips();
        return;
      }
      const why = data?.error ? " " + data.error : "";
      setStatus("Your tip was not saved." + why, "bad");
      return;
    }
    tips = tips.filter((tip) => tip.id !== data.tip.id).concat([data.tip]);
    loadState = "ok";
    t.form.reset();
    hoverRating = 0;
    paintStars();
    renderTips();
    const what = text && rating ? "tip and rating" : rating ? "rating" : "tip";
    setStatus("Thanks. Your " + what + " for " + courtAtSubmit.name + (what === "tip and rating" ? " were" : " was") + " saved and is now visible to everyone opening this map.", "ok");
    loadTips();
  } catch {
    setStatus("Your tip was not saved. Please try again in a moment.", "bad");
  } finally {
    submitting = false;
    t.submit.disabled = false;
  }
}

export function initTips() {
  t.form.addEventListener("submit", submitTip);
  if (t.clearStars) {
    t.clearStars.addEventListener("click", () => {
      for (const input of t.form.querySelectorAll('input[name="tip-rating"]')) input.checked = false;
      hoverRating = 0;
      paintStars();
    });
  }
  t.picker.addEventListener("change", () => {
    hoverRating = 0;
    paintStars();
  });
  for (const label of t.picker.querySelectorAll(".star-opt")) {
    label.addEventListener("mouseenter", () => {
      hoverRating = Number(label.querySelector("input").value);
      paintStars();
    });
  }
  t.picker.addEventListener("mouseleave", () => {
    hoverRating = 0;
    paintStars();
  });
  paintStars();
  loadTips();
  setInterval(() => {
    if (!submitting && document.visibilityState === "visible") loadTips();
  }, REFRESH_MS);
}
