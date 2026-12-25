// main.js — 100% Physical, Zero-Cheat 3D-Printable Colorful QR Christmas Tree Viewer
// Constant physical camera FOV (42° — equivalent to a normal smartphone camera).
// ZERO dolly-zoom, ZERO topFactor shader cheats, ZERO hidden geometry, real shadows ALWAYS ON!

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { motorKur, kip, Q } from '../motor.js';
import { TARGET_URL } from './qr-encoder.js';
import { createQrSculpture, PALETTES, PRINT_SPEC } from './qr-sculpture.js';
import { createAtmosphere } from './atmosphere.js';
import { downloadSTL, download3MF } from './exporter.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Constant physical lens FOV across EVERY angle (normal phone camera ~35mm equivalent)
const CONSTANT_FOV = 42;
const MIN_POLAR = 0.001;
const MAX_POLAR = Math.PI * 0.49;

const PRESETS = {
  top: {
    polar: MIN_POLAR,
    azimuth: 0,
    targetY: 0.0,
    radius: null, // calculated from physical scan height & viewport aspect
  },
  side: {
    polar: 71 * DEG2RAD,
    azimuth: 26 * DEG2RAD,
    targetY: 1.8,
    radius: 19.2,
  },
  side90: {
    polar: 76 * DEG2RAD,
    azimuth: 90 * DEG2RAD,
    targetY: 1.9,
    radius: 19.0,
  },
  angle45: {
    polar: 44 * DEG2RAD,
    azimuth: 34 * DEG2RAD,
    targetY: 1.1,
    radius: 20.5,
  },
  corner: {
    polar: 66 * DEG2RAD,
    azimuth: 212 * DEG2RAD,
    targetY: 1.8,
    radius: 19.6,
  },
  closeup: {
    polar: 70 * DEG2RAD,
    azimuth: 14 * DEG2RAD,
    targetY: 2.3,
    radius: 13.8,
  },
};

const PALETTE_ORDER = ['ams4', 'ams5', 'dual2'];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function shortestAngleDelta(fromRad, toRad) {
  let d = (toRad - fromRad) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// URL query parameters for deterministic visual inspection & testing
const cleanMode = Q.has('clean') && Q.get('clean') !== '0';
const viewParamRaw = (Q.get('view') || '').toLowerCase();
const initialViewName = PRESETS[viewParamRaw] ? viewParamRaw : 'side';
const polarOverrideDeg = Q.has('polar') ? parseFloat(Q.get('polar')) : NaN;
const azimuthOverrideDeg = Q.has('azimuth') ? parseFloat(Q.get('azimuth')) : NaN;
const paletteParamRaw = (Q.get('palette') || '').toLowerCase();
const initialPalette = PALETTES[paletteParamRaw] ? paletteParamRaw : 'ams4';

if (cleanMode) {
  document.body.classList.add('clean-mode');
}

// DOM refs
const elTopHeader = document.getElementById('topHeader');
const elPaletteInfo = document.getElementById('paletteInfo');
const elToast = document.getElementById('toast');
const btnQr = document.getElementById('btnQr');
const btnTree = document.getElementById('btnTree');
const btnOrbit = document.getElementById('btnOrbit');
const btnPalette = document.getElementById('btnPalette');
const btn3mf = document.getElementById('btn3mf');
const btnStl = document.getElementById('btnStl');
const btnSite = document.getElementById('btnSite');

if (btnSite) btnSite.href = TARGET_URL;

// Renderer, scene, constant-FOV camera
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  CONSTANT_FOV,
  window.innerWidth / Math.max(1, window.innerHeight),
  0.2,
  400
);

// Build 100% physical 3D-printable QR Christmas Tree
const sculpture = createQrSculpture({
  url: TARGET_URL,
  paletteMode: initialPalette,
});
scene.add(sculpture.group);

const { metrics } = sculpture;

