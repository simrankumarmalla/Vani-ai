import * as THREE from "../vendor/three/build/three.module.js";

const container = document.getElementById("threeHeartBg");

if (container) {
  const COUNT = 18000;
  const scene = new THREE.Scene();
  scene.background = null;

  const initW = Math.max(260, container.clientWidth || 560);
  const initH = Math.max(240, container.clientHeight || 480);

  const camera = new THREE.PerspectiveCamera(60, initW / initH, 0.1, 1000);
  camera.position.set(0, 0, 74);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setSize(initW, initH);
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 3));
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(COUNT * 3);
  const colors = new Float32Array(COUNT * 3);

  // Precompute strictly mirrored left/right heart coordinates (equal lobe symmetry at x = 0)
  const HALF = Math.floor(COUNT / 2);
  const ACTIVE_COUNT = HALF * 2;
  const baseX = new Float32Array(ACTIVE_COUNT);
  const baseY = new Float32Array(ACTIVE_COUNT);
  const baseZ = new Float32Array(ACTIVE_COUNT);
  const sideArr = new Float32Array(ACTIVE_COUNT);
  const seamArr = new Float32Array(ACTIVE_COUNT);
  const noiseSeed = new Float32Array(HALF);

  const cols = 100;
  const rows = Math.max(1, Math.floor(HALF / cols));
  for (let i = 0; i < HALF; i++) {
    const colIdx = i % cols;
    const rowIdx = Math.floor(i / cols) % rows;
    // Right lobe only: u in (0, pi) so hx0 >= 0 cleanly, mirrored to left lobe (-x)
    const u = ((colIdx + 0.5) / cols) * Math.PI;
    const v = ((rowIdx + 0.5) / rows) * Math.PI * 2;
    const sinU = Math.sin(u);
    const cosU = Math.cos(u);
    const hx0 = 16 * sinU * sinU * sinU;
    const hy0 = 13 * cosU - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u);
    const thick = 0.3 + 0.7 * sinU;
    // Clamp interior tube offset so right half stays >= 0 before exact mirror to left half
    const rx = Math.max(0, hx0 + Math.cos(v) * thick * 2.2);
    const ry = hy0 + 2.5;
    const rz = Math.sin(v) * thick * 3.2;

    baseX[i] = rx;
    baseY[i] = ry;
    baseZ[i] = rz;
    sideArr[i] = 1.0;

    const nx = rx / 16.0;
    const seamVal = Math.max(0.0, 1.0 - nx * 5.0);
    seamArr[i] = seamVal;
    noiseSeed[i] = (i * 1.6180339) % 100;

    // Exact mirrored left-lobe counterpart
    const j = i + HALF;
    baseX[j] = -rx;
    baseY[j] = ry;
    baseZ[j] = rz;
    sideArr[j] = -1.0;
    seamArr[j] = seamVal;
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.56,
    vertexColors: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geometry, material);
  scene.add(points);

  const BASE_HEART_SCALE = 1.3;
  let currentScale = BASE_HEART_SCALE;
  const clock = new THREE.Clock();
  let lastElapsed = 0;
  let curC0 = { r: 0.11, g: 0.31, b: 0.85 };
  let curC1 = { r: 0.23, g: 0.51, b: 0.96 };

  window.VaniHeart = {
    getBaseScale: () => BASE_HEART_SCALE,
    getCurrentScale: () => currentScale,
    getOpacity: () => material.opacity,
    isSpeaking: () => container.classList.contains("is-speaking"),
    getSymmetryMetrics: () => {
      const posArr = geometry.attributes.position.array;
      let minX = Infinity;
      let maxX = -Infinity;
      let leftCount = 0;
      let rightCount = 0;
      for (let i = 0; i < ACTIVE_COUNT; i++) {
        const x = posArr[i * 3];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (x < -0.0001) leftCount++;
        else if (x > 0.0001) rightCount++;
      }
      return {
        minX,
        maxX,
        leftWidth: Math.abs(minX),
        rightWidth: Math.abs(maxX),
        centerX: (minX + maxX) / 2,
        leftCount,
        rightCount,
        rotX: points.rotation.x,
        rotY: points.rotation.y,
        camX: camera.position.x,
        camY: camera.position.y,
      };
    },
  };

  function animate() {
    requestAnimationFrame(animate);
    const time = clock.getElapsedTime();
    const dt = Math.min(0.1, Math.max(0.001, time - lastElapsed));
    lastElapsed = time;

    const ds = document.documentElement.dataset;
    const isLocked = ds.locked === "true";
    const isPartner = ds.mood === "partner";
    const isMorphing = ds.morphing === "true";
    const isUnlocking = ds.unlocking === "true";
    const isHeartSpeaking = container.classList.contains("is-speaking");

    const lerpRate = isMorphing ? 1.15 : isUnlocking ? 4.8 : 9.0;
    const alpha = Math.min(1, 1 - Math.exp(-dt * lerpRate));

    const tgt0 = isLocked
      ? { r: 0.86, g: 0.15, b: 0.15 }
      : isPartner
        ? isHeartSpeaking
          ? { r: 0.925, g: 0.282, b: 0.600 } // #EC4899 vibrant luminous rose-pink
          : { r: 0.86, g: 0.15, b: 0.47 }
        : isHeartSpeaking
          ? { r: 0.231, g: 0.510, b: 0.965 } // #3B82F6 cool luminous blue
          : { r: 0.11, g: 0.31, b: 0.85 };
    const tgt1 = isLocked
      ? { r: 0.94, g: 0.27, b: 0.27 }
      : isPartner
        ? isHeartSpeaking
          ? { r: 0.957, g: 0.447, b: 0.714 } // #F472B6 glowing pink highlight
          : { r: 0.90, g: 0.58, b: 0.54 }
        : isHeartSpeaking
          ? { r: 0.376, g: 0.647, b: 0.980 } // #60A5FA glowing azure highlight
          : { r: 0.23, g: 0.51, b: 0.96 };

    curC0.r += (tgt0.r - curC0.r) * alpha;
    curC0.g += (tgt0.g - curC0.g) * alpha;
    curC0.b += (tgt0.b - curC0.b) * alpha;
    curC1.r += (tgt1.r - curC1.r) * alpha;
    curC1.g += (tgt1.g - curC1.g) * alpha;
    curC1.b += (tgt1.b - curC1.b) * alpha;

    const rawAmp = window.vaniAudioLevel || 0;
    const voiceAmp = isHeartSpeaking ? Math.max(0.18, rawAmp) : rawAmp > 0.025 ? rawAmp : 0;

    // Dead-center balanced alignment behind portrait (zero X/Y camera skew or asymmetric Y rotation)
    points.position.set(0, 0, 0);
    points.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 74);
    camera.lookAt(0, 0, 0);

    const tgtScale = BASE_HEART_SCALE * (isHeartSpeaking ? 1.0 + voiceAmp * 0.08 : 1.0);
    currentScale += (tgtScale - currentScale) * Math.min(1, dt * 10);
    points.scale.setScalar(currentScale);

    const tgtOpacity = isHeartSpeaking ? Math.min(1, 0.90 + voiceAmp * 0.10) : 0.64;
    const tgtSize = isHeartSpeaking ? 0.68 + voiceAmp * 0.18 : 0.56;
    material.opacity += (tgtOpacity - material.opacity) * Math.min(1, dt * 8);
    material.size += (tgtSize - material.size) * Math.min(1, dt * 8);

    const posArr = geometry.attributes.position.array;
    const colArr = geometry.attributes.color.array;

    const rawBp = Math.sin(time * 0.42) * 0.5 + 0.5;
    const bp = rawBp * rawBp * (3.0 - 2.0 * rawBp);
    const beat = 1.0 + (voiceAmp > 0 ? (0.04 + 0.18 * voiceAmp) * Math.abs(Math.sin(time * 5.2)) * (1.0 - bp * 0.4) : 0.0);
    const chaos = 0.55 + voiceAmp * 2.2;

    for (let i = 0; i < HALF; i++) {
      const crackFire = seamArr[i] * bp;
      const cf2 = crackFire * crackFire;
      const scatter = cf2 * chaos * 2.2;
      const seed = noiseSeed[i];
      const sx = Math.abs(Math.sin(seed + time * 3.0)) * scatter * 0.65;
      const sy = Math.sin(seed * 1.7 + time * 2.5) * scatter;
      const sz = Math.sin(seed * 2.3 + time * 2.0) * scatter;

      const tx = (baseX[i] * beat + bp * 5.5 + sx) * 1.55;
      const ty = (baseY[i] * beat - bp * bp * 2.4 + sy) * 1.55;
      const tz = (baseZ[i] + sz) * 1.55;

      const i3 = i * 3;
      const nx = posArr[i3] + (tx - posArr[i3]) * 0.12;
      const ny = posArr[i3 + 1] + (ty - posArr[i3 + 1]) * 0.12;
      const nz = posArr[i3 + 2] + (tz - posArr[i3 + 2]) * 0.12;

      posArr[i3] = nx;
      posArr[i3 + 1] = ny;
      posArr[i3 + 2] = nz;

      const rCol = Math.min(1, curC0.r + crackFire * curC1.r + voiceAmp * 0.12);
      const gCol = Math.min(1, curC0.g + crackFire * curC1.g + voiceAmp * 0.10);
      const bCol = Math.min(1, curC0.b + crackFire * curC1.b);
      colArr[i3] = rCol;
      colArr[i3 + 1] = gCol;
      colArr[i3 + 2] = bCol;

      // Exact bilaterally symmetric left lobe
      const j3 = (i + HALF) * 3;
      posArr[j3] = -nx;
      posArr[j3 + 1] = ny;
      posArr[j3 + 2] = nz;
      colArr[j3] = rCol;
      colArr[j3 + 1] = gCol;
      colArr[j3 + 2] = bCol;
    }

    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    renderer.render(scene, camera);
  }

  new ResizeObserver((entries) => {
    for (const entry of entries) {
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(200, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }
  }).observe(container);

  animate();
}
