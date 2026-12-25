import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

function createFallbackRng(seed = 9021) {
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

// ---------------------------------------------------------------------------
// Procedural Holiday Studio HDR Environment (PMREMGenerator)
// ---------------------------------------------------------------------------

function createHolidayEnvironment(renderer) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x091529);

  const disposableGeoms = [];
  const disposableMats = [];

  // Deep winter sky enclosure
  const domeGeom = new THREE.SphereGeometry(28, 24, 16);
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x0b1a30, side: THREE.BackSide });
  disposableGeoms.push(domeGeom);
  disposableMats.push(domeMat);
  envScene.add(new THREE.Mesh(domeGeom, domeMat));

  const panelGeom = new THREE.PlaneGeometry(1, 1);
  disposableGeoms.push(panelGeom);

  const addLightCard = (pos, target, scale, rgb) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(rgb[0], rgb[1], rgb[2]),
      side: THREE.DoubleSide,
    });
    disposableMats.push(mat);
    const mesh = new THREE.Mesh(panelGeom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.lookAt(target[0], target[1], target[2]);
    envScene.add(mesh);
  };

  // Warm golden holiday key softbox (gives champagne gold & crimson satin lush specular wraps)
  addLightCard([12, 11, 10], [0, 0, 0], [11, 8], [3.1, 2.35, 1.45]);
  // Cool winter moonlight rim softbox
  addLightCard([-13, 10, -9], [0, 0, 0], [12, 8], [1.1, 1.85, 3.1]);
  // Warm romantic rose-candle bounce card
  addLightCard([-6, 3.5, 13], [0, 1, 0], [10, 5], [2.1, 1.15, 1.45]);
  // Cozy amber secondary warmth from right-rear
  addLightCard([11, 4.5, -11], [0, 1, 0], [9, 5], [2.3, 1.65, 0.95]);
  // Soft cool-white overhead snow skylight
  addLightCard([0, 18, 0], [0, 0, 0], [14, 14], [1.35, 1.5, 1.8]);

  // Sparkling holiday bokeh fairy-light dots around horizon for jewel-like ruby heart reflections
  const dotGeom = new THREE.SphereGeometry(0.55, 8, 8);
  disposableGeoms.push(dotGeom);
  const dotMatGold = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.4, 1.6) });
  const dotMatRose = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 1.6, 2.2) });
  disposableMats.push(dotMatGold, dotMatRose);

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const y = 2.0 + (i % 3) * 2.2;
    const r = 15.0;
    const dot = new THREE.Mesh(dotGeom, i % 3 === 0 ? dotMatRose : dotMatGold);
    dot.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    envScene.add(dot);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.035);

  pmrem.dispose();
  for (const g of disposableGeoms) g.dispose();
  for (const m of disposableMats) m.dispose();

  return envRT;
}

// ---------------------------------------------------------------------------
// Cozy Winter-Night Sky Dome Shader (twilight sapphire -> pine-teal -> candlelit horizon)
// ---------------------------------------------------------------------------

