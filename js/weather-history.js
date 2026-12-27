import { compassLabel, getSeattleOffsetMinutes, seattleLocalToDate } from "./solar.js";

const HOUR = 3600000;
const CACHE_KEY = "seattle-tennis-nws-forecast-v1";
const finite = (v) => typeof v === "number" && Number.isFinite(v);

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
});
export function seattleDay(ms) {
  return dayFormatter.format(new Date(ms));
}

export function shiftDay(day, delta) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export function dayStart(day) {
  return seattleLocalToDate(day, 0, getSeattleOffsetMinutes(day)).getTime();
}

export function formatSeattleTime(ms, withDate = false) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "numeric", minute: "2-digit",
  }).format(new Date(ms)) + " PT";
}

function shortDay(day) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" })
    .format(new Date(day + "T12:00:00Z"));
}

function value(q) {
  if (!q || !finite(q.value) || q.qualityControl === "X" || q.qualityControl === "Q") return null;
  return q.value;
}

const CLOUDS = {
  SKC: [0, "Clear"], CLR: [0, "Clear"], NSC: [0, "Clear"], NCD: [0, "Clear"],
  FEW: [20, "Few clouds"], SCT: [40, "Scattered clouds"],
  BKN: [75, "Mostly cloudy"], OVC: [100, "Overcast"], VV: [100, "Overcast"],
};

export function normalizeObservation(feature) {
  const p = feature?.properties || feature;
  if (!p) return null;
  const time = Date.parse(p.timestamp);
  if (!finite(time)) return null;

  const raw = String(p.rawMessage || "");
  const [body = "", remarks = ""] = raw.split(/\sRMK\s/);
  const tokens = body.trim().split(/\s+/);
  const rawWeather = tokens.filter((t) =>
    /^(?:[-+])?(?:(?:MI|PR|BC|DR|BL|SH|TS|FZ))?(?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)+$/.test(t)
  );
  const rawRain = rawWeather.filter((t) => /RA|DZ/.test(t));
  const present = (Array.isArray(p.presentWeather) ? p.presentWeather : []).filter((w) => {
    const r = String(w?.rawString || "");
    return !r.includes("VC") && w?.modifier !== "vicinity";
  });
  const presentRain = present.filter((w) => /rain|drizzle/i.test(String(w?.weather || "")));
  const desc = String(p.textDescription || "");
  const descRain = /\b(?:rain|drizzle|showers)\b/i.test(desc) && !/vicinity|no rain/i.test(desc);
  const recentRain = /(?:^|\s)(?:RA|DZ)(?:B|E)\d{2}/.test(remarks);
  const precip = value(p.precipitationLastHour);
  const measuredPrecip = precip !== null && precip > 0;

  let layers = (Array.isArray(p.cloudLayers) ? p.cloudLayers : []).map((c) => c.amount);
  if (!layers.length && raw) {
    layers = tokens.map((t) => {
      const m = /^(FEW|SCT|BKN|OVC|VV)(?:\d{3}|\/\/\/)(?:CB|TCU|\/\/\/)?$/.exec(t);
      if (m) return m[1];
      return /^(SKC|CLR|NSC|NCD)$/.test(t) ? t : null;
    }).filter(Boolean);
  }
  let cloudCoverPct = null;
  let cloudLabel = "Unknown";
  for (const layer of layers) {
    const c = CLOUDS[layer];
    if (c && (cloudCoverPct === null || c[0] > cloudCoverPct)) {
      cloudCoverPct = c[0];
      cloudLabel = c[1];
    }
  }

  let temp = value(p.temperature);
  if (temp !== null) {
    if (p.temperature.unitCode === "wmoUnit:degC") temp = temp * 9 / 5 + 32;
    else if (p.temperature.unitCode !== "wmoUnit:degF") temp = null;
  }
  let wind = value(p.windSpeed);
  if (wind !== null) {
    const u = p.windSpeed.unitCode;
    if (u === "wmoUnit:km_h-1") wind *= 0.621371;
    else if (u === "wmoUnit:m_s-1") wind *= 2.236936;
    else if (u === "wmoUnit:kn" || u === "wmoUnit:kt") wind *= 1.150779;
    else if (u !== "wmoUnit:mi_h-1") wind = null;
  }
  const dir = value(p.windDirection);
  const raining = Boolean(rawRain.length || presentRain.length || descRain);
  const light = raining &&
    [...rawRain, ...presentRain.map((w) => w.intensity === "light" ? "-RA" : String(w.rawString || ""))].every((t) => t.startsWith("-")) &&
    (rawRain.length + presentRain.length > 0 || /light/i.test(desc));

  let description = desc;
  if (!description && raw) {
    description = raining
      ? (light ? "Light Rain" : "Rain")
      : cloudCoverPct !== null ? cloudLabel : "";
  }

  return {
    time,
    day: seattleDay(time),
    tempF: temp === null ? null : Math.round(temp),
    windMph: wind === null ? null : Math.round(wind),
    windFromDeg: dir,
    windDirLabel: dir === null ? (wind === 0 ? "CALM" : "") : compassLabel(dir),
    cloudCoverPct,
    cloudLabel,
    description,
    raining,
    lightRain: light,
    recentRain,
    wetEvidence: raining || recentRain || measuredPrecip,
    usable: Boolean(description) && temp !== null && wind !== null,
  };
}

