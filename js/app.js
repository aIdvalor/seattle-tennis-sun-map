import {
  getSunPosition,
  getSunTimesForSeattleDate,
  seattleLocalToDate,
  getSeattleOffsetMinutes,
  getNowInSeattle,
  formatMinutes12h,
  compassLabel,
} from "./solar.js";
import { analyzeConditions, playCall, playingConditions, getCourtEnds } from "./analysis.js";
import { TennisMapScene, COURT_PALETTES } from "./scene.js";
import { initTips, syncTipsCourt } from "./tips.js";
import { createSharing, restoreFromUrl, applyOrientation } from "./share.js";
import { initLocator } from "./locator.js";
import {
  seattleDay, shiftDay, dayStart, observedWeatherAt, recentRainNote,
  loadSavedForecasts, saveForecasts, hourFrom, earlierForecast, fetchObservations,
} from "./weather-history.js";

const COMPASS_TO_DEG = {
  N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
  S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5,
};

const state = {
  courts: [],
  selectedCourt: null,
  unknownQuery: null, // non-null when user enters an unrecognized address/court
  dateStr: "",
  minutesOfDay: 0,
  tzLabel: "PST",
  weatherSource: "snapshot", // "live" | "snapshot"
  weatherHours: [],
  weatherFetchedAt: null,
  snapshotHours: [],
  snapshotFetchedAt: null,
  savedForecasts: [],
  observations: [],
  observationRanges: [],
  cameraMode: "gamemap",
  otherEnd: false,
  viewSide: "south", // south is the default game-map camera
};

// DOM elements
const els = {
  canvasWrap: document.getElementById("canvas-wrap"),
  headlineText: document.getElementById("headline-text"),
  headlineSub: document.getElementById("headline-sub"),
  headlinePill: document.getElementById("headline-pill"),
  playCall: document.getElementById("play-call"),
  playCallEmoji: document.getElementById("play-call-emoji"),
  playCallLabel: document.getElementById("play-call-label"),
  playCallNudge: document.getElementById("play-call-nudge"),
  playNotice: document.getElementById("play-notice"),
  playReason: document.getElementById("play-reason"),
  playClothing: document.getElementById("play-clothing"),
  playFeel: document.getElementById("play-feel"),
  unknownOverlay: document.getElementById("unknown-overlay"),
  unknownQueryText: document.getElementById("unknown-query-text"),
  unknownResetBtn: document.getElementById("unknown-reset-btn"),
  pinRed: document.getElementById("pin-red"),
  pinBlue: document.getElementById("pin-blue"),
  pinSun: document.getElementById("pin-sun"),
  pinWind: document.getElementById("pin-wind"),
  camGameBtn: document.getElementById("cam-gamemap"),
  camTopBtn: document.getElementById("cam-topdown"),
  timeSlider: document.getElementById("time-slider"),
  timeReadout: document.getElementById("time-readout"),
  dateInput: document.getElementById("date-input"),
  nowBtn: document.getElementById("btn-now"),
  presetBtns: Array.from(document.querySelectorAll("[data-preset]")),
  searchForm: document.getElementById("court-search-form"),
  searchInput: document.getElementById("court-search-input"),
  searchStatus: document.getElementById("search-status"),
  courtList: document.getElementById("court-list"),
  // Breakdown card
  glareBadge: document.getElementById("glare-badge"),
  glareText: document.getElementById("glare-text"),
  sunMetrics: document.getElementById("sun-metrics"),
  windBadge: document.getElementById("wind-badge"),
  windText: document.getElementById("wind-text"),
  weatherMetrics: document.getElementById("weather-metrics"),
  weatherSourceTag: document.getElementById("weather-source-tag"),
  // Court facts
  factName: document.getElementById("fact-name"),
  factAddress: document.getElementById("fact-address"),
  factAxis: document.getElementById("fact-axis"),
  factLights: document.getElementById("fact-lights"),
  factSurface: document.getElementById("fact-surface"),
  factCourts: document.getElementById("fact-courts"),
  factSource: document.getElementById("fact-source"),
  factPad: document.getElementById("fact-pad"),
  factLines: document.getElementById("fact-lines"),
  factColor: document.getElementById("fact-color"),
  factPadNote: document.getElementById("fact-pad-note"),
  factColorNote: document.getElementById("fact-color-note"),
  sideBtns: Array.from(document.querySelectorAll(".side-btn")),
  glareBand: document.getElementById("glare-band"),
  daylightBand: document.getElementById("daylight-band"),
  sunsetMark: document.getElementById("sunset-mark"),
  dimLength: document.getElementById("dim-length"),
  dimWidth: document.getElementById("dim-width"),
  lightsBadge: document.getElementById("lights-badge"),
  viewNote: document.getElementById("view-note"),
};

let mapScene = null;
let lastRenderData = null;
let sharing = null;
let locator = null;

function findWeatherForInstant(dateObj) {
  const t = dateObj.getTime();
  const now = Date.now();
  const recentRain = recentRainNote(state.observations, t, now);
  const withRain = (w) => recentRain ? { ...w, recentRain } : w;
  const primary = hourFrom(state.weatherHours, t);
  const past = t < now && Math.floor(t / 3600000) < Math.floor(now / 3600000);
  const earlierTodayOrPast = t <= now;

  if (primary && (state.weatherSource === "live" || !earlierTodayOrPast)) {
    if (past) return withRain(earlierForecast(primary, state.weatherFetchedAt));
    return withRain({ available: true, ...primary });
  }

  if (earlierTodayOrPast) {
    const observed = observedWeatherAt(state.observations, t, now);
    if (observed) return withRain(observed);
    const saved = hourFrom(state.savedForecasts, t);
    if (saved) return withRain(earlierForecast(saved, saved.savedAt));
    const bundled = hourFrom(state.snapshotHours, t);
    if (bundled) return withRain(earlierForecast(bundled, state.snapshotFetchedAt));
  }
  return withRain({ available: false });
}

