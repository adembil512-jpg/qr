// main.js: 3D Yılbaşı QR sahnesi — dolly-zoom kamera sistemi, deterministik açılar, Türkçe HUD ve ses koordinasyonu.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { motorKur, tohumlu, kip, Q } from '../motor.js';
import { TARGET_URL } from './qr-encoder.js';
import { createQrSculpture } from './qr-sculpture.js';
import { createFestiveBorder } from './festive-border.js';
import { createAtmosphere } from './atmosphere.js';
import { createHolidayAudio } from './audio.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const FOV_SIDE = 38;
const FOV_TOP = 14;
const TARGET_Y_SIDE = 0.75;
const TARGET_Y_TOP = 0.0;
const MIN_POLAR = 0.002;
const MAX_POLAR = Math.PI * 0.47;
const BASE_MIN_DIST = 9.0;
const BASE_MAX_DIST = 56.0;

const PRESETS = {
  top: {
    polar: MIN_POLAR,
    azimuth: 0,
    baseRadius: null, // viewport aspect'e göre tam hesaplanır
  },
  side: {
    polar: 68 * DEG2RAD,
    azimuth: 28 * DEG2RAD,
    baseRadius: 18.2,
  },
  angle45: {
    polar: 42 * DEG2RAD,
    azimuth: 35 * DEG2RAD,
    baseRadius: 18.4,
  },
  corner: {
    polar: 62 * DEG2RAD,
    azimuth: 215 * DEG2RAD,
    baseRadius: 18.4,
  },
  closeup: {
    polar: 66 * DEG2RAD,
    azimuth: 115 * DEG2RAD,
    baseRadius: 12.2,
  },
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function computeTopFactor(polarRad) {
  return smoothstep(0.66, 0.92, Math.cos(polarRad));
}

function computeDollyScale(fovDeg) {
  return Math.tan((FOV_SIDE * 0.5) * DEG2RAD) / Math.tan((fovDeg * 0.5) * DEG2RAD);
}

function shortestAngleDelta(fromRad, toRad) {
  let d = (toRad - fromRad) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// URL parametreleri
const cleanMode = Q.has('clean') && Q.get('clean') !== '0';
const viewParamRaw = (Q.get('view') || '').toLowerCase();
const initialViewName = PRESETS[viewParamRaw] ? viewParamRaw : 'side';
const polarOverrideDeg = Q.has('polar') ? parseFloat(Q.get('polar')) : NaN;
const azimuthOverrideDeg = Q.has('azimuth') ? parseFloat(Q.get('azimuth')) : NaN;

if (cleanMode) {
  document.body.classList.add('clean-mode');
}

// DOM elemanları
const elTopHeader = document.getElementById('topHeader');
const elScanHint = document.getElementById('scanHint');
const elDock = document.getElementById('controlDock');
const btnQr = document.getElementById('btnQr');
const btnTree = document.getElementById('btnTree');
const btnOrbit = document.getElementById('btnOrbit');
const btnSite = document.getElementById('btnSite');
const btnAudio = document.getElementById('btnAudio');

if (btnSite) btnSite.href = TARGET_URL;
if (elScanHint) elScanHint.href = TARGET_URL;

// Renderer, sahne ve kamera
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV_SIDE, innerWidth / innerHeight, 0.2, 420);

// Bağımsız tohumlu PRNG akışları (her kare deterministik)
const rngSculpture = tohumlu(202601);
const rngBorder = tohumlu(202602);
const rngAtmosphere = tohumlu(202603);

const qrSculpture = createQrSculpture({ url: TARGET_URL, rng: rngSculpture });
const metrics = {
  qrSize: qrSculpture.metrics?.qrSize ?? 29,
  moduleSize: qrSculpture.metrics?.moduleSize ?? 0.24,
  qrHalfSpan: qrSculpture.metrics?.qrHalfSpan ?? 3.48,
  quietHalfSpan: qrSculpture.metrics?.quietHalfSpan ?? 4.44,
  treePeakY: qrSculpture.metrics?.treePeakY ?? 3.45,
};

const festiveBorder = createFestiveBorder({
  quietHalfSpan: metrics.quietHalfSpan,
  rng: rngBorder,
});

scene.add(qrSculpture.group);
scene.add(festiveBorder.group);

const atmosphere = createAtmosphere({
  scene,
  renderer,
  camera,
  rng: rngAtmosphere,
});

const audio = createHolidayAudio();

// OrbitControls (damping + 360° tam yatay dönüş + yumuşak yakınlaştırma)
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.enablePan = false;
controls.rotateSpeed = 0.85;
controls.zoomSpeed = 0.9;
controls.minPolarAngle = MIN_POLAR;
controls.maxPolarAngle = MAX_POLAR;
controls.target.set(0, TARGET_Y_SIDE, 0);

// Durum değişkenleri
let currentTopFactor = 0;
let lastDollyScale = 1.0;
let activeTransition = null; // { startT, duration, from, to, onComplete }
let autoOrbit = Boolean(kip.demo && initialViewName !== 'top');
let orbitIsDeterministicDemo = Boolean(kip.demo && initialViewName !== 'top');
let orbitAnchorT = 0;
let orbitAnchorAzimuth = PRESETS[initialViewName].azimuth;
let orbitBasePolar = PRESETS[initialViewName].polar;
let orbitBaseRadius = PRESETS[initialViewName].baseRadius ?? 17.2;
let lockedPreset = initialViewName;
let lastFrameT = 0;

const _offset = new THREE.Vector3();

function getPortraitBoost(aspect) {
  if (aspect >= 1.0) return 1.0;
  return clamp(1.12 / Math.sqrt(Math.max(aspect, 0.28)), 1.0, 1.75);
}

function getTopBaseRadius(aspect) {
  const qrSpan = metrics.quietHalfSpan * 2; // 8.88
  const tanHalfTop = Math.tan((FOV_TOP * 0.5) * DEG2RAD);
  const topScale = computeDollyScale(FOV_TOP);
  let effDist;
  if (aspect >= 1.0) {
    // Yatay masaüstü: 8.88x8.88 beyaz alan yüksekliğin ~%64'ünü kaplar (dönük/eğik taramada bile sıfır HUD teması)
    effDist = (qrSpan / 0.64) / (2 * tanHalfTop);
  } else {
    // Dikey mobil: 8.88x8.88 beyaz alan genişliğin ~%74'ünü kaplar
    effDist = (qrSpan / 0.74) / (2 * tanHalfTop * Math.max(aspect, 0.25));
  }
  return effDist / topScale;
}

function getPresetParams(name, opts = {}) {
  const key = PRESETS[name] ? name : 'side';
  const preset = PRESETS[key];
  const aspect = innerWidth / Math.max(1, innerHeight);

  let polar = preset.polar;
  if (Number.isFinite(opts.polarDeg)) {
    polar = clamp(opts.polarDeg * DEG2RAD, MIN_POLAR, MAX_POLAR);
  }
  let azimuth = preset.azimuth;
  if (Number.isFinite(opts.azimuthDeg)) {
    azimuth = opts.azimuthDeg * DEG2RAD;
  }

  let baseRadius;
  if (Number.isFinite(opts.baseRadius)) {
    baseRadius = opts.baseRadius;
  } else if (key === 'top') {
    baseRadius = getTopBaseRadius(aspect);
  } else {
    baseRadius = preset.baseRadius * getPortraitBoost(aspect);
  }

  return { key, polar, azimuth, baseRadius };
}

function getCurrentSphericalState() {
  _offset.copy(camera.position).sub(controls.target);
  const effRadius = Math.max(0.001, _offset.length());
  const polar = clamp(Math.acos(clamp(_offset.y / effRadius, -1, 1)), MIN_POLAR, MAX_POLAR);
  const azimuth = Math.atan2(_offset.x, _offset.z);
  const baseRadius = effRadius / Math.max(0.001, lastDollyScale);
  return { baseRadius, polar, azimuth, effRadius };
}

function applyCameraSpherical(baseRadius, polarRad, azimuthRad, resetControlsMomentum = false) {
  const polar = clamp(polarRad, MIN_POLAR, MAX_POLAR);
  const topFactor = computeTopFactor(polar);
  const fov = lerp(FOV_SIDE, FOV_TOP, topFactor);
  const dScale = computeDollyScale(fov);
  const effRadius = clamp(baseRadius, BASE_MIN_DIST, BASE_MAX_DIST) * dScale;
  const targetY = lerp(TARGET_Y_SIDE, TARGET_Y_TOP, topFactor);

  controls.target.set(0, targetY, 0);
  const sinP = Math.sin(polar);
  camera.position.set(
    effRadius * sinP * Math.sin(azimuthRad),
    targetY + effRadius * Math.cos(polar),
    effRadius * sinP * Math.cos(azimuthRad)
  );

  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);

  controls.minDistance = BASE_MIN_DIST * dScale;
  controls.maxDistance = BASE_MAX_DIST * dScale;
  lastDollyScale = dScale;
  currentTopFactor = topFactor;

  if (resetControlsMomentum) {
    const prevDamping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = prevDamping;
    // OrbitControls.update() sonrasında değerleri birebir teyit et
    camera.lookAt(controls.target);
  }
}

