import * as THREE from 'three';
import { encodeQR, TARGET_URL } from './qr-encoder.js';

function createFallbackRng(seed = 20261225) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// Compute 5-tier scalloped Christmas Pine Tree height profile for (x, z) inside r <= 2.40.
// Uses radial scalloped pine-tier steps + 8-lobe organic branch modulation so every
// side silhouette reads unmistakably as a lush tiered Christmas spruce, not a flat pyramid.
function computeTreeProfile(x, z, treePeakY) {
  const r = Math.hypot(x, z);
  if (r < 1e-4) {
    return { height: treePeakY, tier: 4, tierLocal: 0 };
  }

  const theta = Math.atan2(z, x);
  const lobe8 = Math.cos(8 * theta + 0.35);
  const lobe5 = Math.sin(5 * theta - 0.55);
  const branchMod = 1.0 + 0.058 * lobe8 + 0.022 * lobe5;
  const rEff = r / branchMod;

  let h;
  let tier;
  let tierLocal;

  if (rEff < 0.48) {
    // Tier 4: Spire Crown
    tier = 4;
    tierLocal = rEff / 0.48;
    h = treePeakY - 0.68 * Math.pow(tierLocal, 0.86);
  } else if (rEff < 0.96) {
    // Tier 3: Upper Boughs
    tier = 3;
    tierLocal = (rEff - 0.48) / 0.48;
    h = 2.66 - 0.54 * Math.pow(tierLocal, 0.82);
  } else if (rEff < 1.44) {
    // Tier 2: Mid Boughs
    tier = 2;
    tierLocal = (rEff - 0.96) / 0.48;
    h = 2.00 - 0.52 * Math.pow(tierLocal, 0.82);
  } else if (rEff < 1.92) {
    // Tier 1: Lower-Mid Boughs
    tier = 1;
    tierLocal = (rEff - 1.44) / 0.48;
    h = 1.36 - 0.48 * Math.pow(tierLocal, 0.84);
  } else {
    // Tier 0: Lush Base Skirt
    tier = 0;
    tierLocal = Math.min(1.0, (rEff - 1.92) / 0.56);
    h = 0.78 - 0.36 * Math.pow(tierLocal, 0.86);
  }

  // Gentle organic bough swell along the 8 branch ridges
  const ridgeLift = 0.045 * lobe8 * (1.0 - Math.min(1.0, r / 2.65));
  const height = Math.max(0.38, Math.min(treePeakY - 0.08, h + ridgeLift));
  return { height, tier, tierLocal };
}

