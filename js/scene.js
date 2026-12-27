import * as THREE from "../vendor/three.module.min.js";
import { getCourtEnds } from "./analysis.js";

// Coordinate convention in Three.js world space:
//  +X = East, -X = West
//  -Z = North (UP on screen), +Z = South (DOWN on screen)
//  +Y = Up
// Compass bearing theta (deg, 0=N, 90=E, 180=S, 270=W) -> unit vector:
//   x = sin(theta), z = -cos(theta)

const RAD = Math.PI / 180;

// Camera azimuth around the court. World: +X east, +Z south, -Z north.
const SIDE_ANGLE = {
  south: 0,
  east: Math.PI / 2,
  north: Math.PI,
  west: -Math.PI / 2,
};

function bearingToXZ(bearingDeg, radius) {
  const r = bearingDeg * RAD;
  return { x: Math.sin(r) * radius, z: -Math.cos(r) * radius };
}

const FT = 0.3048;
const DOUBLES_W_M = 36 * FT;
const DOUBLES_L_M = 78 * FT;

// Flat colors inspired by public aerial photos. Not satellite images, and not a claim about current paint.
export const COURT_PALETTES = {
  "amy-yee-tennis-center": {
    surround: "#b85a45",
    playing: "#5e8f62",
    side: 0x8d4334,
    label: "Green playing surface, red/terracotta surround",
    verified: true,
  },
  "sam-smith-park": {
    surround: "#4f6d60",
    playing: "#6d8b78",
    side: 0x3d564b,
    label: "Muted green",
    verified: true,
  },
  "mount-baker-park": {
    surround: "#4f6d60",
    playing: "#6d8b78",
    side: 0x3d564b,
    label: "Muted green (unverified)",
    verified: false,
  },
  "beacon-hill-playground": {
    surround: "#8fbf78",
    playing: "#b7d7a4",
    side: 0x6f9a5c,
    label: "Light green",
    verified: true,
  },
  "jefferson-park": {
    surround: "#4e7d55",
    playing: "#2f568f",
    side: 0x3a6242,
    label: "Blue playing surface, green surround",
    verified: true,
  },
  "leschi-park": {
    surround: "#6d7c74",
    playing: "#8a978c",
    side: 0x55635c,
    label: "Gray-green",
    verified: true,
  },
  "garfield-playfield": {
    surround: "#7c988f",
    playing: "#7d9a91",
    side: 0x596d66,
    label: "Gray-green",
    verified: true,
  },
  "rainier-playfield": {
    surround: "#75a882",
    playing: "#487fae",
    side: 0x54785d,
    label: "Blue playing surface, green surround",
    verified: true,
  },
  "madrona-playground": {
    surround: "#45a15b",
    playing: "#78ba7b",
    side: 0x317341,
    label: "Green",
    verified: true,
  },
  "cal-anderson-park": {
    surround: "#93a996",
    playing: "#90a894",
    side: 0x69796c,
    label: "Muted green",
    verified: true,
  },
  "dearborn-park": {
    surround: "#517a82",
    playing: "#507981",
    side: 0x3a575d,
    label: "Dark gray-green",
    verified: true,
  },
  "pendleton-miller-playfield": {
    surround: "#5da16c",
    playing: "#67a575",
    side: 0x42734d,
    label: "Green",
    verified: true,
  },
  "georgetown-playfield": {
    surround: "#779079",
    playing: "#768881",
    side: 0x556757,
    label: "Gray-green",
    verified: true,
  },
  "brighton-playfield": {
    surround: "#88998c",
    playing: "#8c9a8e",
    side: 0x616e64,
    label: "Gray-green",
    verified: true,
  },
  "seward-park": {
    surround: "#97aa93",
    playing: "#8bb191",
    side: 0x6c7a69,
    label: "Green playing surface, light gray-green surround",
    verified: true,
  },
  "volunteer-park-lower-courts": {
    surround: "#678f86",
    playing: "#86a894",
    side: 0x4a6660,
    label: "Muted green",
    verified: true,
  },
  "volunteer-park-upper-courts": {
    surround: "#577e6d",
    playing: "#497a63",
    side: 0x3e5a4e,
    label: "Muted green",
    verified: true,
  },
  "delridge-playfield": {
    surround: "#b2c5b0",
    playing: "#8cb5be",
    side: 0x808d7e,
    label: "Light blue playing surface, light green surround",
    verified: true,
  },
  "madison-park": {
    surround: "#648e76",
    playing: "#6d967b",
    side: 0x486654,
    label: "Green",
    verified: true,
  },
  "montlake-playfield": {
    surround: "#7aa276",
    playing: "#78a375",
    side: 0x577454,
    label: "Green",
    verified: true,
  },
  "riverview-playfield": {
    surround: "#799582",
    playing: "#7d9c85",
    side: 0x576b5d,
    label: "Green",
    verified: true,
  },
  "hiawatha-playfield": {
    surround: "#799281",
    playing: "#809985",
    side: 0x57695c,
    label: "Muted green",
    verified: true,
  },
  "south-park-playground": {
    surround: "#4f6d60",
    playing: "#6d8b78",
    side: 0x384e45,
    label: "Muted green (unverified)",
    verified: false,
  },
  "observatory-courts": {
    surround: "#5d7d64",
    playing: "#4d7394",
    side: 0x425a48,
    label: "Blue playing surface, green surround",
    verified: true,
  },
  "rogers-playground": {
    surround: "#b7c5ab",
    playing: "#88bbcc",
    side: 0x838d7b,
    label: "Light blue playing surface, light green surround",
    verified: true,
  },
  "kinnear-park": {
    surround: "#c2c3b5",
    playing: "#cdcdbf",
    side: 0x8b8c82,
    label: "Light gray",
    verified: true,
  },
  "rainier-beach-playfield": {
    surround: "#bdcdbb",
    playing: "#b4cbc9",
    side: 0x889386,
    label: "Light blue playing surface, light green surround",
    verified: true,
  },
  "highland-park-playground": {
    surround: "#aec4ab",
    playing: "#b0c7af",
    side: 0x7d8d7b,
    label: "Light green",
    verified: true,
  },
  "walt-hundley-playfield": {
    surround: "#becbbc",
    playing: "#9fc7ce",
    side: 0x889287,
    label: "Light blue playing surface, light green surround",
    verified: true,
  },
  "david-rodgers-park": {
    surround: "#6d8980",
    playing: "#527f9e",
    side: 0x4e625c,
    label: "Blue playing surface, gray-green surround",
    verified: true,
  },
  "alki-playground": {
    surround: "#c3cbae",
    playing: "#caceb3",
    side: 0x8c927d,
    label: "Light gray-green",
    verified: true,
  },
  "fred-hutchinson-playground": {
    surround: "#b0b09e",
    playing: "#b8b9aa",
    side: 0x7e7e71,
    label: "Light gray",
    verified: true,
  },
  "laurelhurst-playfield": {
    surround: "#c8caba",
    playing: "#c9ccbe",
    side: 0x909185,
    label: "Light gray-green",
    verified: true,
  },
  "wallingford-playfield": {
    surround: "#bfccb7",
    playing: "#94b8c8",
    side: 0x899283,
    label: "Light blue playing surface, gray-green surround",
    verified: true,
  },
  "solstice-park": {
    surround: "#c5cdb4",
    playing: "#c7d0b9",
    side: 0x8d9381,
    label: "Light gray-green",
    verified: true,
  },
  "university-playground": {
    surround: "#98a29e",
    playing: "#939f9c",
    side: 0x6d7471,
    label: "Gray-green",
    verified: true,
  },
  "magnolia-park": {
    surround: "#4f6d60",
    playing: "#6d8b78",
    side: 0x384e45,
    label: "Muted green (unverified)",
    verified: false,
  },
  "ravenna-park": {
    surround: "#bebfae",
    playing: "#babbac",
    side: 0x88897d,
    label: "Gray-green",
    verified: true,
  },
  "woodland-park-upper-courts": {
    surround: "#b3c6b1",
    playing: "#99b9c0",
    side: 0x808e7f,
    label: "Light blue playing surface, light green surround",
    verified: true,
  },
  "west-magnolia-playfield": {
    surround: "#c6cbb5",
    playing: "#c8cdbc",
    side: 0x8e9282,
    label: "Light gray-green",
    verified: true,
  },
  "woodland-park-lower-courts": {
    surround: "#a2c4ad",
    playing: "#74b3cc",
    side: 0x748d7c,
    label: "Blue playing surface, green surround",
    verified: true,
  },
  "bryant-neighborhood-playground": {
    surround: "#a3ad91",
    playing: "#8fa39a",
    side: 0x757c68,
    label: "Light gray-green",
    verified: true,
  },
  "ravenna-eckstein-park": {
    surround: "#929b80",
    playing: "#7f9180",
    side: 0x696f5c,
    label: "Gray-green",
    verified: true,
  },
  "gilman-playground": {
    surround: "#77b8cd",
    playing: "#85bccf",
    side: 0x558493,
    label: "Light blue",
    verified: true,
  },
  "froula-playground": {
    surround: "#bcc6b1",
    playing: "#c1cab7",
    side: 0x878e7f,
    label: "Light gray-green",
    verified: true,
  },
  "green-lake-park-east": {
    surround: "#c7ccb3",
    playing: "#c6ccb4",
    side: 0x8f9280,
    label: "Light gray-green",
    verified: true,
  },
  "green-lake-park-west": {
    surround: "#97a989",
    playing: "#93a492",
    side: 0x6c7962,
    label: "Gray-green",
    verified: true,
  },
  "warren-g-magnuson-park": {
    surround: "#b9bdb7",
    playing: "#b8bdb7",
    side: 0x858883,
    label: "Light gray",
    verified: true,
  },
  "discovery-park": {
    surround: "#abbca3",
    playing: "#71a3b3",
    side: 0x7b8775,
    label: "Blue playing surface, green surround",
    verified: true,
  },
  "victory-heights-playground": {
    surround: "#4f6d60",
    playing: "#6d8b78",
    side: 0x384e45,
    label: "Muted green (unverified)",
    verified: false,
  },
  "meadowbrook-playfield": {
    surround: "#abb6a7",
    playing: "#b5beb0",
    side: 0x7b8378,
    label: "Gray-green",
    verified: true,
  },
  "soundview-playfield": {
    surround: "#c4d0b9",
    playing: "#c4d1bb",
    side: 0x8d9585,
    label: "Light green",
    verified: true,
  },
  "bitter-lake-playfield": {
    surround: "#c4cdbe",
    playing: "#c1cdc1",
    side: 0x8d9388,
    label: "Light gray-green",
    verified: true,
  },
};