function syncHud(topFactor, instant = false) {
  const isQrView = topFactor > 0.78;

  if (instant) {
    elTopHeader?.classList.add('no-transition');
    elScanHint?.classList.add('no-transition');
    elDock?.classList.add('no-transition');
  }

  if (elTopHeader) {
    elTopHeader.classList.toggle('faded', isQrView);
  }
  if (elScanHint) {
    elScanHint.classList.toggle('visible', isQrView && !cleanMode);
  }
  if (elDock) {
    elDock.classList.toggle('qr-focus', isQrView);
  }

  if (btnQr) {
    btnQr.classList.toggle('active-qr', isQrView);
    btnQr.setAttribute('aria-pressed', String(isQrView));
  }
  if (btnTree) {
    btnTree.classList.toggle('active', !isQrView);
    btnTree.setAttribute('aria-pressed', String(!isQrView));
  }
  if (btnOrbit) {
    btnOrbit.classList.toggle('active-toggle', autoOrbit);
    btnOrbit.setAttribute('aria-pressed', String(autoOrbit));
  }
  if (btnAudio) {
    const audioOn = audio.isEnabled();
    btnAudio.classList.toggle('active-toggle', audioOn);
    btnAudio.setAttribute('aria-pressed', String(audioOn));
    btnAudio.textContent = audioOn ? '🔊 Ses' : '🎵 Ses';
  }

  if (instant) {
    // Tek seferlik reflow ile geçişsiz anında uygula, sonraki etkileşimler yumuşak kalsın
    void document.body.offsetHeight;
    requestAnimationFrame(() => {
      elTopHeader?.classList.remove('no-transition');
      elScanHint?.classList.remove('no-transition');
      elDock?.classList.remove('no-transition');
    });
  }
}