function observationWindow(day) {
  const now = Date.now();
  const today = seattleDay(now);
  // One request covers yesterday and today. Tomorrow can also be affected by today's rain.
  if (day === today || day === shiftDay(today, 1)) {
    return { start: dayStart(shiftDay(today, -1)), end: now, key: "recent:" + today };
  }
  if (day < today) {
    return { start: dayStart(shiftDay(day, -1)), end: Math.min(now, dayStart(shiftDay(day, 1)) - 1000), key: "past:" + day };
  }
  return null;
}

function ensureObservations() {
  if (!state.dateStr) return;
  const win = observationWindow(state.dateStr);
  if (!win) return;
  if (state.observationRanges.some((r) => r.key === win.key || (r.status !== "failed" && r.start <= win.start && r.end >= win.end))) return;
  const range = { ...win, status: "loading" };
  state.observationRanges.push(range);
  fetchObservations(win.start, win.end).then((observations) => {
    const merged = new Map(state.observations.map((o) => [o.time, o]));
    for (const o of observations) {
      const old = merged.get(o.time);
      if (!old || (!old.usable && o.usable)) merged.set(o.time, o);
      else if (o.wetEvidence && !old.wetEvidence) merged.set(o.time, { ...old, wetEvidence: true });
    }
    state.observations = [...merged.values()];
    range.status = "loaded";
    render();
  }).catch(() => {
    range.status = "failed";
    render();
  });
}

function parseSkyCoverByHour(grid) {
  const map = {};
  const vals = grid?.properties?.skyCover?.values || [];
  for (const item of vals) {
    const [startStr, durStr] = String(item.validTime).split("/");
    const startMs = Date.parse(startStr);
    const m = /PT(\d+)H/.exec(durStr || "PT1H");
    const hrs = m ? parseInt(m[1], 10) : 1;
    for (let i = 0; i < hrs; i++) {
      const k = new Date(startMs + i * 3600000).toISOString().slice(0, 13);
      map[k] = item.value;
    }
  }
  return map;
}

async function tryFetchLiveNWS() {
  try {
    const [hourlyRes, gridRes] = await Promise.all([
      fetch("https://api.weather.gov/gridpoints/SEW/125,68/forecast/hourly"),
      fetch("https://api.weather.gov/gridpoints/SEW/125,68"),
    ]);
    if (!hourlyRes.ok) return;
    const hourly = await hourlyRes.json();
    const skyMap = gridRes.ok ? parseSkyCoverByHour(await gridRes.json()) : {};
    const periods = hourly?.properties?.periods || [];
    if (!periods.length) return;
    state.weatherHours = periods.map((p) => {
      const isoHour = new Date(p.startTime).toISOString().slice(0, 13);
      const sm = /(\d+)/.exec(String(p.windSpeed || "0"));
      return {
        startTime: p.startTime,
        endTime: p.endTime,
        tempF: p.temperature,
        windMph: sm ? parseInt(sm[1], 10) : 0,
        windDirLabel: p.windDirection || "CALM",
        windFromDeg: COMPASS_TO_DEG[p.windDirection] ?? null,
        precipProbPct: p.probabilityOfPrecipitation?.value ?? 0,
        cloudCoverPct: skyMap[isoHour] ?? null,
        shortForecast: p.shortForecast || "",
      };
    });
    state.weatherSource = "live";
    state.weatherFetchedAt = new Date().toISOString();
    state.savedForecasts = saveForecasts(state.savedForecasts, state.weatherHours, state.weatherFetchedAt);
    render();
  } catch {
    // Keep bundled NWS snapshot silently
  }
}

function courtGlareMark(court) {
  if (!court?.orientationKnown || !state.dateStr) return "";
  const ptOffset = getSeattleOffsetMinutes(state.dateStr);
  const dateObj = seattleLocalToDate(state.dateStr, state.minutesOfDay, ptOffset);
  const sun = getSunPosition(dateObj, court.lat, court.lon);
  const sunTimes = getSunTimesForSeattleDate(state.dateStr, court.lat, court.lon, ptOffset);
  const weather = findWeatherForInstant(dateObj);
  const analysis = analyzeConditions({ court, sun, weather, sunTimes, timeMinutes: state.minutesOfDay });
  if (analysis.glareLevel === "night") {
    // The play call already says it is dark. Repeating that on every court adds no choice.
    return "";
  }
  if (analysis.sunAngleOnly || state.observationRanges.some((r) => r.status === "loading")) {
    return '<span class="glare-mark sun-position">Sun position</span>';
  }
  if (analysis.glareEnd === "red") {
    const cls = analysis.glareLevel === "muted" ? "muted" : "red";
    return `<span class="glare-mark ${cls}">Red end faces the sun</span>`;
  }
  if (analysis.glareEnd === "blue") {
    const cls = analysis.glareLevel === "muted" ? "muted" : "blue";
    return `<span class="glare-mark ${cls}">Blue end faces the sun</span>`;
  }
  return '<span class="glare-mark low">Low glare</span>';
}

function directionLabel(axis) {
  const ends = getCourtEnds(axis);
  return axis + "° " + ends.blueCompass + "–" + ends.redCompass;
}