export function observedWeatherAt(observations, t, now = Date.now()) {
  if (t > now) return null;
  const start = Math.floor(t / HOUR) * HOUR;
  const end = start + HOUR;
  let best = null;
  for (const o of observations) {
    if (!o.usable || o.time < start || o.time >= end || o.time > now) continue;
    if (!best) { best = o; continue; }
    const d = Math.abs(o.time - t), bd = Math.abs(best.time - t);
    if (d < bd || (d === bd && o.time < best.time)) best = o;
  }
  if (!best) return null;
  return {
    available: true,
    kind: "observation",
    startTime: new Date(start).toISOString(),
    endTime: new Date(end).toISOString(),
    observedAt: best.time,
    tempF: best.tempF,
    windMph: best.windMph,
    windFromDeg: best.windFromDeg,
    windDirLabel: best.windDirLabel,
    precipProbPct: null,
    cloudCoverPct: best.cloudCoverPct,
    cloudLabel: best.cloudLabel,
    shortForecast: best.description,
    observedRain: best.raining,
    lightRain: best.lightRain,
    sourceLabel: `Observed at Sea-Tac (KSEA), ${formatSeattleTime(best.time, true)}`,
  };
}

export function recentRainNote(observations, selectedMs, now = Date.now()) {
  const day = seattleDay(selectedMs);
  const previous = shiftDay(day, -1);
  const start = dayStart(previous);
  const cutoff = Math.min(selectedMs, now);
  let prev = false, same = false;
  let explicitRain = false;
  for (const o of observations) {
    if (!o.wetEvidence || o.time < start || o.time > cutoff) continue;
    if (o.raining || o.recentRain) explicitRain = true;
    const d = o.day || seattleDay(o.time);
    if (d === previous) prev = true;
    if (d === day) same = true;
  }
  if (!prev && !same) return "";
  const today = seattleDay(now);
  const name = (d) => d === today ? "today" : d === shiftDay(today, -1) ? "yesterday" : "on " + shortDay(d);
  let when;
  if (prev && same) when = `${name(previous)} and ${name(day)}`;
  else when = name(prev ? previous : day);
  return `Courts may still be wet. Sea-Tac ${explicitRain ? "reported rain" : "recorded precipitation"} ${when}.`;
}

export function loadSavedForecasts() {
  try {
    const data = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
    return Array.isArray(data) ? data.filter((h) => h && finite(Date.parse(h.startTime)) && finite(Date.parse(h.endTime))) : [];
  } catch {
    return [];
  }
}

export function saveForecasts(previous, hours, savedAt) {
  const cutoff = Date.now() - 3 * 24 * HOUR;
  const map = new Map();
  for (const h of previous) {
    if (Date.parse(h.endTime) >= cutoff) map.set(Date.parse(h.startTime), h);
  }
  for (const h of hours) {
    if (Date.parse(h.endTime) >= cutoff) map.set(Date.parse(h.startTime), { ...h, savedAt });
  }
  const merged = [...map.values()].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(merged)); } catch { /* Storage may be unavailable. */ }
  return merged;
}

export function hourFrom(hours, t) {
  return hours.find((h) => t >= Date.parse(h.startTime) && t < Date.parse(h.endTime)) || null;
}

export function earlierForecast(h, savedAt) {
  const saved = h.savedAt || savedAt;
  const ms = Date.parse(saved);
  return {
    ...h,
    available: true,
    kind: "earlier-forecast",
    sourceLabel: `Earlier NWS Seattle forecast${finite(ms) ? ", saved " + formatSeattleTime(ms, true) : ""}`,
  };
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export async function fetchObservations(start, end) {
  const url = `https://api.weather.gov/stations/KSEA/observations?start=${iso(start)}&end=${iso(end)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error("NWS observations unavailable");
    const data = await res.json();
    if (!Array.isArray(data.features)) throw new Error("Unexpected NWS observations");
    return data.features.map(normalizeObservation).filter((o) => o && o.time >= start && o.time <= end);
  } finally {
    clearTimeout(timer);
  }
}