function setView(name = 'side', opts = {}) {
  const instant = opts.instant !== undefined ? Boolean(opts.instant) : true;
  const duration = Number.isFinite(opts.duration) ? opts.duration : 1.05;
  const target = getPresetParams(name, opts);

  lockedPreset = target.key;
  if (target.key === 'top') {
    autoOrbit = false;
    orbitIsDeterministicDemo = false;
  }

  if (instant) {
    activeTransition = null;
    applyCameraSpherical(target.baseRadius, target.polar, target.azimuth, true);
    qrSculpture.update(lastFrameT, currentTopFactor);
    festiveBorder.update(lastFrameT, currentTopFactor);
    atmosphere.update(lastFrameT, currentTopFactor);
    syncHud(currentTopFactor, true);
    return;
  }

  const from = getCurrentSphericalState();
  const deltaAz = shortestAngleDelta(from.azimuth, target.azimuth);
  activeTransition = {
    startT: lastFrameT,
    duration,
    from,
    to: {
      baseRadius: target.baseRadius,
      polar: target.polar,
      azimuth: from.azimuth + deltaAz,
    },
    onComplete: opts.onComplete || null,
  };
}

function setAngles(polarDeg, azimuthDeg = 0, radius = null) {
  activeTransition = null;
  autoOrbit = false;
  orbitIsDeterministicDemo = false;
  lockedPreset = null;
  const polarRad = clamp(polarDeg * DEG2RAD, MIN_POLAR, MAX_POLAR);
  const azRad = azimuthDeg * DEG2RAD;
  const topF = computeTopFactor(polarRad);
  const aspect = innerWidth / Math.max(1, innerHeight);
  let baseRadius;
  if (Number.isFinite(radius)) {
    const fov = lerp(FOV_SIDE, FOV_TOP, topF);
    baseRadius = radius / computeDollyScale(fov);
  } else if (topF > 0.78) {
    baseRadius = getTopBaseRadius(aspect);
  } else {
    baseRadius = PRESETS.side.baseRadius * getPortraitBoost(aspect);
  }
  applyCameraSpherical(baseRadius, polarRad, azRad, true);
  qrSculpture.update(lastFrameT, currentTopFactor);
  festiveBorder.update(lastFrameT, currentTopFactor);
  atmosphere.update(lastFrameT, currentTopFactor);
  syncHud(currentTopFactor, true);
}