let lastListedCourt = null;
function renderCourtList() {
  const scrollTop = els.courtList.scrollTop;
  const focused = els.courtList.contains(document.activeElement) ? document.activeElement.dataset.courtId : null;
  els.courtList.innerHTML = "";
  for (const c of state.courts) {
    const active = !state.unknownQuery && state.selectedCourt?.id === c.id;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `court-card ${active ? "active" : ""}`;
    btn.dataset.courtId = c.id;
    btn.setAttribute("aria-pressed", String(active));
    const lightTag =
      c.lights === "yes"
        ? '<span class="chip chip-lit">Lights listed</span>'
        : c.lights === "conflict"
          ? '<span class="chip chip-warn">Lights unconfirmed</span>'
          : c.lights === "unknown"
            ? '<span class="chip chip-dim">Lights unknown</span>'
            : '<span class="chip chip-dim">No lights</span>';
    btn.innerHTML = `
      <div class="court-card-top">
        <span class="court-name">${c.name}</span>
        ${courtGlareMark(c)}
      </div>
      <div class="court-addr">${c.address}</div>
      <div class="court-chips">
        <span class="chip">${c.numCourts} outdoor court${c.numCourts > 1 ? "s" : ""}</span>
        <span class="chip">${c.orientationKnown ? (c.orientationOptions ? c.orientationOptions.map((o) => directionLabel(o.axisBearingDeg)).join(" / ") : directionLabel(c.axisBearingDeg)) : "Orientation unknown"}</span>
        ${lightTag}
      </div>
    `;
    btn.addEventListener("click", () => {
      state.selectedCourt = c;
      state.unknownQuery = null;
      els.searchInput.value = "";
      els.searchStatus.textContent = "";
      renderCourtList();
      render();
    });
    els.courtList.appendChild(btn);
  }
  els.courtList.scrollTop = scrollTop;
  if (focused) {
    const again = Array.from(els.courtList.children).find((b) => b.dataset.courtId === focused);
    if (again) again.focus({ preventScroll: true });
  }
  const selectedId = !state.unknownQuery ? state.selectedCourt?.id : null;
  if (selectedId && selectedId !== lastListedCourt) {
    lastListedCourt = selectedId;
    const active = els.courtList.querySelector(".court-card.active");
    if (active) {
      const listRect = els.courtList.getBoundingClientRect();
      const cardRect = active.getBoundingClientRect();
      if (cardRect.top < listRect.top) els.courtList.scrollTop -= listRect.top - cardRect.top + 3;
      else if (cardRect.bottom > listRect.bottom) els.courtList.scrollTop += cardRect.bottom - listRect.bottom + 3;
    }
  }
}

function handleSearchSubmit(e) {
  e.preventDefault();
  const q = els.searchInput.value.trim();
  if (!q) {
    state.unknownQuery = null;
    els.searchStatus.textContent = "";
    renderCourtList();
    render();
    return;
  }
  const ql = q.toLowerCase();
  const match = state.courts.find((c) => c.name.toLowerCase() === ql) || state.courts.find(
    (c) =>
      c.name.toLowerCase().includes(ql) ||
      c.address.toLowerCase().includes(ql) ||
      c.neighborhood.toLowerCase().includes(ql) ||
      (ql.includes("mlk") && c.address.toLowerCase().includes("martin luther king"))
  );
  if (match) {
    state.selectedCourt = match;
    state.unknownQuery = null;
    els.searchStatus.textContent = `Showing ${match.name} (${match.address}).`;
    els.searchStatus.className = "search-status ok";
  } else {
    state.unknownQuery = q;
    els.searchStatus.textContent = `"${q}" is not one of the 56 mapped Seattle and Mercer Island tennis sites — orientation unknown.`;
    els.searchStatus.className = "search-status warn";
  }
  renderCourtList();
  render();
}

function rectsOverlap(a, b, pad = 6) {
  return !(a.right + pad < b.left || b.right + pad < a.left || a.bottom + pad < b.top || b.bottom + pad < a.top);
}

function pinBox(el) {
  const stage = els.canvasWrap.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    left: r.left - stage.left,
    right: r.right - stage.left,
    top: r.top - stage.top,
    bottom: r.bottom - stage.top,
    width: r.width,
    height: r.height,
  };
}

function separateSunAndWind() {
  if (els.pinSun.hidden || els.pinWind.hidden) return;
  const sun = pinBox(els.pinSun);
  const wind = pinBox(els.pinWind);
  if (!rectsOverlap(sun, wind, 8)) return;
  // Same corner: keep the two labels in separate lanes instead of stacking them.
  const stage = els.canvasWrap.getBoundingClientRect();
  const windLeft = parseFloat(els.pinWind.style.left) || 0;
  const windTop = parseFloat(els.pinWind.style.top) || 0;
  const sunLeft = parseFloat(els.pinSun.style.left) || 0;
  const sunTop = parseFloat(els.pinSun.style.top) || 0;
  const outward = windLeft >= stage.width / 2 ? 1 : -1;
  els.pinSun.style.left = `${sunLeft - outward * 8}px`;
  els.pinSun.style.top = `${sunTop - 28}px`;
  els.pinWind.style.left = `${windLeft + outward * 18}px`;
  els.pinWind.style.top = `${windTop + 30}px`;

  // If still overlapping, push wind farther into its own lane.
  if (rectsOverlap(pinBox(els.pinSun), pinBox(els.pinWind), 8)) {
    els.pinWind.style.top = `${(parseFloat(els.pinWind.style.top) || 0) + 26}px`;
    els.pinSun.style.top = `${(parseFloat(els.pinSun.style.top) || 0) - 18}px`;
  }
}

function placeAwayFromCenter(el, pt, centerPt, gap) {
  const dx = pt.x - centerPt.x;
  const dy = pt.y - centerPt.y;
  const len = Math.hypot(dx, dy) || 1;
  el.style.left = `${pt.x + (dx / len) * gap}px`;
  el.style.top = `${pt.y + (dy / len) * gap}px`;
}