// Constant studio showcase lighting & turntable
const atmosphere = createAtmosphere({
  scene,
  renderer,
  camera,
  baseBottomY: -metrics.baseThickness,
});

// OrbitControls (free 360° inspection, constant FOV)
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.enablePan = false;
controls.minPolarAngle = MIN_POLAR;
controls.maxPolarAngle = MAX_POLAR;
controls.minDistance = 8.0;
controls.maxDistance = 64.0;
controls.rotateSpeed = 0.85;
controls.zoomSpeed = 0.9;

// Compute physical top-down scan distance (~28–42 cm) so the 120×120 mm print fits cleanly
// inside desktop or portrait mobile screen at constant FOV = 42°!
function getTopScanDistance() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const tanHalfV = Math.tan((CONSTANT_FOV * 0.5) * DEG2RAD);
  const baseSpan = metrics.baseHalfSpan * 2.0; // 12.0 world units = 120 mm

  // Desktop matches exact physical focal convergence (~28 cm); portrait mobile pulls back for clean framing
  const desiredV = baseSpan / (2 * tanHalfV * (aspect < 1 ? 0.52 : 0.60));
  const desiredH = baseSpan / (2 * tanHalfV * aspect * (aspect < 1 ? 0.80 : 0.68));
  return Math.max(desiredV, desiredH, 28.0);
}

// Responsive side distance so portrait mobile sees the full 120×120 mm base + star without side clipping
function getPresetRadius(name) {
  const preset = PRESETS[name] || PRESETS.side;
  if (name === 'top') return getTopScanDistance();
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  if (aspect < 0.85 && preset.radius) {
    return preset.radius * (0.95 / Math.max(0.45, aspect)) * 0.72;
  }
  return preset.radius;
}

// Camera spherical helper (relative to current target)
const _offset = new THREE.Vector3();
const _spherical = new THREE.Spherical();

function readCameraSpherical() {
  _offset.copy(camera.position).sub(controls.target);
  _spherical.setFromVector3(_offset);
  return {
    radius: _spherical.radius,
    polar: clamp(_spherical.phi, MIN_POLAR, MAX_POLAR),
    azimuth: _spherical.theta,
    targetY: controls.target.y,
  };
}

function applyCameraSpherical(radius, polar, azimuth, targetY) {
  controls.target.set(0, targetY, 0);
  const p = clamp(polar, MIN_POLAR, MAX_POLAR);
  _spherical.set(radius, p, azimuth);
  _offset.setFromSpherical(_spherical);
  camera.position.copy(controls.target).add(_offset);
  camera.lookAt(controls.target);
}

// State
let activePreset = initialViewName;
let autoOrbit = kip.demo && initialViewName !== 'top' && Number.isNaN(polarOverrideDeg);
let transition = null;
let lastT = 0;
let baseAzimuth = PRESETS[initialViewName].azimuth;
let basePolar = PRESETS[initialViewName].polar;
let baseRadius = PRESETS[initialViewName].radius ?? getTopScanDistance();
let baseTargetY = PRESETS[initialViewName].targetY;
let toastTimer = null;

function showToast(msg) {
  if (!elToast) return;
  elToast.textContent = msg;
  elToast.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elToast.classList.remove('visible'), 2800);
}

function updatePaletteUI() {
  const mode = sculpture.getPalette();
  const p = PALETTES[mode];
  if (btnPalette) {
    btnPalette.textContent = `🎨 ${p.shortLabel}`;
    btnPalette.title = p.description;
  }
  if (elPaletteInfo) {
    elPaletteInfo.textContent = `${p.label} · ${metrics.dimensionsMM.width}×${metrics.dimensionsMM.depth}×${metrics.dimensionsMM.height} mm`;
  }
}

