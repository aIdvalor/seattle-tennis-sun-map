// Nearby courts locator.
// Uses the browser Geolocation API only after the visitor clicks "Use my location".
// The position stays in this page's memory: it is never sent to a server, saved, or put in the URL.
// Distances are rough miles from the visitor to each site's Seattle Parks coordinates.

const SVG_NS = "http://www.w3.org/2000/svg";
const EARTH_MI = 3958.8;

export function straightLineMiles(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MI * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Rough: one decimal under 10 miles, whole number at 10 miles or more.
export function roughMiles(mi) {
  if (mi < 10) {
    const one = mi.toFixed(1);
    return Number(one) < 10 ? one : "10";
  }
  return String(Math.round(mi));
}

export function initLocator({ courts, onSelect, getSelectedId }) {
  const root = document.getElementById("nearby-locator");
  if (!root) return null;
  const statusEl = document.getElementById("locator-status");
  const noteEl = document.getElementById("locator-distance-note");
  const button = document.getElementById("locator-locate");
  const clearButton = document.getElementById("locator-clear");
  const mapEl = document.getElementById("locator-map");
  const listEl = document.getElementById("locator-list");

  // visitor: null until the browser returns a position. Never guessed.
  let visitor = null;
  let boundary = null;
  let roads = null;
  let water = null;
  let mercerLand = null;
  let mercerRoads = null;
  let state = "off"; // off | locating | on | denied | unavailable

  const OFF_TEXT = "Location is off. Sites are listed in alphabetical order. Use your location to sort the 56 sites from nearest to farthest. Your location stays in your browser; it is not sent or saved.";
  const NOTE_OFF = "Rough distances in miles appear after you share your location.";
  const NOTE_ON = "Rough distances in miles from your location.";

  // Location off, denied, unavailable, or cleared: alphabetical by site name. Location on: nearest first.
  const alphabetical = [...courts].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.name.localeCompare(b.name, "en"));

  function ordered() {
    if (!visitor) return alphabetical.map((c) => ({ court: c, miles: null }));
    return courts
      .map((c) => ({ court: c, miles: straightLineMiles(visitor.lat, visitor.lon, c.lat, c.lon) }))
      .sort((a, b) => a.miles - b.miles);
  }

  function renderList() {
    const selectedId = getSelectedId();
    const scrollTop = listEl.scrollTop;
    listEl.innerHTML = "";
    ordered().forEach(({ court, miles }, index) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "locator-item" + (court.id === selectedId ? " active" : "");
      btn.dataset.locatorId = court.id;
      btn.setAttribute("aria-pressed", String(court.id === selectedId));
      // Rank numbers only mean something once location is on (1 = nearest). Hidden otherwise.
      btn.classList.toggle("no-rank", !visitor);
      if (visitor) {
        const rank = document.createElement("span");
        rank.className = "locator-rank";
        rank.textContent = String(index + 1);
        btn.append(rank);
      }
      const text = document.createElement("span");
      text.className = "locator-text";
      const name = document.createElement("span");
      name.className = "locator-name";
      name.textContent = court.name;
      const addr = document.createElement("span");
      addr.className = "locator-addr";
      addr.textContent = court.address + " · " + court.numCourts + " outdoor court" + (court.numCourts > 1 ? "s" : "");
      text.append(name, addr);
      btn.append(text);
      if (miles != null) {
        const dist = document.createElement("span");
        dist.className = "locator-dist";
        dist.innerHTML = "";
        const strong = document.createElement("strong");
        strong.textContent = "~" + roughMiles(miles) + " mi";
        dist.append(strong);
        btn.append(dist);
        btn.setAttribute("aria-label", court.name + ", about " + roughMiles(miles) + " miles from your location, rough distance");
      }
      btn.addEventListener("click", () => onSelect(court.id));
      li.append(btn);
      listEl.append(li);
    });
    listEl.scrollTop = scrollTop;
  }

  function svgNode(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function renderMap() {
    const width = Math.max(280, Math.round(mapEl.clientWidth || 560));
    const height = Math.max(240, Math.round(mapEl.clientHeight || 380));
    const pad = 26;
    const padBottom = 40; // room for the scale bar below the city outline
    const lats = courts.map((c) => c.lat);
    const lons = courts.map((c) => c.lon);
    if (boundary) for (const [lon, lat] of boundary) { lats.push(lat); lons.push(lon); }
    if (mercerLand) for (const poly of mercerLand) for (const ring of poly) for (const [lon, lat] of ring) { lats.push(lat); lons.push(lon); }
    if (mercerRoads?.bridges) for (const road of mercerRoads.bridges) for (const [lon, lat] of road.coordinates) { lats.push(lat); lons.push(lon); }
    // Include the visitor only when reasonably near Seattle, so a far-away visitor does not shrink the city to a dot.
    const visitorNear = visitor && visitor.lat > 47.2 && visitor.lat < 48.0 && visitor.lon > -122.8 && visitor.lon < -121.9;
    if (visitorNear) { lats.push(visitor.lat); lons.push(visitor.lon); }
    const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const kx = Math.cos((midLat * Math.PI) / 180);
    const minX = Math.min(...lons) * kx, maxX = Math.max(...lons) * kx;
    const minY = Math.min(...lats), maxY = Math.max(...lats);
    const scale = Math.min((width - pad * 2) / (maxX - minX), (height - pad - padBottom) / (maxY - minY));
    const offX = (width - (maxX - minX) * scale) / 2;
    const offY = pad + (height - pad - padBottom - (maxY - minY) * scale) / 2;
    const px = (lon) => offX + (lon * kx - minX) * scale;
    const py = (lat) => offY + (maxY - lat) * scale;

    const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": visitor ? "Map of Seattle and Mercer Island tennis sites with your location" : "Map of Seattle and Mercer Island tennis sites" });
    // Land is the background. Water polygons (with island holes) are painted on top, so lakes and channels read as water.
    svg.append(svgNode("rect", { x: 0, y: 0, width, height, class: "locator-land-bg" }));
    const ringPath = (ring) => ring.map(([lon, lat], i) => (i ? "L" : "M") + px(lon).toFixed(1) + " " + py(lat).toFixed(1)).join(" ") + " Z";
    if (boundary) {
      svg.append(svgNode("path", { d: ringPath(boundary), class: "locator-land" }));
    }
    if (mercerLand) {
      const d = mercerLand.map((poly) => poly.map(ringPath).join(" ")).join(" ");
      svg.append(svgNode("path", { d, class: "locator-land locator-mercer-land", "data-land": "mercer-island" }));
    }
    if (boundary) {
      svg.append(svgNode("path", { d: ringPath(boundary), class: "locator-shore" }));
    }
    if (mercerLand) {
      const d = mercerLand.map((poly) => poly.map(ringPath).join(" ")).join(" ");
      svg.append(svgNode("path", { d, class: "locator-shore" }));
    }
    if (water?.length) {
      const d = water.map((poly) => poly.map(ringPath).join(" ")).join(" ");
      svg.append(svgNode("path", { d, class: "locator-water-shape", "fill-rule": "evenodd", "data-water": "1" }));
    }

    // Major roads sit under the court pins so the pins stay readable.
    if (roads?.length) {
      const principal = [];
      const freeway = [];
      for (const road of roads) {
        const coords = road.coordinates;
        if (!coords || coords.length < 2) continue;
        const d = coords.map(([lon, lat], i) => (i ? "L" : "M") + px(lon).toFixed(1) + " " + py(lat).toFixed(1)).join(" ");
        (road.kind === "freeway" ? freeway : principal).push(d);
      }
      if (principal.length) svg.append(svgNode("path", { d: principal.join(" "), class: "locator-road locator-road-principal", "data-road": "principal" }));
      if (freeway.length) svg.append(svgNode("path", { d: freeway.join(" "), class: "locator-road locator-road-freeway", "data-road": "freeway" }));
    }
    if (mercerRoads?.roads?.length) {
      const principal = [];
      const freeway = [];
      for (const road of mercerRoads.roads) {
        const coords = road.coordinates;
        if (!coords || coords.length < 2) continue;
        const d = coords.map(([lon, lat], i) => (i ? "L" : "M") + px(lon).toFixed(1) + " " + py(lat).toFixed(1)).join(" ");
        (road.kind === "freeway" ? freeway : principal).push(d);
      }
      if (principal.length) svg.append(svgNode("path", { d: principal.join(" "), class: "locator-road locator-road-principal", "data-road": "mercer-principal" }));
      if (freeway.length) svg.append(svgNode("path", { d: freeway.join(" "), class: "locator-road locator-road-freeway", "data-road": "mercer-freeway" }));
    }
    // Bridges drawn with a light casing so they stay readable where they cross water.
    if (mercerRoads?.bridges?.length) {
      const d = mercerRoads.bridges.map((road) => road.coordinates.map(([lon, lat], i) => (i ? "L" : "M") + px(lon).toFixed(1) + " " + py(lat).toFixed(1)).join(" ")).join(" ");
      svg.append(svgNode("path", { d, class: "locator-bridge-casing", "data-bridge": "casing" }));
      svg.append(svgNode("path", { d, class: "locator-bridge", "data-bridge": "i90" }));
    }

    const selectedId = getSelectedId();
    let selectedPoint = null;
    const ranks = new Map();
    if (visitor) ordered().slice(0, 5).forEach(({ court }, i) => ranks.set(court.id, i + 1));
    const sorted = [...courts].sort((a, b) => (a.id === selectedId ? 1 : 0) - (b.id === selectedId ? 1 : 0));
    for (const c of sorted) {
      const x = px(c.lon), y = py(c.lat);
      const g = svgNode("g", { class: "locator-dot" + (c.id === selectedId ? " selected" : "") + (ranks.has(c.id) ? " nearest" : ""), "data-locator-dot": c.id, tabindex: "0", role: "button", "aria-label": "Show " + c.name });
      const title = svgNode("title");
      title.textContent = c.name;
      g.append(title);
      const r = ranks.has(c.id) ? 9 : c.id === selectedId ? 7 : 5;
      g.append(svgNode("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r, class: "locator-dot-circle" }));
      if (ranks.has(c.id)) {
        const t = svgNode("text", { x: x.toFixed(1), y: (y + 3.2).toFixed(1), class: "locator-dot-rank", "text-anchor": "middle" });
        t.textContent = String(ranks.get(c.id));
        g.append(t);
      }
      g.addEventListener("click", () => onSelect(c.id));
      g.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(c.id); }
      });
      svg.append(g);
      if (visitor && c.id === selectedId) selectedPoint = { x, y, name: c.name };
    }

    // Location on: name the selected site separately from the "You" marker.
    if (selectedPoint) {
      svg.append(svgNode("circle", { cx: selectedPoint.x.toFixed(1), cy: selectedPoint.y.toFixed(1), r: 12, class: "locator-selected-ring", "data-locator-selected-ring": "1" }));
      const w = 92, h = 18;
      const below = selectedPoint.y + 16 + h < height - 30;
      const lx = Math.min(Math.max(selectedPoint.x, w / 2 + 4), width - w / 2 - 4);
      const ly = below ? selectedPoint.y + 16 : selectedPoint.y - 16 - h;
      const g = svgNode("g", { class: "locator-selected-label", "data-locator-selected-label": "1" });
      g.append(svgNode("rect", { x: (lx - w / 2).toFixed(1), y: ly.toFixed(1), width: w, height: h, rx: 9, class: "locator-selected-pill" }));
      const t = svgNode("text", { x: lx.toFixed(1), y: (ly + 12.8).toFixed(1), class: "locator-selected-text", "text-anchor": "middle" });
      t.textContent = "Selected court";
      g.append(t);
      const name = svgNode("title");
      name.textContent = selectedPoint.name;
      g.append(name);
      svg.append(g);
    }

    if (visitor) {
      const vx = px(visitor.lon), vy = py(visitor.lat);
      if (vx >= 0 && vx <= width && vy >= 0 && vy <= height) {
        const g = svgNode("g", { class: "locator-you", "data-locator-you": "1" });
        g.append(svgNode("circle", { cx: vx.toFixed(1), cy: vy.toFixed(1), r: 14, class: "locator-you-halo" }));
        const d = 9;
        g.append(svgNode("path", { d: "M" + vx.toFixed(1) + " " + (vy - d).toFixed(1) + " L" + (vx + d).toFixed(1) + " " + vy.toFixed(1) + " L" + vx.toFixed(1) + " " + (vy + d).toFixed(1) + " L" + (vx - d).toFixed(1) + " " + vy.toFixed(1) + " Z", class: "locator-you-dot" }));
        g.append(svgNode("circle", { cx: vx.toFixed(1), cy: vy.toFixed(1), r: 2.6, class: "locator-you-core" }));
        const t = svgNode("text", { x: (vx + 12).toFixed(1), y: (vy - 9).toFixed(1), class: "locator-you-label" });
        t.textContent = "You";
        g.append(t);
        svg.append(g);
      }
    }

    // A few road names, placed after the pins so the labels stay readable, but kept sparse.
    if (roads?.length) {
      const labels = [
        { text: "I-5", lat: 47.65329, lon: -122.31157 },
        { text: "I-90", lat: 47.590, lon: -122.242 },
        { text: "SR 520", lat: 47.641, lon: -122.252 },
        { text: "Aurora Ave N", lat: 47.706, lon: -122.362 },
        { text: "West Seattle Bridge", lat: 47.5961, lon: -122.39073 },
        { text: "Lake Washington", lat: 47.535, lon: -122.262, water: true },
        { text: "Mercer Island", lat: 47.545, lon: -122.232, water: false },
        { text: "I-90 bridge", lat: 47.5998, lon: -122.270, water: false },
      ];
      for (const lab of labels) {
        const t = svgNode("text", {
          x: px(lab.lon).toFixed(1),
          y: py(lab.lat).toFixed(1),
          class: lab.water ? "locator-water-label" : "locator-road-label",
          "text-anchor": "middle",
        });
        t.textContent = lab.text;
        svg.append(t);
      }
    }

    // North arrow and a 2-mile scale bar.
    const nx = width - 20, ny = 18;
    svg.append(svgNode("path", { d: `M${nx} ${ny} l-5 12 l5 -3 l5 3 z`, class: "locator-north" }));
    const nt = svgNode("text", { x: nx, y: ny + 24, class: "locator-north-label", "text-anchor": "middle" });
    nt.textContent = "N";
    svg.append(nt);
    const milesPerDegLat = 69.0;
    const barPx = 2 * milesPerDegLat * scale;
    const bx = 14, by = height - 14;
    svg.append(svgNode("path", { d: `M${bx} ${by - 5} v5 h${barPx.toFixed(1)} v-5`, class: "locator-scale" }));
    const st = svgNode("text", { x: bx + barPx / 2, y: by - 8, class: "locator-scale-label", "text-anchor": "middle" });
    st.textContent = "2 mi";
    svg.append(st);

    mapEl.replaceChildren(svg);
  }

  function renderStatus() {
    root.dataset.locationState = state;
    if (state === "on") {
      statusEl.textContent = "Showing your current location. The 56 sites are sorted from nearest to farthest.";
      noteEl.textContent = NOTE_ON;
      button.textContent = "Update my location";
    } else if (state === "locating") {
      statusEl.textContent = "Asking your browser for your location…";
      button.disabled = true;
      return;
    } else if (state === "denied") {
      statusEl.textContent = "Location is off: your browser did not share your location. Sites are listed in alphabetical order, and no distances are shown.";
      noteEl.textContent = NOTE_OFF;
      button.textContent = "Use my location";
    } else if (state === "unavailable") {
      statusEl.textContent = "Location is off: your location is unavailable right now. Sites are listed in alphabetical order, and no distances are shown.";
      noteEl.textContent = NOTE_OFF;
      button.textContent = "Use my location";
    } else {
      statusEl.textContent = OFF_TEXT;
      noteEl.textContent = NOTE_OFF;
      button.textContent = "Use my location";
    }
    button.disabled = false;
    if (clearButton) clearButton.hidden = state !== "on";
  }

  function clearLocation() {
    visitor = null;
    state = "off";
    renderAll();
    button.focus({ preventScroll: true });
  }

  function renderAll() {
    renderStatus();
    renderList();
    renderMap();
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      visitor = null;
      state = "unavailable";
      renderAll();
      return;
    }
    state = "locating";
    renderStatus();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos?.coords?.latitude;
        const lon = pos?.coords?.longitude;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          visitor = null;
          state = "unavailable";
        } else {
          visitor = { lat, lon };
          state = "on";
        }
        renderAll();
      },
      (err) => {
        visitor = null;
        state = err && err.code === 1 ? "denied" : "unavailable";
        renderAll();
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
    );
  }

  button.addEventListener("click", locate);
  if (clearButton) clearButton.addEventListener("click", clearLocation);
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderMap, 150);
  });

  renderAll();
  fetch("./data/seattle-boundary.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.coordinates?.length) {
        boundary = data.coordinates;
        renderMap();
      }
    })
    .catch(() => {});

  fetch("./data/water.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.polygons?.length) {
        water = data.polygons;
        renderMap();
      }
    })
    .catch(() => {});

  fetch("./data/mercer-island-boundary.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.polygons?.length) {
        mercerLand = data.polygons;
        renderMap();
      }
    })
    .catch(() => {});

  fetch("./data/mercer-roads.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.bridges?.length || data?.roads?.length) {
        mercerRoads = data;
        renderMap();
      }
    })
    .catch(() => {});

  fetch("./data/seattle-major-roads.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.roads?.length) {
        roads = data.roads;
        renderMap();
      }
    })
    .catch(() => {});

  return {
    refresh() {
      renderList();
      renderMap();
    },
  };
}
