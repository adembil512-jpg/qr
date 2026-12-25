import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function createFallbackRng(seed = 7741) {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Lightweight self-contained BufferGeometry merger (avoids extra addon imports).
 * Merges position + normal + uv into one clean BufferGeometry.
 */
function mergeGeometriesSimple(geoms) {
  const normalized = geoms.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (!ng.attributes.normal) ng.computeVertexNormals();
    return ng;
  });

  let totalVerts = 0;
  for (const g of normalized) totalVerts += g.attributes.position.count;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let offset = 0;
  for (const g of normalized) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const count = pos.count;

    positions.set(pos.array, offset * 3);
    normals.set(norm.array, offset * 3);
    if (uv) {
      uvs.set(uv.array, offset * 2);
    }
    offset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return out;
}

// ---------------------------------------------------------------------------
// Procedural Canvas Textures (deterministic, zero external assets)
// ---------------------------------------------------------------------------

function createWalnutTexture(rng) {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, '#382215');
  baseGrad.addColorStop(0.5, '#2b180f');
  baseGrad.addColorStop(1, '#412718');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 160; i++) {
    const y = rng() * h;
    const thickness = 1 + rng() * 3.5;
    const dark = rng() > 0.42;
    ctx.strokeStyle = dark
      ? `rgba(18, 9, 5, ${0.14 + rng() * 0.22})`
      : `rgba(102, 65, 38, ${0.1 + rng() * 0.16})`;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    const wave = (rng() - 0.5) * 8;
    const freq = 0.008 + rng() * 0.015;
    const phase = rng() * Math.PI * 2;
    for (let x = 0; x <= w; x += 16) {
      const yy = y + Math.sin(x * freq + phase) * wave;
      if (x === 0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function createSnowRoughnessTexture(rng) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d2d2d2';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1 + rng() * 5;
    const v = 185 + Math.floor(rng() * 55);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 220; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = 'rgba(70,70,70,0.55)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function createWrappingPatternTexture(style, rng) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  if (style === 'twill') {
    ctx.strokeStyle = 'rgba(222, 222, 232, 0.42)';
    ctx.lineWidth = 4;
    for (let i = -size; i < size * 2; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(245, 240, 230, 0.25)';
    ctx.lineWidth = 2;
    for (let i = -size; i < size * 2; i += 14) {
      ctx.beginPath();
      ctx.moveTo(i + 6, 0);
      ctx.lineTo(i + 6 + size, size);
      ctx.stroke();
    }
  } else if (style === 'stars') {
    ctx.strokeStyle = 'rgba(210, 206, 198, 0.38)';
    ctx.lineWidth = 1.6;
    const step = 32;
    for (let row = 0; row < size / step; row++) {
      for (let col = 0; col < size / step; col++) {
        const cx = col * step + (row % 2 === 0 ? 16 : 0);
        const cy = row * step + 16;
        const r = 6;
        ctx.beginPath();
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.moveTo(cx - r * 0.65, cy - r * 0.65);
        ctx.lineTo(cx + r * 0.65, cy + r * 0.65);
        ctx.moveTo(cx + r * 0.65, cy - r * 0.65);
        ctx.lineTo(cx - r * 0.65, cy + r * 0.65);
        ctx.stroke();
      }
    }
  } else {
    for (let x = 0; x < size; x += 12) {
      ctx.fillStyle = x % 24 === 0 ? 'rgba(212, 212, 220, 0.35)' : 'rgba(255, 255, 255, 0.15)';
      ctx.fillRect(x, 0, 4, size);
    }
    for (let i = 0; i < 360; i++) {
      ctx.fillStyle = `rgba(220,220,220,${0.08 + rng() * 0.08})`;
      ctx.fillRect(rng() * size, rng() * size, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createSparkleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 252, 240, 1)');
  grad.addColorStop(0.22, 'rgba(255, 224, 150, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 170, 120, 0.25)');
  grad.addColorStop(1, 'rgba(255, 140, 110, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(255, 255, 248, 0.9)';
  ctx.beginPath();
  ctx.ellipse(c, c, c * 0.78, 2.0, 0, 0, Math.PI * 2);
  ctx.ellipse(c, c, 2.0, c * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftAuraTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 210, 225, 0.85)');
  grad.addColorStop(0.35, 'rgba(255, 110, 150, 0.35)');
  grad.addColorStop(0.7, 'rgba(255, 70, 115, 0.08)');
  grad.addColorStop(1, 'rgba(255, 60, 100, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Shape & Geometry Builders
// ---------------------------------------------------------------------------

function createRoundedSquareShape(half, radius) {
  const s = new THREE.Shape();
  const r = Math.min(radius, half * 0.45);
  s.moveTo(-half + r, -half);
  s.lineTo(half - r, -half);
  s.quadraticCurveTo(half, -half, half, -half + r);
  s.lineTo(half, half - r);
  s.quadraticCurveTo(half, half, half - r, half);
  s.lineTo(-half + r, half);
  s.quadraticCurveTo(-half, half, -half, half - r);
  s.lineTo(-half, -half + r);
  s.quadraticCurveTo(-half, -half, -half + r, -half);
  return s;
}

function createRoundedSquarePath(half, radius) {
  const p = new THREE.Path();
  const r = Math.min(radius, half * 0.45);
  p.moveTo(-half + r, -half);
  p.lineTo(half - r, -half);
  p.quadraticCurveTo(half, -half, half, -half + r);
  p.lineTo(half, half - r);
  p.quadraticCurveTo(half, half, half - r, half);
  p.lineTo(-half + r, half);
  p.quadraticCurveTo(-half, half, -half, half - r);
  p.lineTo(-half, -half + r);
  p.quadraticCurveTo(-half, -half, -half + r, -half);
  return p;
}

function extrudeHorizontal(shape, extrudeOptions) {
  const geom = new THREE.ExtrudeGeometry(shape, extrudeOptions);
  geom.rotateX(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Volumetric ribbon strip swept along a 3D CatmullRomCurve3 for sculpted 3D bows & tails.
 */
function createRibbonStripGeometry(controlPoints, {
  width = 0.08,
  thickness = 0.012,
  segments = 14,
  taperStart = 1.0,
  taperEnd = 1.0,
  swallowtailEnd = false,
} = {}) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5);
  const frames = curve.computeFrenetFrames(segments, false);
  const points = curve.getPoints(segments);

  const positions = [];
  const uvs = [];
  const indices = [];

  const upFallback = new THREE.Vector3(0, 1, 0);
  const sideVec = new THREE.Vector3();
  const normVec = new THREE.Vector3();
  const prevSide = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const p = points[i];
    const tangent = frames.tangents[i];

    sideVec.crossVectors(tangent, upFallback);
    if (sideVec.lengthSq() < 1e-4) {
      sideVec.set(1, 0, 0);
    } else {
      sideVec.normalize();
    }
    if (i > 0 && sideVec.dot(prevSide) < 0) {
      sideVec.negate();
    }
    prevSide.copy(sideVec);

    normVec.crossVectors(sideVec, tangent).normalize();

    const widthScale = THREE.MathUtils.lerp(taperStart, taperEnd, u);
    const hw = width * widthScale * 0.5;
    const ht = thickness * 0.5;

    positions.push(
      p.x - sideVec.x * hw + normVec.x * ht, p.y - sideVec.y * hw + normVec.y * ht, p.z - sideVec.z * hw + normVec.z * ht,
      p.x + sideVec.x * hw + normVec.x * ht, p.y + sideVec.y * hw + normVec.y * ht, p.z + sideVec.z * hw + normVec.z * ht,
      p.x + sideVec.x * hw - normVec.x * ht, p.y + sideVec.y * hw - normVec.y * ht, p.z + sideVec.z * hw - normVec.z * ht,
      p.x - sideVec.x * hw - normVec.x * ht, p.y - sideVec.y * hw - normVec.y * ht, p.z - sideVec.z * hw - normVec.z * ht,
    );
    uvs.push(0, u, 1, u, 1, u, 0, u);
  }

  for (let i = 0; i < segments; i++) {
    const rowA = i * 4;
    const rowB = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const kn = (k + 1) % 4;
      const a = rowA + k;
      const b = rowA + kn;
      const c = rowB + kn;
      const d = rowB + k;
      indices.push(a, d, b, b, d, c);
    }
  }

  if (swallowtailEnd) {
    const lastIdx = segments * 4;
    const lastTangent = frames.tangents[segments];
    const tipLen = width * 0.45;
    const pLast = points[segments];
    const side = prevSide.clone();
    const norm = new THREE.Vector3().crossVectors(side, lastTangent).normalize();
    const hw = width * taperEnd * 0.5;
    const ht = thickness * 0.5;

    const baseV = positions.length / 3;
    const lp = pLast.clone().addScaledVector(lastTangent, tipLen).addScaledVector(side, -hw);
    const rp = pLast.clone().addScaledVector(lastTangent, tipLen).addScaledVector(side, hw);
    const notch = pLast.clone().addScaledVector(lastTangent, tipLen * 0.25);

    positions.push(
      lp.x + norm.x * ht, lp.y + norm.y * ht, lp.z + norm.z * ht,
      notch.x + norm.x * ht, notch.y + norm.y * ht, notch.z + norm.z * ht,
      rp.x + norm.x * ht, rp.y + norm.y * ht, rp.z + norm.z * ht,
      lp.x - norm.x * ht, lp.y - norm.y * ht, lp.z - norm.z * ht,
      notch.x - norm.x * ht, notch.y - norm.y * ht, notch.z - norm.z * ht,
      rp.x - norm.x * ht, rp.y - norm.y * ht, rp.z - norm.z * ht,
    );
    uvs.push(0, 1, 0.5, 1, 1, 1, 0, 1, 0.5, 1, 1, 1);

    indices.push(lastIdx + 0, baseV + 0, baseV + 1);
    indices.push(lastIdx + 0, baseV + 1, lastIdx + 1);
    indices.push(lastIdx + 1, baseV + 1, baseV + 2);
    indices.push(lastIdx + 3, baseV + 4, baseV + 3);
    indices.push(lastIdx + 3, lastIdx + 2, baseV + 4);
    indices.push(lastIdx + 2, baseV + 5, baseV + 4);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a single merged unit-scale 3D sculpted double-loop ribbon bow + central knot
 * + twin swallowtail ribbon tails (reused across all 22 gifts = 1 draw call per bow!).
 */
function createUnitSculptedBowGeometry() {
  const parts = [];

  // Central pinched silk knot
  const knot = new RoundedBoxGeometry(0.11, 0.075, 0.095, 2, 0.032);
  knot.translate(0, 0.038, 0);
  parts.push(knot);

  // 4 sculpted 3D double-tier bow loops (2 wide outer + 2 lifted inner)
  const loopConfigs = [
    { angle: 0.18, reach: 0.24, height: 0.16, width: 0.095, lift: 0.02 },
    { angle: Math.PI + 0.18, reach: 0.24, height: 0.16, width: 0.095, lift: 0.02 },
    { angle: Math.PI * 0.5 - 0.34, reach: 0.19, height: 0.19, width: 0.082, lift: 0.035 },
    { angle: Math.PI * 1.5 - 0.34, reach: 0.19, height: 0.19, width: 0.082, lift: 0.035 },
  ];

  for (const cfg of loopConfigs) {
    const r = cfg.reach;
    const h = cfg.height;
    const lift = cfg.lift;
    const pts = [
      new THREE.Vector3(0.01, 0.035, 0),
      new THREE.Vector3(r * 0.48, h * 0.96 + lift, 0.02),
      new THREE.Vector3(r * 1.02, h * 0.72 + lift, 0.01),
      new THREE.Vector3(r * 0.96, h * 0.18, -0.01),
      new THREE.Vector3(r * 0.42, 0.02, -0.015),
      new THREE.Vector3(0.01, 0.028, 0),
    ];
    const loopGeom = createRibbonStripGeometry(pts, {
      width: cfg.width,
      thickness: 0.012,
      segments: 14,
      taperStart: 0.62,
      taperEnd: 0.62,
    });
    loopGeom.rotateY(cfg.angle);
    parts.push(loopGeom);
  }

  // 2 curved draped ribbon tails with swallowtail V-cut ends
  const tailAngles = [Math.PI * 0.28, -Math.PI * 0.72];
  for (let i = 0; i < 2; i++) {
    const dir = i === 0 ? 1 : -1;
    const pts = [
      new THREE.Vector3(0, 0.03, 0),
      new THREE.Vector3(0.11, 0.065, 0.03 * dir),
      new THREE.Vector3(0.22, 0.022, -0.015 * dir),
      new THREE.Vector3(0.30, 0.008, 0.025 * dir),
    ];
    const tailGeom = createRibbonStripGeometry(pts, {
      width: 0.072,
      thickness: 0.01,
      segments: 10,
      taperStart: 0.78,
      taperEnd: 1.05,
      swallowtailEnd: true,
    });
    tailGeom.rotateY(tailAngles[i]);
    parts.push(tailGeom);
  }

  const merged = mergeGeometriesSimple(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Builds a plump, jewelry-grade upright 3D heart ExtrudeGeometry:
 * pointed tip at bottom (-Y), twin full rounded lobes at top (+Y).
 */
function createPlumpHeartGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.50);
  shape.bezierCurveTo(0.16, -0.34, 0.56, -0.05, 0.56, 0.24);
  shape.bezierCurveTo(0.56, 0.50, 0.22, 0.58, 0.0, 0.30);
  shape.bezierCurveTo(-0.22, 0.58, -0.56, 0.50, -0.56, 0.24);
  shape.bezierCurveTo(-0.56, -0.05, -0.16, -0.34, 0, -0.50);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.11,
    bevelThickness: 0.15,
    bevelOffset: -0.04,
    curveSegments: 16,
  });

  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = (bb.min.y + bb.max.y) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  geom.translate(-cx, -cy, -cz);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Turned brass stanchion post profile for perimeter fairy lights (1 InstancedMesh for all 16 posts).
 */
function createTurnedBrassPostGeometry(height = 0.50) {
  const profile = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.078, 0.0),
    new THREE.Vector2(0.072, 0.025),
    new THREE.Vector2(0.052, 0.045),
    new THREE.Vector2(0.032, 0.065),
    new THREE.Vector2(0.024, height - 0.055),
    new THREE.Vector2(0.036, height - 0.038),
    new THREE.Vector2(0.022, height - 0.020),
    new THREE.Vector2(0.044, height + 0.006),
    new THREE.Vector2(0.042, height + 0.034),
    new THREE.Vector2(0.022, height + 0.054),
    new THREE.Vector2(0.001, height + 0.062),
  ];
  const geom = new THREE.LatheGeometry(profile, 14);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a luxury beveled gift box with overhanging lid, merged raised criss-cross metallic
 * ribbon bands on all 4 sides + top, and a true 3D double-loop sculpted bow.
 */
function createGiftBox({ w, h, d, wrapMat, ribbonMat, unitBowGeom }) {
  const gift = new THREE.Group();

  const lidH = Math.min(0.18, Math.max(0.11, h * 0.22));
  const bodyH = Math.max(0.22, h - lidH * 0.78);
  const lidOverhang = 0.032;
  const bodyRadius = Math.min(w, bodyH, d) * 0.06;
  const lidRadius = Math.min(w + lidOverhang, lidH, d + lidOverhang) * 0.08;

  // Main beveled body + overhanging beveled lid (merged into 1 wrap mesh = 1 draw call)
  const bodyGeom = new RoundedBoxGeometry(w, bodyH, d, 2, bodyRadius);
  bodyGeom.translate(0, bodyH * 0.5, 0);

  const lidW = w + lidOverhang;
  const lidD = d + lidOverhang;
  const lidY = h - lidH * 0.5;
  const lidGeom = new RoundedBoxGeometry(lidW, lidH, lidD, 2, lidRadius);
  lidGeom.translate(0, lidY, 0);

  const boxMesh = new THREE.Mesh(mergeGeometriesSimple([bodyGeom, lidGeom]), wrapMat);
  bodyGeom.dispose();
  lidGeom.dispose();
  boxMesh.castShadow = true;
  boxMesh.receiveShadow = true;
  gift.add(boxMesh);

  // Raised criss-cross metallic ribbons wrapping body & lid cleanly (merged into 1 ribbon mesh)
  const ribbonW = Math.min(w, d) * 0.165;
  const ribbonThick = 0.014;

  const bRibX = new THREE.BoxGeometry(w + ribbonThick, bodyH + 0.004, ribbonW);
  bRibX.translate(0, bodyH * 0.5, 0);

  const bRibZ = new THREE.BoxGeometry(ribbonW, bodyH + 0.004, d + ribbonThick);
  bRibZ.translate(0, bodyH * 0.5, 0);

  const lRibX = new THREE.BoxGeometry(lidW + ribbonThick, lidH + ribbonThick * 0.85, ribbonW * 1.04);
  lRibX.translate(0, lidY + ribbonThick * 0.2, 0);

  const lRibZ = new THREE.BoxGeometry(ribbonW * 1.04, lidH + ribbonThick * 0.85, lidD + ribbonThick);
  lRibZ.translate(0, lidY + ribbonThick * 0.2, 0);

  const ribbonBandMesh = new THREE.Mesh(mergeGeometriesSimple([bRibX, bRibZ, lRibX, lRibZ]), ribbonMat);
  bRibX.dispose();
  bRibZ.dispose();
  lRibX.dispose();
  lRibZ.dispose();
  ribbonBandMesh.castShadow = true;
  ribbonBandMesh.receiveShadow = true;
  gift.add(ribbonBandMesh);

  // Sculpted 3D double-loop bow + curved swallowtail tails (shared unit geometry!)
  const bowScale = Math.min(w, d) * 1.05;
  const bowMesh = new THREE.Mesh(unitBowGeom, ribbonMat);
  bowMesh.scale.setScalar(bowScale);
  bowMesh.position.y = h + ribbonThick * 0.55;
  bowMesh.castShadow = true;
  bowMesh.receiveShadow = true;
  gift.add(bowMesh);

  return gift;
}

/**
 * Ensures any prop centered at (x, z) with bounding half-extent `radius` stays
 * strictly outside the QR quiet zone + safety margin (`minClearHalf`).
 */
function enforceQrSafePosition(x, z, radius, minClearHalf) {
  const safeEdge = minClearHalf + radius;
  const absX = Math.abs(x);
  const absZ = Math.abs(z);
  if (Math.max(absX, absZ) >= safeEdge) {
    return { x, z };
  }
  if (absX >= absZ) {
    return { x: (x >= 0 ? 1 : -1) * safeEdge, z };
  }
  return { x, z: (z >= 0 ? 1 : -1) * safeEdge };
}

// ---------------------------------------------------------------------------
// Main Festive Border Factory
// ---------------------------------------------------------------------------

export function createFestiveBorder({ quietHalfSpan = 4.44, rng } = {}) {
  const rand = typeof rng === 'function' ? rng : createFallbackRng(7741);
  const group = new THREE.Group();
  group.name = 'festive-border';

  // Strict QR safety boundaries
  const innerRimHalf = quietHalfSpan + 0.02;      // 4.46: pedestal inner cutout starts strictly outside 4.46
  const propSafeHalf = quietHalfSpan + 0.28;      // 4.72: snowdrifts & nestled hearts floor
  const giftSafeHalf = quietHalfSpan + 0.36;      // 4.80: every gift corner & bow stays >= 4.80
  const floatHeartSafeHalf = quietHalfSpan + 0.78;// 5.22: floating hearts stay well clear
  const outerHalf = 6.75;
  const ledgeTopY = -0.02;

  // Shared procedural textures
  const walnutTex = createWalnutTexture(rand);
  const snowRoughTex = createSnowRoughnessTexture(rand);
  const wrapTextures = {
    twill: createWrappingPatternTexture('twill', rand),
    stars: createWrappingPatternTexture('stars', rand),
    stripe: createWrappingPatternTexture('stripe', rand),
  };
  const sparkleTex = createSparkleTexture();
  const auraTex = createSoftAuraTexture();

  // Shared luxury materials
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: walnutTex,
    roughness: 0.44,
    metalness: 0.08,
  });

  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xe6c37a,
    roughness: 0.25,
    metalness: 0.88,
  });

  const brassPostMat = new THREE.MeshStandardMaterial({
    color: 0xd9b263,
    roughness: 0.27,
    metalness: 0.86,
  });

  const wireMat = new THREE.MeshStandardMaterial({
    color: 0x2a241e,
    roughness: 0.55,
    metalness: 0.5,
  });

  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xe2ecf7,
    roughness: 0.86,
    roughnessMap: snowRoughTex,
    metalness: 0.02,
    emissive: 0x091322,
    emissiveIntensity: 0.10,
  });

  // =========================================================================
  // 1. HOLIDAY DIORAMA PEDESTAL
  // =========================================================================
  const pedestalGroup = new THREE.Group();
  pedestalGroup.name = 'holiday-pedestal';
  group.add(pedestalGroup);

  // 1a. Solid under-base structural walnut core (top sits strictly below y = -0.05)
  const underShape = createRoundedSquareShape(outerHalf - 0.16, 0.56);
  const underGeom = extrudeHorizontal(underShape, {
    depth: 0.72,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 16,
  });
  const underMesh = new THREE.Mesh(underGeom, walnutMat);
  underMesh.position.y = -0.82;
  underMesh.castShadow = true;
  underMesh.receiveShadow = true;
  pedestalGroup.add(underMesh);

  // 1b. Stepped lower museum plinth foot (y = -0.95 .. -0.78)
  const footShape = createRoundedSquareShape(outerHalf + 0.06, 0.68);
  const footGeom = extrudeHorizontal(footShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 16,
  });
  const footMesh = new THREE.Mesh(footGeom, walnutMat);
  footMesh.position.y = -0.92;
  footMesh.castShadow = true;
  footMesh.receiveShadow = true;
  pedestalGroup.add(footMesh);

  // 1c. Outer Snowy Diorama Ledge (hollow frame strictly outside innerRimHalf = 4.46, top at y = -0.02)
  const ledgeShape = createRoundedSquareShape(outerHalf, 0.62);
  ledgeShape.holes.push(createRoundedSquarePath(innerRimHalf + 0.04, 0.04));
  const ledgeGeom = extrudeHorizontal(ledgeShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 3,
    curveSegments: 18,
  });
  const ledgeMesh = new THREE.Mesh(ledgeGeom, snowMat);
  ledgeMesh.position.y = ledgeTopY - 0.15;
  ledgeMesh.castShadow = true;
  ledgeMesh.receiveShadow = true;
  pedestalGroup.add(ledgeMesh);

  // 1d. Brushed Champagne-Gold Upper Outer Bevel Trim Ring
  const upperTrimShape = createRoundedSquareShape(outerHalf + 0.06, 0.66);
  upperTrimShape.holes.push(createRoundedSquarePath(outerHalf - 0.20, 0.54));
  const upperTrimGeom = extrudeHorizontal(upperTrimShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 18,
  });
  const upperTrimMesh = new THREE.Mesh(upperTrimGeom, goldTrimMat);
  upperTrimMesh.position.y = -0.22;
  upperTrimMesh.castShadow = true;
  upperTrimMesh.receiveShadow = true;
  pedestalGroup.add(upperTrimMesh);

  // 1e. Brushed Champagne-Gold Lower Accent Trim Line
  const lowerTrimShape = createRoundedSquareShape(outerHalf + 0.02, 0.64);
  lowerTrimShape.holes.push(createRoundedSquarePath(outerHalf - 0.24, 0.52));
  const lowerTrimGeom = extrudeHorizontal(lowerTrimShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.016,
    bevelSegments: 2,
    curveSegments: 18,
  });
  const lowerTrimMesh = new THREE.Mesh(lowerTrimGeom, goldTrimMat);
  lowerTrimMesh.position.y = -0.78;
  lowerTrimMesh.receiveShadow = true;
  pedestalGroup.add(lowerTrimMesh);

  // 1f. Thin Champagne-Gold Inner Frame Collar (strictly outside 4.465..4.58)
  const innerCollarShape = createRoundedSquareShape(innerRimHalf + 0.12, 0.08);
  innerCollarShape.holes.push(createRoundedSquarePath(innerRimHalf + 0.028, 0.03));
  const innerCollarGeom = extrudeHorizontal(innerCollarShape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 10,
  });
  const innerCollarMesh = new THREE.Mesh(innerCollarGeom, goldTrimMat);
  innerCollarMesh.position.y = ledgeTopY - 0.018;
  innerCollarMesh.receiveShadow = true;
  pedestalGroup.add(innerCollarMesh);

  // 1g. Sculpted Procedural Snow Drifts Hugging the Outer Perimeter (1 InstancedMesh, strictly >= 4.72!)
  const unitSnowDome = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const dPos = unitSnowDome.attributes.position;
  for (let i = 0; i < dPos.count; i++) {
    const vx = dPos.getX(i);
    const vy = dPos.getY(i);
    const vz = dPos.getZ(i);
    const ripple = 1.0 + 0.06 * Math.sin(vx * 3.1 + vz * 2.7) * (1.0 - vy);
    dPos.setXYZ(i, vx * ripple, Math.pow(Math.max(0, vy), 0.85), vz * ripple);
  }
  unitSnowDome.computeVertexNormals();

  const driftSpecs = [];
  const edgePositions = [-4.6, -3.2, -1.7, -0.3, 1.1, 2.6, 4.1];
  for (let side = 0; side < 4; side++) {
    for (const along of edgePositions) {
      const jitterAlong = along + (rand() - 0.5) * 0.45;
      // Elongated softly along the edge (small rotation ±0.16 rad so normal thickness stays strictly bounded!)
      const alongLen = 0.65 + rand() * 0.40;
      const thick = 0.34 + rand() * 0.22;
      const height = 0.11 + rand() * 0.14;
      const distOut = 5.68 + (rand() - 0.5) * 0.45;
      const smallTwist = (rand() - 0.5) * 0.24;

      let x = 0;
      let z = 0;
      let sx = alongLen;
      let sz = thick;
      if (side === 0) { x = jitterAlong; z = distOut; }
      else if (side === 1) { x = jitterAlong; z = -distOut; }
      else if (side === 2) { x = distOut; z = jitterAlong; sx = thick; sz = alongLen; }
      else { x = -distOut; z = jitterAlong; sx = thick; sz = alongLen; }

      // Conservative rotated extent along the inward normal guarantees ZERO vertices < 4.72!
      const cosT = Math.abs(Math.cos(smallTwist));
      const sinT = Math.abs(Math.sin(smallTwist));
      const normalExtent = (thick * cosT + alongLen * sinT) * 1.12;
      const clamped = enforceQrSafePosition(x, z, normalExtent, propSafeHalf);
      const maxOut = outerHalf - 0.16 - normalExtent;
      if (side < 2) {
        clamped.z = Math.sign(clamped.z) * Math.min(Math.abs(clamped.z), maxOut);
      } else {
        clamped.x = Math.sign(clamped.x) * Math.min(Math.abs(clamped.x), maxOut);
      }
      driftSpecs.push({ x: clamped.x, z: clamped.z, sx, sy: height, sz, rotY: smallTwist });
    }
  }
  const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const [cx, cz] of corners) {
    driftSpecs.push({
      x: cx * 5.84,
      z: cz * 5.84,
      sx: 0.72,
      sy: 0.24,
      sz: 0.72,
      rotY: rand() * Math.PI,
    });
  }

  const driftInst = new THREE.InstancedMesh(unitSnowDome, snowMat, driftSpecs.length);
  driftInst.name = 'snow-drifts';
  driftInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < driftSpecs.length; i++) {
    const ds = driftSpecs[i];
    dummy.position.set(ds.x, ledgeTopY - 0.015, ds.z);
    dummy.rotation.set(0, ds.rotY, 0);
    dummy.scale.set(ds.sx, ds.sy, ds.sz);
    dummy.updateMatrix();
    driftInst.setMatrixAt(i, dummy.matrix);
  }
  driftInst.instanceMatrix.needsUpdate = true;
  pedestalGroup.add(driftInst);

  // =========================================================================
  // 2. WARM-GOLD PERIMETER FAIRY-LIGHT STRING (±6.44)
  // =========================================================================
  const fairyGroup = new THREE.Group();
  fairyGroup.name = 'perimeter-fairy-lights';
  group.add(fairyGroup);

  const postSpan = 6.44;
  const postHeight = 0.50;
  const postsPerEdge = 4; // 16 brass posts around perimeter
  const postCoords = [];
  for (let i = 0; i < postsPerEdge; i++) {
    const t = i / postsPerEdge;
    postCoords.push(new THREE.Vector3(THREE.MathUtils.lerp(postSpan, -postSpan, t), ledgeTopY, postSpan));
  }
  for (let i = 0; i < postsPerEdge; i++) {
    const t = i / postsPerEdge;
    postCoords.push(new THREE.Vector3(-postSpan, ledgeTopY, THREE.MathUtils.lerp(postSpan, -postSpan, t)));
  }
  for (let i = 0; i < postsPerEdge; i++) {
    const t = i / postsPerEdge;
    postCoords.push(new THREE.Vector3(THREE.MathUtils.lerp(-postSpan, postSpan, t), ledgeTopY, -postSpan));
  }
  for (let i = 0; i < postsPerEdge; i++) {
    const t = i / postsPerEdge;
    postCoords.push(new THREE.Vector3(postSpan, ledgeTopY, THREE.MathUtils.lerp(-postSpan, postSpan, t)));
  }

  // Turned brass stanchion posts as 1 InstancedMesh
  const postGeom = createTurnedBrassPostGeometry(postHeight);
  const postInst = new THREE.InstancedMesh(postGeom, brassPostMat, postCoords.length);
  postInst.castShadow = true;
  postInst.receiveShadow = true;
  for (let i = 0; i < postCoords.length; i++) {
    dummy.position.copy(postCoords[i]);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);
  }
  postInst.instanceMatrix.needsUpdate = true;
  fairyGroup.add(postInst);

  // Merged catenary wires (1 draw call) + instanced sockets & teardrop glowing fairy bulbs
  const bulbsPerSpan = 5;
  const totalBulbs = postCoords.length * bulbsPerSpan;
  const bulbData = [];
  const wireGeoms = [];

  const socketGeom = new THREE.CylinderGeometry(0.015, 0.018, 0.028, 8);
  const socketInst = new THREE.InstancedMesh(socketGeom, brassPostMat, totalBulbs);

  const bulbGeom = new THREE.SphereGeometry(0.048, 10, 8);
  bulbGeom.scale(0.86, 1.24, 0.86);
  const bulbMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
  });
  const bulbInst = new THREE.InstancedMesh(bulbGeom, bulbMat, totalBulbs);

  const bulbPalette = [
    new THREE.Color(0xffe08a), // warm gold
    new THREE.Color(0xffbf5e), // candle amber
    new THREE.Color(0xfff1c4), // champagne white-gold
    new THREE.Color(0xffb59e), // cozy rose-amber
  ];

  let bulbIdx = 0;
  for (let i = 0; i < postCoords.length; i++) {
    const a = postCoords[i];
    const b = postCoords[(i + 1) % postCoords.length];
    const curvePts = [];
    const sagSteps = 8;
    for (let s = 0; s <= sagSteps; s++) {
      const u = s / sagSteps;
      const sag = Math.sin(u * Math.PI) * 0.16;
      curvePts.push(new THREE.Vector3(
        THREE.MathUtils.lerp(a.x, b.x, u),
        ledgeTopY + postHeight - 0.02 - sag,
        THREE.MathUtils.lerp(a.z, b.z, u)
      ));
    }
    const wireCurve = new THREE.CatmullRomCurve3(curvePts);
    wireGeoms.push(new THREE.TubeGeometry(wireCurve, 12, 0.009, 6, false));

    for (let k = 0; k < bulbsPerSpan; k++) {
      const u = (k + 0.5) / bulbsPerSpan;
      const p = wireCurve.getPointAt(u);

      dummy.position.set(p.x, p.y - 0.015, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      socketInst.setMatrixAt(bulbIdx, dummy.matrix);

      dummy.position.set(p.x, p.y - 0.064, p.z);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(bulbIdx, dummy.matrix);

      const baseColor = bulbPalette[Math.floor(rand() * bulbPalette.length)].clone();
      bulbInst.setColorAt(bulbIdx, baseColor);
      bulbData.push({
        baseColor,
        phase: rand() * Math.PI * 2,
        speed: 1.5 + rand() * 2.2,
      });
      bulbIdx++;
    }
  }
  const mergedWires = mergeGeometriesSimple(wireGeoms);
  for (const wg of wireGeoms) wg.dispose();
  fairyGroup.add(new THREE.Mesh(mergedWires, wireMat));

  socketInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
  fairyGroup.add(socketInst, bulbInst);

  // =========================================================================
  // 3. 3D CHRISTMAS GIFTS (22 varied luxury boxes across ALL 4 edges & corners)
  // =========================================================================
  const giftsGroup = new THREE.Group();
  giftsGroup.name = 'christmas-gifts';
  group.add(giftsGroup);

  const unitBowGeom = createUnitSculptedBowGeometry();

  const wrapPalettes = {
    crimson: new THREE.MeshStandardMaterial({
      color: 0xb91c1c, map: wrapTextures.twill, roughness: 0.42, metalness: 0.08,
    }),
    emerald: new THREE.MeshStandardMaterial({
      color: 0x15803d, map: wrapTextures.stars, roughness: 0.44, metalness: 0.08,
    }),
    navy: new THREE.MeshStandardMaterial({
      color: 0x1d4ed8, map: wrapTextures.stripe, roughness: 0.40, metalness: 0.12,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xd97706, map: wrapTextures.stars, roughness: 0.30, metalness: 0.52,
    }),
    burgundy: new THREE.MeshStandardMaterial({
      color: 0x9f1239, map: wrapTextures.twill, roughness: 0.46, metalness: 0.10,
    }),
    ivory: new THREE.MeshStandardMaterial({
      color: 0xf5efe6, map: wrapTextures.stripe, roughness: 0.50, metalness: 0.04,
    }),
    teal: new THREE.MeshStandardMaterial({
      color: 0x0f766e, map: wrapTextures.twill, roughness: 0.42, metalness: 0.12,
    }),
  };

  const ribbonPalettes = {
    champagne: new THREE.MeshStandardMaterial({ color: 0xf4cf7b, roughness: 0.22, metalness: 0.85 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xf5b936, roughness: 0.20, metalness: 0.88 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xe6edf5, roughness: 0.22, metalness: 0.82 }),
    crimson: new THREE.MeshStandardMaterial({ color: 0xd92638, roughness: 0.26, metalness: 0.45 }),
    burgundy: new THREE.MeshStandardMaterial({ color: 0x881337, roughness: 0.28, metalness: 0.42 }),
    roseGold: new THREE.MeshStandardMaterial({ color: 0xf2b59c, roughness: 0.22, metalness: 0.84 }),
  };

  const giftSpecs = [
    // Front-Right Corner (+X, +Z)
    { x: 5.56, z: 5.56, yBase: 0, w: 0.92, h: 0.72, d: 0.86, rotY: 0.18, wrap: 'emerald', rib: 'gold' },
    { x: 5.54, z: 5.54, yBase: 0.715, w: 0.54, h: 0.56, d: 0.52, rotY: -0.34, wrap: 'gold', rib: 'burgundy' },
    { x: 4.34, z: 5.58, yBase: 0, w: 0.68, h: 1.06, d: 0.66, rotY: -0.16, wrap: 'crimson', rib: 'champagne' },
    { x: 5.58, z: 4.38, yBase: 0, w: 0.58, h: 0.52, d: 0.56, rotY: 0.26, wrap: 'ivory', rib: 'crimson' },

    // Front-Left Corner (-X, +Z)
    { x: -5.56, z: 5.56, yBase: 0, w: 0.94, h: 0.78, d: 0.86, rotY: -0.20, wrap: 'burgundy', rib: 'champagne' },
    { x: -5.54, z: 5.54, yBase: 0.775, w: 0.56, h: 0.58, d: 0.54, rotY: 0.36, wrap: 'ivory', rib: 'crimson' },
    { x: -4.32, z: 5.58, yBase: 0, w: 0.72, h: 0.86, d: 0.66, rotY: 0.18, wrap: 'navy', rib: 'silver' },
    { x: -5.58, z: 4.38, yBase: 0, w: 0.56, h: 0.54, d: 0.56, rotY: -0.25, wrap: 'teal', rib: 'roseGold' },

    // Back-Left Corner (-X, -Z)
    { x: -5.56, z: -5.56, yBase: 0, w: 0.96, h: 0.82, d: 0.88, rotY: 0.20, wrap: 'crimson', rib: 'champagne' },
    { x: -5.54, z: -5.54, yBase: 0.815, w: 0.56, h: 0.66, d: 0.54, rotY: -0.40, wrap: 'emerald', rib: 'gold' },
    { x: -4.32, z: -5.58, yBase: 0, w: 0.66, h: 1.08, d: 0.64, rotY: -0.14, wrap: 'gold', rib: 'burgundy' },

    // Back-Right Corner (+X, -Z)
    { x: 5.56, z: -5.56, yBase: 0, w: 0.94, h: 0.76, d: 0.88, rotY: -0.18, wrap: 'teal', rib: 'roseGold' },
    { x: 5.54, z: -5.54, yBase: 0.755, w: 0.56, h: 0.62, d: 0.54, rotY: 0.34, wrap: 'crimson', rib: 'champagne' },
    { x: 5.58, z: -4.34, yBase: 0, w: 0.66, h: 0.94, d: 0.70, rotY: 0.22, wrap: 'navy', rib: 'silver' },

    // Front Edge (+Z)
    { x: 1.56, z: 5.56, yBase: 0, w: 0.76, h: 0.70, d: 0.68, rotY: 0.15, wrap: 'navy', rib: 'champagne' },
    { x: -1.62, z: 5.58, yBase: 0, w: 0.64, h: 0.96, d: 0.62, rotY: -0.22, wrap: 'crimson', rib: 'gold' },

    // Right Edge (+X)
    { x: 5.56, z: 1.52, yBase: 0, w: 0.72, h: 0.74, d: 0.80, rotY: -0.18, wrap: 'burgundy', rib: 'champagne' },
    { x: 5.58, z: -1.58, yBase: 0, w: 0.68, h: 1.02, d: 0.66, rotY: 0.20, wrap: 'gold', rib: 'crimson' },

    // Back Edge (-Z)
    { x: 1.62, z: -5.56, yBase: 0, w: 0.78, h: 0.76, d: 0.68, rotY: -0.16, wrap: 'emerald', rib: 'gold' },
    { x: -1.55, z: -5.58, yBase: 0, w: 0.66, h: 0.92, d: 0.64, rotY: 0.21, wrap: 'ivory', rib: 'crimson' },

    // Left Edge (-X)
    { x: -5.56, z: 1.56, yBase: 0, w: 0.70, h: 0.84, d: 0.76, rotY: 0.17, wrap: 'teal', rib: 'champagne' },
    { x: -5.58, z: -1.62, yBase: 0, w: 0.68, h: 0.68, d: 0.74, rotY: -0.24, wrap: 'burgundy', rib: 'roseGold' },
  ];

  for (const gs of giftSpecs) {
    const halfDiag = Math.hypot((gs.w + 0.04) * 0.5, (gs.d + 0.04) * 0.5);
    const safe = enforceQrSafePosition(gs.x, gs.z, halfDiag, giftSafeHalf);
    const gift = createGiftBox({
      w: gs.w,
      h: gs.h,
      d: gs.d,
      wrapMat: wrapPalettes[gs.wrap],
      ribbonMat: ribbonPalettes[gs.rib],
      unitBowGeom,
    });
    const ySeat = ledgeTopY - 0.012 + gs.yBase;
    gift.position.set(safe.x, ySeat, safe.z);
    gift.rotation.y = gs.rotY;
    giftsGroup.add(gift);
  }

  // =========================================================================
  // 4. 3D SCULPTED HEARTS (10 nestled + 12 floating = 22 plush 3D hearts!)
  // =========================================================================
  const heartsGroup = new THREE.Group();
  heartsGroup.name = 'sculpted-hearts';
  group.add(heartsGroup);

  const heartGeom = createPlumpHeartGeometry();

  const nestledHeartMats = {
    ruby: new THREE.MeshPhysicalMaterial({
      color: 0xc81038,
      emissive: 0x5c0618,
      emissiveIntensity: 0.42,
      roughness: 0.15,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    }),
    rose: new THREE.MeshPhysicalMaterial({
      color: 0xe6457a,
      emissive: 0x620d2a,
      emissiveIntensity: 0.36,
      roughness: 0.17,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
    roseGold: new THREE.MeshPhysicalMaterial({
      color: 0xffb6c4,
      emissive: 0x731f36,
      emissiveIntensity: 0.46,
      roughness: 0.24,
      metalness: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    }),
    gold: new THREE.MeshPhysicalMaterial({
      color: 0xffd978,
      emissive: 0x73490a,
      emissiveIntensity: 0.48,
      roughness: 0.25,
      metalness: 0.48,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
  };

  const nestledHeartSpecs = [
    // Front (+Z)
    { x: 0.0, z: 5.56, scale: 0.90, rotY: 0.08, tiltX: -0.10, tiltZ: 0.05, kind: 'ruby' },
    { x: 3.02, z: 5.54, scale: 0.70, rotY: 0.24, tiltX: -0.08, tiltZ: -0.07, kind: 'roseGold' },
    { x: -3.02, z: 5.54, scale: 0.74, rotY: -0.22, tiltX: -0.09, tiltZ: 0.06, kind: 'rose' },
    // Right (+X)
    { x: 5.56, z: 0.0, scale: 0.88, rotY: Math.PI * 0.5 - 0.10, tiltX: -0.09, tiltZ: -0.04, kind: 'ruby' },
    { x: 5.54, z: 3.04, scale: 0.68, rotY: Math.PI * 0.5 + 0.22, tiltX: -0.08, tiltZ: 0.06, kind: 'gold' },
    { x: 5.54, z: -2.98, scale: 0.76, rotY: Math.PI * 0.5 - 0.18, tiltX: -0.10, tiltZ: -0.05, kind: 'rose' },
    // Back (-Z)
    { x: 0.04, z: -5.56, scale: 0.88, rotY: Math.PI + 0.08, tiltX: -0.10, tiltZ: -0.05, kind: 'ruby' },
    { x: 3.04, z: -5.54, scale: 0.72, rotY: Math.PI - 0.24, tiltX: -0.08, tiltZ: 0.07, kind: 'roseGold' },
    // Left (-X)
    { x: -5.56, z: -0.04, scale: 0.90, rotY: -Math.PI * 0.5 + 0.10, tiltX: -0.09, tiltZ: 0.05, kind: 'ruby' },
    { x: -5.54, z: -3.02, scale: 0.74, rotY: -Math.PI * 0.5 - 0.20, tiltX: -0.08, tiltZ: -0.06, kind: 'rose' },
  ];

  // Snow cushions beneath nestled hearts as 1 InstancedMesh
  const cushionGeom = new THREE.SphereGeometry(0.32, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const cushionInst = new THREE.InstancedMesh(cushionGeom, snowMat, nestledHeartSpecs.length);
  cushionInst.receiveShadow = true;

  for (let i = 0; i < nestledHeartSpecs.length; i++) {
    const nh = nestledHeartSpecs[i];
    const boundRadius = nh.scale * 0.58;
    const safe = enforceQrSafePosition(nh.x, nh.z, boundRadius, propSafeHalf);

    const heartMesh = new THREE.Mesh(heartGeom, nestledHeartMats[nh.kind]);
    heartMesh.scale.setScalar(nh.scale);
    heartMesh.position.set(safe.x, ledgeTopY + nh.scale * 0.47, safe.z);
    heartMesh.rotation.set(nh.tiltX, nh.rotY, nh.tiltZ);
    heartMesh.castShadow = true;
    heartMesh.receiveShadow = true;
    heartsGroup.add(heartMesh);

    dummy.position.set(safe.x, ledgeTopY - 0.01, safe.z);
    dummy.rotation.set(0, nh.rotY, 0);
    dummy.scale.set(nh.scale * 1.15, nh.scale * 0.42, nh.scale * 1.05);
    dummy.updateMatrix();
    cushionInst.setMatrixAt(i, dummy.matrix);
  }
  cushionInst.instanceMatrix.needsUpdate = true;
  heartsGroup.add(cushionInst);

  // 12 Floating Luminous 3D Hearts gracefully hovering around ALL 4 edges & corners
  const floatingHeartSpecs = [
    // Front (+Z)
    { x: 2.35, y: 1.84, z: 5.88, scale: 0.62, kind: 'ruby' },
    { x: -2.32, y: 1.56, z: 5.92, scale: 0.56, kind: 'rose' },
    // Right (+X)
    { x: 5.90, y: 1.62, z: 2.28, scale: 0.58, kind: 'rose' },
    { x: 5.88, y: 1.98, z: -2.26, scale: 0.64, kind: 'ruby' },
    // Back (-Z)
    { x: 2.28, y: 1.66, z: -5.90, scale: 0.58, kind: 'rose' },
    { x: -2.36, y: 2.04, z: -5.88, scale: 0.64, kind: 'ruby' },
    // Left (-X)
    { x: -5.90, y: 1.72, z: 2.26, scale: 0.58, kind: 'ruby' },
    { x: -5.88, y: 1.96, z: -2.28, scale: 0.62, kind: 'rose' },
    // 4 Corner Hero Floaters
    { x: 5.74, y: 2.26, z: 5.74, scale: 0.68, kind: 'gold' },
    { x: -5.74, y: 2.32, z: 5.74, scale: 0.64, kind: 'ruby' },
    { x: -5.74, y: 2.36, z: -5.74, scale: 0.66, kind: 'gold' },
    { x: 5.74, y: 2.28, z: -5.74, scale: 0.64, kind: 'rose' },
  ];

  const floatingPalette = {
    ruby: { color: 0xe6194b, emissive: 0xff2b5e, aura: 0xff5a84, baseIntensity: 2.05 },
    rose: { color: 0xf46094, emissive: 0xff6da2, aura: 0xff8ab4, baseIntensity: 1.92 },
    gold: { color: 0xffda78, emissive: 0xffbf48, aura: 0xffd27d, baseIntensity: 1.98 },
  };

  const floatingHearts = [];

  for (let i = 0; i < floatingHeartSpecs.length; i++) {
    const fh = floatingHeartSpecs[i];
    const pal = floatingPalette[fh.kind];
    const boundRadius = fh.scale * 0.58;
    const safe = enforceQrSafePosition(fh.x, fh.z, boundRadius, floatHeartSafeHalf);

    const mat = new THREE.MeshPhysicalMaterial({
      color: pal.color,
      emissive: pal.emissive,
      emissiveIntensity: pal.baseIntensity,
      roughness: 0.18,
      metalness: fh.kind === 'gold' ? 0.42 : 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });

    const pivot = new THREE.Group();
    pivot.position.set(safe.x, fh.y, safe.z);

    const mesh = new THREE.Mesh(heartGeom, mat);
    mesh.scale.setScalar(fh.scale);
    mesh.castShadow = false;
    pivot.add(mesh);

    const auraMat = new THREE.SpriteMaterial({
      map: auraTex,
      color: pal.aura,
      transparent: true,
      opacity: 0.40,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aura = new THREE.Sprite(auraMat);
    aura.scale.setScalar(fh.scale * 2.15);
    pivot.add(aura);

    heartsGroup.add(pivot);

    const outwardAngle = Math.atan2(safe.x, safe.z) + (Math.abs(safe.x) > 5.2 && Math.abs(safe.z) > 5.2 ? 0.35 : 0);
    floatingHearts.push({
      pivot,
      mesh,
      mat,
      aura,
      auraMat,
      baseX: safe.x,
      baseY: fh.y,
      baseZ: safe.z,
      baseRotY: outwardAngle,
      baseEmissive: pal.baseIntensity,
      phase: rand() * Math.PI * 2,
      bobSpeed: 0.95 + rand() * 0.45,
      bobAmp: 0.10 + rand() * 0.05,
      turnSpeed: 0.32 + rand() * 0.20,
      pulseSpeed: 1.35 + rand() * 0.65,
    });
  }

  // =========================================================================
  // 5. RISING WARM-GOLD HEART SPARKLE MOTES (GPU deterministic pure-function of T)
  // =========================================================================
  const motesPerHeart = 12;
  const totalMotes = floatingHearts.length * motesPerHeart;
  const moteAnchors = new Float32Array(totalMotes * 3);
  const moteParams = new Float32Array(totalMotes * 4);
  const motePositions = new Float32Array(totalMotes * 3);

  let mIdx = 0;
  for (const fh of floatingHearts) {
    for (let k = 0; k < motesPerHeart; k++) {
      const i3 = mIdx * 3;
      const i4 = mIdx * 4;
      moteAnchors[i3 + 0] = fh.baseX;
      moteAnchors[i3 + 1] = fh.baseY - 0.35;
      moteAnchors[i3 + 2] = fh.baseZ;

      motePositions[i3 + 0] = fh.baseX;
      motePositions[i3 + 1] = fh.baseY;
      motePositions[i3 + 2] = fh.baseZ;

      moteParams[i4 + 0] = 0.22 + rand() * 0.34;
      moteParams[i4 + 1] = 0.16 + rand() * 0.16;
      moteParams[i4 + 2] = rand();
      moteParams[i4 + 3] = 0.75 + rand() * 0.85;
      mIdx++;
    }
  }

  const moteGeom = new THREE.BufferGeometry();
  moteGeom.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeom.setAttribute('aAnchor', new THREE.BufferAttribute(moteAnchors, 3));
  moteGeom.setAttribute('aParams', new THREE.BufferAttribute(moteParams, 4));

  const moteMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uMap: { value: sparkleTex },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aAnchor;
      attribute vec4 aParams;
      uniform float uTime;
      varying float vAlpha;
      varying float vWarmth;
      void main() {
        float rad = aParams.x;
        float speed = aParams.y;
        float phase = aParams.z;
        float sizeScale = aParams.w;

        float life = fract(phase + uTime * speed);
        float angle = phase * 6.2831853 + uTime * (0.9 + speed * 2.2) + life * 2.4;
        float riseY = life * 1.15;

        vec3 pos = aAnchor + vec3(
          cos(angle) * rad * (0.65 + 0.35 * sin(life * 3.14159)),
          riseY,
          sin(angle) * rad * (0.65 + 0.35 * sin(life * 3.14159))
        );

        float twinkle = 0.6 + 0.4 * sin(uTime * 5.2 + phase * 31.4159);
        vAlpha = sin(life * 3.14159265) * twinkle;
        vWarmth = fract(phase * 7.31);

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((135.0 * sizeScale) / max(1.0, -mvPosition.z), 2.5, 22.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying float vAlpha;
      varying float vWarmth;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * vAlpha * uOpacity;
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(1.0, 0.68, 0.24), vec3(1.0, 0.34, 0.52), vWarmth * 0.42);
        gl_FragColor = vec4(col * tex.rgb * 1.95, alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const sparkleMotes = new THREE.Points(moteGeom, moteMat);
  sparkleMotes.frustumCulled = false;
  heartsGroup.add(sparkleMotes);

  // =========================================================================
  // 6. DETERMINISTIC UPDATE LOOP — pure function of (T, topFactor)
  // =========================================================================
  const tmpColor = new THREE.Color();

  function update(T, topFactor = 0) {
    const tf = Math.max(0, Math.min(1, topFactor));

    // 1. Fairy bulbs gentle HDR twinkle (peaks ~2.7 in side view -> sparkles above 1.4 bloom threshold;
    //    dims cleanly below threshold when topFactor > 0.75)
    const fairyDim = 1.0 - smoothstep(0.75, 0.96, tf);
    const fairyPeak = THREE.MathUtils.lerp(0.50, 2.75, fairyDim);
    const fairyBase = THREE.MathUtils.lerp(0.35, 1.35, fairyDim);

    for (let i = 0; i < bulbData.length; i++) {
      const b = bulbData[i];
      const wave = 0.5 + 0.5 * Math.sin(T * b.speed + b.phase);
      const intensity = THREE.MathUtils.lerp(fairyBase, fairyPeak, wave);
      tmpColor.copy(b.baseColor).multiplyScalar(intensity);
      bulbInst.setColorAt(i, tmpColor);
    }
    if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;

    // 2. Floating luminous 3D hearts: bob, gentle turn, warm ruby/rose inner glow pulse
    const heartGlowDim = 1.0 - smoothstep(0.72, 0.95, tf);
    const auraFade = 1.0 - smoothstep(0.60, 0.85, tf);

    for (let i = 0; i < floatingHearts.length; i++) {
      const fh = floatingHearts[i];
      const bob = Math.sin(T * fh.bobSpeed + fh.phase) * fh.bobAmp;
      fh.pivot.position.y = fh.baseY + bob;

      fh.mesh.rotation.y = fh.baseRotY + Math.sin(T * fh.turnSpeed + fh.phase) * 0.65 + T * 0.22;
      fh.mesh.rotation.z = Math.sin(T * 0.72 + fh.phase * 1.3) * 0.08;
      fh.mesh.rotation.x = Math.cos(T * 0.58 + fh.phase) * 0.05;

      const pulse = 0.78 + 0.32 * Math.sin(T * fh.pulseSpeed + fh.phase);
      fh.mat.emissiveIntensity = fh.baseEmissive * pulse * (0.28 + 0.72 * heartGlowDim);

      const auraOpacity = 0.38 * pulse * auraFade;
      fh.auraMat.opacity = auraOpacity;
      fh.aura.visible = auraOpacity > 0.01;
    }

    // 3. Rising warm-gold heart sparkle motes (fade cleanly when topFactor > 0.72)
    const moteAlpha = 1.0 - smoothstep(0.55, 0.74, tf);
    moteMat.uniforms.uTime.value = T;
    moteMat.uniforms.uOpacity.value = moteAlpha;
    sparkleMotes.visible = moteAlpha > 0.005;
  }

  update(0, 0);

  return { group, update };
}
