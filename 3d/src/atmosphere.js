// atmosphere.js — Honest, Constant Studio Showcase Lighting & Print-Bed Turntable
// ZERO angle-dependent light tricks, ZERO topFactor hacks, ZERO bloom blowout.
// Real physical shadows stay ON at every camera angle so what you see on screen matches
// holding the actual 3D-printed colorful PLA object on a desk under overhead room light.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function createStudioBackdropMesh() {
  const geo = new THREE.SphereGeometry(180, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color('#0c1424') },
      uMid: { value: new THREE.Color('#142033') },
      uHorizon: { value: new THREE.Color('#1c2a3e') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, -1.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(-0.15, 0.28, h));
        col = mix(col, uZenith, smoothstep(0.28, 0.88, h));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'StudioBackdrop';
  mesh.frustumCulled = false;
  return mesh;
}

// Clean matte turntable / calibration mat sitting directly under the 120×120 mm white print base
function createTurntableMat(baseBottomY) {
  const group = new THREE.Group();
  group.name = 'StudioTurntable';

  // Procedural subtle calibration grid canvas texture (shows real physical scale cleanly)
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Matte dark charcoal slate surface
  const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, '#242c3a');
  grad.addColorStop(0.72, '#1a212d');
  grad.addColorStop(1, '#121822');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Fine 10 mm reference grid lines
  ctx.strokeStyle = 'rgba(200, 218, 240, 0.065)';
  ctx.lineWidth = 1;
  const step = size / 24;
  for (let i = 0; i <= 24; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle concentric calibration circles
  ctx.strokeStyle = 'rgba(220, 232, 248, 0.11)';
  ctx.lineWidth = 1.5;
  for (const rFrac of [0.36, 0.44, 0.485]) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * rFrac, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const discGeo = new THREE.CylinderGeometry(11.4, 11.8, 0.42, 64);
  const discMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.86,
    metalness: 0.08,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = baseBottomY - 0.21;
  disc.receiveShadow = true;
  group.add(disc);

  // Thin chamfered brushed aluminum outer ring
  const ringGeo = new THREE.TorusGeometry(11.45, 0.055, 12, 72);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#6e7b8f',
    roughness: 0.4,
    metalness: 0.72,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = baseBottomY - 0.03;
  group.add(ring);

  return group;
}

export function createAtmosphere({ scene, renderer, camera, baseBottomY = -0.36 }) {
  // 1. Neutral-warm studio IBL so PLA plastic & silk gold catch natural real reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.62;
  pmrem.dispose();

  // 2. Backdrop sphere (tracks camera position, never clips)
  const backdrop = createStudioBackdropMesh();
  scene.add(backdrop);

  // 3. Studio turntable pad strictly below the white print base
  const turntable = createTurntableMat(baseBottomY);
  scene.add(turntable);

  // 4. Constant physical room lighting (100% identical at ALL camera angles!)
  //    High overhead ceiling key light gives crisp natural shadows without flooding white QR modules.
  const hemi = new THREE.HemisphereLight('#f6f9ff', '#3a4659', 0.92);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#fff8ee', 1.48);
  keyLight.position.set(3.2, 24.0, 4.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 6.0;
  keyLight.shadow.camera.far = 42.0;
  keyLight.shadow.camera.left = -9.5;
  keyLight.shadow.camera.right = 9.5;
  keyLight.shadow.camera.top = 9.5;
  keyLight.shadow.camera.bottom = -9.5;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.018;
  keyLight.shadow.radius = 2.6;
  scene.add(keyLight);

  // Warm front-left bounce + cool back-right fill to reveal every side of the colorful 3D tree
  const warmFill = new THREE.DirectionalLight('#ffe6c7', 0.72);
  warmFill.position.set(-14.0, 9.5, 11.0);
  scene.add(warmFill);

  const coolRim = new THREE.DirectionalLight('#cce2ff', 0.62);
  coolRim.position.set(13.0, 8.0, -12.0);
  scene.add(coolRim);

  // Soft opposite back-left fill so all 360° sides have rich legibility
  const backFill = new THREE.DirectionalLight('#e8f0ff', 0.42);
  backFill.position.set(-10.0, 6.0, -12.0);
  scene.add(backFill);

  function update() {
    backdrop.position.copy(camera.position);
  }

  function render() {
    renderer.render(scene, camera);
  }

  function onResize() {
    // Native renderer resize is handled by motor.js
  }

  return { update, render, onResize };
}
