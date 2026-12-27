import { compassLabel, formatMinutes12h } from "./solar.js";

function angularDiff(a, b) {
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return d;
}

// Normalize court ends: Blue is always on the North-side baseline, Red on the South-side baseline.
export function getCourtEnds(axisBearingDeg) {
  // axisBearingDeg is in [0, 180)
  const northEndBearing = axisBearingDeg <= 90 ? axisBearingDeg : (axisBearingDeg + 180) % 360;
  const southEndBearing = (northEndBearing + 180) % 360;
  return {
    northSideBearing: northEndBearing,  // position of the north-side baseline from court center (scene rotation)
    blueEndBearing: northEndBearing,    // position of Blue baseline from court center (north side)
    redEndBearing: southEndBearing,     // position of Red baseline from court center (south side)
    blueLookBearing: southEndBearing,   // direction Blue looks across the net
    redLookBearing: northEndBearing,    // direction Red looks across the net
    blueCompass: compassLabel(northEndBearing),
    redCompass: compassLabel(southEndBearing),
  };
}

export function analyzeConditions({ court, sun, weather, sunTimes, timeMinutes }) {
  if (!court || !court.orientationKnown) {
    return {
      headline: "Court orientation unknown — cannot call sun glare or crosswind.",
      subline: "Pick one of the 56 mapped Seattle and Mercer Island tennis sites.",
      glareLevel: "unknown",
      glareEnd: null,
      glareSummary: "Orientation unknown. We never invent a court direction.",
      windSummary: weather?.available
        ? `${weather.windMph} mph from ${weather.windDirLabel} (area forecast; court angle unknown)`
        : "Forecast unavailable for this date/time.",
      windType: "unknown",
      shadowOpacity: 0,
      ends: null,
    };
  }

  const ends = getCourtEnds(court.axisBearingDeg);
  const cloudPct = weather?.available && weather.cloudCoverPct != null ? weather.cloudCoverPct : null;
  const overcast = cloudPct !== null && cloudPct >= 80;
  const partlyCloudy = cloudPct !== null && cloudPct >= 45 && cloudPct < 80;

  // Sun glare analysis
  let glareLevel = "none"; // none | low | moderate | high | muted | night
  let glareEnd = null;     // "red" | "blue" | null
  let glareSummary = "";
  let glareShort = "";

  if (!sun.isDaylight) {
    glareLevel = "night";
    const isBeforeSunrise = sunTimes.sunriseMin != null && timeMinutes < sunTimes.sunriseMin;
    const phaseLabel = isBeforeSunrise ? "Before sunrise" : "After sunset";
    const lightsHint =
      court.lights === "yes"
        ? "Seattle Parks lists lights here (not guaranteed on)."
        : court.lights === "conflict"
          ? "Lighting is unconfirmed (Seattle Parks lists No; OSM lists Yes)."
          : "Seattle Parks lists no lights here.";
    glareShort = phaseLabel;
    glareSummary = `${phaseLabel} (sunset ${formatMinutes12h(sunTimes.sunsetMin)}). ${lightsHint}`;
  } else {
    const redAngle = angularDiff(sun.azimuthDeg, ends.redLookBearing);
    const blueAngle = angularDiff(sun.azimuthDeg, ends.blueLookBearing);
    const facingEnd = redAngle <= blueAngle ? "red" : "blue";
    const facingAngle = Math.min(redAngle, blueAngle);
    const facingName = facingEnd === "red" ? `Red (${ends.redCompass} baseline)` : `Blue (${ends.blueCompass} baseline)`;
    const sunDir = compassLabel(sun.azimuthDeg);

    if (facingAngle > 72) {
      glareLevel = "low";
      glareEnd = null;
      glareShort = `Sun is off to the side (${sunDir})`;
      glareSummary = `Sun is ${Math.round(sun.elevationDeg)}° high in the ${sunDir}, mostly off to the side of both baselines.`;
    } else if (sun.elevationDeg <= 22) {
      glareEnd = facingEnd;
      if (overcast) {
        glareLevel = "muted";
        glareShort = `${facingEnd === "red" ? "Red" : "Blue"} faces the low ${sunDir} sun, but heavy cloud cover (${cloudPct}%) mutes glare`;
        glareSummary = `${facingName} faces the low ${sunDir} sun (${Math.round(sun.elevationDeg)}° elevation), though ${cloudPct}% forecast cloud cover should soften direct glare.`;
      } else {
        glareLevel = "high";
        glareShort = `${facingName} is looking into the low ${sunDir} sun`;
        glareSummary = `${facingName} looks within ${Math.round(facingAngle)}° of the low ${sunDir} sun (${Math.round(sun.elevationDeg)}° elevation) — tough on serves and overheads.`;
      }
    } else if (sun.elevationDeg <= 45) {
      glareEnd = facingEnd;
      if (overcast) {
        glareLevel = "muted";
        glareShort = `Overcast (${cloudPct}%) — minimal glare`;
        glareSummary = `Sun is in front of ${facingName} (${sunDir}, ${Math.round(sun.elevationDeg)}°), but ${cloudPct}% cloud cover softens glare.`;
      } else {
        glareLevel = "moderate";
        glareShort = `${facingName} faces the ${sunDir} sun on lobs & serves`;
        glareSummary = `${facingName} faces the ${sunDir} sun at ${Math.round(sun.elevationDeg)}° elevation — noticeable on tosses and overheads.`;
      }
    } else {
      glareLevel = "low";
      glareEnd = null;
      glareShort = `High sun (${Math.round(sun.elevationDeg)}°) — low baseline glare`;
      glareSummary = `Sun is high overhead (${Math.round(sun.elevationDeg)}° in the ${sunDir}), so neither baseline is staring directly into it.`;
    }
  }

  // Wind relative to court axis
  let windType = "unavailable";
  let windShort = "Forecast unavailable";
  let windSummary = "No hourly forecast available for this date/time.";
  let windRelativeDetail = "";

  if (weather?.available) {
    const mph = weather.windMph ?? 0;
    const fromDeg = weather.windFromDeg;
    if (mph <= 2 || fromDeg == null) {
      windType = "calm";
      windShort = `Calm (${mph} mph)`;
      windSummary = `Calm winds (${mph} mph) in the Seattle area forecast.`;
    } else {
      const toDeg = (fromDeg + 180) % 360;
      const axisDiff = Math.min(
        angularDiff(fromDeg, court.axisBearingDeg),
        angularDiff(fromDeg, (court.axisBearingDeg + 180) % 360)
      );
      if (axisDiff <= 30) {
        windType = "down-court";
        const redTailwind = angularDiff(toDeg, ends.redLookBearing) < 90;
        const tailEnd = redTailwind ? "Red" : "Blue";
        const headEnd = redTailwind ? "Blue" : "Red";
        windShort = `${mph} mph down-court from ${weather.windDirLabel}`;
        windRelativeDetail = `Tailwind for ${tailEnd} · Headwind for ${headEnd}`;
        windSummary = `${mph} mph from ${weather.windDirLabel} blowing down the court — tailwind for ${tailEnd}, headwind for ${headEnd}.`;
      } else if (axisDiff >= 60) {
        windType = "crosswind";
        windShort = `${mph} mph crosswind from ${weather.windDirLabel}`;
        windRelativeDetail = `Blowing across the court (${Math.round(axisDiff)}° to axis)`;
        windSummary = `${mph} mph crosswind from ${weather.windDirLabel} blowing across the court.`;
      } else {
        windType = "quartering";
        const redTailwind = angularDiff(toDeg, ends.redLookBearing) < 90;
        windShort = `${mph} mph angled wind from ${weather.windDirLabel}`;
        windRelativeDetail = `Diagonal across court · slight push for ${redTailwind ? "Red" : "Blue"}`;
        windSummary = `${mph} mph diagonal wind from ${weather.windDirLabel} (${Math.round(axisDiff)}° off the court axis).`;
      }
    }
  }

  // Shadow opacity: sun-direction illustration only. Fades with cloud cover, drops after sunset.
  let shadowOpacity = 0;
  if (sun.isDaylight) {
    const cloudFactor = cloudPct !== null ? Math.max(0.14, 1 - (cloudPct / 100) * 0.84) : 0.72;
    const lowSunFade = Math.min(1, Math.max(0.25, sun.elevationDeg / 6));
    shadowOpacity = Math.round(0.46 * cloudFactor * lowSunFade * 100) / 100;
  }

  const timeLabel = formatMinutes12h(timeMinutes);
  const sunAngleOnly = !weather?.available || Boolean(weather?.recentRain);
  if (sunAngleOnly && sun.isDaylight) {
    const position = `Sun position, not a glare call: sun is ${Math.round(sun.elevationDeg)}° high in the ${compassLabel(sun.azimuthDeg)}`;
    glareShort = position;
    glareSummary = `Sun position only. The sun is ${Math.round(sun.elevationDeg)}° high in the ${compassLabel(sun.azimuthDeg)}. ${weather?.available ? "This describes the sun's position, not the court surface." : "Weather is unavailable, so actual glare is unknown."}`;
  }
  if (weather?.available && weather.kind === "observation") {
    windSummary = windSummary.replace("in the Seattle area forecast", "at Sea-Tac");
  }
  if (weather?.available && weather.kind === "earlier-forecast") {
    windSummary = windSummary.replace("in the Seattle area forecast", "in the earlier Seattle forecast");
  }
  let headline = `${timeLabel} · ${glareShort}`;
  // After sunset or before sunrise, drop daytime sky wording such as "Mostly Sunny".
  const skyText = weather?.shortForecast || "NWS area forecast";
  const skyIsDaytime = /sunny|\bsun\b|clearing/i.test(skyText);
  const skyPart = !sun.isDaylight && skyIsDaytime ? [] : [skyText];
  const subline = weather?.available
    ? [`${windShort}`, ...(weather.kind === "observation" ? [] : [`${weather.precipProbPct ?? 0}% rain chance`]), ...skyPart].join(" · ")
    : `Weather forecast unavailable for this date/time · Sun position is exact.`;

  return {
    headline,
    subline,
    glareLevel,
    glareEnd,
    glareSummary,
    windType,
    windShort,
    windRelativeDetail,
    windSummary,
    shadowOpacity,
    overcast,
    partlyCloudy,
    cloudPct,
    sunAngleOnly,
    ends,
  };
}