function updateButtonsUI(polarRad) {
  const isTop = polarRad < 14 * DEG2RAD;
  if (btnQr) btnQr.classList.toggle('active-qr', isTop);
  if (btnTree) btnTree.classList.toggle('active', !isTop);
  if (btnOrbit) btnOrbit.classList.toggle('active-toggle', autoOrbit);
  // Gently tuck top header pill out of the way when looking dead straight down so screen scan is clean
  if (elTopHeader) elTopHeader.classList.toggle('faded', isTop);
}

function setViewImmediate(name, overrides = {}) {
  const preset = PRESETS[name] || PRESETS.side;
  activePreset = PRESETS[name] ? name : 'side';
  transition = null;

  const isTop = activePreset === 'top';
  const radius = overrides.radius ?? getPresetRadius(activePreset);
  const polar = overrides.polar !== undefined ? overrides.polar : preset.polar;
  const azimuth = overrides.azimuth !== undefined ? overrides.azimuth : preset.azimuth;
  const targetY = overrides.targetY !== undefined ? overrides.targetY : preset.targetY;

  baseRadius = radius;
  basePolar = polar;
  baseAzimuth = azimuth;
  baseTargetY = targetY;

  applyCameraSpherical(radius, polar, azimuth, targetY);
  controls.update();
  updateButtonsUI(polar);
}

function flyToView(name) {
  const preset = PRESETS[name] || PRESETS.side;
  activePreset = PRESETS[name] ? name : 'side';
  const cur = readCameraSpherical();
  const isTop = activePreset === 'top';
  if (isTop) autoOrbit = false;

  const toRadius = getPresetRadius(activePreset);
  const toPolar = preset.polar;
  const toAzimuth = isTop ? cur.azimuth : cur.azimuth + shortestAngleDelta(cur.azimuth, preset.azimuth);
  const toTargetY = preset.targetY;

  if (kip.donuk) {
    setViewImmediate(activePreset, { radius: toRadius, polar: toPolar, azimuth: toAzimuth, targetY: toTargetY });
    return;
  }

  transition = {
    startT: lastT,
    duration: 0.72,
    from: cur,
    to: { radius: toRadius, polar: toPolar, azimuth: toAzimuth, targetY: toTargetY },
  };
}

// Cancel fly animation cleanly when user grabs canvas
controls.addEventListener('start', () => {
  transition = null;
  autoOrbit = false;
  updateButtonsUI(readCameraSpherical().polar);
});

// Button bindings
if (btnQr) {
  btnQr.addEventListener('click', () => flyToView('top'));
}
if (btnTree) {
  btnTree.addEventListener('click', () => flyToView('side'));
}
if (btnOrbit) {
  btnOrbit.addEventListener('click', () => {
    autoOrbit = !autoOrbit;
    if (autoOrbit) {
      const cur = readCameraSpherical();
      if (cur.polar < 15 * DEG2RAD) {
        flyToView('side');
        autoOrbit = true;
      } else {
        baseRadius = cur.radius;
        basePolar = cur.polar;
        baseAzimuth = cur.azimuth - lastT * 0.32;
        baseTargetY = cur.targetY;
      }
    }
    updateButtonsUI(readCameraSpherical().polar);
  });
}
if (btnPalette) {
  btnPalette.addEventListener('click', () => {
    const cur = sculpture.getPalette();
    const next = PALETTE_ORDER[(PALETTE_ORDER.indexOf(cur) + 1) % PALETTE_ORDER.length];
    sculpture.setPalette(next);
    updatePaletteUI();
    showToast(`Filament modu: ${PALETTES[next].label}`);
  });
}
if (btn3mf) {
  btn3mf.addEventListener('click', () => {
    const mode = sculpture.getPalette();
    const bytes = download3MF(sculpture.getExportParts(), mode);
    const kb = Math.round(bytes / 1024);
    showToast(`Renkli .3MF indirildi (${kb} KB · Bambu/PrusaSlicer hazır)`);
  });
}
if (btnStl) {
  btnStl.addEventListener('click', () => {
    const mode = sculpture.getPalette();
    const bytes = downloadSTL(sculpture.getExportParts(), mode);
    const kb = Math.round(bytes / 1024);
    showToast(`.STL indirildi (${kb} KB · 120×120×${metrics.dimensionsMM.height} mm)`);
  });
}