const DEFAULT_PALETTE = COURT_PALETTES["mount-baker-park"];

function makeCourtTexture(palette, padWM, padLM) {
  const w = 1024;
  const h = 2048;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");

  ctx.fillStyle = palette.surround;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let i = 0; i < 4000; i++) {
    ctx.fillRect((i * 197) % w, (i * 353) % h, 2, 2);
  }

  const pxPerMX = w / padWM;
  const pxPerMZ = h / padLM;
  const cx = w / 2;
  const cy = h / 2;

  const courtW = DOUBLES_W_M * pxPerMX;
  const courtL = DOUBLES_L_M * pxPerMZ;
  const singlesW = 8.23 * pxPerMX;
  const serviceL = 6.40 * pxPerMZ;

  const left = cx - courtW / 2;
  const top = cy - courtL / 2;
  ctx.fillStyle = palette.playing;
  ctx.fillRect(left, top, courtW, courtL);

  // Crisp doubles lines
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 9;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.strokeRect(left, top, courtW, courtL);

  const sLeft = cx - singlesW / 2;
  const sRight = cx + singlesW / 2;
  ctx.beginPath();
  ctx.moveTo(sLeft, top);
  ctx.lineTo(sLeft, top + courtL);
  ctx.moveTo(sRight, top);
  ctx.lineTo(sRight, top + courtL);
  ctx.moveTo(sLeft, cy - serviceL);
  ctx.lineTo(sRight, cy - serviceL);
  ctx.moveTo(sLeft, cy + serviceL);
  ctx.lineTo(sRight, cy + serviceL);
  ctx.moveTo(cx, cy - serviceL);
  ctx.lineTo(cx, cy + serviceL);
  const mark = 0.28 * pxPerMZ;
  ctx.moveTo(cx, top);
  ctx.lineTo(cx, top + mark);
  ctx.moveTo(cx, top + courtL);
  ctx.lineTo(cx, top + courtL - mark);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCompassTexture() {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft outer compass disc
  const grad = ctx.createRadialGradient(cx, cy, 340, cx, cy, 500);
  grad.addColorStop(0, "rgba(255,255,255,0.0)");
  grad.addColorStop(0.75, "rgba(15,23,42,0.05)");
  grad.addColorStop(1, "rgba(15,23,42,0.12)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 496, 0, Math.PI * 2);
  ctx.fill();

  // Crisp compass ring
  ctx.strokeStyle = "rgba(71, 85, 105, 0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 458, 0, Math.PI * 2);
  ctx.stroke();

  // Degree ticks every 15 deg
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg - 90) * RAD;
    const isCard = deg % 90 === 0;
    const isInter = deg % 45 === 0 && !isCard;
    const rOuter = 458;
    const rInner = isCard ? 430 : isInter ? 438 : 446;
    ctx.strokeStyle = deg === 0 ? "#2563eb" : deg === 180 ? "#dc2626" : isCard ? "rgba(30,41,59,0.75)" : "rgba(71,85,105,0.4)";
    ctx.lineWidth = isCard ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rInner, cy + Math.sin(a) * rInner);
    ctx.lineTo(cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter);
    ctx.stroke();
  }

  // Cardinal labels
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const labels = [
    { txt: "N", deg: 0, color: "#2563eb", font: "800 44px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "E", deg: 90, color: "#334155", font: "700 34px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "S", deg: 180, color: "#dc2626", font: "700 34px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "W", deg: 270, color: "#334155", font: "700 34px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "NE", deg: 45, color: "#64748b", font: "600 22px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "SE", deg: 135, color: "#64748b", font: "600 22px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "SW", deg: 225, color: "#64748b", font: "600 22px -apple-system, BlinkMacSystemFont, sans-serif" },
    { txt: "NW", deg: 315, color: "#64748b", font: "600 22px -apple-system, BlinkMacSystemFont, sans-serif" },
  ];
  for (const l of labels) {
    const a = (l.deg - 90) * RAD;
    const r = l.txt.length === 1 ? 484 : 478;
    ctx.font = l.font;
    ctx.fillStyle = l.color;
    ctx.fillText(l.txt, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Create a clean, sleek 3D stylized tennis player figure (casts sun-direction shadow)
function createPlayerFigure(colorHex, accentHex) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.34,
    metalness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.05,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.15,
  });

  // Colored base ring on the court (does not cast shadow)
  const ringGeo = new THREE.RingGeometry(0.68, 0.94, 36);
  const ringMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.035;
  group.add(ring);

  // Subtle solid disc under feet
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.66, 32),
    new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.22 })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.03;
  group.add(disc);

  // Legs (two clean tapered cylinders)
  const legGeo = new THREE.CylinderGeometry(0.14, 0.11, 0.78, 16);
  const leftLeg = new THREE.Mesh(legGeo, darkMat);
  leftLeg.position.set(-0.2, 0.39, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, darkMat);
  rightLeg.position.set(0.2, 0.39, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  // Athletic torso (clean tapered capsule/cylinder)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.82, 20), bodyMat);
  torso.position.set(0, 1.16, 0);
  torso.castShadow = true;
  group.add(torso);

  // Shoulders cap
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 14), bodyMat);
  shoulders.scale.set(1.15, 0.55, 0.82);
  shoulders.position.set(0, 1.54, 0);
  shoulders.castShadow = true;
  group.add(shoulders);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 22, 18), trimMat);
  head.position.set(0, 1.94, 0);
  head.castShadow = true;
  group.add(head);

  // Visor / cap brim showing which way the player is looking (+Z in local space)
  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 20, 1, false, -Math.PI * 0.45, Math.PI * 0.9), bodyMat);
  visor.position.set(0, 2.02, 0.06);
  visor.castShadow = true;
  group.add(visor);

  // Right arm holding a sleek tennis racket silhouette at ready position
  const racketGroup = new THREE.Group();
  racketGroup.position.set(0.46, 1.18, 0.25);
  racketGroup.rotation.set(0.25, -0.3, -0.22);

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.46, 10), darkMat);
  handle.position.y = 0.1;
  handle.castShadow = true;
  racketGroup.add(handle);

  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 10, 24), bodyMat);
  hoop.scale.set(0.84, 1.18, 1);
  hoop.position.y = 0.55;
  hoop.castShadow = true;
  racketGroup.add(hoop);

  group.add(racketGroup);

  return group;
}