// Kullanıcı sahneyi sürüklediğinde geçiş ve otomatik dönüş anında temizce iptal edilir
controls.addEventListener('start', () => {
  activeTransition = null;
  lockedPreset = null;
  if (autoOrbit) {
    autoOrbit = false;
    orbitIsDeterministicDemo = false;
    syncHud(currentTopFactor, false);
  }
});

// HUD düğme etkileşimleri
btnQr?.addEventListener('click', () => {
  autoOrbit = false;
  orbitIsDeterministicDemo = false;
  audio.playChime('qr');
  setView('top', { instant: false, duration: 1.05 });
});

btnTree?.addEventListener('click', () => {
  autoOrbit = false;
  orbitIsDeterministicDemo = false;
  audio.playChime('tree');
  setView('side', { instant: false, duration: 1.05 });
});

btnOrbit?.addEventListener('click', () => {
  if (autoOrbit) {
    autoOrbit = false;
    orbitIsDeterministicDemo = false;
    activeTransition = null;
    audio.playChime('orbit');
    syncHud(currentTopFactor, false);
    return;
  }

  audio.playChime('orbit');
  const startOrbitFromCurrent = () => {
    const st = getCurrentSphericalState();
    autoOrbit = true;
    orbitIsDeterministicDemo = false;
    orbitAnchorT = lastFrameT;
    orbitAnchorAzimuth = st.azimuth;
    orbitBasePolar = clamp(st.polar, 35 * DEG2RAD, MAX_POLAR);
    orbitBaseRadius = st.baseRadius;
    lockedPreset = null;
    syncHud(currentTopFactor, false);
  };

  if (currentTopFactor > 0.45) {
    autoOrbit = true;
    syncHud(currentTopFactor, false);
    setView('side', {
      instant: false,
      duration: 0.9,
      onComplete: startOrbitFromCurrent,
    });
  } else {
    startOrbitFromCurrent();
  }
});

btnSite?.addEventListener('click', () => {
  audio.playChime('qr');
});

btnAudio?.addEventListener('click', () => {
  audio.toggle();
  syncHud(currentTopFactor, false);
});

// İlk kareye anında yerleş (geçiş gecikmesi sıfır!)
{
  const initOpts = { instant: true };
  if (Number.isFinite(polarOverrideDeg)) initOpts.polarDeg = polarOverrideDeg;
  if (Number.isFinite(azimuthOverrideDeg)) initOpts.azimuthDeg = azimuthOverrideDeg;
  setView(initialViewName, initOpts);

  if (orbitIsDeterministicDemo) {
    const st = getCurrentSphericalState();
    orbitAnchorAzimuth = st.azimuth;
    orbitBasePolar = st.polar;
    orbitBaseRadius = st.baseRadius;
  }
}

// Hata ayıklama ve otomatik doğrulama arayüzü
window.__qrDebug = {
  url: TARGET_URL,
  getTopFactor: () => currentTopFactor,
  setView,
  setAngles,
  metrics,
  getCameraState: () => {
    const st = getCurrentSphericalState();
    return {
      fov: camera.fov,
      polarDeg: st.polar * RAD2DEG,
      azimuthDeg: st.azimuth * RAD2DEG,
      radius: st.effRadius,
      baseRadius: st.baseRadius,
      topFactor: currentTopFactor,
      target: controls.target.toArray(),
    };
  },
  getAudio: () => audio,
};