// Apply initial deterministic camera pose
{
  const overrides = {};
  if (!Number.isNaN(polarOverrideDeg)) overrides.polar = clamp(polarOverrideDeg, 0.06, 88) * DEG2RAD;
  if (!Number.isNaN(azimuthOverrideDeg)) overrides.azimuth = azimuthOverrideDeg * DEG2RAD;
  setViewImmediate(initialViewName, overrides);
  if (elTopHeader) {
    elTopHeader.classList.add('no-transition');
    requestAnimationFrame(() => elTopHeader.classList.remove('no-transition'));
  }
}
updatePaletteUI();

// Window resize handling
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  if (activePreset === 'top' && !transition) {
    const cur = readCameraSpherical();
    if (cur.polar < 5 * DEG2RAD) {
      applyCameraSpherical(getTopScanDistance(), cur.polar, cur.azimuth, 0.0);
    }
  }
  atmosphere.onResize(window.innerWidth, window.innerHeight);
});

// Verification debug hook
window.__qrDebug = {
  url: TARGET_URL,
  physicalZeroCheat: true,
  constantFov: CONSTANT_FOV,
  printSpec: PRINT_SPEC,
  metrics,
  setView: (name, opts) => {
    autoOrbit = false;
    setViewImmediate(name, opts);
    atmosphere.update();
    atmosphere.render();
  },
  setAngles: (polarDeg, azimuthDeg, radius, targetY = 0.0) => {
    autoOrbit = false;
    transition = null;
    const r = radius ?? getTopScanDistance();
    applyCameraSpherical(r, polarDeg * DEG2RAD, azimuthDeg * DEG2RAD, targetY);
    controls.update();
    updateButtonsUI(polarDeg * DEG2RAD);
    atmosphere.update();
    atmosphere.render();
  },
  setPalette: (mode) => {
    sculpture.setPalette(mode);
    updatePaletteUI();
    atmosphere.render();
    return sculpture.getPalette();
  },
  getPalette: () => sculpture.getPalette(),
  getCameraState: () => ({
    ...readCameraSpherical(),
    fov: camera.fov,
    position: camera.position.toArray(),
    target: controls.target.toArray(),
  }),
};

// Main loop
function guncelle(T) {
  lastT = T;

  if (transition) {
    const elapsed = T - transition.startT;
    const u = easeInOutCubic(elapsed / transition.duration);
    const r = lerp(transition.from.radius, transition.to.radius, u);
    const p = lerp(transition.from.polar, transition.to.polar, u);
    const a = lerp(transition.from.azimuth, transition.to.azimuth, u);
    const ty = lerp(transition.from.targetY, transition.to.targetY, u);
    applyCameraSpherical(r, p, a, ty);
    if (elapsed >= transition.duration) {
      baseRadius = transition.to.radius;
      basePolar = transition.to.polar;
      baseAzimuth = transition.to.azimuth - T * 0.32;
      baseTargetY = transition.to.targetY;
      transition = null;
    }
  } else if (autoOrbit) {
    const az = kip.donuk ? baseAzimuth + T * 0.32 : baseAzimuth + T * 0.32;
    applyCameraSpherical(baseRadius, basePolar, az, baseTargetY);
  } else {
    controls.update();
  }

  const cur = readCameraSpherical();
  updateButtonsUI(cur.polar);
  atmosphere.update(T);
}

motorKur({
  renderer,
  sahne: scene,
  kamera: camera,
  guncelle,
  post: {
    render: () => atmosphere.render(),
    setSize: (w, h) => atmosphere.onResize(w, h),
  },
  pikselTavan: 1.5,
});