export class TennisMapScene {
  constructor(container, overlayCallbacks) {
    this.container = container;
    this.callbacks = overlayCallbacks || {};
    this.cameraMode = "gamemap"; // "gamemap" | "topdown"
    this.otherEnd = false;
    this.viewSide = "south"; // camera sits on this compass side: south | north | east | west
    this.camAngle = 0; // 0 = south (+Z), +PI/2 = east (+X), PI = north (-Z), -PI/2 = west (-X)
    this.snapCamAngle = true;
    this.targetCourtRotY = 0;
    this.currentCourtRotY = 0;
    this.hasInitializedRot = false;

    const width = container.clientWidth || 840;
    const height = container.clientHeight || 620;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeaf0f6);

    this.camera = new THREE.PerspectiveCamera(37, width / height, 0.5, 240);
    this.setCameraImmediate("gamemap");

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // Ambient + Hemisphere fill lighting (no shadows)
    this.hemiLight = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 1.25);
    this.scene.add(this.hemiLight);

    // Sun DirectionalLight — casts shadows ONLY from the two 3D players and the net!
    this.sunLight = new THREE.DirectionalLight(0xfff5db, 1.9);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    const d = 24;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Base ground disc + compass rose (North always -Z / UP on screen)
    const compassPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 46),
      new THREE.MeshBasicMaterial({ map: makeCompassTexture(), transparent: true, depthWrite: false })
    );
    compassPlane.rotation.x = -Math.PI / 2;
    compassPlane.position.y = -0.02;
    this.scene.add(compassPlane);

    // Subtle ground platform
    const groundMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const ground = new THREE.Mesh(new THREE.CylinderGeometry(23.5, 24.0, 0.3, 64), groundMat);
    ground.position.y = -0.18;
    ground.receiveShadow = false;
    this.groundMesh = ground;
    this.scene.add(ground);

    // Rotating Court Group (rotates to real compass bearing!)
    this.courtGroup = new THREE.Group();
    this.scene.add(this.courtGroup);

    // Flat rectangular paved pad. Size is set per court from estimated Seattle Parks outlines.
    this.padW = 18.3;
    this.padL = 36.6;
    this.sideMat = new THREE.MeshStandardMaterial({ color: 0x1e4d3b, roughness: 0.85 });
    this.topMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.02 });
    this.courtSlab = new THREE.Mesh(new THREE.BoxGeometry(1, 0.14, 1), [
      this.sideMat, this.sideMat, this.topMat, this.sideMat, this.sideMat, this.sideMat,
    ]);
    this.courtSlab.position.y = -0.07;
    this.courtSlab.receiveShadow = false;
    this.courtGroup.add(this.courtSlab);

    // Dedicated shadow-catcher plane right on top of the flat court (receives ONLY player & net shadows!)
    this.shadowMat = new THREE.ShadowMaterial({ opacity: 0.38, color: 0x0f172a });
    this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shadowMat);
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.position.y = 0.008;
    this.shadowCatcher.receiveShadow = true;
    this.courtGroup.add(this.shadowCatcher);

    this.fenceGroup = new THREE.Group();
    this.courtGroup.add(this.fenceGroup);
    this.baselineGlow = { red: null, blue: null };
    this.buildBaselineHighlights();
    this.dimGroup = new THREE.Group();
    this.courtGroup.add(this.dimGroup);
    this._courtVisualKey = null;
    this.applyCourtVisual(null);

    // Tennis Net (casts sun-direction shadow)
    this.buildNet();

    // Two 3D Player Figures: Blue (North-side baseline, -Z) and Red (South-side baseline, +Z)
    this.redPlayer = createPlayerFigure(0x2563eb, 0x3b82f6); // north side: blue
    this.redPlayer.position.set(0, 0, -12.45);
    this.redPlayer.scale.setScalar(1.85);
    this.redPlayer.rotation.y = 0; // faces +Z (toward Blue across net)
    this.courtGroup.add(this.redPlayer);

    this.bluePlayer = createPlayerFigure(0xdc2626, 0xef4444); // south side: red
    this.bluePlayer.position.set(0, 0, 12.45);
    this.bluePlayer.scale.setScalar(1.85);
    this.bluePlayer.rotation.y = Math.PI; // faces -Z (toward Red across net)
    this.courtGroup.add(this.bluePlayer);

    // Optional soft night court glow (shown ONLY after sunset when Seattle Parks lists lights)
    this.nightLightsGroup = new THREE.Group();
    const glowGeo = new THREE.CircleGeometry(11.5, 32);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.14, depthWrite: false });
    const glowA = new THREE.Mesh(glowGeo, glowMat);
    glowA.rotation.x = -Math.PI / 2;
    glowA.position.set(0, 0.015, -6.5);
    const glowB = new THREE.Mesh(glowGeo, glowMat);
    glowB.rotation.x = -Math.PI / 2;
    glowB.position.set(0, 0.015, 6.5);
    this.nightLightsGroup.add(glowA, glowB);
    this.nightLightsGroup.visible = false;
    this.courtGroup.add(this.nightLightsGroup);

    // Sun Orb + Sun Ray indicator on the compass perimeter
    this.sunGroup = new THREE.Group();
    const sunOrb = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1.7, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.32 })
    );
    this.sunOrbGroup = new THREE.Group();
    this.sunOrbGroup.add(sunOrb, sunHalo);
    this.sunGroup.add(this.sunOrbGroup);

    // Golden sun-direction beam on the ground pointing from sun azimuth toward court center
    const rayGeo = new THREE.PlaneGeometry(0.45, 9.5);
    const rayMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sunRay = new THREE.Mesh(rayGeo, rayMat);
    this.sunRay.rotation.x = -Math.PI / 2;
    this.sunRay.position.y = 0.05;
    this.sunGroup.add(this.sunRay);
    this.scene.add(this.sunGroup);

    // Wind Arrow Group (rotates to meteorological wind-TO direction)
    this.windGroup = new THREE.Group();
    this.buildWindArrow();
    this.scene.add(this.windGroup);

    // Resize handling
    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);

    // Animation loop
    this._raf = null;
    this.animate();
  }

  buildNet() {
    const netGroup = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.4 });
    const postGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.22, 12);

    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(-6.4, 0.61, 0);
    leftPost.castShadow = true;
    netGroup.add(leftPost);

    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(6.4, 0.61, 0);
    rightPost.castShadow = true;
    netGroup.add(rightPost);

    // Net mesh panel
    const netMesh = new THREE.Mesh(
      new THREE.BoxGeometry(12.8, 0.92, 0.05),
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        transparent: true,
        opacity: 0.62,
        roughness: 0.9,
      })
    );
    netMesh.position.set(0, 0.48, 0);
    netMesh.castShadow = true;
    netGroup.add(netMesh);

    // White top tape
    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(12.9, 0.13, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 })
    );
    tape.position.set(0, 0.96, 0);
    tape.castShadow = true;
    netGroup.add(tape);

    this.courtGroup.add(netGroup);
  }

  buildWindArrow() {
    const mat = new THREE.MeshBasicMaterial({ color: 0x0284c7 });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 5.2), mat);
    shaft.position.set(0, 0.25, 0);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.2, 4), mat);
    head.rotation.x = -Math.PI / 2; // points toward -Z (North when rotation.y = 0)
    head.rotation.y = Math.PI / 4;
    head.position.set(0, 0.25, -3.5);
    this.windArrowInner = new THREE.Group();
    this.windArrowInner.add(shaft, head);
    this.windArrowInner.position.set(0, 0, 0);
    this.windGroup.add(this.windArrowInner);
  }


  buildBaselineHighlights() {
    const halfL = DOUBLES_L_M / 2;
    const make = (z) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(DOUBLES_W_M + 0.7, 0.55), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, 0.02, z);
      mesh.visible = false;
      this.courtGroup.add(mesh);
      return mesh;
    };
    this.baselineGlow.blue = make(-halfL); // north side
    this.baselineGlow.red = make(halfL); // south side
  }

  clearGroup(group) {
    while (group.children.length) {
      const child = group.children.pop();
      child.geometry?.dispose?.();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  buildFence(padW, padL) {
    this.clearGroup(this.fenceGroup);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.25 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.2 });
    const hw = padW / 2;
    const hl = padL / 2;
    const h = 1.05;
    const corners = [
      [-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl],
    ];
    for (const [x, z] of corners) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, h, 8), postMat);
      post.position.set(x, h / 2, z);
      this.fenceGroup.add(post);
    }
    const addRail = (x1, z1, x2, z2, y) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.045, 0.045), railMat);
      rail.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
      rail.rotation.y = -Math.atan2(dz, dx);
      this.fenceGroup.add(rail);
    };
    for (let i = 0; i < 4; i++) {
      const [x1, z1] = corners[i];
      const [x2, z2] = corners[(i + 1) % 4];
      addRail(x1, z1, x2, z2, h - 0.04);
      addRail(x1, z1, x2, z2, h * 0.55);
    }
    // Mid posts so the outline reads as a fence, not a building.
    for (const z of [-hl, hl]) {
      for (const x of [-hw / 2, 0, hw / 2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 8), postMat);
        post.position.set(x, h / 2, z);
        this.fenceGroup.add(post);
      }
    }
    for (const x of [-hw, hw]) {
      for (const z of [-hl / 2, 0, hl / 2]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 8), postMat);
        post.position.set(x, h / 2, z);
        this.fenceGroup.add(post);
      }
    }
  }

  buildDimensionTicks(padW, padL) {
    this.clearGroup(this.dimGroup);
    const mat = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.9, depthWrite: false });
    const hw = padW / 2;
    const hl = padL / 2;
    const tick = 0.55;
    const addBox = (w, d, x, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), mat);
      m.position.set(x, 0.03, z);
      this.dimGroup.add(m);
    };
    // Length ticks along the west side of the pad
    const lx = -hw - 0.85;
    addBox(0.07, padL, lx, 0);
    addBox(tick, 0.07, lx, -hl);
    addBox(tick, 0.07, lx, hl);
    // Width ticks along the south side of the pad
    const wz = hl + 0.85;
    addBox(padW, 0.07, 0, wz);
    addBox(0.07, tick, -hw, wz);
    addBox(0.07, tick, hw, wz);
    this.dimGroup.visible = this.cameraMode === "topdown";
  }

  applyCourtVisual(court) {
    const id = court?.id || "mount-baker-park";
    const palette = COURT_PALETTES[id] || DEFAULT_PALETTE;
    const padWFt = court?.padWidthFt ?? 60;
    const padLFt = court?.padLengthFt ?? 120;
    const key = `${id}:${padWFt}:${padLFt}`;
    if (key === this._courtVisualKey) return;
    this._courtVisualKey = key;
    const padW = padWFt * FT;
    const padL = padLFt * FT;
    this.padW = padW;
    this.padL = padL;
    this.courtSlab.scale.set(padW, 1, padL);
    this.shadowCatcher.scale.set(padW, padL, 1);
    if (this.topMat.map) this.topMat.map.dispose();
    this.topMat.map = makeCourtTexture(palette, padW, padL);
    this.topMat.needsUpdate = true;
    this.sideMat.color.setHex(palette.side);
    this.buildFence(padW, padL);
    this.buildDimensionTicks(padW, padL);
  }

  setOtherEnd(on) {
    this.otherEnd = !!on;
    this.viewSide = this.otherEnd ? "north" : "south";
  }

  setViewSide(side) {
    const allowed = { south: 1, north: 1, east: 1, west: 1 };
    this.viewSide = allowed[side] ? side : "south";
    this.otherEnd = this.viewSide === "north";
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (this.dimGroup) this.dimGroup.visible = mode === "topdown" && this.courtGroup.visible;
  }

  setCameraImmediate(mode) {
    this.cameraMode = mode;
    if (mode === "topdown") {
      this.camera.position.set(0, 74, 0.01);
      this.camera.lookAt(0, 0, 0);
    } else {
      // Tactical game-map angled view: North is UP (-Z), slight 3D depth to appreciate red/blue 3D figures + shadows
      this.camera.position.set(0, 52, 34);
      this.camera.lookAt(0, 0, 2.0);
    }
  }

  updateState({ court, sun, weather, analysis }) {
    if (!court || !court.orientationKnown) {
      this.courtGroup.visible = false;
      this.sunGroup.visible = false;
      this.windGroup.visible = false;
      return;
    }

    this.courtGroup.visible = true;
    this.applyCourtVisual(court);
    this.dimGroup.visible = this.cameraMode === "topdown";

    const facing = analysis?.sunAngleOnly ? null : analysis?.glareEnd;
    const showGlow = facing === "red" || facing === "blue";
    this.baselineGlow.red.visible = showGlow && facing === "red";
    this.baselineGlow.blue.visible = showGlow && facing === "blue";
    this.baselineGlow.red.material.opacity = this.baselineGlow.red.visible ? 0.78 : 0;
    this.baselineGlow.blue.material.opacity = this.baselineGlow.blue.visible ? 0.78 : 0;

    // Court orientation:
    // In local court space, Blue is at -Z (bearing 0 = North) and Red is at +Z (bearing 180 = South).
    // Rotating courtGroup by rotation.y = -northSideBearing * RAD rotates -Z clockwise by northSideBearing!
    const ends = getCourtEnds(court.axisBearingDeg);
    const rotRad = -ends.northSideBearing * RAD;
    // Normalize shortest angle
    this.targetCourtRotY = rotRad;
    if (!this.hasInitializedRot) {
      this.currentCourtRotY = rotRad;
      this.courtGroup.rotation.y = rotRad;
      this.hasInitializedRot = true;
    }

    // Lighting & sky mood
    if (!sun.isDaylight) {
      // After sunset the surround stays light so the court stands out against it.
      // The court keeps its own night lighting, so it is not washed out.
      this.scene.background.setHex(0xeaf0f6);
      this.groundMesh.material.color.setHex(0xe2e8f0);
      this.hemiLight.intensity = 0.58;
      this.sunLight.intensity = 0;
      this.sunGroup.visible = false;
      this.shadowMat.opacity = 0;
      this.nightLightsGroup.visible = court.lights === "yes";
    } else {
      const golden = sun.elevationDeg < 14;
      const overcast = analysis.overcast;
      this.scene.background.setHex(overcast ? 0xdbe4ee : golden ? 0xf6eadb : 0xeaf0f6);
      this.groundMesh.material.color.setHex(overcast ? 0xcfd9e4 : golden ? 0xe7dfd5 : 0xe2e8f0);
      this.hemiLight.intensity = overcast ? 1.35 : 1.15;
      this.sunLight.intensity = overcast ? 0.9 : golden ? 1.85 : 2.1;
      this.sunLight.color.setHex(golden ? 0xffd28a : 0xfff8e7);
      this.nightLightsGroup.visible = false;

      // Position sun directional light from exact solar azimuth & elevation
      const clampedEl = Math.max(5.5, sun.elevationDeg); // clamp min angle slightly so shadow stays readable on apron
      const dist = 46;
      const horiz = Math.cos(clampedEl * RAD) * dist;
      const y = Math.sin(clampedEl * RAD) * dist;
      const pos = bearingToXZ(sun.azimuthDeg, horiz);
      this.sunLight.position.set(pos.x, y, pos.z);
      this.sunLight.target.position.set(0, 0, 0);

      // Sun orb on compass ring (radius ~21.2)
      this.sunGroup.visible = true;
      const orbPos = bearingToXZ(sun.azimuthDeg, 21.2);
      this.sunOrbGroup.position.set(orbPos.x, 1.4 + Math.min(7, (sun.elevationDeg / 65) * 7), orbPos.z);

      // Golden ray on ground pointing from sun orb inward
      const rayPos = bearingToXZ(sun.azimuthDeg, 16.0);
      this.sunRay.position.set(rayPos.x, 0.05, rayPos.z);
      this.sunRay.rotation.z = -sun.azimuthDeg * RAD;
      this.sunRay.material.opacity = overcast ? 0.16 : 0.42;

      // Sun-direction shadow opacity (faded by cloud cover)
      this.shadowMat.opacity = analysis.shadowOpacity;
    }

    // Wind arrow (placed cleanly on the windward perimeter edge, pointing in the wind-TO direction)
    if (weather?.available && weather.windMph > 2 && weather.windFromDeg != null) {
      this.windGroup.visible = true;
      const fromPos = bearingToXZ(weather.windFromDeg, 18.2);
      this.windGroup.position.set(fromPos.x, 0.1, fromPos.z);
      // windArrowInner points toward -Z (North = 0°); rotate to windToDeg = windFromDeg + 180
      const windToDeg = (weather.windFromDeg + 180) % 360;
      this.windGroup.rotation.y = -windToDeg * RAD;
      const scale = Math.min(1.35, Math.max(0.75, 0.72 + weather.windMph * 0.04));
      this.windArrowInner.scale.set(scale, 1, scale);
    } else {
      this.windGroup.visible = false;
    }

    this._lastEnds = ends;
    this._lastSun = sun;
    this._lastWeather = weather;
  }

  projectToScreen(worldVec) {
    const v = worldVec.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) / 2) * rect.width,
      y: ((-v.y + 1) / 2) * rect.height,
    };
  }

  resize() {
    const width = this.container.clientWidth || 840;
    const height = this.container.clientHeight || 620;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  animate() {
    this._raf = requestAnimationFrame(() => this.animate());

    // Smooth court rotation
    let diff = this.targetCourtRotY - this.currentCourtRotY;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentCourtRotY += diff * 0.16;
    this.courtGroup.rotation.y = this.currentCourtRotY;

    // Smooth camera mode transition
    // Camera only. Court compass bearing is never changed by the other-end view.
    // Top-down always stays north-up.
    let desiredPos;
    let lookAt = new THREE.Vector3(0, 0, 0);
    if (this.cameraMode === "topdown") {
      desiredPos = new THREE.Vector3(0, 74, 0.01);
      // Keep the orbit angle aligned with the chosen side so leaving top-down does not swing past other sides.
      this.camAngle = SIDE_ANGLE[this.viewSide] ?? 0;
      this.snapCamAngle = true;
    } else {
      const targetAngle = SIDE_ANGLE[this.viewSide] ?? 0;
      if (this.snapCamAngle) {
        this.camAngle = targetAngle;
        this.snapCamAngle = false;
      } else {
        let adiff = targetAngle - this.camAngle;
        while (adiff > Math.PI) adiff -= Math.PI * 2;
        while (adiff < -Math.PI) adiff += Math.PI * 2;
        this.camAngle += adiff * 0.14;
      }
      const a = this.camAngle;
      // Same height and distance as the default game map. Only the camera moves around the compass.
      desiredPos = new THREE.Vector3(Math.sin(a) * 34, 52, Math.cos(a) * 34);
      lookAt = new THREE.Vector3(Math.sin(a) * 2, 0, Math.cos(a) * 2);
    }
    this.camera.position.lerp(desiredPos, 0.14);
    this.camera.lookAt(lookAt);
    if (this.cameraMode === "topdown") {
      // Looking straight down, world +Y is parallel to the view, so use north (-Z) as screen-up.
      // This keeps top-down north-up even after an east or west side view.
      this.camera.up.set(0, 0, -1);
    } else {
      this.camera.up.set(0, 1, 0);
    }

    this.renderer.render(this.scene, this.camera);

    // Emit projected screen coordinates for HTML player/sun pins
    if (this.callbacks.onFrame && this.courtGroup.visible) {
      const blueWorld = new THREE.Vector3(0, 3.9, -12.45).applyMatrix4(this.courtGroup.matrixWorld); // north side: Blue
      const redWorld = new THREE.Vector3(0, 3.9, 12.45).applyMatrix4(this.courtGroup.matrixWorld); // south side: Red
      const redPt = this.projectToScreen(redWorld);
      const bluePt = this.projectToScreen(blueWorld);
      const centerPt = this.projectToScreen(new THREE.Vector3(0, 0, 0));
      let sunPt = null;
      if (this.sunGroup.visible) {
        sunPt = this.projectToScreen(this.sunOrbGroup.position);
      }
      let windPt = null;
      if (this.windGroup.visible) {
        windPt = this.projectToScreen(this.windGroup.position);
      }
      const hw = this.padW / 2;
      const hl = this.padL / 2;
      const lenA = this.projectToScreen(new THREE.Vector3(-hw - 0.85, 0.04, -hl).applyMatrix4(this.courtGroup.matrixWorld));
      const lenB = this.projectToScreen(new THREE.Vector3(-hw - 0.85, 0.04, hl).applyMatrix4(this.courtGroup.matrixWorld));
      const widA = this.projectToScreen(new THREE.Vector3(-hw, 0.04, hl + 0.85).applyMatrix4(this.courtGroup.matrixWorld));
      const widB = this.projectToScreen(new THREE.Vector3(hw, 0.04, hl + 0.85).applyMatrix4(this.courtGroup.matrixWorld));
      this.callbacks.onFrame({
        redPt, bluePt, sunPt, windPt, centerPt,
        dimLength: { a: lenA, b: lenB },
        dimWidth: { a: widA, b: widB },
        topdown: this.cameraMode === "topdown",
        otherEnd: this.otherEnd && this.cameraMode !== "topdown",
        viewSide: this.viewSide,
      });
    }
  }
}
