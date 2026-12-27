// Shareable court and Seattle date/time. Query parameters keep the selection
// intact when social networks open the link.
import { formatMinutes12h } from "./solar.js";

const KEYS = ["court", "date", "time"];

export function applyOrientation(court, index) {
  if (!court?.orientationOptions) return court;
  const option = court.orientationOptions[index] || court.orientationOptions[0];
  const { label, ...values } = option;
  return { ...court, ...values, orientationIndex: court.orientationOptions[index] ? index : 0 };
}

function validDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (y < 1000) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function restoreFromUrl(state) {
  const p = new URL(window.location.href).searchParams;
  const court = state.courts.find((c) => c.id === p.get("court"));
  if (court) state.selectedCourt = applyOrientation(court, p.get("direction") === "2" ? 1 : 0);
  if (validDate(p.get("date"))) state.dateStr = p.get("date");
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(p.get("time") || "");
  if (time) state.minutesOfDay = Number(time[1]) * 60 + Number(time[2]);
}

function pad(n) { return String(n).padStart(2, "0"); }

export function shareUrl(state) {
  const url = new URL(window.location.href);
  if (state.selectedCourt) url.searchParams.set("court", state.selectedCourt.id);
  url.searchParams.set("date", state.dateStr);
  url.searchParams.set("time", pad(Math.floor(state.minutesOfDay / 60)) + ":" + pad(state.minutesOfDay % 60));
  if (state.selectedCourt?.orientationOptions && state.selectedCourt.orientationIndex === 1) url.searchParams.set("direction", "2");
  else url.searchParams.delete("direction");
  url.hash = "";
  return url.href;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Try the fallback below.
  }
  const previous = document.activeElement;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  area.remove();
  if (previous && previous.focus) previous.focus({ preventScroll: true });
  return ok;
}

export function createSharing(state) {
  const bar = document.getElementById("share-court");
  const copy = document.getElementById("share-copy");
  const x = document.getElementById("share-x");
  const fb = document.getElementById("share-facebook");
  const status = document.getElementById("share-status");
  const manual = document.getElementById("share-manual");
  let lastSelection = "";
  let timer = null;
  let text = "";

  function clearStatus() {
    clearTimeout(timer);
    status.textContent = "";
    status.hidden = true;
    manual.hidden = true;
  }

  function say(message, fallbackUrl = "") {
    clearStatus();
    status.textContent = message;
    status.hidden = false;
    if (fallbackUrl) {
      manual.value = fallbackUrl;
      manual.hidden = false;
      manual.focus();
      manual.select();
    } else {
      timer = setTimeout(clearStatus, 5000);
    }
  }

  function update(call) {
    const url = shareUrl(state);
    const unknown = Boolean(state.unknownQuery);
    const selection = [state.selectedCourt?.id, state.selectedCourt?.orientationIndex, state.dateStr, state.minutesOfDay, state.unknownQuery].join("|");
    const changed = lastSelection !== "" && selection !== lastSelection;
    const current = new URL(window.location.href);
    const hasParams = KEYS.some((k) => current.searchParams.has(k));

    if (!unknown && (changed || hasParams)) {
      const next = new URL(url);
      next.hash = current.hash;
      if (next.href !== current.href) {
        try { window.history.replaceState(window.history.state, "", next.href); } catch { /* Sharing still builds the link. */ }
      }
    }
    if (changed) clearStatus();
    lastSelection = selection;

    const [y, m, d] = state.dateStr.split("-").map(Number);
    const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
      timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
    });
    const callText = call.showCall ? [call.label, call.nudge].filter(Boolean).join(" ") : (call.notice || "");
    text = (state.selectedCourt?.name || "Seattle tennis") + ", " + day + " at " +
      formatMinutes12h(state.minutesOfDay) + " " + state.tzLabel + ": " + callText +
      (call.conditions ? " " + call.conditions : "");

    const xUrl = new URL("https://x.com/intent/post");
    xUrl.searchParams.set("text", text);
    xUrl.searchParams.set("url", url);
    const fbUrl = new URL("https://www.facebook.com/sharer/sharer.php");
    fbUrl.searchParams.set("u", url);
    fbUrl.searchParams.set("quote", text);

    copy.disabled = unknown;
    for (const [link, target] of [[x, xUrl.href], [fb, fbUrl.href]]) {
      if (unknown) {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
        link.tabIndex = -1;
      } else {
        link.href = target;
        link.removeAttribute("aria-disabled");
        link.removeAttribute("tabindex");
      }
    }
    bar.classList.toggle("is-disabled", unknown);
    bar.title = unknown ? "Select a mapped site to share it." : "Share this court and selected time";
  }

  copy.addEventListener("click", async () => {
    if (state.unknownQuery) return;
    const url = shareUrl(state);
    const next = new URL(url);
    next.hash = window.location.hash;
    try { window.history.replaceState(window.history.state, "", next.href); } catch { /* Copy still works. */ }
    if (await copyText(url)) say("Link copied.");
    else say("Copy this link:", url);
  });

  // Facebook builds its preview from the page and may ignore prefilled text.
  // Copy the same text so the visitor can paste it into the post.
  fb.addEventListener("click", (e) => {
    if (state.unknownQuery) { e.preventDefault(); return; }
    const message = text;
    copyText(message).then((ok) => {
      say(ok ? "Share text copied. Paste it into your Facebook post." : "Facebook may not fill in the text. Add it in your post: " + message);
    });
  });
  x.addEventListener("click", (e) => {
    if (state.unknownQuery) e.preventDefault();
  });

  return { update };
}