// ---------------------------------------------------------------------------
// Play call: the answer first. Worst matching condition wins, checked 5 -> 1.
// Approved wording (Dec 25, 2026). The emoji supports the words; it never replaces them.
// ---------------------------------------------------------------------------
export const PLAY_CALLS = {
  1: { step: 1, emoji: "✅", label: "As good as it gets.", nudge: "\"Go play.\"" },
  2: { step: 2, emoji: "🙂", label: "Good to play.", nudge: "" },
  3: { step: 3, emoji: "⚠️", label: "Playable, with a catch.", nudge: "" },
  4: { step: 4, emoji: "❗", label: "Rough out there.", nudge: "\"Pick another hour.\"" },
  5: { step: 5, emoji: "⛔", label: "I wouldn't play, even with Alcaraz's forehand.", nudge: "" },
};

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function joinList(items) {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + " and " + items[items.length - 1];
}

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function playCall({ court, sun, weather, sunTimes, timeMinutes, analysis }) {
  const orientationKnown = Boolean(court && court.orientationKnown);
  const daylight = Boolean(sun?.isDaylight);
  const dark = !daylight;
  const beforeSunrise = dark && sunTimes?.sunriseMin != null && timeMinutes < sunTimes.sunriseMin;
  const darkWord = beforeSunrise ? "before sunrise" : "after sunset";

  const weatherAvailable = Boolean(weather?.available);
  const rain = weatherAvailable ? num(weather.precipProbPct) : null;
  const wind = weatherAvailable ? num(weather.windMph) : null;
  const temp = weatherAvailable ? num(weather.tempF) : null;
  const observed = weatherAvailable && weather.kind === "observation";
  const recentRain = Boolean(weather?.recentRain);
  const weatherComplete = weatherAvailable && (rain !== null || observed) && wind !== null && temp !== null;

  const glare = orientationKnown ? analysis?.glareLevel : "unknown";

  // Clothing: only from weather that exists, plus a visor from scored daylight glare.
  const clothing = [];
  if (weatherComplete) {
    if (observed ? weather.observedRain : rain >= 40) clothing.push("a rain jacket");
    else if (!observed && rain >= 20) clothing.push("pack a rain jacket");
    if (temp < 50) clothing.push("a layer");
    if (wind >= 12 && (observed ? !weather.observedRain : rain < 20)) clothing.push("a windbreaker");
  }
  if (weatherComplete && !recentRain && !(observed && weather.observedRain) && daylight && orientationKnown && (glare === "moderate" || glare === "high")) clothing.push("a visor");
  const clothingLine = clothing.length ? `If you go: ${joinList(clothing)}.` : "";

  if (!weatherComplete) {
    return {
      showCall: false,
      step: null,
      emoji: "",
      label: "",
      nudge: "",
      notice: "No play call: the weather forecast is unavailable for this date.",
      reason: orientationKnown ? "" : "Glare was not scored because the court direction is unknown.",
      clothingLine,
      beforeSunrise,
    };
  }

  // Lights only count for a mapped court, and only when it is dark.
  const lights = orientationKnown ? court.lights : null;
  const hits = { 5: [], 4: [], 3: [], 2: [] };

  if (observed && weather.observedRain) {
    if (weather.lightRain) hits[4].push("light rain reported at Sea-Tac");
    else hits[5].push("rain reported at Sea-Tac");
  }
  if (recentRain) hits[4].push("courts may still be wet after earlier rain");

  if (rain >= 70) hits[5].push(`${rain}% rain chance`);
  if (wind >= 20) hits[5].push(`${wind} mph wind in the area forecast`);
  if (dark && lights === "no") hits[5].push(`dark ${darkWord}, and Seattle Parks lists no lights`);

  if (rain >= 40 && rain <= 69) hits[4].push(`${rain}% rain chance`);
  if (wind >= 15 && wind <= 19) hits[4].push(`${wind} mph wind in the area forecast`);
  if (temp <= 38) hits[4].push(`${temp}°F, cold`);
  if (dark && lights === "conflict") hits[4].push(`dark ${darkWord}, and lights are unconfirmed`);

  if (rain >= 20 && rain <= 39) hits[3].push(`${rain}% rain chance`);
  if (wind >= 10 && wind <= 14) hits[3].push(`${wind} mph wind in the area forecast`);
  if (daylight && orientationKnown && glare === "high") hits[3].push("high glare on one end");
  if (dark && lights === "yes") hits[3].push(`dark ${darkWord}, and lights are listed, not guaranteed on`);
  if (temp >= 39 && temp <= 49) hits[3].push(`${temp}°F, cool`);
  if (temp > 75) hits[3].push(`${temp}°F, warm`);

  let step;
  let reasons;
  if (hits[5].length) { step = 5; reasons = hits[5]; }
  else if (hits[4].length) { step = 4; reasons = hits[4]; }
  else if (hits[3].length) { step = 3; reasons = hits[3]; }
  else {
    const best =
      daylight &&
      orientationKnown &&
      glare === "low" &&
      wind <= 5 &&
      rain < 20 &&
      temp >= 50 &&
      temp <= 75;
    if (best) {
      step = 1;
      reasons = ["daylight, low glare, light wind, low rain chance, mild temperature"];
    } else {
      step = 2;
      reasons = [];
      if (daylight && orientationKnown && glare === "moderate") reasons.push("moderate glare on one end");
      if (daylight && orientationKnown && glare === "muted") reasons.push("glare muted by cloud cover");
      if (wind >= 6 && wind <= 9) reasons.push(`${wind} mph wind in the area forecast`);
      if (!reasons.length && !orientationKnown) reasons.push("glare was not scored because the court direction is unknown");
      if (!reasons.length) reasons.push("not every best-case condition is met");
    }
  }

  if (recentRain) reasons = reasons.filter((r) => r !== "courts may still be wet after earlier rain");
  if (observed) {
    reasons = reasons.map((r) => r.replace("in the area forecast", "at Sea-Tac"));
  } else if (weather?.kind === "earlier-forecast") {
    reasons = reasons.map((r) => r.replace("in the area forecast", "in the earlier forecast"));
  }
  let reason = reasons.length ? cap(reasons.join("; ")) + "." : "";
  if (!orientationKnown && !reason.includes("Glare was not scored") && !reason.includes("glare was not scored")) {
    reason += " Glare was not scored because the court direction is unknown.";
  }
  else if (dark && lights !== "yes" && lights !== "no" && lights !== "conflict") reason += " Lights are unknown.";

  const call = PLAY_CALLS[step];
  return {
    showCall: true,
    step,
    emoji: call.emoji,
    label: call.label,
    nudge: call.nudge,
    notice: "",
    reason,
    clothingLine,
    beforeSunrise,
  };
}