function createWinterSkyDome(radius = 220) {
  const geom = new THREE.SphereGeometry(radius, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uTopFactor: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uTopFactor;
      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
        float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;

        // Linear-space deep winter twilight sapphire -> midnight pine-teal -> candlelit navy
        // (authored in linear space + colorspace_fragment so BOTH post and ?nopost=1 match!)
        vec3 zenithCol = vec3(0.0012, 0.0038, 0.0135);
        vec3 midCol    = vec3(0.0045, 0.0155, 0.0420);
        vec3 horizCol  = vec3(0.0130, 0.0240, 0.0550);
        vec3 belowCol  = vec3(0.0014, 0.0044, 0.0125);

        vec3 col;
        if (h >= 0.0) {
          float tMid = smoothstep(0.0, 0.36, h);
          float tZen = smoothstep(0.28, 0.90, h);
          col = mix(horizCol, midCol, tMid);
          col = mix(col, zenithCol, tZen);
        } else {
          col = mix(horizCol * 0.72, belowCol, smoothstep(0.0, -0.35, h));
        }

        // Subtle warm candlelit amber-rose hearth glow along horizon (linear)
        float horizonBand = exp(-pow((h - 0.03) * 6.0, 2.0));
        float azimuthWarm = 0.65 + 0.35 * cos(atan(d.z, d.x) - 0.8);
        col += vec3(0.038, 0.016, 0.011) * horizonBand * azimuthWarm * (1.0 - uTopFactor * 0.82);

        // Soft winter aurora shimmer high in the sky (linear)
        float auroraMask = smoothstep(0.08, 0.26, h) * smoothstep(0.76, 0.34, h) * (1.0 - uTopFactor * 0.88);
        if (auroraMask > 0.002) {
          float ang = atan(d.z, d.x);
          vec2 uv1 = vec2(ang * 2.2 + uTime * 0.035, h * 3.8 - uTime * 0.02);
          float n1 = noise2(uv1 * 2.2);
          float n2 = noise2(uv1 * 4.6 + vec2(3.1, -uTime * 0.04));
          float ribbon = smoothstep(0.44, 0.88, n1 * 0.65 + n2 * 0.35);
          float curtain = pow(ribbon, 1.8) * (0.65 + 0.35 * sin(ang * 3.0 + uTime * 0.18 + n1 * 4.0));
          vec3 auroraTeal = vec3(0.015, 0.28, 0.22);
          vec3 auroraRose = vec3(0.30, 0.06, 0.18);
          vec3 auroraGold = vec3(0.42, 0.22, 0.06);
          vec3 aCol = mix(auroraTeal, auroraRose, smoothstep(0.22, 0.56, h));
          aCol = mix(aCol, auroraGold, 0.20 * sin(ang * 2.0 - uTime * 0.12) + 0.20);
          col += aCol * curtain * auroraMask * 0.22;
        }

        // Crisp twinkling distant stars (linear, kept below 1.4 bloom threshold so stars stay pinpoint crisp)
        float starMask = smoothstep(0.03, 0.20, h) * (1.0 - uTopFactor * 0.78);
        if (starMask > 0.002) {
          vec3 grid1 = floor(d * 115.0);
          float r1 = hash31(grid1);
          if (r1 > 0.9925) {
            vec3 cellCenter = normalize(grid1 + 0.5);
            float dist = length(d - cellCenter) * 115.0;
            float star = smoothstep(0.34, 0.04, dist);
            float twinkle = 0.62 + 0.38 * sin(uTime * (2.2 + fract(r1 * 43.1) * 3.4) + r1 * 628.0);
            vec3 sCol = mix(vec3(0.65, 0.82, 1.0), vec3(1.0, 0.82, 0.48), fract(r1 * 17.7));
            col += sCol * star * twinkle * starMask * 1.10;
          }
          vec3 grid2 = floor(d * 210.0);
          float r2 = hash31(grid2 + 13.7);
          if (r2 > 0.994) {
            vec3 cellCenter = normalize(grid2 + 0.5);
            float dist = length(d - cellCenter) * 210.0;
            float star = smoothstep(0.32, 0.05, dist);
            float twinkle = 0.70 + 0.30 * sin(uTime * (1.8 + fract(r2 * 29.3) * 2.8) + r2 * 412.0);
            col += vec3(0.72, 0.84, 1.0) * star * twinkle * starMask * 0.48;
          }
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const dome = new THREE.Mesh(geom, mat);
  dome.name = 'winter-sky-dome';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return { dome, mat };
}

// ---------------------------------------------------------------------------
// Deterministic Falling Snowflakes (GPU-wrapped Points, zero CPU per-frame cost)
// ---------------------------------------------------------------------------

function createSnowflakeTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(236, 246, 255, 0.88)');
  grad.addColorStop(0.62, 'rgba(195, 224, 255, 0.32)');
  grad.addColorStop(1, 'rgba(180, 215, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFallingSnow(rng) {
  const count = 480;
  const positions = new Float32Array(count * 3);
  const starts = new Float32Array(count * 3);
  const params = new Float32Array(count * 4); // fallSpeed, swayAmp, swayFreq, sizeScale
  const phases = new Float32Array(count);

  const spanXZ = 24.0;
  const heightSpan = 14.5;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const i4 = i * 4;
    const x = (rng() - 0.5) * spanXZ;
    const y = rng() * heightSpan;
    const z = (rng() - 0.5) * spanXZ;

    positions[i3 + 0] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;

    starts[i3 + 0] = x;
    starts[i3 + 1] = y;
    starts[i3 + 2] = z;

    params[i4 + 0] = 0.52 + rng() * 0.72; // fall speed units/sec
    params[i4 + 1] = 0.25 + rng() * 0.55; // horizontal breeze sway amplitude
    params[i4 + 2] = 0.35 + rng() * 0.55; // sway frequency
    params[i4 + 3] = 0.65 + rng() * 1.15; // flake size scale

    phases[i] = rng() * Math.PI * 2;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aStart', new THREE.BufferAttribute(starts, 3));
  geom.setAttribute('aParams', new THREE.BufferAttribute(params, 4));
  geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const snowTex = createSnowflakeTexture();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: heightSpan },
      uOpacity: { value: 0.85 },
      uPixelRatio: { value: 1.0 },
      uMap: { value: snowTex },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aStart;
      attribute vec4 aParams;
      attribute float aPhase;

      uniform float uTime;
      uniform float uHeight;
      uniform float uPixelRatio;

      varying float vAlpha;

      void main() {
        float speed = aParams.x;
        float swayAmp = aParams.y;
        float swayFreq = aParams.z;
        float sizeScale = aParams.w;

        // Deterministic modulo wrap so any ?t= renders identical snow frame
        float yWrap = mod(aStart.y - speed * uTime, uHeight);
        float y = yWrap + 0.18;

        float x = aStart.x + sin(uTime * swayFreq + aPhase) * swayAmp + sin(uTime * 0.18 + aPhase * 0.5) * 0.35;
        float z = aStart.z + cos(uTime * swayFreq * 0.83 + aPhase * 1.3) * swayAmp;

        // Smooth fade at top & ground so wrap seam is invisible
        float fadeTop = smoothstep(uHeight, uHeight - 2.0, yWrap);
        float fadeBot = smoothstep(0.0, 1.3, yWrap);
        vAlpha = fadeTop * fadeBot * (0.62 + 0.38 * sin(uTime * 1.9 + aPhase * 2.0));

        vec4 mvPosition = modelViewMatrix * vec4(x, y, z, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((135.0 * sizeScale * uPixelRatio) / max(2.0, -mvPosition.z), 2.0, 20.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying float vAlpha;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * vAlpha * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(tex.rgb * vec3(0.82, 0.90, 0.98), alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geom, mat);
  points.name = 'falling-snowflakes';
  points.frustumCulled = false;
  return { points, mat };
}

// ---------------------------------------------------------------------------
// Main Atmosphere / Lighting / Post-Processing Factory
// ---------------------------------------------------------------------------

export function createAtmosphere({ scene, renderer, camera, rng } = {}) {
  const rand = typeof rng === 'function' ? rng : createFallbackRng(9021);

  // Renderer color management & soft shadow setup (r187 PCFShadowMap)
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // Scene base backdrop & cozy winter night depth fog (fades to 0 in top-down QR view)
  scene.background = new THREE.Color(0x060d1b);
  const baseFogDensity = 0.0055;
  scene.fog = new THREE.FogExp2(0x071224, baseFogDensity);

  // Procedural Holiday Studio HDR Environment
  const envRT = createHolidayEnvironment(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.64;

  // Winter-Night Sky Dome (radius >= 200 and tracks camera so it never clips at high mobile top-down y)
  const skyRadius = camera && Number.isFinite(camera.far)
    ? Math.max(120, Math.min(240, camera.far * 0.78))
    : 220;
  const sky = createWinterSkyDome(skyRadius);
  scene.add(sky.dome);

  // -------------------------------------------------------------------------
  // Calibrated Lighting Rig (keeps snow/QR plate linear radiance < 1.05!)
  // -------------------------------------------------------------------------

  // 1. Key Warm Holiday DirectionalLight (golden-amber with crisp 1024px PCF shadows for 60fps iGPU)
  const keyLight = new THREE.DirectionalLight(0xffe4be, 1.72);
  keyLight.position.set(9.5, 13.5, 8.5);
  keyLight.target.position.set(0, 0.5, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -8.6;
  keyLight.shadow.camera.right = 8.6;
  keyLight.shadow.camera.top = 8.6;
  keyLight.shadow.camera.bottom = -8.6;
  keyLight.shadow.camera.near = 2.0;
  keyLight.shadow.camera.far = 34.0;
  keyLight.shadow.camera.updateProjectionMatrix();
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.028;
  keyLight.shadow.radius = 2.2;
  keyLight.shadow.intensity = 0.68;
  scene.add(keyLight, keyLight.target);

  // 2. Cool Winter Moonlight Fill
  const moonLight = new THREE.DirectionalLight(0x8ec5ff, 0.68);
  moonLight.position.set(-10.5, 9.5, -7.5);
  moonLight.target.position.set(0, 0.4, 0);
  scene.add(moonLight, moonLight.target);

  // 3. Warm Romantic Under-Rim Light (caresses hearts, gift bows, and lower snowbanks)
  const rimLight = new THREE.DirectionalLight(0xff9eb5, 0.52);
  rimLight.position.set(-5.0, 3.2, 10.5);
  rimLight.target.position.set(0, 0.8, 0);
  scene.add(rimLight, rimLight.target);

  // 4. Hemisphere Ambient Balance (winter twilight sky + warm festive bounce)
  const hemiLight = new THREE.HemisphereLight(0x88b2e8, 0x2d1b27, 0.54);
  scene.add(hemiLight);

  // 5. Soft Warm Tree-Center Hearth Glow (calibrated so snow stays below bloom threshold)
  const hearthLight = new THREE.PointLight(0xffcc82, 4.5, 12.0, 2);
  hearthLight.position.set(0, 1.85, 0);
  scene.add(hearthLight);

  // Deterministic Falling Snowflakes
  const snow = createFallingSnow(rand);
  scene.add(snow.points);

  // -------------------------------------------------------------------------
  // Post-Processing Chain (Fast 2x MSAA HalfFloat RT -> Half-Res Selective Bloom -> OutputPass)
  // -------------------------------------------------------------------------
  const initSize = new THREE.Vector2();
  renderer.getSize(initSize);
  const w0 = Math.max(1, initSize.x || window.innerWidth || 1280);
  const h0 = Math.max(1, initSize.y || window.innerHeight || 720);

  const samples = renderer.capabilities.isWebGL2
    ? Math.min(2, renderer.capabilities.maxSamples || 2)
    : 0;

  const renderTarget = new THREE.WebGLRenderTarget(w0, h0, {
    type: THREE.HalfFloatType,
    samples,
  });

  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w0, h0);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // High threshold (1.40) & tight radius (0.30) so ONLY HDR emissives (star, LEDs, glowing hearts)
  // bloom with a velvety halo — ZERO white haze on snow or QR plate!
  const baseBloomStrength = 0.25;
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w0 * 0.5)), Math.max(1, Math.floor(h0 * 0.5))),
    baseBloomStrength,
    0.30,
    1.40
  );
  // Keep bloom mip chain at half resolution across resizes for smooth 50-60 FPS on integrated GPUs
  const origBloomSetSize = bloomPass.setSize.bind(bloomPass);
  bloomPass.setSize = (width, height) => {
    origBloomSetSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  };
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // -------------------------------------------------------------------------
  // Deterministic Update, Render & Resize
  // -------------------------------------------------------------------------
  function update(T, topFactor = 0) {
    const tf = Math.max(0, Math.min(1, topFactor));

    // Sky dome & aurora shimmer (centered on camera so it never clips even at y > 100)
    if (camera) sky.dome.position.copy(camera.position);
    sky.mat.uniforms.uTime.value = T;
    sky.mat.uniforms.uTopFactor.value = tf;

    // Fade atmospheric fog completely before top-down QR view so distance haze never tints QR white
    const fogFade = 1.0 - smoothstep(0.28, 0.80, tf);
    scene.fog.density = baseFogDensity * fogFade;

    // Smoothly soften directional shadows & grazing drama as camera moves overhead for QR scan
    const topBlend = smoothstep(0.45, 0.92, tf);
    keyLight.shadow.intensity = THREE.MathUtils.lerp(0.68, 0.0, topBlend);
    keyLight.intensity = THREE.MathUtils.lerp(1.72, 1.50, topBlend);
    moonLight.intensity = THREE.MathUtils.lerp(0.68, 0.62, topBlend);
    rimLight.intensity = THREE.MathUtils.lerp(0.52, 0.16, topBlend);
    hemiLight.intensity = THREE.MathUtils.lerp(0.54, 0.96, topBlend);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.64, 0.55, topBlend);
    renderer.toneMappingExposure = THREE.MathUtils.lerp(1.04, 1.01, topBlend);

    // Subtle candle-like deterministic breathing on central hearth glow
    const hearthPulse = 1.0 + 0.10 * Math.sin(T * 2.1) + 0.05 * Math.sin(T * 5.3);
    hearthLight.intensity = 4.5 * hearthPulse * (1.0 - topBlend * 0.92);

    // Deterministic falling snow (fades completely to 0 before topFactor = 0.65)
    const snowAlpha = (1.0 - smoothstep(0.42, 0.65, tf)) * 0.82;
    snow.mat.uniforms.uTime.value = T;
    snow.mat.uniforms.uOpacity.value = snowAlpha;
    snow.mat.uniforms.uPixelRatio.value = renderer.getPixelRatio();
    snow.points.visible = snowAlpha > 0.005;

    // Smoothly disable bloom toward top-down QR scan for 100% razor-sharp module edges
    const bloomStrength = baseBloomStrength * (1.0 - smoothstep(0.42, 0.90, tf));
    bloomPass.strength = bloomStrength;
    bloomPass.enabled = bloomStrength > 0.003;
  }

  function render(usePost = true) {
    if (camera) sky.dome.position.copy(camera.position);
    if (usePost === false) {
      renderer.render(scene, camera);
    } else {
      composer.render();
    }
  }

  function onResize(w, h) {
    const width = Math.max(1, w || window.innerWidth || 1280);
    const height = Math.max(1, h || window.innerHeight || 720);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
  }

  // Initialize deterministic state at T = 0
  update(0, 0);

  return {
    update,
    render,
    onResize,
    // Convenience aliases compatible with motorKur({ post })
    setSize: onResize,
    setPixelRatio: (pr) => composer.setPixelRatio(pr),
    composer,
  };
}
