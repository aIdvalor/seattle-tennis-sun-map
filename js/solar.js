// Pure-JS solar position (NOAA algorithm) for Seattle latitude/longitude.
// Returns azimuth (deg, 0=N, 90=E, 180=S, 270=W) and elevation (deg above horizon).

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export function getSunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;

  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);

  const Mrad = M * RAD;
  const C =
    Math.sin(Mrad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mrad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mrad) * 0.000289;

  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  const meanObliq =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliq + 0.00256 * Math.cos(omega * RAD);

  const declRad = Math.asin(Math.sin(obliqCorr * RAD) * Math.sin(lambda * RAD));

  const y = Math.tan((obliqCorr * RAD) / 2) ** 2;
  const L0rad = L0 * RAD;
  const eqTime =
    4 *
    DEG *
    (y * Math.sin(2 * L0rad) -
      2 * e * Math.sin(Mrad) +
      4 * e * y * Math.sin(Mrad) * Math.cos(2 * L0rad) -
      0.5 * y * y * Math.sin(4 * L0rad) -
      1.25 * e * e * Math.sin(2 * Mrad));

  const utcMinutes =
    date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  let trueSolarTime = (utcMinutes + eqTime + 4 * lon) % 1440;
  if (trueSolarTime < 0) trueSolarTime += 1440;

  let hourAngle = trueSolarTime / 4 - 180;
  if (hourAngle < -180) hourAngle += 360;

  const latRad = lat * RAD;
  const haRad = hourAngle * RAD;

  const cosZenith = Math.max(
    -1,
    Math.min(
      1,
      Math.sin(latRad) * Math.sin(declRad) +
        Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad)
    )
  );
  const zenithDeg = Math.acos(cosZenith) * DEG;
  let elevationDeg = 90 - zenithDeg;

  // Approximate atmospheric refraction when near/above horizon
  if (elevationDeg > -0.575) {
    let refDeg = 0;
    if (elevationDeg > 85) {
      refDeg = 0;
    } else if (elevationDeg > 5) {
      const te = Math.tan(elevationDeg * RAD);
      refDeg = (58.1 / te - 0.07 / (te ** 3) + 0.000086 / (te ** 5)) / 3600;
    } else {
      refDeg =
        (1735 +
          elevationDeg *
            (-518.2 +
              elevationDeg *
                (103.4 + elevationDeg * (-12.79 + elevationDeg * 0.711)))) /
        3600;
    }
    elevationDeg += refDeg;
  }

  let azimuthDeg = 0;
  const sinZenith = Math.sin(zenithDeg * RAD);
  if (sinZenith > 1e-6) {
    const cosAz = Math.max(
      -1,
      Math.min(
        1,
        (Math.sin(latRad) * cosZenith - Math.sin(declRad)) /
          (Math.cos(latRad) * sinZenith)
      )
    );
    const az = Math.acos(cosAz) * DEG;
    azimuthDeg = hourAngle > 0 ? (az + 180) % 360 : (540 - az) % 360;
  }

  return {
    azimuthDeg: Math.round(azimuthDeg * 10) / 10,
    elevationDeg: Math.round(elevationDeg * 10) / 10,
    isDaylight: elevationDeg > 0,
  };
}

// Compute approximate sunrise & sunset minutes (Seattle local time) by scanning the day at 2-min steps
export function getSunTimesForSeattleDate(dateStr, lat, lon, ptOffsetMinutes) {
  let sunriseMin = null;
  let sunsetMin = null;
  let prevEl = null;

  for (let m = 0; m <= 1440; m += 2) {
    const d = seattleLocalToDate(dateStr, m, ptOffsetMinutes);
    const { elevationDeg } = getSunPosition(d, lat, lon);
    if (prevEl !== null) {
      if (prevEl <= 0 && elevationDeg > 0 && sunriseMin === null) {
        sunriseMin = m - 1;
      }
      if (prevEl > 0 && elevationDeg <= 0 && sunsetMin === null) {
        sunsetMin = m - 1;
      }
    }
    prevEl = elevationDeg;
  }

  return { sunriseMin, sunsetMin };
}

// Convert YYYY-MM-DD + local Seattle minutes-since-midnight into a Date object
export function seattleLocalToDate(dateStr, minutesOfDay, ptOffsetMinutes = getSeattleOffsetMinutes(dateStr)) {
  const [y, mo, da] = dateStr.split("-").map(Number);
  const utcMs = Date.UTC(y, mo - 1, da, 0, minutesOfDay - ptOffsetMinutes, 0, 0);
  return new Date(utcMs);
}

// Get America/Los_Angeles UTC offset in minutes (-480 for PST, -420 for PDT) for a given YYYY-MM-DD
export function getSeattleOffsetMinutes(dateStr) {
  const [y, mo, da] = dateStr.split("-").map(Number);
  const noonUtc = new Date(Date.UTC(y, mo - 1, da, 20, 0, 0));
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      timeZoneName: "shortOffset",
    }).formatToParts(noonUtc);
    const tz = parts.find((p) => p.type === "timeZoneName")?.value || "GMT-8";
    const m = /GMT([+-])(\d+)(?::(\d+))?/.exec(tz);
    if (m) {
      const sign = m[1] === "-" ? -1 : 1;
      const hrs = parseInt(m[2], 10);
      const mins = parseInt(m[3] || "0", 10);
      return sign * (hrs * 60 + mins);
    }
  } catch {
    // fallback
  }
  return -480;
}

export function getNowInSeattle() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const h = Number(parts.hour) % 24;
  const m = Number(parts.minute);
  return { dateStr, minutesOfDay: h * 60 + m, tzLabel: getSeattleOffsetMinutes(dateStr) === -420 ? "PDT" : "PST" };
}

export function formatMinutes12h(minutes) {
  if (minutes == null) return "—";
  const clamped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function compassLabel(deg) {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