// Describe the playing conditions directly below the existing play call.
export function playingConditions({ call, weather, analysis, sun }) {
  const wet = weather?.recentRain || "";
  if (!call.showCall) {
    return [wet, "Playing conditions for this hour are unknown."].filter(Boolean).join(" ");
  }

  const parts = [];
  const observed = weather.kind === "observation";
  const rain = num(weather.precipProbPct);
  const temp = num(weather.tempF);
  const wind = num(weather.windMph);

  if (wet) parts.push(wet);
  if (observed && weather.observedRain) {
    parts.push(weather.lightRain ? "Sea-Tac reported light rain for this hour." : "Sea-Tac reported rain for this hour.");
  } else if (!observed && rain !== null && rain >= 20) {
    parts.push(`${rain}% rain chance.`);
  }

  const conditions = [];
  if (temp !== null) {
    const feel = temp <= 38 ? "cold" : temp <= 49 ? "cool" : temp <= 75 ? "mild" : "warm";
    conditions.push(`${feel} at ${temp}°F`);
  }
  if (wind !== null) {
    if (wind <= 2) conditions.push("little or no wind");
    else if (wind <= 9) conditions.push(`a light ${wind} mph wind`);
    else conditions.push(`a ${wind >= 15 ? "strong" : "noticeable"} ${wind} mph wind`);
  }
  if (conditions.length) parts.push(cap(conditions.join(" and ")) + ".");

  if (!sun?.isDaylight) {
    const light = call.reason.split(/;\s*|\.\s+/).filter((p) => /lights|dark/i.test(p));
    if (light.length) parts.push(cap(light.join("; ").replace(/\.$/, "")) + ".");
    else parts.push(call.beforeSunrise ? "Before sunrise." : "After sunset.");
  } else if (!wet) {
    const end = analysis?.glareEnd === "blue" ? "Blue" : "Red";
    if (analysis?.glareLevel === "high") parts.push(`Strong sun glare for ${end}.`);
    else if (analysis?.glareLevel === "moderate") parts.push(`Some glare for ${end} on tosses and serves.`);
    else if (analysis?.glareLevel === "muted") parts.push("Clouds should soften the sun glare.");
  }
  if (!analysis?.ends) parts.push("Glare was not scored because the court direction is unknown.");
  return parts.join(" ");
}