// Create merged BufferGeometry for vertical side walls of QR columns (4 faces per column).
// Includes custom attributes: aIsDark, aIsTree, aIsFinder, aTier, aColHeight, aSeed.
function buildColumnSideGeometry(columns, moduleSize) {
  const half = moduleSize * 0.5;
  const count = columns.length;
  const vertsPerCol = 16; // 4 faces * 4 verts
  const idxPerCol = 24;   // 4 faces * 2 tris * 3 indices

  const positions = new Float32Array(count * vertsPerCol * 3);
  const normals = new Float32Array(count * vertsPerCol * 3);
  const uvs = new Float32Array(count * vertsPerCol * 2);
  const aIsDark = new Float32Array(count * vertsPerCol);
  const aIsTree = new Float32Array(count * vertsPerCol);
  const aIsFinder = new Float32Array(count * vertsPerCol);
  const aTier = new Float32Array(count * vertsPerCol);
  const aColHeight = new Float32Array(count * vertsPerCol);
  const aSeed = new Float32Array(count * vertsPerCol);
  const indices = new Uint32Array(count * idxPerCol);

  // 4 vertical side faces: +Z, -Z, +X, -X (CCW outward winding)
  const faceDefs = [
    { n: [0, 0, 1], c: [[-1, 1], [1, 1], [1, 1], [-1, 1]], flip: false },
    { n: [0, 0, -1], c: [[1, -1], [-1, -1], [-1, -1], [1, -1]], flip: false },
    { n: [1, 0, 0], c: [[1, 1], [1, -1], [1, -1], [1, 1]], flip: false },
    { n: [-1, 0, 0], c: [[-1, -1], [-1, 1], [-1, 1], [-1, -1]], flip: false },
  ];

  let vCursor = 0;
  let iCursor = 0;

  for (let ci = 0; ci < count; ci++) {
    const col = columns[ci];
    const { x, z, h, isDark, isTree, isFinder, tier, seed } = col;

    for (let f = 0; f < 4; f++) {
      const fd = faceDefs[f];
      const baseV = vCursor;
      const ys = [0, 0, h, h];
      const us = [0, 1, 1, 0];
      const vs = [0, 0, 1, 1];

      for (let k = 0; k < 4; k++) {
        const vx = x + fd.c[k][0] * half;
        const vz = z + fd.c[k][1] * half;
        const vy = ys[k];

        positions[vCursor * 3] = vx;
        positions[vCursor * 3 + 1] = vy;
        positions[vCursor * 3 + 2] = vz;

        normals[vCursor * 3] = fd.n[0];
        normals[vCursor * 3 + 1] = fd.n[1];
        normals[vCursor * 3 + 2] = fd.n[2];

        uvs[vCursor * 2] = us[k];
        uvs[vCursor * 2 + 1] = vs[k];

        aIsDark[vCursor] = isDark ? 1 : 0;
        aIsTree[vCursor] = isTree ? 1 : 0;
        aIsFinder[vCursor] = isFinder ? 1 : 0;
        aTier[vCursor] = tier;
        aColHeight[vCursor] = h;
        aSeed[vCursor] = seed;
        vCursor++;
      }

      indices[iCursor++] = baseV;
      indices[iCursor++] = baseV + 1;
      indices[iCursor++] = baseV + 2;
      indices[iCursor++] = baseV;
      indices[iCursor++] = baseV + 2;
      indices[iCursor++] = baseV + 3;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('aIsDark', new THREE.BufferAttribute(aIsDark, 1));
  geom.setAttribute('aIsTree', new THREE.BufferAttribute(aIsTree, 1));
  geom.setAttribute('aIsFinder', new THREE.BufferAttribute(aIsFinder, 1));
  geom.setAttribute('aTier', new THREE.BufferAttribute(aTier, 1));
  geom.setAttribute('aColHeight', new THREE.BufferAttribute(aColHeight, 1));
  geom.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

// Create merged BufferGeometry for +Y top caps of all raised QR modules.
// Slight micro-overlap (0.5015) prevents subpixel hairline gaps between adjacent dark/light cells.
function buildTopCapGeometry(columns, moduleSize) {
  const half = moduleSize * 0.5015;
  const count = columns.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const aIsDark = new Float32Array(count * 4);
  const aIsTree = new Float32Array(count * 4);
  const aIsFinder = new Float32Array(count * 4);
  const aSeed = new Float32Array(count * 4);
  const indices = new Uint32Array(count * 6);

  // +Y quad CCW viewed from above (+Y looking toward -Y): (-x,+z), (+x,+z), (+x,-z), (-x,-z)
  const corners = [
    [-1, 1, 0, 0],
    [1, 1, 1, 0],
    [1, -1, 1, 1],
    [-1, -1, 0, 1],
  ];

  let vCursor = 0;
  let iCursor = 0;

  for (let ci = 0; ci < count; ci++) {
    const col = columns[ci];
    const baseV = vCursor;
    for (let k = 0; k < 4; k++) {
      positions[vCursor * 3] = col.x + corners[k][0] * half;
      positions[vCursor * 3 + 1] = col.h;
      positions[vCursor * 3 + 2] = col.z + corners[k][1] * half;

      normals[vCursor * 3] = 0;
      normals[vCursor * 3 + 1] = 1;
      normals[vCursor * 3 + 2] = 0;

      uvs[vCursor * 2] = corners[k][2];
      uvs[vCursor * 2 + 1] = corners[k][3];

      aIsDark[vCursor] = col.isDark ? 1 : 0;
      aIsTree[vCursor] = col.isTree ? 1 : 0;
      aIsFinder[vCursor] = col.isFinder ? 1 : 0;
      aSeed[vCursor] = col.seed;
      vCursor++;
    }

    indices[iCursor++] = baseV;
    indices[iCursor++] = baseV + 1;
    indices[iCursor++] = baseV + 2;
    indices[iCursor++] = baseV;
    indices[iCursor++] = baseV + 2;
    indices[iCursor++] = baseV + 3;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('aIsDark', new THREE.BufferAttribute(aIsDark, 1));
  geom.setAttribute('aIsTree', new THREE.BufferAttribute(aIsTree, 1));
  geom.setAttribute('aIsFinder', new THREE.BufferAttribute(aIsFinder, 1));
  geom.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

// Sculpted multi-frond evergreen pine bough tuft geometry (5 fanned angled needle sprigs
// with rich evergreen-to-frosted-tip vertex colors) pointing along +Z and gently drooping.
function createPineFringeGeometry() {
  const posList = [];
  const colList = [];
  const idxList = [];

  const sprigs = [
    // [yaw, pitch, length, width, thickness, yOff, snowTip]
    [0.0, -0.34, 0.43, 0.175, 0.068, 0.0, 0.24],
    [-0.45, -0.28, 0.37, 0.152, 0.058, -0.012, 0.16],
    [0.45, -0.28, 0.37, 0.152, 0.058, -0.012, 0.16],
    [-0.22, -0.09, 0.33, 0.135, 0.052, 0.038, 0.45],
    [0.22, -0.09, 0.33, 0.135, 0.052, 0.038, 0.45],
  ];

  const baseColor = new THREE.Color(0x0a341b);
  const midColor = new THREE.Color(0x196838);
  const tipPine = new THREE.Color(0x2a884d);
  const snowColor = new THREE.Color(0xe6f2ff);
  const tmpColor = new THREE.Color();

  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const vec = new THREE.Vector3();

  for (const [yaw, pitch, len, wid, thick, yOff, snowTip] of sprigs) {
    euler.set(pitch, yaw, 0, 'YXZ');
    quat.setFromEuler(euler);

    // Sculpted 3D faceted diamond pine needle sprig (6 vertices: base, 4 mid-ring, sharp tip)
    const localPts = [
      [0, 0, -0.03],                      // 0: root
      [-wid * 0.5, 0, len * 0.42],        // 1: left flank
      [0, thick, len * 0.38],             // 2: upper ridge
      [wid * 0.5, 0, len * 0.42],         // 3: right flank
      [0, -thick * 0.65, len * 0.42],     // 4: underside keel
      [0, -0.025, len],                   // 5: tapered tip
    ];

    const vStart = posList.length / 3;
    for (let i = 0; i < localPts.length; i++) {
      vec.set(localPts[i][0], localPts[i][1], localPts[i][2]).applyQuaternion(quat);
      posList.push(vec.x, vec.y + yOff, vec.z);

      if (i === 0) {
        tmpColor.copy(baseColor);
      } else if (i === 2) {
        tmpColor.copy(midColor).lerp(snowColor, snowTip * 0.48);
      } else if (i === 4) {
        tmpColor.copy(baseColor).multiplyScalar(0.85);
      } else if (i === 5) {
        tmpColor.copy(tipPine).lerp(snowColor, snowTip * 0.65);
      } else {
        tmpColor.copy(midColor);
      }
      colList.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }

    // 8 triangular facets around the diamond sprig (CCW outward)
    const tris = [
      [0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4],
      [5, 1, 2], [5, 2, 3], [5, 3, 4], [5, 4, 1],
    ];
    for (const [a, b, c] of tris) {
      idxList.push(vStart + a, vStart + b, vStart + c);
    }
  }

  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(posList, 3));
  raw.setAttribute('color', new THREE.Float32BufferAttribute(colList, 3));
  raw.setIndex(idxList);
  const nonIndexed = raw.toNonIndexed();
  raw.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

// Create a jewelry-grade faceted 3D 5-point Christmas Star geometry (raised diamond
// ridges on both +Z and -Z faces so it sparkles cleanly from all 360° angles).
function createFacetedStarGeometry(outerR = 0.36, innerR = 0.145, depth = 0.115) {
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    ring.push([Math.cos(angle) * r, Math.sin(angle) * r, 0]);
  }
  const frontApex = [0, 0, depth];
  const backApex = [0, 0, -depth];

  const pos = [];
  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  for (let i = 0; i < 10; i++) {
    const next = (i + 1) % 10;
    // Front (+Z) facet
    pushTri(frontApex, ring[i], ring[next]);
    // Back (-Z) facet
    pushTri(backApex, ring[next], ring[i]);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.computeVertexNormals();
  return geom;
}

// Procedural warm radial golden halo texture for the apex star
function createStarHaloTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 248, 212, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 214, 108, 0.72)');
  grad.addColorStop(0.55, 'rgba(255, 172, 54, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 140, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle 4-ray diamond flare
  ctx.save();
  ctx.translate(cx, cx);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    const rg = ctx.createLinearGradient(-cx, 0, cx, 0);
    rg.addColorStop(0.0, 'rgba(255, 232, 160, 0)');
    rg.addColorStop(0.5, i % 2 === 0 ? 'rgba(255, 245, 205, 0.42)' : 'rgba(255, 224, 140, 0.20)');
    rg.addColorStop(1.0, 'rgba(255, 232, 160, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(-cx, -2.5, size, 5);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the 3D Optical-Illusion Christmas Tree QR Sculpture directly from encodeQR(url, "M").
 * @param {object} [opts]
 * @param {string} [opts.url=TARGET_URL]
 * @param {()=>number} [opts.rng]
 */
export function createQrSculpture({ url = TARGET_URL, rng } = {}) {
  const rand = typeof rng === 'function' ? rng : createFallbackRng(20261225);
  const qr = encodeQR(url, 'M');

  const qrSize = qr.size;          // 29 for TARGET_URL (Version 3-M)
  const moduleSize = 0.24;
  const qrHalfSpan = Math.round(((qrSize * moduleSize) / 2) * 1000) / 1000;       // 3.48
  const quietHalfSpan = Math.round((qrHalfSpan + 4 * moduleSize) * 1000) / 1000;  // 4.44
  const treePeakY = 3.45;
  const treeRadiusLimit = 2.40;

  const group = new THREE.Group();
  group.name = 'QrChristmasSculpture';

  // Shared reactive uniforms driven purely by (T, topFactor)
  const sharedUniforms = {
    uTopFactor: { value: 0.0 },
    uHeightScale: { value: 1.0 },
    uTime: { value: 0.0 },
    uDecorScale: { value: 1.0 },
  };

  // Helper: protect all three 7x7 finder patterns + their 1-module white separators
  const isFinderProtected = (r, c) =>
    (r <= 7 && c <= 7) ||
    (r <= 7 && c >= qrSize - 8) ||
    (r >= qrSize - 8 && c <= 7);

  // Classify every QR module into Tree columns vs Outer raised dark modules
  const raisedColumns = [];
  const halfIndex = (qrSize - 1) / 2;

  for (let row = 0; row < qrSize; row++) {
    for (let col = 0; col < qrSize; col++) {
      const x = (col - halfIndex) * moduleSize;
      const z = (row - halfIndex) * moduleSize;
      const r = Math.hypot(x, z);
      const isDark = qr.modules[row][col];
      const isFinder = qr.isFinder[row][col];
      const seed = rand();

      if (!isFinderProtected(row, col) && r <= treeRadiusLimit) {
        // Central 5-tier Christmas Tree: BOTH dark and light modules rise!
        const prof = computeTreeProfile(x, z, treePeakY);
        raisedColumns.push({
          row,
          col,
          x,
          z,
          r,
          h: prof.height,
          tier: prof.tier,
          isDark,
          isTree: true,
          isFinder: false,
          seed,
        });
      } else if (isDark) {
        // Outer dark QR modules (Finder patterns rise to 0.24; others to 0.13)
        raisedColumns.push({
          row,
          col,
          x,
          z,
          r,
          h: isFinder ? 0.24 : 0.13,
          tier: 0,
          isDark: true,
          isTree: false,
          isFinder,
          seed,
        });
      }
      // Outer light modules sit flush at y = 0.0 on the snow-white quiet-zone base plate
    }
  }

  // ---------------------------------------------------------------------------
  // 1. PURE SNOW-WHITE QUIET-ZONE BASE PLATE ([-4.44, +4.44], top at y = 0.0)
  // ---------------------------------------------------------------------------
  const plateSpan = quietHalfSpan * 2; // 8.88
  const plateThickness = 0.16;
  const plateGeo = new THREE.BoxGeometry(plateSpan, plateThickness, plateSpan);

  const plateMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe5edf5),
    roughness: 0.90,
    metalness: 0.01,
    fog: false,
  });
  plateMat.customProgramCacheKey = () => 'qr-quiet-base-plate-v1';
  plateMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTopFactor = sharedUniforms.uTopFactor;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vPlateLocalPos;
         varying vec3 vPlateLocalNormal;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vPlateLocalPos = position;
         vPlateLocalNormal = normal;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTopFactor;
         varying vec3 vPlateLocalPos;
         varying vec3 vPlateLocalNormal;`
      )
      .replace(
        '#include <opaque_fragment>',
        `// Subtle warm champagne-gold frosted trim on outer vertical edge of base slab in 3D view
         float isTopFace = smoothstep(0.5, 0.9, vPlateLocalNormal.y);
         vec3 sideTrim = mix(vec3(0.42, 0.34, 0.22), vec3(0.74, 0.62, 0.42), smoothstep(-0.08, 0.08, vPlateLocalPos.y));
         outgoingLight = mix(sideTrim * 0.72 + outgoingLight * 0.35, outgoingLight, isTopFace);

         // In top-down QR scan mode, override top plate to pure shadowless unlit snow white
         // matching the light tree module caps identically (zero shadow darkening, >18:1 contrast!)
         float qrPureMix = smoothstep(0.38, 0.88, uTopFactor) * isTopFace;
         vec3 pureQrWhite = vec3(1.48, 1.51, 1.55);
         outgoingLight = mix(outgoingLight, pureQrWhite, qrPureMix);
         #include <opaque_fragment>`
      );
  };

  const basePlate = new THREE.Mesh(plateGeo, plateMat);
  basePlate.position.set(0, -plateThickness * 0.5, 0);
  basePlate.receiveShadow = true;
  basePlate.castShadow = false;
  basePlate.name = 'QrQuietZonePlate';
  group.add(basePlate);

  // ---------------------------------------------------------------------------
  // 2. COLUMN VERTICAL SIDE WALLS (Lush Pine Greens + Ribbon Finder Walls)
  // ---------------------------------------------------------------------------
  const sideGeo = buildColumnSideGeometry(raisedColumns, moduleSize);
  const sideMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.14,
    fog: false,
  });
  sideMat.customProgramCacheKey = () => 'qr-column-sides-v1';
  sideMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTopFactor = sharedUniforms.uTopFactor;
    shader.uniforms.uHeightScale = sharedUniforms.uHeightScale;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uHeightScale;
         attribute float aIsDark;
         attribute float aIsTree;
         attribute float aIsFinder;
         attribute float aTier;
         attribute float aColHeight;
         attribute float aSeed;
         varying float vIsDark;
         varying float vIsTree;
         varying float vIsFinder;
         varying float vTier;
         varying float vColHeight;
         varying float vSeed;
         varying vec2 vSideUv;
         varying vec3 vSideWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y = max(transformed.y * uHeightScale, step(0.001, position.y) * 0.006);
         vIsDark = aIsDark;
         vIsTree = aIsTree;
         vIsFinder = aIsFinder;
         vTier = aTier;
         vColHeight = aColHeight;
         vSeed = aSeed;
         vSideUv = uv;
         vSideWorldPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTopFactor;
         varying float vIsDark;
         varying float vIsTree;
         varying float vIsFinder;
         varying float vTier;
         varying float vColHeight;
         varying float vSeed;
         varying vec2 vSideUv;
         varying vec3 vSideWorldPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float vy = vSideUv.y;
         float vx = vSideUv.x;

         // Procedural pine needle diagonal striations & bough depth shading
         float needleA = sin((vSideWorldPos.y * 26.0 + vx * 14.0 + vSeed * 19.0));
         float needleB = cos((vSideWorldPos.y * 42.0 - vx * 18.0 + vSeed * 31.0));
         float needleTex = 0.5 + 0.30 * needleA + 0.20 * needleB;

         // Lush pine palette: deep spruce shadow at base -> rich pine green mid -> lively emerald tips
         vec3 pineDeep = vec3(0.014, 0.095, 0.042);
         vec3 pineMid  = vec3(0.028, 0.205, 0.088);
         vec3 pineTip  = vec3(0.062, 0.335, 0.145);
         float tierLift = vTier * 0.055;
         vec3 treeCol = mix(pineDeep, pineMid, smoothstep(0.0, 0.65, vy));
         treeCol = mix(treeCol, pineTip, smoothstep(0.62, 1.0, vy) * (0.65 + 0.35 * needleTex));
         treeCol *= (0.86 + 0.24 * needleTex + tierLift);

         // Subtle frosted pine rim right under the upper edge of light tree ledges
         float snowRim = smoothstep(0.89, 0.99, vy) * (1.0 - vIsDark) * 0.24;
         treeCol = mix(treeCol, vec3(0.46, 0.62, 0.56), snowRim);

         // Corner 7x7 Finder walls: festive holiday wrapped ribbon styling (crimson + gold + emerald)
         vec3 finderCrimson = vec3(0.46, 0.032, 0.065);
         vec3 finderEmerald = vec3(0.032, 0.22, 0.105);
         vec3 finderGold    = vec3(0.76, 0.54, 0.16);
         float goldStripe = smoothstep(0.34, 0.44, vy) * (1.0 - smoothstep(0.56, 0.66, vy));
         vec3 finderCol = mix(finderCrimson, finderEmerald, smoothstep(0.68, 0.88, vy));
         finderCol = mix(finderCol, finderGold, goldStripe * 0.92);

         // Outer dark QR module bevels: deep pine-charcoal to warm brushed champagne-gold top lip
         vec3 outerBase = vec3(0.045, 0.105, 0.072);
         vec3 outerGold = vec3(0.62, 0.45, 0.18);
         vec3 outerCol = mix(outerBase, outerGold, smoothstep(0.52, 0.96, vy) * 0.72);

         vec3 chosen = mix(mix(outerCol, finderCol, vIsFinder), treeCol, vIsTree);
         diffuseColor.rgb = chosen;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Make gold ribbon strips slightly shinier, pine needles softly matte
         float isGoldBand = vIsFinder * smoothstep(0.36, 0.46, vSideUv.y) * (1.0 - smoothstep(0.54, 0.64, vSideUv.y));
         roughnessFactor = mix(0.78, 0.28, isGoldBand + (1.0 - vIsTree) * 0.28);`
      )
      .replace(
        '#include <opaque_fragment>',
        `// When tilting almost straight overhead into QR scan mode (topFactor > 0.76),
         // blend the tiny remaining side wall to match its own module's exact B&W polarity
         // so even 10-degree off-axis scanning has ZERO dark-green bleed onto white cells!
         float sideQrMix = smoothstep(0.76, 0.95, uTopFactor);
         vec3 sidePure = mix(vec3(1.48, 1.51, 1.55), vec3(0.001, 0.0014, 0.002), vIsDark);
         outgoingLight = mix(outgoingLight, sidePure, sideQrMix);
         #include <opaque_fragment>`
      );
  };

  const columnSides = new THREE.Mesh(sideGeo, sideMat);
  columnSides.castShadow = true;
  columnSides.receiveShadow = true;
  columnSides.name = 'QrColumnSides';
  group.add(columnSides);

  // ---------------------------------------------------------------------------
  // 3. TOP HORIZONTAL CAPS (+Y) — Dual-Mode Optical Illusion Shader!
  //    Side view (topFactor=0): Snow-dusted pine boughs + deep pine shadow tops.
  //    Top view  (topFactor=1): Pure unlit obsidian #05070a vs snow white #ffffff.
  // ---------------------------------------------------------------------------
  const topCapGeo = buildTopCapGeometry(raisedColumns, moduleSize);
  const topCapMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.04,
    fog: false,
  });
  topCapMat.customProgramCacheKey = () => 'qr-top-caps-v1';
  topCapMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTopFactor = sharedUniforms.uTopFactor;
    shader.uniforms.uHeightScale = sharedUniforms.uHeightScale;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uHeightScale;
         attribute float aIsDark;
         attribute float aIsTree;
         attribute float aIsFinder;
         attribute float aSeed;
         varying float vIsDark;
         varying float vIsTree;
         varying float vIsFinder;
         varying float vSeed;
         varying vec2 vCapUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y = max(position.y * uHeightScale, 0.006);
         vIsDark = aIsDark;
         vIsTree = aIsTree;
         vIsFinder = aIsFinder;
         vSeed = aSeed;
         vCapUv = uv;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTopFactor;
         varying float vIsDark;
         varying float vIsTree;
         varying float vIsFinder;
         varying float vSeed;
         varying vec2 vCapUv;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Side view (topFactor = 0):
         // Light tree ledges -> soft frosted snow-pine (#cfe2da..#dcebe6 in sRGB) so the
         // 3D tree reads as a cohesive snow-dusted evergreen (zero stark pixelated squares
         // and safely below bloom threshold!), while STILL snapping to pure #ffffff at topFactor->1.
         // Dark tree tops -> deep pine-forest shadow (#0b2b18) with subtle sculptural QR hint.
         // Outer dark / finder tops -> sleek obsidian-pine (#0d1614).
         vec3 frostedSnowPine = mix(vec3(0.36, 0.49, 0.44), vec3(0.46, 0.59, 0.55), vSeed * 0.65);
         vec3 darkPineTop     = vec3(0.014, 0.075, 0.036);
         vec3 outerDarkTop    = vec3(0.016, 0.024, 0.026);
         vec3 finderDarkTop   = vec3(0.012, 0.018, 0.022);

         vec3 darkSideCol = mix(mix(outerDarkTop, finderDarkTop, vIsFinder), darkPineTop, vIsTree);
         vec3 sideAlbedo = mix(frostedSnowPine, darkSideCol, vIsDark);
         diffuseColor.rgb = sideAlbedo;`
      )
      .replace(
        '#include <opaque_fragment>',
        `// Top-down QR scan mode (topFactor -> 1.0):
         // Smoothly transition to pure razor-sharp unlit obsidian #05070a vs pure snow white #ffffff
         // bypassing shadow attenuation & specular glare completely (>18:1 contrast!).
         float qrMix = smoothstep(0.34, 0.86, uTopFactor);
         vec3 pureDark  = vec3(0.001, 0.0014, 0.0020);
         vec3 pureWhite = vec3(1.48, 1.51, 1.55);
         vec3 qrTarget  = mix(pureWhite, pureDark, vIsDark);
         outgoingLight = mix(outgoingLight, qrTarget, qrMix);
         #include <opaque_fragment>`
      );
  };

  const topCaps = new THREE.Mesh(topCapGeo, topCapMat);
  topCaps.castShadow = false;
  topCaps.receiveShadow = true;
  topCaps.name = 'QrTopCaps';
  group.add(topCaps);

  // ---------------------------------------------------------------------------
  // 4. TREE DECORATIONS GROUP (Pine Fringes, Ornaments, Gold Garlands,
  //    Twinkling Fairy Lights, & Radiant 5-Point Golden Star)
  //    CRITICAL: Smoothly scales down & sets visible = false when topFactor > 0.78
  //    so top-down QR scanning has ZERO occlusion!
  // ---------------------------------------------------------------------------
  const treeDecorGroup = new THREE.Group();
  treeDecorGroup.name = 'TreeDecorations';
  group.add(treeDecorGroup);

  const dummy = new THREE.Object3D();

  // --- 4A. Sculpted Evergreen Pine Fringe Boughs along all 5 Tier Rims ---
  const fringeGeo = createPineFringeGeometry();
  const fringeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
    fog: false,
  });

  const fringeTiers = [
    // [radius, yBase, count, scaleMin, scaleMax, pitchTilt]
    [2.16, 0.44, 48, 0.98, 1.24, 0.06],
    [1.96, 0.68, 36, 0.86, 1.08, 0.04],
    [1.76, 0.94, 42, 0.94, 1.18, 0.04],
    [1.52, 1.22, 32, 0.84, 1.06, 0.02],
    [1.30, 1.54, 36, 0.88, 1.12, 0.02],
    [1.06, 1.84, 28, 0.80, 1.00, 0.0],
    [0.84, 2.16, 28, 0.78, 0.98, 0.0],
    [0.62, 2.48, 22, 0.70, 0.88, -0.04],
    [0.42, 2.80, 20, 0.66, 0.84, -0.06],
    [0.20, 3.16, 16, 0.50, 0.66, -0.14],
    [0.09, 3.36, 10, 0.36, 0.48, -0.26],
  ];

  const totalFringes = fringeTiers.reduce((acc, t) => acc + t[2], 0);
  const fringeMesh = new THREE.InstancedMesh(fringeGeo, fringeMat, totalFringes);
  fringeMesh.castShadow = true;
  fringeMesh.receiveShadow = true;
  fringeMesh.name = 'PineFringeBoughs';

  let fi = 0;
  for (let ti = 0; ti < fringeTiers.length; ti++) {
    const [rad, yBase, count, sMin, sMax, pitchTilt] = fringeTiers[ti];
    for (let k = 0; k < count; k++) {
      const baseAngle = (k / count) * Math.PI * 2 + ti * 0.41;
      const jitterA = (rand() - 0.5) * (Math.PI / count) * 0.65;
      const theta = baseAngle + jitterA;
      const lobe = 1.0 + 0.055 * Math.cos(8 * theta + 0.35);
      const rActual = rad * lobe;
      const px = Math.cos(theta) * rActual;
      const pz = Math.sin(theta) * rActual;
      const py = yBase + (rand() - 0.5) * 0.11 + 0.03 * Math.cos(8 * theta + 0.35);
      const sc = sMin + rand() * (sMax - sMin);

      dummy.position.set(px, py, pz);
      // Point local +Z radially outward
      dummy.rotation.set(pitchTilt + (rand() - 0.5) * 0.14, Math.atan2(px, pz), (rand() - 0.5) * 0.16);
      dummy.scale.set(sc, sc * (0.9 + rand() * 0.25), sc);
      dummy.updateMatrix();
      fringeMesh.setMatrixAt(fi++, dummy.matrix);
    }
  }
  fringeMesh.instanceMatrix.needsUpdate = true;
  treeDecorGroup.add(fringeMesh);

  // --- 4B. Glossy Holiday Mini Ornaments (Red, Champagne Gold, Pearl, Emerald) ---
  const ornamentTiers = [
    // [radius, yCenter, count, ballR]
    [2.26, 0.56, 22, 0.088],
    [1.82, 1.06, 19, 0.082],
    [1.36, 1.66, 16, 0.076],
    [0.90, 2.28, 13, 0.068],
    [0.48, 2.86, 9, 0.060],
  ];
  const totalOrnaments = ornamentTiers.reduce((acc, t) => acc + t[2], 0);
  const ballGeo = new THREE.SphereGeometry(1, 16, 12);
  const ballMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.80,
    fog: false,
  });
  const capGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.34, 8);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xf0c250,
    roughness: 0.22,
    metalness: 0.92,
    fog: false,
  });

  const ornamentBalls = new THREE.InstancedMesh(ballGeo, ballMat, totalOrnaments);
  const ornamentCaps = new THREE.InstancedMesh(capGeo, capMat, totalOrnaments);
  ornamentBalls.castShadow = false;
  ornamentBalls.name = 'TreeOrnaments';

  const ornamentPalette = [
    new THREE.Color(0xd61c2e), // Classic glossy crimson
    new THREE.Color(0xf2bf49), // Champagne gold
    new THREE.Color(0xd61c2e), // Extra crimson weight
    new THREE.Color(0xfdf2dc), // Warm pearl cream
    new THREE.Color(0xe66a5c), // Rose-copper holiday bauble
    new THREE.Color(0x169c54), // Jewel emerald
  ];

  let oi = 0;
  for (let ti = 0; ti < ornamentTiers.length; ti++) {
    const [rad, yC, count, ballR] = ornamentTiers[ti];
    for (let k = 0; k < count; k++) {
      const theta = (k / count) * Math.PI * 2 + ti * 0.72 + (rand() - 0.5) * 0.14;
      const lobe = 1.0 + 0.055 * Math.cos(8 * theta + 0.35);
      const rActual = rad * lobe;
      const px = Math.cos(theta) * rActual;
      const pz = Math.sin(theta) * rActual;
      const py = yC + (rand() - 0.5) * 0.14;
      const rr = ballR * (0.86 + rand() * 0.28);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, theta, 0);
      dummy.scale.setScalar(rr);
      dummy.updateMatrix();
      ornamentBalls.setMatrixAt(oi, dummy.matrix);

      const c = ornamentPalette[(oi + Math.floor(rand() * 2)) % ornamentPalette.length];
      ornamentBalls.setColorAt(oi, c);

      dummy.position.set(px, py + rr * 0.96, pz);
      dummy.scale.setScalar(rr);
      dummy.updateMatrix();
      ornamentCaps.setMatrixAt(oi, dummy.matrix);
      oi++;
    }
  }
  ornamentBalls.instanceMatrix.needsUpdate = true;
  if (ornamentBalls.instanceColor) ornamentBalls.instanceColor.needsUpdate = true;
  ornamentCaps.instanceMatrix.needsUpdate = true;
  treeDecorGroup.add(ornamentBalls, ornamentCaps);

  // --- 4C. Draped Champagne-Gold Scalloped Garlands wrapping the 4 Lower Tiers ---
  const garlandMat = new THREE.MeshStandardMaterial({
    color: 0xeec155,
    emissive: 0x3a2404,
    emissiveIntensity: 0.28,
    roughness: 0.24,
    metalness: 0.90,
    fog: false,
  });

  const garlandRings = [
    // [radius, yHigh, sag, swags, tubeR]
    [2.24, 0.74, 0.20, 8, 0.022],
    [1.80, 1.28, 0.18, 8, 0.020],
    [1.34, 1.88, 0.16, 8, 0.018],
    [0.88, 2.48, 0.13, 6, 0.016],
  ];

  for (let gi = 0; gi < garlandRings.length; gi++) {
    const [rad, yHigh, sag, swags, tubeR] = garlandRings[gi];
    const pts = [];
    const segs = swags * 8;
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const theta = t * Math.PI * 2 + gi * 0.25;
      const swagPhase = (t * swags) % 1;
      const catenary = Math.sin(swagPhase * Math.PI); // 0 at ridge pin, 1 at lowest dip
      const lobe = 1.0 + 0.055 * Math.cos(8 * theta + 0.35);
      const rLoop = (rad + 0.03 * catenary) * lobe;
      pts.push(new THREE.Vector3(Math.cos(theta) * rLoop, yHigh - sag * catenary, Math.sin(theta) * rLoop));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const tubeGeo = new THREE.TubeGeometry(curve, segs * 2, tubeR, 6, true);
    const garlandMesh = new THREE.Mesh(tubeGeo, garlandMat);
    garlandMesh.name = `GoldGarland_${gi}`;
    treeDecorGroup.add(garlandMesh);
  }

  // --- 4D. Twinkling Warm-Gold / Amber / Ruby Fairy-Light LEDs ---
  const fairyCount = 132;
  const fairyGeo = new THREE.SphereGeometry(0.036, 10, 8);
  const fairyPhases = new Float32Array(fairyCount);
  const fairySpeeds = new Float32Array(fairyCount);

  const fairyMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    fog: false,
  });
  fairyMat.customProgramCacheKey = () => 'qr-tree-fairy-leds-v1';
  fairyMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uDecorScale = sharedUniforms.uDecorScale;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute float aPhase;
         attribute float aSpeed;
         varying float vPhase;
         varying float vSpeed;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vPhase = aPhase;
         vSpeed = aSpeed;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uDecorScale;
         varying float vPhase;
         varying float vSpeed;`
      )
      .replace(
        '#include <opaque_fragment>',
        `float pulse = 0.52 + 0.48 * sin(uTime * vSpeed + vPhase);
         float sparkle = pow(pulse, 1.45);
         // Strong HDR radiance (1.75..3.25) catches the calibrated ~1.4 bloom threshold cleanly
         outgoingLight *= (1.75 + 1.50 * sparkle) * uDecorScale;
         #include <opaque_fragment>`
      );
  };

  const fairyColors = [
    new THREE.Color(0xffe188), // Warm fairy gold
    new THREE.Color(0xffc04d), // Cozy candle amber
    new THREE.Color(0xfff4d0), // Warm ivory starlight
    new THREE.Color(0xffe188), // Extra gold weight
    new THREE.Color(0xff5a54), // Festive ruby accent
  ];

  const fairyMesh = new THREE.InstancedMesh(fairyGeo, fairyMat, fairyCount);
  fairyMesh.name = 'TreeFairyLights';

  // Arrange lights along 2 graceful rising holiday spiral strands around all 5 tiers
  for (let i = 0; i < fairyCount; i++) {
    const strand = i % 2;
    const u = i / (fairyCount - 1); // 0 at bottom skirt -> 1 near spire
    const theta = u * Math.PI * 10.5 + strand * Math.PI + (rand() - 0.5) * 0.16;
    const baseR = THREE.MathUtils.lerp(2.26, 0.24, Math.pow(u, 0.94));
    const lobe = 1.0 + 0.055 * Math.cos(8 * theta + 0.35);
    const rLed = baseR * lobe;
    const py = THREE.MathUtils.lerp(0.46, 3.24, u) + Math.sin(u * Math.PI * 14) * 0.04;

    dummy.position.set(Math.cos(theta) * rLed, py, Math.sin(theta) * rLed);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.85 + rand() * 0.42);
    dummy.updateMatrix();
    fairyMesh.setMatrixAt(i, dummy.matrix);

    const col = fairyColors[i % fairyColors.length];
    fairyMesh.setColorAt(i, col);
    fairyPhases[i] = rand() * Math.PI * 2;
    fairySpeeds[i] = 1.8 + rand() * 2.4;
  }
  fairyMesh.instanceMatrix.needsUpdate = true;
  if (fairyMesh.instanceColor) fairyMesh.instanceColor.needsUpdate = true;
  fairyGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(fairyPhases, 1));
  fairyGeo.setAttribute('aSpeed', new THREE.InstancedBufferAttribute(fairySpeeds, 1));
  treeDecorGroup.add(fairyMesh);

  // --- 4E. Radiant 3D Golden 5-Point Christmas Star at Tree Apex (y ≈ 3.76) ---
  const starGroup = new THREE.Group();
  starGroup.position.set(0, 3.76, 0);
  starGroup.name = 'ApexGoldenStar';

  // Delicate tapered gold collar finial linking tree peak (3.45) to star base
  const finialGeo = new THREE.ConeGeometry(0.065, 0.24, 12);
  const finialMat = new THREE.MeshStandardMaterial({
    color: 0xf4c44e,
    emissive: 0x6a4308,
    emissiveIntensity: 0.45,
    metalness: 0.90,
    roughness: 0.20,
    fog: false,
  });
  const finial = new THREE.Mesh(finialGeo, finialMat);
  finial.position.set(0, -0.22, 0);
  starGroup.add(finial);

  const starGeo = createFacetedStarGeometry(0.36, 0.145, 0.115);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffd966,
    emissive: 0xffb92e,
    emissiveIntensity: 2.25,
    metalness: 0.86,
    roughness: 0.16,
    fog: false,
  });
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starGroup.add(starMesh);

  // Warm additive radial glow aura sprite behind star
  const haloTex = createStarHaloTexture();
  const haloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: 0xffe296,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const starHalo = new THREE.Sprite(haloMat);
  starHalo.scale.set(1.55, 1.55, 1.0);
  starGroup.add(starHalo);

  // Non-shadow warm golden candlelight crowning the upper tree boughs
  const starLight = new THREE.PointLight(0xffcb66, 1.4, 6.2, 1.9);
  starLight.position.set(0, 0.05, 0);
  starGroup.add(starLight);

  treeDecorGroup.add(starGroup);

  // ---------------------------------------------------------------------------
  // 5. DETERMINISTIC UPDATE (pure function of T and topFactor — zero state!)
  // ---------------------------------------------------------------------------
  function update(T, topFactor = 0) {
    const tf = clamp01(Number.isFinite(topFactor) ? topFactor : 0);
    const t = Number.isFinite(T) ? T : 0;

    sharedUniforms.uTopFactor.value = tf;
    sharedUniforms.uTime.value = t;

    // Keep full 3.45-unit Christmas tree height across ALL 3D viewing angles
    // (side, corner, closeup, angle45), gently settling into crisp architectural relief
    // only when overhead (topFactor > 0.76) so even 10° off-axis QR scanning stays exact.
    const flattenT = smoothstep(0.76, 0.96, tf);
    const heightScale = 1.0 - 0.90 * flattenT;
    sharedUniforms.uHeightScale.value = heightScale;

    // Smoothly shrink & hide ALL overhanging pine fringes, baubles, garlands, fairy LEDs,
    // and apex star so top-down QR scanning has ZERO occlusion!
    const decorScale = 1.0 - smoothstep(0.42, 0.76, tf);
    sharedUniforms.uDecorScale.value = decorScale;

    const showDecor = tf <= 0.78 && decorScale > 0.002;
    treeDecorGroup.visible = showDecor;

    if (showDecor) {
      treeDecorGroup.scale.setScalar(decorScale);

      // Gentle deterministic golden star rotation & warm candlelight pulse
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.5);
      starGroup.rotation.y = t * 0.45;
      starGroup.position.y = 3.76 + Math.sin(t * 1.9) * 0.018;
      starMat.emissiveIntensity = (2.10 + 0.50 * pulse) * decorScale;
      haloMat.opacity = (0.58 + 0.22 * pulse) * decorScale;
      const haloSize = 1.54 + 0.18 * pulse;
      starHalo.scale.set(haloSize, haloSize, 1.0);
      starLight.intensity = (1.30 + 0.35 * pulse) * decorScale;
    } else {
      starLight.intensity = 0;
    }
  }

  // Initialize cleanly at T=0, side view
  update(0, 0);

  return {
    group,
    update,
    metrics: {
      qrSize,
      moduleSize,
      qrHalfSpan,
      quietHalfSpan,
      treePeakY,
    },
    qr,
  };
}