function updateDimensionLabels(frame) {
  const court = state.selectedCourt;
  const show = frame.topdown && !state.unknownQuery && court && frame.dimLength && frame.dimWidth && court.neighborhood !== "Mercer Island";
  if (!show) {
    els.dimLength.hidden = true;
    els.dimWidth.hidden = true;
    return;
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const lm = mid(frame.dimLength.a, frame.dimLength.b);
  const wm = mid(frame.dimWidth.a, frame.dimWidth.b);
  els.dimLength.hidden = false;
  els.dimWidth.hidden = false;
  els.dimLength.style.left = `${lm.x - 78}px`;
  els.dimLength.style.top = `${lm.y - 26}px`;
  els.dimLength.textContent = `Pad length ${court.padLengthLabel}`;
  els.dimWidth.style.left = `${wm.x + 210}px`;
  els.dimWidth.style.top = `${wm.y - 6}px`;
  els.dimWidth.textContent = `Pad width ${court.padWidthLabel}`;
}

function updatePins(frame) {
  const { redPt, bluePt, sunPt, windPt, centerPt } = frame;
  updateDimensionLabels(frame);
  if (!lastRenderData || state.unknownQuery || !lastRenderData.analysis.ends) {
    els.pinRed.hidden = true;
    els.pinBlue.hidden = true;
    els.pinSun.hidden = true;
    els.pinWind.hidden = true;
    return;
  }

  const { analysis, sun, weather } = lastRenderData;
  const { ends, glareEnd, glareLevel } = analysis;
  const center = centerPt || { x: redPt.x, y: (redPt.y + bluePt.y) / 2 };

  els.pinRed.hidden = false;
  placeAwayFromCenter(els.pinRed, redPt, center, frame.otherEnd ? 108 : 68);
  const redGlare = !analysis.sunAngleOnly && glareEnd === "red" && (glareLevel === "high" || glareLevel === "moderate" || glareLevel === "muted");
  els.pinRed.className = `map-pin pin-red ${redGlare ? "pin-glare" : ""}`;
  els.pinRed.innerHTML = `<span class="dot red"></span>RED · ${ends.redCompass}${redGlare ? ' <span class="glare-tag">INTO SUN</span>' : ""}`;

  els.pinBlue.hidden = false;
  placeAwayFromCenter(els.pinBlue, bluePt, center, frame.otherEnd ? 68 : 72);
  const blueGlare = !analysis.sunAngleOnly && glareEnd === "blue" && (glareLevel === "high" || glareLevel === "moderate" || glareLevel === "muted");
  els.pinBlue.className = `map-pin pin-blue ${blueGlare ? "pin-glare" : ""}`;
  els.pinBlue.innerHTML = `<span class="dot blue"></span>BLUE · ${ends.blueCompass}${blueGlare ? ' <span class="glare-tag">INTO SUN</span>' : ""}`;

  if (sunPt && sun.isDaylight) {
    els.pinSun.hidden = false;
    els.pinSun.style.left = `${sunPt.x}px`;
    els.pinSun.style.top = `${sunPt.y - 26}px`;
    els.pinSun.textContent = `☀ Sun ${compassLabel(sun.azimuthDeg)} · ${Math.round(sun.elevationDeg)}°`;
  } else {
    els.pinSun.hidden = true;
  }

  if (windPt && weather.available && weather.windMph > 2) {
    els.pinWind.hidden = false;
    const stageW = els.canvasWrap.clientWidth || 800;
    const side = windPt.x >= stageW / 2 ? 1 : -1;
    els.pinWind.style.left = `${windPt.x + side * 72}px`;
    els.pinWind.style.top = `${windPt.y - 8}px`;
    els.pinWind.textContent = `💨 ${weather.windMph} mph from ${weather.windDirLabel}`;
  } else {
    els.pinWind.hidden = true;
  }

  separateSunAndWind();
  separatePlayerLabelsFromOthers();
  clampPinsInsideStage();
  keepLabelsAboveDisclaimer();
}

function keepLabelsAboveDisclaimer() {
  const stage = els.canvasWrap.getBoundingClientRect();
  const disc = document.querySelector(".shadow-disclaimer");
  if (!disc) return;
  const d = disc.getBoundingClientRect();
  const limit = d.top - stage.top - 6;
  for (const el of [els.pinRed, els.pinBlue, els.pinSun, els.pinWind, els.dimLength, els.dimWidth]) {
    if (!el || el.hidden) continue;
    const box = pinBox(el);
    if (box.bottom > limit) {
      const top = parseFloat(el.style.top) || 0;
      el.style.top = `${top - (box.bottom - limit)}px`;
      // If lifting puts a player label on the player, slide it sideways instead.
      if (el === els.pinBlue || el === els.pinRed) {
        const left = parseFloat(el.style.left) || 0;
        el.style.left = `${left + 92}px`;
      }
    }
  }
}

function clampPinsInsideStage() {
  const stage = els.canvasWrap.getBoundingClientRect();
  for (const el of [els.pinRed, els.pinBlue, els.pinSun, els.pinWind, els.dimLength, els.dimWidth]) {
    if (!el || el.hidden) continue;
    const box = pinBox(el);
    let left = parseFloat(el.style.left) || 0;
    let top = parseFloat(el.style.top) || 0;
    const pad = 8;
    if (box.left < pad) left += pad - box.left;
    if (box.right > stage.width - pad) left -= box.right - (stage.width - pad);
    if (box.top < pad) top += pad - box.top;
    if (box.bottom > stage.height - pad) top -= box.bottom - (stage.height - pad);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }
}

function separatePlayerLabelsFromOthers() {
  const players = [els.pinRed, els.pinBlue].filter((el) => !el.hidden);
  const others = [els.pinSun, els.pinWind, els.dimLength, els.dimWidth].filter((el) => el && !el.hidden);
  for (const player of players) {
    for (const other of others) {
      if (!rectsOverlap(pinBox(player), pinBox(other), 6)) continue;
      const pTop = parseFloat(player.style.top) || 0;
      const oTop = parseFloat(other.style.top) || 0;
      const dir = pTop <= oTop ? -1 : 1;
      player.style.top = `${pTop + dir * 28}px`;
      if (rectsOverlap(pinBox(player), pinBox(other), 6)) {
        const pLeft = parseFloat(player.style.left) || 0;
        const oLeft = parseFloat(other.style.left) || 0;
        player.style.left = `${pLeft + (pLeft <= oLeft ? -36 : 36)}px`;
      }
    }
  }
}


const SLIDER_MIN = 300;
const SLIDER_MAX = 1320;

function sliderPct(minutes) {
  return ((minutes - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * 100;
}

function updateGlareBand(court, sunTimes) {
  if (!court || !court.orientationKnown) {
    els.glareBand.style.background = "#e2e8f0";
    els.sunsetMark.hidden = true;
    return;
  }
  const ptOffset = getSeattleOffsetMinutes(state.dateStr);
  const stops = [];
  let prev = null;
  let runStart = SLIDER_MIN;
  const colorFor = (kind) => {
    if (kind === "red") return "#f87171";
    if (kind === "blue") return "#60a5fa";
    if (kind === "day") return "#fde68a";
    return "#cbd5e1";
  };
  const kindAt = (m) => {
    const dateObj = seattleLocalToDate(state.dateStr, m, ptOffset);
    const sun = getSunPosition(dateObj, court.lat, court.lon);
    const weather = findWeatherForInstant(dateObj);
    const analysis = analyzeConditions({ court, sun, weather, sunTimes, timeMinutes: m });
    if (!sun.isDaylight) return "night";
    if (analysis.glareEnd === "red" || analysis.glareEnd === "blue") return analysis.glareEnd;
    return "day";
  };
  for (let m = SLIDER_MIN; m <= SLIDER_MAX; m += 5) {
    const kind = kindAt(m);
    if (prev === null) {
      prev = kind;
      runStart = m;
    } else if (kind !== prev) {
      stops.push([runStart, m, prev]);
      prev = kind;
      runStart = m;
    }
  }
  stops.push([runStart, SLIDER_MAX, prev]);
  const parts = [];
  for (const [a, b, kind] of stops) {
    const pa = sliderPct(a);
    const pb = sliderPct(b);
    parts.push(`${colorFor(kind)} ${pa.toFixed(2)}%`, `${colorFor(kind)} ${pb.toFixed(2)}%`);
  }
  els.glareBand.style.background = `linear-gradient(to right, ${parts.join(", ")})`;

  const dayStops = [];
  let dayPrev = null;
  let dayStart = SLIDER_MIN;
  const dayKind = (m) => {
    const dateObj = seattleLocalToDate(state.dateStr, m, ptOffset);
    return getSunPosition(dateObj, court.lat, court.lon).isDaylight ? "day" : "night";
  };
  for (let m = SLIDER_MIN; m <= SLIDER_MAX; m += 5) {
    const kind = dayKind(m);
    if (dayPrev === null) {
      dayPrev = kind;
      dayStart = m;
    } else if (kind !== dayPrev) {
      dayStops.push([dayStart, m, dayPrev]);
      dayPrev = kind;
      dayStart = m;
    }
  }
  dayStops.push([dayStart, SLIDER_MAX, dayPrev]);
  const dayParts = [];
  for (const [a, b, kind] of dayStops) {
    const col = kind === "day" ? "#fde68a" : "#cbd5e1";
    dayParts.push(`${col} ${sliderPct(a).toFixed(2)}%`, `${col} ${sliderPct(b).toFixed(2)}%`);
  }
  if (els.daylightBand) els.daylightBand.style.background = `linear-gradient(to right, ${dayParts.join(", ")})`;

  if (sunTimes.sunsetMin != null && sunTimes.sunsetMin >= SLIDER_MIN && sunTimes.sunsetMin <= SLIDER_MAX) {
    els.sunsetMark.hidden = false;
    const pct = sliderPct(sunTimes.sunsetMin);
    els.sunsetMark.style.left = `calc(8px + (100% - 16px) * ${pct / 100})`;
    els.sunsetMark.querySelector("span").textContent = `Sunset ${formatMinutes12h(sunTimes.sunsetMin)}`;
  } else {
    els.sunsetMark.hidden = true;
  }
}

function updateLightsBadge(court, sun, sunTimes) {
  const afterSunset = sunTimes.sunsetMin != null && state.minutesOfDay >= sunTimes.sunsetMin && !sun.isDaylight;
  if (!afterSunset || !court || state.unknownQuery || !court.orientationKnown) {
    els.lightsBadge.hidden = true;
    return;
  }
  els.lightsBadge.hidden = false;
  if (court.lights === "yes") {
    els.lightsBadge.className = "lights-badge";
    els.lightsBadge.textContent = "Lights listed (not a promise they are on)";
  } else if (court.lights === "conflict") {
    els.lightsBadge.className = "lights-badge unconfirmed";
    els.lightsBadge.textContent = "Lights unconfirmed";
  } else if (court.lights === "unknown") {
    els.lightsBadge.className = "lights-badge unconfirmed";
    els.lightsBadge.textContent = "Lights unknown";
  } else {
    els.lightsBadge.className = "lights-badge";
    els.lightsBadge.textContent = "No lights listed";
  }
}

const SIDE_NAME = { south: "south", north: "north", east: "east", west: "west" };

function applyViewSide(side) {
  state.viewSide = side;
  state.otherEnd = side === "north";
  state.cameraMode = "gamemap";
  mapScene.setCameraMode("gamemap");
  mapScene.setViewSide(side);
  els.camGameBtn.classList.add("active");
  els.camTopBtn.classList.remove("active");
  updateViewNote();
}

function updateViewNote() {
  const top = state.cameraMode === "topdown";
  const side = state.viewSide || "south";
  if (top) {
    els.viewNote.hidden = false;
    els.viewNote.textContent = "Top-down · north is up";
  } else if (side === "north") {
    els.viewNote.hidden = false;
    els.viewNote.textContent = "View from the north";
  } else if (side === "east" || side === "west") {
    els.viewNote.hidden = false;
    els.viewNote.textContent = `View from the ${SIDE_NAME[side]}`;
  } else if (state.sideChosen) {
    els.viewNote.hidden = false;
    els.viewNote.textContent = "View from the south · default game map";
  } else {
    els.viewNote.hidden = true;
  }
  for (const btn of els.sideBtns) {
    const on = !top && btn.dataset.side === side;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
}

function renderOrientationChoice(court) {
  const box = document.getElementById("orientation-choice");
  const buttons = document.getElementById("orientation-buttons");
  const options = !state.unknownQuery && court?.orientationOptions;
  box.hidden = !options;
  const key = options ? court.id + ":" + court.axisBearingDeg : "";
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  buttons.innerHTML = "";
  if (!options) return;
  options.forEach((option, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preset-btn";
    button.textContent = option.label + " (" + option.axisBearingDeg + "°)";
    button.setAttribute("aria-pressed", String(court.axisBearingDeg === option.axisBearingDeg));
    button.addEventListener("click", () => {
      state.selectedCourt = applyOrientation(state.courts.find((c) => c.id === court.id), index);
      render();
      buttons.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    buttons.appendChild(button);
  });
}

function render() {
  ensureObservations();
  const court = state.unknownQuery ? { orientationKnown: false, name: state.unknownQuery } : state.selectedCourt;
  renderOrientationChoice(court);
  const ptOffset = getSeattleOffsetMinutes(state.dateStr);
  state.tzLabel = ptOffset === -420 ? "PDT" : "PST";
  const dateObj = seattleLocalToDate(state.dateStr, state.minutesOfDay, ptOffset);

  const lat = court?.lat ?? 47.58524;
  const lon = court?.lon ?? -122.29762;
  const sun = getSunPosition(dateObj, lat, lon);
  const sunTimes = getSunTimesForSeattleDate(state.dateStr, lat, lon, ptOffset);
  const weather = findWeatherForInstant(dateObj);
  const analysis = analyzeConditions({ court, sun, weather, sunTimes, timeMinutes: state.minutesOfDay });
  const pendingWindow = observationWindow(state.dateStr);
  if (pendingWindow && state.observationRanges.some((r) => r.key === pendingWindow.key && r.status === "loading")) {
    analysis.sunAngleOnly = true;
    if (sun.isDaylight && analysis.ends) {
      analysis.headline = formatMinutes12h(state.minutesOfDay) + " · Sun position, not a glare call: sun is " + Math.round(sun.elevationDeg) + "° high in the " + compassLabel(sun.azimuthDeg);
      analysis.glareSummary = "Sun position only. Checking recent rain reports.";
    }
  }

  lastRenderData = { court, sun, sunTimes, weather, analysis };

  // Update 3D game map
  mapScene.updateState({ court, sun, weather, analysis });

  // Unknown overlay
  if (state.unknownQuery) {
    els.unknownOverlay.hidden = false;
    els.unknownQueryText.textContent = `"${state.unknownQuery}" is not one of the 56 mapped Seattle and Mercer Island tennis sites. Because we don't have a verified court outline for that address, orientation is unknown and never guessed.`;
  } else {
    els.unknownOverlay.hidden = true;
  }

  // Play call first, then playing conditions, clothing, weather details, and sun position.
  const call = playCall({ court, sun, weather, sunTimes, timeMinutes: state.minutesOfDay, analysis });
  const historyWindow = observationWindow(state.dateStr);
  const historyRange = historyWindow && state.observationRanges.find((r) =>
    r.key === historyWindow.key || (r.start <= historyWindow.start && r.end >= historyWindow.end));
  const historyLoading = historyRange?.status === "loading";
  const historyFailed = historyRange?.status === "failed" || (historyRange?.status === "loaded" &&
    !state.observations.some((o) => o.time >= historyWindow.start && o.time <= historyWindow.end));

  // Don't show a favorable call before recent rain reports have arrived.
  const holdForHistory = historyLoading && call.showCall && call.step < 5;
  if (call.showCall && !holdForHistory) {
    els.playCall.hidden = false;
    els.playCall.classList.remove("is-unavailable");
    els.playCallEmoji.textContent = call.emoji;
    els.playCallLabel.textContent = call.label;
    els.playCallNudge.textContent = call.nudge;
    els.playNotice.hidden = true;
    els.playNotice.textContent = "";
  } else {
    els.playCall.hidden = true;
    els.playNotice.hidden = false;
    els.playNotice.textContent = holdForHistory ? "Checking recent rain reports…" : call.notice;
  }

  let feel = playingConditions({ call, weather, analysis, sun });
  if (holdForHistory) feel = "";
  else if (historyFailed && weather.available) feel += (feel ? " " : "") + "Recent rain reports are unavailable, so check the court before playing.";
  els.playFeel.hidden = !feel;
  els.playFeel.textContent = feel;
  els.playFeel.classList.toggle("is-wet", Boolean(weather.recentRain));

  // The conditions line replaces the separate reason line to avoid repeating the same details.
  els.playReason.hidden = true;
  els.playReason.textContent = "";
  const clothingLine = holdForHistory ? "" : call.clothingLine;
  els.playClothing.hidden = !clothingLine;
  els.playClothing.textContent = clothingLine;

  els.headlineText.textContent = analysis.headline;
  const rainText = weather?.available && weather.kind !== "observation" ? `${weather.precipProbPct ?? 0}% rain chance` : "";
  const reasonStatesRain = Boolean(call.showCall && rainText && feel.includes(rainText));
  const weatherParts = reasonStatesRain
    ? analysis.subline.split(" · ").filter((part) => part !== rainText)
    : [analysis.subline];
  if (weather.available && weather.sourceLabel) weatherParts.push(weather.sourceLabel);
  els.headlineSub.textContent = weatherParts.join(" · ");
  const pillMap = {
    high: ["High glare", "pill-high"],
    moderate: ["Moderate glare", "pill-mod"],
    muted: ["Cloud-muted", "pill-muted"],
    low: ["Low glare", "pill-low"],
    night: [call.beforeSunrise ? "Before sunrise" : "After sunset", "pill-night"],
    unknown: ["Orientation unknown", "pill-warn"],
  };
  const sunOnly = Boolean((analysis.sunAngleOnly || historyLoading) && analysis.glareLevel !== "night" && analysis.glareLevel !== "unknown");
  if (historyLoading && sunOnly) {
    els.headlineText.textContent = formatMinutes12h(state.minutesOfDay) + " · Sun position, not a glare call: sun is " + Math.round(sun.elevationDeg) + "° high in the " + compassLabel(sun.azimuthDeg) + ".";
  }
  const [pillTxt, pillCls] = sunOnly ? ["Sun position", "pill-muted"] : (pillMap[analysis.glareLevel] || ["—", "pill-muted"]);
  els.headlinePill.textContent = pillTxt;
  els.headlinePill.className = `headline-pill ${pillCls}`;
  els.headlinePill.hidden = analysis.glareLevel === "night";
  document.querySelector(".glare-line").classList.toggle("sun-only", sunOnly);

  updateGlareBand(state.unknownQuery ? null : court, sunTimes);
  updateLightsBadge(court, sun, sunTimes);
  updateViewNote();
  renderCourtList();

  // Time controls
  els.timeSlider.value = String(state.minutesOfDay);
  els.timeReadout.textContent = `${formatMinutes12h(state.minutesOfDay)} ${state.tzLabel}`;
  els.dateInput.value = state.dateStr;

  // Sun & Wind breakdown card
  els.glareBadge.textContent = pillTxt;
  els.glareBadge.className = `status-badge ${pillCls}`;
  els.glareText.textContent = analysis.glareSummary;
  els.sunMetrics.innerHTML = `
    <div><span>Sun direction</span><strong>${compassLabel(sun.azimuthDeg)} (${Math.round(sun.azimuthDeg)}°)</strong></div>
    <div><span>Elevation</span><strong>${sun.elevationDeg < 0 ? Math.abs(sun.elevationDeg).toFixed(1) + "° below horizon" : sun.elevationDeg.toFixed(1) + "°"}</strong></div>
    <div><span>Sunrise / Sunset</span><strong>${formatMinutes12h(sunTimes.sunriseMin)} / ${formatMinutes12h(sunTimes.sunsetMin)}</strong></div>
  `;

  const windBadgeTxt =
    analysis.windType === "down-court" ? "Down-court"
    : analysis.windType === "crosswind" ? "Crosswind"
    : analysis.windType === "quartering" ? "Angled wind"
    : analysis.windType === "calm" ? "Calm"
    : "Unavailable";
  els.windBadge.textContent = windBadgeTxt;
  els.windBadge.className = `status-badge ${weather.available ? "pill-wind" : "pill-muted"}`;
  els.windText.textContent = analysis.windSummary;

  if (weather.available) {
    els.weatherMetrics.innerHTML = `
      <div><span>Wind</span><strong>${weather.windMph} mph ${weather.windDirLabel === "CALM" ? "" : "from "}${weather.windDirLabel}</strong></div>
<div><span>${weather.kind === "observation" ? "Observed weather" : "Rain chance"}</span><strong>${weather.kind === "observation" ? "" : (weather.precipProbPct ?? 0) + "%"}</strong></div>
      <div><span>Cloud cover</span><strong>${weather.kind === "observation" ? weather.cloudLabel : weather.cloudCoverPct != null ? weather.cloudCoverPct + "%" : "Unknown"}</strong></div>
      <div><span>Temp</span><strong>${weather.tempF ?? "—"}°F</strong></div>
    `;
    if (weather.kind === "observation") {
      els.weatherMetrics.children[1].querySelector("strong").textContent = weather.shortForecast;
    }
    els.weatherSourceTag.textContent =
      weather.sourceLabel
        ? weather.sourceLabel + " — not a reading from this court."
        : state.weatherSource === "live"
        ? "Area forecast: Live NWS Seattle (SEW 125,68) — not on-court wind."
        : "Area forecast: Bundled NWS Seattle snapshot (Dec 25, 2026) — not on-court wind.";
  } else {
    els.weatherMetrics.innerHTML = `
      <div class="span-full"><span>Forecast window</span><strong>Unavailable for ${state.dateStr} at ${formatMinutes12h(state.minutesOfDay)} (NWS hourly covers ~6.5 days ahead).</strong></div>
    `;
    els.weatherSourceTag.textContent = "No forecast data for this date/time. Today's weather is never reused.";
  }

  // Court facts card
  if (state.unknownQuery) {
    els.factName.textContent = state.unknownQuery;
    els.factAddress.textContent = "Not one of the 56 mapped Seattle and Mercer Island tennis sites";
    els.factAxis.textContent = "Unknown (not guessed)";
    els.factLights.textContent = "Unknown";
    els.factSurface.textContent = "Unknown";
    els.factCourts.textContent = "—";
    els.factPad.textContent = "Unknown";
    els.factLines.textContent = "78 × 36 ft · 2,808 sq ft";
    els.factColor.textContent = "Unknown";
    els.factPadNote.textContent = "";
    els.factColorNote.textContent = "";
    els.factSource.textContent = "Select one of the 56 mapped sites above.";
  } else {
    const ends = analysis.ends;
    els.factName.textContent = court.name;
    els.factAddress.textContent = court.address;
    els.factAxis.textContent = directionLabel(court.axisBearingDeg);
    els.factLights.textContent = court.lightsLabel;
    els.factLights.title = court.lightsNote;
    els.factSurface.textContent = court.surface;
    els.factCourts.textContent = `${court.numCourts} outdoor court${court.numCourts > 1 ? "s" : ""}${court.backboard ? " · Backboard" : ""}`;
    els.factPad.textContent = court.neighborhood === "Mercer Island" ? "Paved pad not mapped in public GIS" : `${court.padLengthLabel} × ${court.padWidthLabel} · ${court.padAreaLabel}`;
    els.factLines.textContent = "78 × 36 ft · 2,808 sq ft";
    const palette = COURT_PALETTES[court.id];
    if (palette && !palette.verified) {
      els.factColor.textContent = `${palette.label} — court color unverified (trees hide it in aerial photos)`;
    } else {
      els.factColor.textContent = palette ? palette.label : "—";
    }
    els.factPadNote.textContent = court.neighborhood === "Mercer Island"
      ? "The paved pad is not mapped in public Mercer Island GIS. Court direction comes from the OpenStreetMap court outline. Doubles lines are the standard 78 × 36 ft playing area."
      : "Estimated full paved pad from Seattle Parks court outlines, including space outside the lines. Doubles lines are the standard 78 × 36 ft playing area.";
    els.factColorNote.textContent = "Colors are approximate from USGS NAIP aerial imagery, not current surface conditions.";
    els.factSource.textContent = `Orientation: ${court.orientationSource}. ${court.lightsNote}`;
  }

  // Player tips follow the selected court. Tips never change the analysis above.
  syncTipsCourt(state.selectedCourt, Boolean(state.unknownQuery));
  if (sharing) sharing.update({
    ...call,
    ...(holdForHistory ? { showCall: false, notice: "Checking recent rain reports…" } : {}),
    conditions: feel,
  });
  if (locator) locator.refresh();
}

async function init() {
  const [courtsRes, weatherRes] = await Promise.all([
    fetch("./data/courts.json"),
    fetch("./data/weather-snapshot.json"),
  ]);
  state.courts = await courtsRes.json();
  const snap = await weatherRes.json();
  state.weatherHours = snap.hours || [];
  state.weatherFetchedAt = snap.fetchedAt;
  state.snapshotHours = snap.hours || [];
  state.snapshotFetchedAt = snap.fetchedAt;
  state.savedForecasts = loadSavedForecasts();
  state.selectedCourt = state.courts[0]; // Default: Amy Yee Tennis Center outdoor courts

  // Default to current Seattle date & time
  const now = getNowInSeattle();
  state.dateStr = now.dateStr;
  state.minutesOfDay = now.minutesOfDay;
  state.tzLabel = now.tzLabel;
  restoreFromUrl(state);
  sharing = createSharing(state);

  mapScene = new TennisMapScene(els.canvasWrap, {
    onFrame: updatePins,
  });

  renderCourtList();
  render();
  initTips();
  function showCourtView() {
    const target = document.querySelector(".workspace") || document.querySelector(".stage-col");
    if (!target) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = Math.max(0, target.getBoundingClientRect().top + window.scrollY - 12);
    window.scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
  }

  locator = initLocator({
    courts: state.courts,
    getSelectedId: () => (!state.unknownQuery ? state.selectedCourt?.id : null),
    onSelect: (id) => {
      const c = state.courts.find((x) => x.id === id);
      if (!c) return;
      state.selectedCourt = c;
      state.unknownQuery = null;
      els.searchInput.value = "";
      els.searchStatus.textContent = "";
      renderCourtList();
      render();
      // The locator sits below the court view, so bring the sun and wind answer back into view.
      showCourtView();
    },
  });

  // Wire controls
  els.timeSlider.addEventListener("input", () => {
    state.minutesOfDay = Number(els.timeSlider.value);
    render();
  });

  els.dateInput.addEventListener("change", () => {
    if (els.dateInput.value) {
      state.dateStr = els.dateInput.value;
      render();
    }
  });

  els.nowBtn.addEventListener("click", () => {
    const n = getNowInSeattle();
    state.dateStr = n.dateStr;
    state.minutesOfDay = n.minutesOfDay;
    render();
  });

  for (const btn of els.presetBtns) {
    btn.addEventListener("click", () => {
      const p = btn.dataset.preset;
      if (p === "sunset-45") {
        const ptOffset = getSeattleOffsetMinutes(state.dateStr);
        const lat = state.selectedCourt?.lat ?? 47.58524;
        const lon = state.selectedCourt?.lon ?? -122.29762;
        const st = getSunTimesForSeattleDate(state.dateStr, lat, lon, ptOffset);
        state.minutesOfDay = st.sunsetMin != null ? Math.max(360, st.sunsetMin - 45) : 15 * 60 + 30;
      } else {
        state.minutesOfDay = Number(p);
      }
      render();
    });
  }

  els.searchForm.addEventListener("submit", handleSearchSubmit);
  els.unknownResetBtn.addEventListener("click", () => {
    state.unknownQuery = null;
    els.searchInput.value = "";
    els.searchStatus.textContent = "";
    renderCourtList();
    render();
  });

  els.camGameBtn.addEventListener("click", () => {
    state.cameraMode = "gamemap";
    mapScene.setCameraMode("gamemap");
    mapScene.setViewSide(state.viewSide);
    els.camGameBtn.classList.add("active");
    els.camTopBtn.classList.remove("active");
    updateViewNote();
  });

  els.camTopBtn.addEventListener("click", () => {
    state.cameraMode = "topdown";
    mapScene.setCameraMode("topdown");
    els.camTopBtn.classList.add("active");
    els.camGameBtn.classList.remove("active");
    updateViewNote();
  });

  for (const btn of els.sideBtns) {
    btn.addEventListener("click", () => {
      state.sideChosen = true;
      applyViewSide(btn.dataset.side);
    });
  }

  window.addEventListener("popstate", () => {
    const n = getNowInSeattle();
    state.selectedCourt = state.courts[0];
    state.unknownQuery = null;
    state.dateStr = n.dateStr;
    state.minutesOfDay = n.minutesOfDay;
    restoreFromUrl(state);
    els.searchInput.value = "";
    els.searchStatus.textContent = "";
    render();
  });

  // Upgrade to live NWS weather if reachable
  tryFetchLiveNWS();
}

init();
