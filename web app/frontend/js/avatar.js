(() => {
  const canvas = document.getElementById("avatarCanvas");
  const viewport = document.getElementById("stageViewport");
  const portraitShell = document.getElementById("avatarPortraitShell");
  const portraitImgEl = document.getElementById("avatarPortraitImg");
  if (!canvas || !viewport) return;

  const DEFAULT_AVATAR_SRC = "./assets/vani-avatar.png?v=20261218";
  const FALLBACK_AVATAR_SRC = "./assets/vani_avatar.png?v=20261218";

  let dispW = 560;
  let dispH = 480;
  let canvasW = 1120;
  let canvasH = 960;

  const gl =
    canvas.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }) ||
    canvas.getContext("webgl", { alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });

  let isSpeaking = false;
  let isThinking = false;
  let texReady = false;
  let texW = 2048;
  let texH = 2201;
  let activeAvatarSrc = DEFAULT_AVATAR_SRC;
  let nextBlinkAt = performance.now() + 2800 + Math.random() * 1400;
  let blinkStart = 0;
  let pendingDoubleBlink = false;
  const BLINK_CLOSE_MS = 110;
  const BLINK_OPEN_MS = 140;
  const BLINK_DURATION_MS = BLINK_CLOSE_MS + BLINK_OPEN_MS;

  // Exact measured defaults from 4K assets/vani-avatar.png (refined automatically via pixel scan on load)
  let eyeGeo = {
    l: { cx: 0.3743, cy: 0.3988, rx: 0.068, topY: 0.3768, botY: 0.4248, skinTop: 0.3578, skinBot: 0.3738 },
    r: { cx: 0.6177, cy: 0.3942, rx: 0.068, topY: 0.3722, botY: 0.4202, skinTop: 0.3532, skinBot: 0.3692 },
  };
  let lipSeamY = 0.5940;

  let lastLipState = { openness: 0, upperLip: 0, lowerLip: 0, mid: 0, aa: 0, ee: 0, oo: 0, ff: 0, pp: 0 };
  let isAttentiveListening = false;
  let attentiveBlend = 0;
  let currentExpression = "neutral";
  let curCheekWarmth = 0.12;
  let curCatchlight = 0.18;
  let curSmileLift = 0.15;
  let curBlinkAmount = 0;
  let curBreath = 0;

  const EXPRESSION_PRESETS = {
    neutral: { cheek: 0.10, catchlight: 0.18, smile: 0.12 },
    focused: { cheek: 0.08, catchlight: 0.24, smile: 0.08 },
    warm: { cheek: 0.48, catchlight: 0.32, smile: 0.36 },
    soft: { cheek: 0.36, catchlight: 0.26, smile: 0.28 },
    excited: { cheek: 0.62, catchlight: 0.46, smile: 0.52 },
    playful: { cheek: 0.54, catchlight: 0.40, smile: 0.48 },
    thoughtful: { cheek: 0.14, catchlight: 0.22, smile: 0.05 },
  };

  window.vaniAudioLevel = 0;
  window.vaniAvatar = {
    setSpeaking(val) {
      isSpeaking = Boolean(val);
      if (isSpeaking) isAttentiveListening = false;
      canvas.classList.toggle("is-speaking", isSpeaking);
      canvas.classList.toggle("is-idle", !isSpeaking);
    },
    setThinking(val) {
      isThinking = Boolean(val);
    },
    setAttentiveListening(val) {
      isAttentiveListening = Boolean(val);
    },
    setExpression(expr = "neutral") {
      const clean = String(expr || "neutral").trim().toLowerCase();
      currentExpression = EXPRESSION_PRESETS[clean] ? clean : "neutral";
    },
    setAvatarSrc(customSrc = "") {
      loadPortraitTexture(customSrc || DEFAULT_AVATAR_SRC);
    },
    triggerBlinkForTest(progress = 0) {
      window._forcedBlink = progress;
    },
    getDebugState() {
      return {
        restReady: texReady,
        avatarSrc: activeAvatarSrc,
        isSpeaking,
        isAttentiveListening,
        expression: currentExpression,
        blinkAmount: curBlinkAmount,
        breath: curBreath,
        catchlight: curCatchlight,
        cheekWarmth: curCheekWarmth,
        smileLift: curSmileLift,
        eyeGeo,
        lipSeamY,
        texW,
        texH,
        lip: { ...lastLipState },
      };
    },
  };
  canvas.classList.add("is-idle");

  function syncSize() {
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2.0), 4.0);
    dispW = Math.max(220, viewport.clientWidth);
    dispH = Math.max(220, viewport.clientHeight);
    canvasW = Math.round(dispW * dpr);
    canvasH = Math.round(dispH * dpr);
    canvas.width = canvasW;
    canvas.height = canvasH;
    if (gl) gl.viewport(0, 0, canvasW, canvasH);
  }
  new ResizeObserver(syncSize).observe(viewport);
  syncSize();

  if (!gl) return;

  const VS_SRC = `
    attribute vec2 aPos;
    attribute vec2 aUV;
    varying vec2 vUV;
    void main() {
      vUV = aUV;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FS_SRC = `
    precision highp float;
    varying vec2 vUV;

    uniform sampler2D uTex;
    uniform vec2 uRes;
    uniform vec2 uCardSize;
    uniform vec2 uTexStep;

    uniform float uOpenness;
    uniform float uUpperLip;
    uniform float uLowerLip;
    uniform float uW_Mid;
    uniform float uW_AA;
    uniform float uW_EE;
    uniform float uW_OO;
    uniform float uW_FF;
    uniform float uW_PP;
    uniform float uLipSeamY;

    uniform float uBlink;
    uniform float uHeadYaw;
    uniform float uHeadPitch;
    uniform float uHeadRoll;
    uniform float uBreath;
    uniform float uActiveGlow;
    uniform float uCatchlight;
    uniform float uCheekWarmth;
    uniform float uSmileLift;
    uniform vec3 uHaloBase;
    uniform vec3 uHaloActive;

    uniform vec4 uEyeL;
    uniform vec4 uEyeR;
    uniform vec2 uEyeSkinL;
    uniform vec2 uEyeSkinR;

    float sdRoundedBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + vec2(r);
      return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
    }

    vec3 sampleCrisp(sampler2D tex, vec2 uv) {
      vec2 c = clamp(uv, vec2(0.002), vec2(0.998));
      vec3 center = texture2D(tex, c).rgb;
      vec3 crossAvg = (
        texture2D(tex, c + vec2(uTexStep.x * 1.15, 0.0)).rgb +
        texture2D(tex, c - vec2(uTexStep.x * 1.15, 0.0)).rgb +
        texture2D(tex, c + vec2(0.0, uTexStep.y * 1.15)).rgb +
        texture2D(tex, c - vec2(0.0, uTexStep.y * 1.15)).rgb
      ) * 0.25;
      return clamp(center + (center - crossAvg) * 0.22, 0.0, 1.0);
    }

    vec3 applyInPlaceBlink(vec3 col, vec2 uv, vec4 eyeBox, vec2 skinSpan, float blinkVal) {
      float cx = eyeBox.x;
      float rx = eyeBox.y;
      float eyeTop = eyeBox.z;
      float eyeBot = eyeBox.w;
      float eyeMidY = (eyeTop + eyeBot) * 0.5;

      float ex = (uv.x - cx) / rx;
      if (abs(ex) >= 1.0) return col;

      float arch = sqrt(max(0.0, 1.0 - ex * ex * 0.85));
      float topY = mix(eyeMidY - 0.003, eyeTop, arch);
      float botY = mix(eyeMidY + 0.005, eyeBot + 0.004, arch);

      if (uv.y < topY || uv.y > botY) return col;

      float lidEdgeY = mix(topY, botY, blinkVal);

      if (uv.y <= lidEdgeY + 0.0015) {
        float distAboveLash = clamp(lidEdgeY - uv.y, 0.0, 0.050);
        float sampleY = clamp(skinSpan.y - distAboveLash * 0.36, skinSpan.x - 0.006, skinSpan.y);
        vec3 realLid = texture2D(uTex, vec2(uv.x, sampleY)).rgb;

        float shade = 1.0 - 0.08 * smoothstep(0.0, 0.024, distAboveLash);
        realLid *= shade;

        float edgeFade = smoothstep(1.0, 0.84, abs(ex))
                       * smoothstep(topY - 0.001, topY + 0.006, uv.y)
                       * smoothstep(lidEdgeY + 0.0018, lidEdgeY, uv.y);
        col = mix(col, realLid, edgeFade);
      }

      float distLash = abs(uv.y - lidEdgeY);
      float lashAlpha = smoothstep(0.0024, 0.0005, distLash) * smoothstep(0.98, 0.75, abs(ex)) * (0.28 + 0.54 * blinkVal);
      col = mix(col, vec3(0.09, 0.05, 0.06), lashAlpha);

      if (uv.y > lidEdgeY) {
        float dropShadow = smoothstep(0.006, 0.0, uv.y - lidEdgeY) * smoothstep(0.95, 0.65, abs(ex));
        col *= (1.0 - dropShadow * 0.16 * blinkVal);
      }

      return col;
    }

    vec3 renderArticulatedMouth(vec2 faceUV) {
      float openAmt = clamp(uOpenness, 0.0, 1.0);
      float lowerAmt = max(openAmt, clamp(uLowerLip, 0.0, 1.0));
      float upperAmt = clamp(uUpperLip, 0.0, 1.0);
      float ppAmt = clamp(uW_PP, 0.0, 1.0);
      float ffAmt = clamp(uW_FF, 0.0, 1.0);

      // Exact 9-point pixel-fitted lip seam contour from 4K portrait
      float nx = clamp((faceUV.x - 0.500) / 0.082, -1.5, 1.5);
      float baseSeamY = 0.5970 - 0.0057 * nx * nx - 0.0016 * nx;

      // Subtle bilabial lip micro-compression on closed M/B/P sounds
      if (lowerAmt < 0.015) {
        if (ppAmt > 0.04) {
          vec2 pressDist = (faceUV - vec2(0.500, baseSeamY)) / vec2(0.082, 0.024);
          float pressMask = exp(-2.8 * dot(pressDist, pressDist));
          float dirY = faceUV.y < baseSeamY ? 1.0 : -1.0;
          vec2 uvPress = vec2(
            faceUV.x,
            faceUV.y - dirY * ppAmt * 0.0018 * pressMask
          );
          vec3 pressCol = sampleCrisp(uTex, uvPress);
          float seamAO = smoothstep(0.012, 0.0, abs(faceUV.y - baseSeamY)) * pressMask * ppAmt * 0.14;
          return pressCol * (1.0 - seamAO);
        }
        return sampleCrisp(uTex, faceUV);
      }

      float visSum = max(0.0001, uW_Mid + uW_AA + uW_EE + uW_OO + uW_FF);
      float nAA = uW_AA / visSum;
      float nEE = uW_EE / visSum;
      float nOO = uW_OO / visSum;
      float nFF = uW_FF / visSum;
      float nMid = uW_Mid / visSum;

      // Tight horizontal span for OO pucker (0.044), wide smile for EE (0.084)
      float mouthHalfW = 0.076 * (1.0 + nEE * 0.12 - nOO * 0.44 - nMid * 0.10 - nFF * 0.06);
      float mx = (faceUV.x - 0.500) / mouthHalfW;
      float absMx = abs(mx);

      float curvePow = mix(1.05, 0.62, nOO);
      float archX = pow(max(0.0, 1.0 - min(1.0, absMx * absMx)), curvePow);

      // Coordinated dual-lip articulation: primary lower-lip/jaw drop + proportional subtle upper-lip elevation (22%–28%)
      float lowDrop = lowerAmt * (0.0130 + nAA * 0.0160 + nMid * 0.0040 + nEE * 0.0062 + nOO * 0.0095) * (1.0 - nFF * 0.38) * archX;
      float upScale = clamp(upperAmt, lowerAmt * 0.22, lowerAmt * 0.28);
      float upLift = upScale * (0.0125 + nAA * 0.0100 + nEE * 0.0055 + nOO * 0.0115 + nFF * 0.0055) * archX;

      float upperEdge = baseSeamY - upLift;
      float lowerEdge = baseSeamY + lowDrop;
      float gap = lowerEdge - upperEdge;

      // Localized lip roll / pucker around lip perimeter without pulling the nose/philtrum
      vec2 lipZoneDist = (faceUV - vec2(0.500, 0.602)) / vec2(0.110, 0.044);
      float lipShapeMask = exp(-2.6 * dot(lipZoneDist, lipZoneDist));
      float horizScale = 1.0 - (nEE * 0.09 - nOO * 0.34 - ffAmt * 0.06) * lowerAmt * lipShapeMask;

      float chinMaskX = smoothstep(0.180, 0.070, abs(faceUV.x - 0.500));
      float chinReach = smoothstep(0.715, 0.630, faceUV.y);
      float jawDrop = lowerAmt * (0.0108 + nAA * 0.0145 + nMid * 0.0032 + nEE * 0.0052 + nOO * 0.0085) * (1.0 - nFF * 0.35) * archX * chinMaskX * chinReach;
      // Strict upper vermilion isolation (smoothstep 0.562..0.594 keeps nostrils completely stationary)
      float upperMask = smoothstep(0.562, 0.594, faceUV.y) * lipShapeMask;
      float upperPoutY = nOO * upperAmt * 0.0028 * upperMask;
      float cornerLift = nEE * lowerAmt * 0.0030 * smoothstep(0.03, 0.092, abs(faceUV.x - 0.500)) * exp(-5.0 * pow((faceUV.y - baseSeamY) / 0.04, 2.0));
      float lowerTuck = ffAmt * 0.0026 * archX * smoothstep(0.640, 0.598, faceUV.y) * lipShapeMask;

      vec2 uvLip = faceUV;
      uvLip.x = 0.500 + (faceUV.x - 0.500) * mix(1.0, horizScale, smoothstep(0.675, 0.595, faceUV.y));
      if (faceUV.y < baseSeamY) {
        uvLip.y = min(baseSeamY - 0.0012, faceUV.y + (upLift * 0.92 + upperPoutY) * upperMask + cornerLift);
      } else {
        uvLip.y = max(baseSeamY + 0.0012, faceUV.y - jawDrop - lowerTuck - cornerLift * 0.5);
      }
      vec3 skinCol = sampleCrisp(uTex, uvLip);

      if (faceUV.y <= upperEdge || faceUV.y >= lowerEdge || absMx >= 1.0) {
        return skinCol;
      }

      // Inside Oral Cavity [upperEdge .. lowerEdge]
      float vIn = clamp((faceUV.y - upperEdge) / max(0.0008, gap), 0.0, 1.0);
      float depthV = sin(vIn * 3.14159);
      float cornerAO = mix(0.64, 1.0, sqrt(max(0.0, 1.0 - min(1.0, absMx * absMx))));
      vec3 cavity = vec3(0.24, 0.082, 0.102) * mix(0.78, 1.08, depthV) * cornerAO;

      // Soft natural curved teeth (completely hidden on OO and tight seams!)
      float toothWave = 0.030 * abs(sin(mx * 9.5));
      float teethBottomV = clamp((0.46 + nEE * 0.15) - toothWave, 0.20, 0.64);
      float teethMaskX = smoothstep(0.76, 0.34, absMx);
      float teethVisY = smoothstep(0.10, 0.26, vIn) * smoothstep(teethBottomV + 0.14, teethBottomV - 0.04, vIn);
      float teethPresent = smoothstep(0.0085, 0.0155, gap) * smoothstep(0.62, 0.20, nOO);
      float teethAlpha = teethMaskX * teethVisY * teethPresent;

      float toothSplit = 1.0 - 0.14 * pow(abs(sin(mx * 9.5 + 1.57)), 6.0);
      float lipCastShadow = mix(0.58, 0.95, smoothstep(0.10, 0.42, vIn));
      float archLight = mix(0.76, 1.0, cos(min(1.0, absMx) * 1.15));
      vec3 teethCol = vec3(0.79, 0.72, 0.70) * toothSplit * lipCastShadow * archLight;
      cavity = mix(cavity, teethCol, teethAlpha * 0.88);

      // Soft coral-rose tongue inside lower-center on open AA vowels
      float tongueMaskX = smoothstep(0.54, 0.14, absMx);
      float tongueMaskY = smoothstep(0.52, 0.78, vIn) * smoothstep(0.99, 0.80, vIn);
      float tongueAlpha = tongueMaskX * tongueMaskY * smoothstep(0.014, 0.025, gap) * (0.25 + nAA * 0.75) * smoothstep(0.65, 0.25, nOO);
      vec3 tongueCol = vec3(0.62, 0.31, 0.35) * cornerAO * mix(0.84, 1.02, 1.0 - abs(vIn - 0.72));
      cavity = mix(cavity, tongueCol, tongueAlpha * 0.82);

      // Sample exact boundary lip pixels cleanly (zero shiny lower-lip highlight bleed into upper edge!)
      vec2 lipBoundUV = vec2(uvLip.x, vIn < 0.5 ? (baseSeamY - 0.0014) : (baseSeamY + 0.0014));
      vec3 lipRimCol = sampleCrisp(uTex, lipBoundUV);
      float innerFeather = smoothstep(0.0, 0.0038, faceUV.y - upperEdge)
                         * smoothstep(0.0, 0.0038, lowerEdge - faceUV.y)
                         * smoothstep(1.0, 0.72, absMx);

      return mix(lipRimCol, cavity, innerFeather);
    }

    void main() {
      vec2 px = (vUV - 0.5) * uRes;
      vec2 halfCard = uCardSize * 0.5;
      float cornerR = min(uCardSize.x, uCardSize.y) * 0.092;
      float dist = sdRoundedBox(px, halfCard, cornerR);

      if (dist > 4.5) {
        gl_FragColor = vec4(0.0);
        return;
      }
      if (dist > 0.0) {
        float haloA = smoothstep(4.5, 0.0, dist) * mix(0.42, 0.90, uActiveGlow);
        vec3 haloCol = mix(uHaloBase, uHaloActive, uActiveGlow);
        gl_FragColor = vec4(haloCol, haloA);
        return;
      }

      vec2 pUV = (px / uCardSize) + 0.5;

      // 1. Living 4s Breathing & Gentle Listening Head Sway
      vec2 breathPivot = vec2(0.50, 0.90);
      vec2 bUV = breathPivot + (pUV - breathPivot) / (1.0 + uBreath * 0.011);
      bUV.y -= uBreath * 0.0065 * smoothstep(0.98, 0.22, pUV.y);

      vec2 headPivot = vec2(0.500, 0.780);
      float headMask = smoothstep(0.87, 0.50, bUV.y)
                     * smoothstep(0.04, 0.22, bUV.x)
                     * smoothstep(0.96, 0.78, bUV.x);

      vec2 dNorm = (bUV - vec2(0.500, 0.480)) / vec2(0.28, 0.34);
      float faceDepth = exp(-0.70 * dot(dNorm, dNorm)) * headMask;

      vec2 rel = bUV - headPivot;
      float ang = uHeadRoll * headMask;
      float cs = cos(ang);
      float sn = sin(ang);
      vec2 rotUV = headPivot + vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs);
      vec2 faceUV = rotUV - vec2(uHeadYaw * faceDepth, uHeadPitch * faceDepth);

      // 2. Single-4K-Image Procedural Phoneme Lip-Sync + Jaw Articulation
      vec3 col = renderArticulatedMouth(faceUV);

      // 3. In-Place Upper-Eyelid Blink (Zero detached cheek strip)
      if (uBlink > 0.01) {
        col = applyInPlaceBlink(col, faceUV, uEyeL, uEyeSkinL, uBlink);
        col = applyInPlaceBlink(col, faceUV, uEyeR, uEyeSkinR, uBlink);
      }

      // 4. Eye Catchlight & Subtle Cheek Warmth (Emotional Micro-Expressions)
      float eyeVis = 1.0 - smoothstep(0.15, 0.72, uBlink);
      vec2 glintL = (faceUV - vec2(uEyeL.x - 0.008, (uEyeL.z + uEyeL.w) * 0.5 - 0.006)) / vec2(0.011, 0.009);
      vec2 glintR = (faceUV - vec2(uEyeR.x - 0.008, (uEyeR.z + uEyeR.w) * 0.5 - 0.006)) / vec2(0.011, 0.009);
      float glintMask = (exp(-3.2 * dot(glintL, glintL)) + exp(-3.2 * dot(glintR, glintR))) * eyeVis * uCatchlight * 0.24;
      col = mix(col, vec3(1.0, 0.99, 0.97), clamp(glintMask, 0.0, 0.26));

      vec2 cheekL = (faceUV - vec2(0.325, 0.528)) / vec2(0.068, 0.044);
      vec2 cheekR = (faceUV - vec2(0.675, 0.524)) / vec2(0.068, 0.044);
      float blushMask = (exp(-2.2 * dot(cheekL, cheekL)) + exp(-2.2 * dot(cheekR, cheekR))) * clamp(uCheekWarmth, 0.0, 1.0) * 0.14;
      col = mix(col, col * vec3(1.05, 0.94, 0.96) + vec3(0.12, 0.03, 0.05), clamp(blushMask, 0.0, 0.16));

      // Subtle relaxed lip corner glow lift for warm/excited moods
      float cornerMask = smoothstep(0.045, 0.092, abs(faceUV.x - 0.500)) * smoothstep(0.115, 0.088, abs(faceUV.x - 0.500)) * exp(-7.0 * pow((faceUV.y - uLipSeamY) / 0.032, 2.0));
      col += vec3(0.025, 0.012, 0.016) * cornerMask * clamp(uSmileLift, 0.0, 1.0);

      float edgeAA = smoothstep(0.0, -2.5, dist);
      vec3 finalCol = mix(uHaloBase, col, edgeAA);
      gl_FragColor = vec4(finalCol, 1.0);
    }
  `;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("Avatar Shader Error:", gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VS_SRC));
  gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FS_SRC));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const quad = new Float32Array([
    -1, -1, 0, 1,
     1, -1, 1, 1,
    -1,  1, 0, 0,
     1,  1, 1, 0,
  ]);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

  const aPos = gl.getAttribLocation(prog, "aPos");
  const aUV = gl.getAttribLocation(prog, "aUV");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUV);
  gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 16, 8);

  const uni = (name) => gl.getUniformLocation(prog, name);
  const uTex = uni("uTex");
  const uRes = uni("uRes");
  const uCardSize = uni("uCardSize");
  const uTexStep = uni("uTexStep");
  const uOpenness = uni("uOpenness");
  const uUpperLip = uni("uUpperLip");
  const uLowerLip = uni("uLowerLip");
  const uW_Mid = uni("uW_Mid");
  const uW_AA = uni("uW_AA");
  const uW_EE = uni("uW_EE");
  const uW_OO = uni("uW_OO");
  const uW_FF = uni("uW_FF");
  const uW_PP = uni("uW_PP");
  const uLipSeamY = uni("uLipSeamY");
  const uBlink = uni("uBlink");
  const uHeadYaw = uni("uHeadYaw");
  const uHeadPitch = uni("uHeadPitch");
  const uHeadRoll = uni("uHeadRoll");
  const uBreath = uni("uBreath");
  const uActiveGlow = uni("uActiveGlow");
  const uCatchlight = uni("uCatchlight");
  const uCheekWarmth = uni("uCheekWarmth");
  const uSmileLift = uni("uSmileLift");
  const uHaloBase = uni("uHaloBase");
  const uHaloActive = uni("uHaloActive");
  const uEyeL = uni("uEyeL");
  const uEyeR = uni("uEyeR");
  const uEyeSkinL = uni("uEyeSkinL");
  const uEyeSkinR = uni("uEyeSkinR");

  const mainTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, mainTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  function detectEyeRegion(ctx, w, h, xMinF, xMaxF, yMinF, yMaxF) {
    const x0 = Math.floor(w * xMinF), x1 = Math.floor(w * xMaxF);
    const y0 = Math.floor(h * yMinF), y1 = Math.floor(h * yMaxF);
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    const data = ctx.getImageData(x0, y0, bw, bh).data;

    let sx = 0, sy = 0, sw = 0;
    let minX = bw, maxX = 0;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const idx = (y * bw + x) * 4;
        const lum = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
        if (lum < 56) {
          const weight = 56 - lum;
          sx += x * weight;
          sy += y * weight;
          sw += weight;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }
    const cx = sw ? (x0 + sx / sw) / w : (xMinF + xMaxF) * 0.5;
    const cy = sw ? (y0 + sy / sw) / h : (yMinF + yMaxF) * 0.5;
    const topY = Math.max(yMinF + 0.004, cy - 0.022);
    const botY = Math.min(yMaxF, cy + 0.026);
    const rx = Math.max(0.054, Math.min(0.070, ((maxX - minX) / w) * 0.54));
    const skinBot = Math.max(0.355, topY - 0.003);
    const skinTop = Math.max(0.345, skinBot - 0.016);
    return { cx, cy, rx, topY, botY, skinTop, skinBot };
  }

  function detectLipSeamY(ctx, w, h) {
    const x0 = Math.floor(w * 0.44), x1 = Math.floor(w * 0.56);
    const y0 = Math.floor(h * 0.56), y1 = Math.floor(h * 0.64);
    const bw = x1 - x0, bh = y1 - y0;
    const data = ctx.getImageData(x0, y0, bw, bh).data;
    let bestY = 0.5940;
    let minAvgLum = 999;
    for (let y = 0; y < bh; y++) {
      let sum = 0;
      for (let x = 0; x < bw; x++) {
        const idx = (y * bw + x) * 4;
        sum += data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
      }
      const avg = sum / bw;
      if (avg < minAvgLum) {
        minAvgLum = avg;
        bestY = (y0 + y) / h;
      }
    }
    return bestY;
  }

  let activeLoadToken = 0;
  function loadPortraitTexture(targetSrc, allowFallback = true) {
    const token = ++activeLoadToken;
    const src = String(targetSrc || DEFAULT_AVATAR_SRC).trim() || DEFAULT_AVATAR_SRC;
    activeAvatarSrc = src;
    if (portraitImgEl) portraitImgEl.src = src;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (token !== activeLoadToken) return;
      texW = img.naturalWidth || 2048;
      texH = img.naturalHeight || 2201;

      gl.bindTexture(gl.TEXTURE_2D, mainTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);

      try {
        const probeCanvas = document.createElement("canvas");
        const pw = 590, ph = Math.round(590 * (texH / texW));
        probeCanvas.width = pw;
        probeCanvas.height = ph;
        const pctx = probeCanvas.getContext("2d", { willReadFrequently: true });
        pctx.drawImage(img, 0, 0, pw, ph);

        eyeGeo = {
          l: detectEyeRegion(pctx, pw, ph, 0.30, 0.44, 0.365, 0.432),
          r: detectEyeRegion(pctx, pw, ph, 0.555, 0.70, 0.365, 0.432),
        };
        lipSeamY = detectLipSeamY(pctx, pw, ph);
      } catch {}
      texReady = true;
      portraitShell?.classList.add("is-webgl-ready");
    };
    img.onerror = () => {
      if (token !== activeLoadToken) return;
      if (allowFallback && src !== FALLBACK_AVATAR_SRC) {
        loadPortraitTexture(FALLBACK_AVATAR_SRC, false);
      }
    };
    img.src = src;
  }
  loadPortraitTexture(DEFAULT_AVATAR_SRC, true);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  let lastHaloTime = performance.now();
  const curHaloBase = [0.231, 0.510, 0.965];
  const curHaloActive = [0.145, 0.388, 0.922];

  function renderLoop(now) {
    requestAnimationFrame(renderLoop);
    if (!texReady) return;
    const haloDt = Math.min(0.1, Math.max(0.001, (now - lastHaloTime) / 1000));
    lastHaloTime = now;

    let lip = { mid: 0, aa: 0, ee: 0, oo: 0, ff: 0, pp: 0, openness: 0, upperLip: 0, lowerLip: 0, audioLevel: window.vaniAudioLevel || 0 };
    if (window.VaniLipSync) {
      lip = isSpeaking ? window.VaniLipSync.state : window.VaniLipSync.tickIdle();
    }
    lastLipState = {
      openness: lip.openness || 0,
      upperLip: lip.upperLip || 0,
      lowerLip: lip.lowerLip || 0,
      mid: lip.mid || 0,
      aa: lip.aa || 0,
      ee: lip.ee || 0,
      oo: lip.oo || 0,
      ff: lip.ff || 0,
      pp: lip.pp || 0,
    };

    const breathPhase = now * ((Math.PI * 2) / 4200);
    const breath = Math.sin(breathPhase);
    curBreath = breath;

    const swayPhase = now * 0.00105;
    const talkAmp = isSpeaking ? (0.35 + (lip.openness || 0) * 0.85) : 0;
    const audioRms = isSpeaking ? Math.max(0, Math.min(1, lip.audioLevel || window.vaniAudioLevel || 0)) : 0;
    attentiveBlend += ((isAttentiveListening && !isSpeaking ? 1 : 0) - attentiveBlend) * Math.min(1, haloDt * 6.5);

    const exprCfg = EXPRESSION_PRESETS[currentExpression] || EXPRESSION_PRESETS.neutral;
    const exprBlend = Math.min(1, haloDt * 5.0);
    const tgtCheek = Math.min(1, exprCfg.cheek + audioRms * 0.28 + (document.documentElement.dataset.mood === "partner" ? 0.14 : 0));
    const tgtCatchlight = Math.min(1, exprCfg.catchlight + attentiveBlend * 0.45 + audioRms * 0.16);
    const tgtSmile = Math.min(1, exprCfg.smile + (isSpeaking ? 0.08 : 0));
    curCheekWarmth += (tgtCheek - curCheekWarmth) * exprBlend;
    curCatchlight += (tgtCatchlight - curCatchlight) * exprBlend;
    curSmileLift += (tgtSmile - curSmileLift) * exprBlend;

    const headYaw = Math.sin(swayPhase * 0.82) * (0.012 + talkAmp * 0.012);
    const headPitch =
      Math.sin(swayPhase * 1.15) * 0.005 +
      (isSpeaking ? Math.sin(now * 0.009) * (0.004 + audioRms * 0.014) : 0) -
      attentiveBlend * 0.016;
    const headRoll =
      Math.sin(swayPhase * 0.65 + 0.5) * (0.020 + talkAmp * 0.012) +
      attentiveBlend * 0.044;

    let blinkAmount = 0;
    if (typeof window._forcedBlink === "number" && window._forcedBlink > 0) {
      blinkAmount = Math.min(1, window._forcedBlink);
    } else if (blinkStart > 0) {
      const elapsed = now - blinkStart;
      if (elapsed >= BLINK_DURATION_MS) {
        blinkStart = 0;
        if (!pendingDoubleBlink && Math.random() < 0.18) {
          pendingDoubleBlink = true;
          nextBlinkAt = now + 180;
        } else {
          pendingDoubleBlink = false;
          nextBlinkAt = now + 2800 + Math.random() * 3400;
        }
      } else if (elapsed < BLINK_CLOSE_MS) {
        const p = elapsed / BLINK_CLOSE_MS;
        blinkAmount = p * p * (3 - 2 * p);
      } else {
        const p = (elapsed - BLINK_CLOSE_MS) / BLINK_OPEN_MS;
        blinkAmount = 1.0 - p * p * (3 - 2 * p);
      }
    } else if (now >= nextBlinkAt) {
      blinkStart = now;
    }
    curBlinkAmount = blinkAmount;

    const pH = Math.max(200, canvasH * 0.89);
    const pW = Math.max(190, Math.min(canvasW * 0.86, pH * (texW / Math.max(1, texH))));

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mainTex);
    gl.uniform1i(uTex, 0);

    gl.uniform2f(uRes, canvasW, canvasH);
    gl.uniform2f(uCardSize, pW, pH);
    gl.uniform2f(uTexStep, 1.0 / texW, 1.0 / texH);

    gl.uniform1f(uOpenness, lip.openness || 0);
    gl.uniform1f(uUpperLip, lip.upperLip || 0);
    gl.uniform1f(uLowerLip, lip.lowerLip || 0);
    gl.uniform1f(uW_Mid, lip.mid || 0);
    gl.uniform1f(uW_AA, lip.aa || 0);
    gl.uniform1f(uW_EE, lip.ee || 0);
    gl.uniform1f(uW_OO, lip.oo || 0);
    gl.uniform1f(uW_FF, lip.ff || 0);
    gl.uniform1f(uW_PP, lip.pp || 0);
    gl.uniform1f(uLipSeamY, lipSeamY);

    gl.uniform1f(uBlink, blinkAmount);
    gl.uniform1f(uHeadYaw, headYaw);
    gl.uniform1f(uHeadPitch, headPitch);
    gl.uniform1f(uHeadRoll, headRoll);
    gl.uniform1f(uBreath, breath);
    gl.uniform1f(uActiveGlow, isSpeaking || isThinking ? 1.0 : 0.0);
    gl.uniform1f(uCatchlight, curCatchlight);
    gl.uniform1f(uCheekWarmth, curCheekWarmth);
    gl.uniform1f(uSmileLift, curSmileLift);

    const ds = document.documentElement.dataset;
    const isMorphing = ds.morphing === "true";
    const isUnlocking = ds.unlocking === "true";
    const haloRate = isMorphing ? 1.15 : isUnlocking ? 4.8 : 10.0;
    const haloAlpha = Math.min(1, 1 - Math.exp(-haloDt * haloRate));
    const tgtBase = ds.locked === "true"
      ? [0.937, 0.267, 0.267]
      : ds.mood === "partner"
        ? [0.898, 0.663, 0.612]
        : [0.231, 0.510, 0.965];
    const tgtActive = ds.locked === "true"
      ? [0.863, 0.149, 0.149]
      : ds.mood === "partner"
        ? [0.925, 0.282, 0.600]
        : [0.145, 0.388, 0.922];
    for (let k = 0; k < 3; k++) {
      curHaloBase[k] += (tgtBase[k] - curHaloBase[k]) * haloAlpha;
      curHaloActive[k] += (tgtActive[k] - curHaloActive[k]) * haloAlpha;
    }
    gl.uniform3f(uHaloBase, curHaloBase[0], curHaloBase[1], curHaloBase[2]);
    gl.uniform3f(uHaloActive, curHaloActive[0], curHaloActive[1], curHaloActive[2]);

    gl.uniform4f(uEyeL, eyeGeo.l.cx, eyeGeo.l.rx, eyeGeo.l.topY, eyeGeo.l.botY);
    gl.uniform4f(uEyeR, eyeGeo.r.cx, eyeGeo.r.rx, eyeGeo.r.topY, eyeGeo.r.botY);
    gl.uniform2f(uEyeSkinL, eyeGeo.l.skinTop, eyeGeo.l.skinBot);
    gl.uniform2f(uEyeSkinR, eyeGeo.r.skinTop, eyeGeo.r.skinBot);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  requestAnimationFrame(renderLoop);
})();