// Ana güncelleme döngüsü — her şey T'nin saf / kararlı fonksiyonu
function guncelle(T) {
  lastFrameT = T;

  if (activeTransition) {
    const elapsed = Math.max(0, T - activeTransition.startT);
    const p = activeTransition.duration > 0 ? clamp(elapsed / activeTransition.duration, 0, 1) : 1;
    const e = easeInOutCubic(p);

    const baseRadius = lerp(activeTransition.from.baseRadius, activeTransition.to.baseRadius, e);
    const polar = lerp(activeTransition.from.polar, activeTransition.to.polar, e);
    const azimuth = lerp(activeTransition.from.azimuth, activeTransition.to.azimuth, e);
    applyCameraSpherical(baseRadius, polar, azimuth, true);

    if (p >= 1) {
      const doneCb = activeTransition.onComplete;
      activeTransition = null;
      if (doneCb) doneCb();
    }
  } else if (autoOrbit) {
    if (orbitIsDeterministicDemo) {
      const az = orbitAnchorAzimuth + T * 0.34;
      const pol = viewParamRaw
        ? orbitBasePolar
        : (62 + 6 * Math.sin(T * 0.45)) * DEG2RAD;
      applyCameraSpherical(orbitBaseRadius, pol, az, true);
    } else {
      const dt = Math.max(0, T - orbitAnchorT);
      const az = orbitAnchorAzimuth + dt * 0.32;
      applyCameraSpherical(orbitBaseRadius, orbitBasePolar, az, true);
    }
  } else {
    // Etkileşimli OrbitControls + dolly-zoom paralaks giderici
    controls.update();

    _offset.copy(camera.position).sub(controls.target);
    const radius = Math.max(0.001, _offset.length());
    const polar = clamp(Math.acos(clamp(_offset.y / radius, -1, 1)), MIN_POLAR, MAX_POLAR);
    const topFactor = computeTopFactor(polar);
    const newFov = lerp(FOV_SIDE, FOV_TOP, topFactor);
    const newDollyScale = computeDollyScale(newFov);

    const scaleRatio = newDollyScale / Math.max(0.001, lastDollyScale);
    if (Math.abs(scaleRatio - 1) > 1e-5) {
      _offset.multiplyScalar(scaleRatio);
    }

    const targetY = lerp(TARGET_Y_SIDE, TARGET_Y_TOP, topFactor);
    controls.target.set(0, targetY, 0);
    camera.position.copy(controls.target).add(_offset);

    if (Math.abs(camera.fov - newFov) > 1e-4) {
      camera.fov = newFov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(controls.target);

    controls.minDistance = BASE_MIN_DIST * newDollyScale;
    controls.maxDistance = BASE_MAX_DIST * newDollyScale;
    lastDollyScale = newDollyScale;
    currentTopFactor = topFactor;
  }

  qrSculpture.update(T, currentTopFactor);
  festiveBorder.update(T, currentTopFactor);
  atmosphere.update(T, currentTopFactor);
  syncHud(currentTopFactor, false);
}

// Post-processing ve yeniden boyutlandırma adaptörü (motorKur uyumlu)
const postAdapter = {
  render() {
    atmosphere.render(!kip.nopost);
  },
  setSize(w, h) {
    atmosphere.onResize(w, h);
    // Pencere / mobil yön değişiminde sabit preset varsa kadrajı anında güncelle
    if (lockedPreset && !activeTransition && !autoOrbit) {
      const opts = { instant: true };
      if (Number.isFinite(polarOverrideDeg)) opts.polarDeg = polarOverrideDeg;
      if (Number.isFinite(azimuthOverrideDeg)) opts.azimuthDeg = azimuthOverrideDeg;
      setView(lockedPreset, opts);
    }
  },
};

motorKur({
  renderer,
  sahne: scene,
  kamera: camera,
  guncelle,
  post: postAdapter,
  kahraman: qrSculpture.group,
  pikselTavan: 1.25,
});
