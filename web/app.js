// 高雄輕軌模擬器 v2（C28 高雄高工站 ➔ C27 灣仔內站）
// - 真實 Alstom Citadis 305 連續無段推桿物理（1.30 m/s² 加速、1.20 m/s² 常用煞車、2.50 m/s² EB）
// - 縱向慣性加速度 + 急衝值 (Jerk) + 乘客抱怨氣泡 + 重大事故立即停駛「YOU ARE FIRED.」
// - 高雄輕軌專用五態白燈號誌預告器（橫線／橫線+閃三角／橫線+固三角／直線／閃直線）
// - 進站即時「預估煞停點」+ 俯視 5 節車廂對位 CCTV

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// ---------- Fallbacks for older browsers ----------
if (!("closedBy" in HTMLDialogElement.prototype)) {
  const outside = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let downOut = false;
    dialog.addEventListener("pointerdown", (e) => { downOut = outside(e, dialog); });
    dialog.addEventListener("pointerup", (e) => { if (downOut && outside(e, dialog)) dialog.close(); });
  }
}
if (!("commandForElement" in HTMLButtonElement.prototype)) {
  for (const btn of document.querySelectorAll('button[command="show-modal"][commandfor]')) {
    btn.addEventListener("click", () => {
      const dlg = document.getElementById(btn.getAttribute("commandfor"));
      if (dlg && typeof dlg.showModal === "function") dlg.showModal();
    });
  }
}

// ---------- Web Audio 合成音效 ----------
class LrtAudio {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.motorOsc = null;
    this.motorGain = null;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.motorOsc = this.ctx.createOscillator();
      this.motorOsc.type = "triangle";
      this.motorGain = this.ctx.createGain();
      this.motorGain.gain.value = 0.0;
      const filt = this.ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = 420;
      this.motorOsc.connect(filt).connect(this.motorGain).connect(this.ctx.destination);
      this.motorOsc.start();
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  updateMotor(speedKmh) {
    if (!this.ctx || !this.motorGain || !this.motorOsc) return;
    if (!this.enabled || speedKmh < 0.8) {
      this.motorGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.08);
      return;
    }
    const t = Math.min(1, speedKmh / 50);
    this.motorOsc.frequency.setTargetAtTime(110 + t * 240, this.ctx.currentTime, 0.08);
    this.motorGain.gain.setTargetAtTime(0.015 + t * 0.025, this.ctx.currentTime, 0.1);
  }

  playClick() {
    const ctx = this.ensure();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + 0.03);
    g.gain.setValueAtTime(0.035, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.04);
  }

  playBell() {
    const ctx = this.ensure();
    if (!ctx) return;
    [0, 0.19].forEach((offset, i) => {
      const t0 = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      const base = i === 0 ? 1175 : 988;
      osc.frequency.setValueAtTime(base, t0);
      osc2.frequency.setValueAtTime(base * 2.01, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42);
      osc.connect(g);
      osc2.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc2.start(t0);
      osc.stop(t0 + 0.44);
      osc2.stop(t0 + 0.44);
    });
  }

  playWarnBeep() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(640, t0);
    osc.frequency.setValueAtTime(480, t0 + 0.09);
    g.gain.setValueAtTime(0.05, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.19);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.21);
  }

  playFiredAlarm() {
    const ctx = this.ensure();
    if (!ctx) return;
    [0, 0.22, 0.44].forEach((off) => {
      const t0 = ctx.currentTime + off;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(220, t0);
      osc.frequency.linearRampToValueAtTime(110, t0 + 0.19);
      g.gain.setValueAtTime(0.11, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.21);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.22);
    });
  }

  playArrivalChime() {
    const ctx = this.ensure();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const t0 = ctx.currentTime + i * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.075, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.58);
    });
  }
}

async function inflateZlib(uint8) {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  writer.write(uint8);
  writer.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

// ---------- GLSL Shader ----------
const VERT_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAG_SHADER = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uColorA;
  uniform sampler2D uColorB;
  uniform sampler2D uDepthA;
  uniform sampler2D uDepthB;
  uniform float uBlend;
  uniform float uDeltaS;
  uniform float uFovA;
  uniform float uFovB;
  uniform float uAspect;
  uniform float uTime;
  uniform float uZMax;
  uniform float uHasTwo;

  float sampleDepthMeters(sampler2D dTex, vec2 uv) {
    vec2 rg = texture2D(dTex, uv).rg;
    float hi = floor(rg.r * 255.0 + 0.5);
    float lo = floor(rg.g * 255.0 + 0.5);
    return ((hi * 256.0 + lo) / 65535.0) * uZMax;
  }

  vec2 parallaxUv(vec2 uv, float depthM, float shiftMeters, float fovDeg) {
    float z = max(depthM, 2.2);
    float zPrime = max(1.0, z - shiftMeters);
    float scale = clamp(z / zPrime, 0.88, 1.16);
    float fovFactor = tan(radians(fovDeg * 0.5)) / tan(radians(62.0 * 0.5));
    return ((uv - 0.5) / (scale * fovFactor)) + 0.5;
  }

  vec3 renderSky(vec2 uv, float time) {
    float h = clamp((uv.y - 0.46) / 0.54, 0.0, 1.0);
    vec3 horizon = vec3(0.84, 0.91, 0.97);
    vec3 zenith = vec3(0.28, 0.56, 0.86);
    vec3 col = mix(horizon, zenith, pow(h, 0.65));
    vec2 sunDir = vec2(0.76, 0.84);
    float sd = length((uv - sunDir) * vec2(uAspect, 1.0));
    col += vec3(1.0, 0.95, 0.84) * smoothstep(0.45, 0.0, sd) * 0.28;
    if (uv.y > 0.46) {
      vec2 cu = vec2(uv.x * uAspect * 2.2 - time * 0.014, uv.y * 5.2);
      float c1 = sin(cu.x * 1.45 + sin(cu.y * 1.9) * 1.2) * cos(cu.y * 1.25 + cu.x * 0.55);
      float c2 = sin(cu.x * 3.1 - cu.y * 2.1) * 0.48;
      float cloud = smoothstep(0.08, 0.72, (c1 + c2) * 0.58 + 0.18) * smoothstep(0.46, 0.66, uv.y);
      col = mix(col, vec3(0.99, 0.995, 1.0), cloud * 0.62);
    }
    return col;
  }

  vec2 coverUv(vec2 uv, float viewAspect, float srcAspect) {
    vec2 c = uv - 0.5;
    if (viewAspect > srcAspect) c.y *= (srcAspect / viewAspect);
    else c.x *= (viewAspect / srcAspect);
    return c + 0.5;
  }

  void main() {
    vec2 baseUv = coverUv(vUv, uAspect, 16.0 / 9.0);
    float dA = sampleDepthMeters(uDepthA, clamp(baseUv, vec2(0.001), vec2(0.999)));
    vec2 wUvA = clamp(parallaxUv(baseUv, dA, uDeltaS * uBlend, uFovA), vec2(0.001), vec2(0.999));
    // 直接在 Shader 翻轉 V 軸（相容全部 iOS Safari / Android Chrome，不依賴 imageOrientation）
    vec4 colA = texture2D(uColorA, vec2(wUvA.x, 1.0 - wUvA.y));
    vec4 sceneCol = colA;
    if (uHasTwo > 0.5) {
      float dB = sampleDepthMeters(uDepthB, clamp(baseUv, vec2(0.001), vec2(0.999)));
      vec2 wUvB = clamp(parallaxUv(baseUv, dB, -uDeltaS * (1.0 - uBlend), uFovB), vec2(0.001), vec2(0.999));
      vec4 colB = texture2D(uColorB, vec2(wUvB.x, 1.0 - wUvB.y));
      float wA = 1.0 - uBlend;
      float wB = uBlend;
      float aMix = colA.a * wA + colB.a * wB;
      vec3 rgbMix = aMix > 0.001 ? (colA.rgb * colA.a * wA + colB.rgb * colB.a * wB) / aMix : colA.rgb;
      sceneCol = vec4(rgbMix, aMix);
    }
    vec3 sky = renderSky(vUv, uTime);
    gl_FragColor = vec4(mix(sky, sceneCol.rgb, clamp(sceneCol.a, 0.0, 1.0)), 1.0);
  }
`;

// ---------- 路線與專用號誌定義 ----------
const ZONE_LABELS = {
  c28_station_jianguo: "C28 高雄高工站 · 建工路口",
  dashun_corridor_1: "大順二路雨豆樹綠色隧道",
  wanzhong_crossing: "灣中街平交路口",
  dashun_corridor_2: "大順二路雨豆樹綠廊（近富邦／725號大樓）",
  zhuangjing_crossing: "莊敬路平交路口（西南角停車場）",
  dashun_corridor_3: "大順二路綠廊（Honda／萬家福鼎山店）",
  c27_station_treehole: "C27 灣仔內站 · 鼎山街口（前方樹洞月台）",
};

const COMPLAINTS = [
  "「唉唷！阿伯差點飛出去啦！」",
  "「司機大哥順一點好不好～」",
  "「我的珍珠奶茶打翻了啦！」",
  "「抓緊扶手！剛剛煞太猛了！」",
  "「好晃喔～乘客都要吐了！」",
  "「喂！你是在開雲霄飛車逆？」",
];

function createSignals() {
  return [
    { name: "建工路口", stopS: 73.2, sEnd: 115.0, limit: 25, bellS: 72, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "灣中街口", stopS: 324.5, sEnd: 342.0, limit: 35, bellS: 308, state: "go_solid", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "莊敬路口", stopS: 529.5, sEnd: 552.0, limit: 35, bellS: 512, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false },
    { name: "鼎山街口", stopS: 751.2, sEnd: 794.0, limit: 25, bellS: 745, state: "stop_bar", callTriggered: false, timer: 0, passed: false, belled: false },
  ];
}

const SIGNAL_TEXT = {
  stop_bar: "橫線停止",
  confirm_flash: "三角閃・已感應",
  prepare_solid: "三角固・準備轉綠",
  go_solid: "直線通行",
  go_flash: "閃直・即將停止",
};

class LrtSimulatorV2 {
  constructor() {
    this.audio = new LrtAudio();
    this.manifest = null;
    this.frames = [];
    // 滑動視窗 LRU GPU 快取：原始壓縮封包留在一般記憶體，GPU 同時最多只留 16 張紋理 (~47MB，避免手機 OOM 閃退！)
    this.rawPacks = new Map();        // packId -> { cBytes, dBytes }
    this.availableFrames = new Map(); // idx -> meta（已下載完畢可供解碼之影格）
    this.texCache = new Map();        // idx -> { colorTex, depthTex, bitmap, meta }（LRU）
    this.decodingSet = new Set();     // 正在非同步解碼中的影格 idx
    this.maxGpuFrames = 16;
    this.lastActiveIdx = [-1, -1];
    this.lastShownEntry = null;

    // v2 物理狀態（Citadis 305 真實參數）
    this.s = 66.0;
    this.speed = 0.0;        // m/s（恆為非負值，方向由 this.direction 控制）
    this.direction = 1;      // 1 = F 前進 | -1 = R 慢速倒車（限速 5 km/h）
    this.reverseUsed = false;
    this.accel = 0.0;        // m/s²（實際縱向加速度）
    this.prevAccel = 0.0;
    this.jerk = 0.0;         // m/s³
    this.handleVal = 0;      // -125 (EB) .. -100 (B5) .. 0 (N) .. +100 (P4)
    this.limitAssist = false; // 預設純寫實手動控速（可超過速限至設計極速 70 km/h！）

    // 乘客安全與警告狀態（目前將原 FIRED 條件改為「嚴重警告」，不中斷遊戲！）
    this.comfort = 100.0;
    this.complaints = 0;
    this.complaintCooldown = 0;
    this.seriousWarnings = 0;
    this.warningCooldown = 0;
    this.score = 100;
    this.elapsed = 0.0;
    this.started = false;
    this.finishedC27 = false;
    this.fired = false;
    this.endingPhase = "none";   // none | braking | pause | shown
    this.endingTimer = 0;
    this.endingReason = "";
    this.endingSpeedKmh = 0;
    this.endingPos = 0;
    this.arrivalPending = false;
    this.arrivalTimer = 0;
    this.arrivalRemM = 0;
    this.unlockedTreeHole = false;
    this.overspeedCount = 0;
    this.overspeedCooldown = 0;
    this.severeOverspeedTimer = 0;
    this.overshootWarned = false;
    this.ebHighSpeedCount = 0;
    this.toastTimer = 0;
    this.complaintTimer = 0;
    this.camPitch = 0;
    this.camShake = 0;
    this.signals = createSignals();

    // DOM Elements
    this.viewRig = document.getElementById("view-rig");
    this.glCanvas = document.getElementById("gl-canvas");
    this.fxCanvas = document.getElementById("fx-canvas");
    this.fxCtx = this.fxCanvas.getContext("2d");
    this.elVignette = document.getElementById("danger-vignette");
    this.elZone = document.getElementById("hud-zone");
    this.elLoadPill = document.getElementById("load-pill");
    this.elBoot = document.getElementById("boot-overlay");
    this.elBootStatus = document.getElementById("boot-status");
    this.elBootBar = document.getElementById("boot-bar");
    this.elSpeed = document.getElementById("hud-speed");
    this.elLimit = document.getElementById("hud-limit");
    this.elSpeedSafe = document.getElementById("speed-safe-band");
    this.elSpeedTol = document.getElementById("speed-tol-band");
    this.elSpeedTick = document.getElementById("speed-limit-tick");
    this.elSpeedFill = document.getElementById("speed-fill");
    this.elBottomDock = document.querySelector(".bottom-dock");
    this.elBtnDirF = document.getElementById("btn-dir-f");
    this.elBtnDirR = document.getElementById("btn-dir-r");
    this.elDist = document.getElementById("hud-dist");
    this.elNotch = document.getElementById("hud-notch-label");
    this.elAccelCmd = document.getElementById("hud-accel-cmd");
    this.elSlider = document.getElementById("throttle-slider");
    this.elScore = document.getElementById("hud-score-label");
    this.elToast = document.getElementById("event-toast");
    this.elComplaint = document.getElementById("complaint-bubble");

    this.elSigBox = document.getElementById("signal-repeater");
    this.elSigTri = document.getElementById("sig-tri");
    this.elSigHor = document.getElementById("sig-hor");
    this.elSigVer = document.getElementById("sig-ver");
    this.elSigName = document.getElementById("sig-name");
    this.elSigDist = document.getElementById("sig-dist-label");

    this.elCenterWarn = document.getElementById("center-warning");
    this.elCwIcon = document.getElementById("cw-icon");
    this.elCwTitle = document.getElementById("cw-title");
    this.elCwSub = document.getElementById("cw-sub");

    this.hazard = {
      active: false,
      triggered: false,
      resolved: false,
      crossingS: 332.0, // 灣中街口：真實 3D 黃色計程車自右側車道連續橫越軌道往左側開走（絕不在鐵軌上傻停！）
      offsetR: 13.5,    // 相對主軌道右側偏移量 (公尺)：+13.5m -> 0m -> -16.5m
      lateralSpeed: 5.4, // 約 19.4 km/h 搶快橫越車速
      wheelAngle: 0,
      worldPos: [0, 0, 0],
    };

    this.elComfortBox = document.getElementById("comfort-widget");
    this.elComfortBar = document.getElementById("comfort-bar");
    this.elComfortPct = document.getElementById("comfort-pct");
    this.elGForce = document.getElementById("gforce-label");
    this.elPaxList = Array.from(document.querySelectorAll("#cabin-passengers .pax-person"));
    this.elStrapList = Array.from(document.querySelectorAll("#cabin-straps .strap"));

    this.elStopPanel = document.getElementById("stop-panel");
    this.elStopDist = document.getElementById("stop-dist-text");
    this.elRulerMarker = document.getElementById("ruler-marker");
    this.elRulerPred = document.getElementById("ruler-pred");
    this.elPredCaption = document.getElementById("pred-caption");
    this.elCctvTrain = document.getElementById("cctv-train");

    this.dlgResult = document.getElementById("result-dialog");
    this.dlgFired = document.getElementById("fired-dialog");

    this.leaves = Array.from({ length: 18 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 2.5 + Math.random() * 3.5,
      vx: 0.045 + Math.random() * 0.055,
      vy: 0.032 + Math.random() * 0.035,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 3.2,
      col: Math.random() > 0.45 ? "rgba(128,176,84,0.68)" : "rgba(186,204,96,0.58)",
    }));

    this.initThree();
    this.bindEvents();
    this.bootstrap();
  }

  build3dTaxi() {
    // 使用 Three.js 建立真實立體亮黃色計程車（座標系：+X 前進車頭, +Z 向上, Y 橫向，貼齊 Blender Z-up 空間！）
    const car = new THREE.Group();
    const matYellow = new THREE.MeshStandardMaterial({ color: 0xf6c51c, roughness: 0.34, metalness: 0.18 });
    const matGlass = new THREE.MeshStandardMaterial({ color: 0x1d2b36, roughness: 0.14, metalness: 0.65 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.85, metalness: 0.1 });
    const matWheel = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.92 });
    const matRim = new THREE.MeshStandardMaterial({ color: 0xaab4bc, roughness: 0.35, metalness: 0.8 });
    const matHead = new THREE.MeshBasicMaterial({ color: 0xfff8c4 });
    const matTail = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    const matRoofSign = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });

    // 貼地柔和陰影
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.1, 2.35),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false })
    );
    shadow.position.set(0, 0, 0.05);
    car.add(shadow);

    // 車身下層（長 4.5m × 寬 1.82m × 高 0.68m）
    const body = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.82, 0.68), matYellow);
    body.position.set(0, 0, 0.66);
    car.add(body);

    // 前後保桿與側裙
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(4.66, 1.86, 0.24), matDark);
    bumper.position.set(0, 0, 0.42);
    car.add(bumper);

    // 車廂上層（座艙）
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.62, 0.56), matYellow);
    cabin.position.set(-0.22, 0, 1.24);
    car.add(cabin);

    // 前後擋風玻璃與側窗（立體微突出）
    const windFront = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.50, 0.50), matGlass);
    windFront.position.set(0.92, 0, 1.18);
    windFront.rotation.y = 0.42;
    car.add(windFront);

    const windRear = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.48, 0.48), matGlass);
    windRear.position.set(-1.30, 0, 1.18);
    windRear.rotation.y = -0.36;
    car.add(windRear);

    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(1.96, 1.66, 0.38), matGlass);
    sideWin.position.set(-0.22, 0, 1.22);
    car.add(sideWin);

    // 車頂亮黃色 TAXI 燈殼
    const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.68, 0.14), matDark);
    signBase.position.set(-0.18, 0, 1.58);
    car.add(signBase);
    const signGlow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.60, 0.12), matRoofSign);
    signGlow.position.set(-0.18, 0, 1.64);
    car.add(signGlow);

    // 雙頭燈（+X 車頭方向）與雙尾燈（-X 車尾方向）
    [-0.62, 0.62].forEach((yy) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.36, 0.16), matHead);
      hl.position.set(2.26, yy, 0.72);
      car.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.36, 0.16), matTail);
      tl.position.set(-2.26, yy, 0.74);
      car.add(tl);
    });

    // 4 顆可旋轉 3D 車輪＋輪框
    this.taxiWheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 16);
    const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.26, 8);
    [[1.38, 0.90], [1.38, -0.90], [-1.36, 0.90], [-1.36, -0.90]].forEach(([wx, wy]) => {
      const wg = new THREE.Group();
      wg.position.set(wx, wy, 0.33);
      // Cylinder 預設沿 Y 軸，剛好垂直於車身左右側面！
      const tire = new THREE.Mesh(wheelGeo, matWheel);
      const rim = new THREE.Mesh(rimGeo, matRim);
      wg.add(tire, rim);
      car.add(wg);
      this.taxiWheels.push(wg);
    });

    car.visible = false;
    return car;
  }

  initThree() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.glCanvas, antialias: false, powerPreference: "high-performance" });
    this.glCanvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.showToast("⚠ 裝置顯示記憶體暫時吃緊，正在恢復畫面…", 3.0);
    });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // 獨立 3D 疊加場景（與 Blender 攝影機共用 100% 相同 Z-up 世界座標，用來渲染立體動態闖入車輛！）
    this.overlayScene = new THREE.Scene();
    this.overlayCamera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 400);
    const sun = new THREE.DirectionalLight(0xfff4df, 2.3);
    sun.position.set(-40, -35, 65);
    this.overlayScene.add(sun);
    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x4b5b49, 1.15);
    this.overlayScene.add(hemi);
    this.taxiMesh = this.build3dTaxi();
    this.overlayScene.add(this.taxiMesh);

    const blankColor = new THREE.DataTexture(new Uint8Array([32, 64, 96, 0]), 1, 1, THREE.RGBAFormat);
    blankColor.needsUpdate = true;
    const blankDepth = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
    blankDepth.minFilter = THREE.NearestFilter;
    blankDepth.magFilter = THREE.NearestFilter;
    blankDepth.generateMipmaps = false;
    blankDepth.needsUpdate = true;

    this.uniforms = {
      uColorA: { value: blankColor },
      uColorB: { value: blankColor },
      uDepthA: { value: blankDepth },
      uDepthB: { value: blankDepth },
      uBlend: { value: 0.0 },
      uDeltaS: { value: 0.0 },
      uFovA: { value: 62.0 },
      uFovB: { value: 62.0 },
      uAspect: { value: 16 / 9 },
      uTime: { value: 0.0 },
      uZMax: { value: 250.0 },
      uHasTwo: { value: 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT_SHADER,
      fragmentShader: FRAG_SHADER,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    this.onResize();
  }

  onResize() {
    const w = this.glCanvas.clientWidth || window.innerWidth;
    const h = this.glCanvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.uniforms.uAspect.value = w / Math.max(1, h);
    this.fxCanvas.width = Math.round(w * Math.min(window.devicePixelRatio || 1, 1.5));
    this.fxCanvas.height = Math.round(h * Math.min(window.devicePixelRatio || 1, 1.5));
  }

  bindEvents() {
    window.addEventListener("resize", () => this.onResize());

    this.elSlider.addEventListener("input", () => {
      this.setHandle(parseInt(this.elSlider.value, 10), false);
    });
    this.elSlider.addEventListener("change", () => this.elSlider.blur());

    for (const btn of document.querySelectorAll(".notch-btn")) {
      btn.addEventListener("click", (e) => {
        this.setHandle(parseInt(btn.dataset.val, 10), true);
        e.currentTarget.blur();
      });
    }
    const wireBlur = (id, fn) => {
      document.getElementById(id).addEventListener("click", (e) => {
        fn();
        e.currentTarget.blur();
      });
    };
    wireBlur("btn-accel", () => this.setHandle(Math.min(100, this.handleVal + 15), true));
    wireBlur("btn-brake", () => this.setHandle(Math.max(-100, this.handleVal - 15), true));
    wireBlur("btn-coast", () => this.setHandle(0, true));
    wireBlur("btn-bell", () => this.ringBell());
    wireBlur("btn-reset-top", () => this.resetRun());
    wireBlur("btn-dir-f", () => this.setDirection(1));
    wireBlur("btn-dir-r", () => this.setDirection(-1));
    const btnEbQuick = document.getElementById("btn-eb-quick");
    if (btnEbQuick) btnEbQuick.addEventListener("click", (e) => { this.setHandle(-125, true); e.currentTarget.blur(); });

    const btnAssist = document.getElementById("btn-assist");
    btnAssist.addEventListener("click", (e) => {
      this.limitAssist = !this.limitAssist;
      btnAssist.setAttribute("aria-pressed", String(this.limitAssist));
      btnAssist.classList.toggle("is-on", this.limitAssist);
      btnAssist.textContent = this.limitAssist ? "限速輔助：開" : "限速輔助：關";
      this.showToast(this.limitAssist ? "已開啟限速輔助（自動平穩維持限速）" : "已切換寫實手動點放模式！", 2.0);
      e.currentTarget.blur();
    });

    const btnAudio = document.getElementById("btn-audio");
    const audioLbl = btnAudio.querySelector(".audio-label");
    btnAudio.addEventListener("click", (e) => {
      this.audio.enabled = !this.audio.enabled;
      btnAudio.setAttribute("aria-pressed", String(this.audio.enabled));
      btnAudio.firstChild.textContent = this.audio.enabled ? "🔊 " : "🔇 ";
      if (audioLbl) audioLbl.textContent = this.audio.enabled ? "音效開" : "音效關";
      if (this.audio.enabled) this.audio.ensure();
      e.currentTarget.blur();
    });

    this.dlgResult.addEventListener("close", () => {
      const rv = this.dlgResult.returnValue;
      this.dlgResult.returnValue = "";
      if (rv === "restart") {
        this.resetRun();
      } else if (rv === "continue") {
        this.unlockedTreeHole = true;
        // 解除鼎山街口紅燈，讓玩家安心滑過路口看樹洞月台
        const dingshan = this.signals[3];
        if (dingshan) dingshan.state = "go_solid";
        this.showToast("已解鎖樹洞月台近景段！鼎山街口已轉直桿綠燈 🌳", 4.0);
      }
    });

    this.dlgFired.addEventListener("close", () => {
      this.dlgFired.returnValue = "";
      this.resetRun();
    });

    window.addEventListener("wheel", (e) => {
      if (this.fired || this.endingPhase !== "none" || this.dlgResult.open || this.dlgFired.open || document.getElementById("info-dialog").open) return;
      if (e.target.closest && e.target.closest(".info-scroll")) return;
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      // 滾輪往上推加速、往下拉煞車；按住 Shift 進入 ±1% 超微調；上限夾在 -100 (B5) 避免誤滑觸發 EB 被炒魷魚
      const step = e.shiftKey ? 1 : 5;
      const delta = e.deltaY < 0 ? step : -step;
      const prev = this.handleVal;
      let next = Math.max(-100, Math.min(100, prev + delta));
      // 跨過 0 惰行點時自動輕輕吸住 N 檔，手感像真實主控桿定位溝槽
      if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) next = 0;
      const crossTick = next === 0 || Math.floor(prev / 15) !== Math.floor(next / 15);
      this.setHandle(next, crossTick);
    }, { passive: false });

    window.addEventListener("keydown", (e) => {
      if (this.dlgResult.open || this.dlgFired.open || document.getElementById("info-dialog").open) return;
      if (e.code === "KeyW" || e.code === "ArrowUp") {
        e.preventDefault();
        this.setHandle(Math.min(100, this.handleVal + 15), !e.repeat);
      } else if (e.code === "KeyS" || e.code === "ArrowDown") {
        e.preventDefault();
        this.setHandle(Math.max(-100, this.handleVal - 15), !e.repeat);
      } else if (e.code === "KeyX") {
        this.setHandle(0, true);
      } else if (e.code === "KeyE") {
        this.setHandle(-125, true);
      } else if (e.code === "Space") {
        e.preventDefault();
        this.ringBell();
      } else if (e.code === "KeyR") {
        this.resetRun();
      }
    });
  }

  setHandle(val, clickSound = true) {
    if (this.fired || this.endingPhase !== "none") return;
    val = Math.max(-125, Math.min(100, Math.round(val)));
    if (val === this.handleVal) return;
    this.handleVal = val;
    this.elSlider.value = String(val);
    if (clickSound) this.audio.playClick();
    if (val > 0) this.started = true;

    // 標籤更新
    if (val <= -115) this.elNotch.textContent = "EB 緊急";
    else if (val < -80) this.elNotch.textContent = "B5 強煞";
    else if (val < -50) this.elNotch.textContent = "B3~B4";
    else if (val < -5) this.elNotch.textContent = "B1~B2";
    else if (val <= 5) this.elNotch.textContent = "N 惰行";
    else if (val < 38) this.elNotch.textContent = "P1 微力";
    else if (val < 68) this.elNotch.textContent = "P2 加速";
    else if (val < 90) this.elNotch.textContent = "P3 加速";
    else this.elNotch.textContent = "P4 全速";

    this.elAccelCmd.textContent = val <= -115 ? "EB" : `${val > 0 ? "+" : ""}${val}%`;

    // 更新快捷按鈕高亮（取最接近者）
    let bestBtn = null;
    let bestDiff = 999;
    for (const btn of document.querySelectorAll(".notch-btn")) {
      btn.classList.remove("is-active");
      const diff = Math.abs(parseInt(btn.dataset.val, 10) - val);
      if (diff < bestDiff) { bestDiff = diff; bestBtn = btn; }
    }
    if (bestBtn && bestDiff <= 15) bestBtn.classList.add("is-active");
  }

  setDirection(dir) {
    if (this.fired || this.endingPhase !== "none") return;
    if (dir === this.direction) return;
    if (this.speed > 0.08) {
      this.audio.playWarnBeep();
      this.showToast("請先完全停妥（0 km/h）才能切換 F / R 方向！", 2.0);
      return;
    }
    this.direction = dir;
    this.audio.playClick();
    this.elBtnDirF.classList.toggle("is-active", dir === 1);
    this.elBtnDirF.setAttribute("aria-pressed", String(dir === 1));
    this.elBtnDirR.classList.toggle("is-active", dir === -1);
    this.elBtnDirR.classList.toggle("is-rev", dir === -1);
    this.elBtnDirR.setAttribute("aria-pressed", String(dir === -1));
    if (dir === -1) {
      if (!this.reverseUsed && this.started) {
        this.reverseUsed = true;
        this.score = Math.max(0, this.score - 2);
      }
      this.finishedC27 = false;
      this.arrivalPending = false;
      this.showToast("↺ 已切入倒車檔 R（限速 5 km/h，請注意後方安全）", 2.8);
    } else {
      this.showToast("已切回前進檔 F", 1.5);
    }
  }

  ringBell() {
    if (this.fired) return;
    this.audio.playBell();
    let matched = false;
    for (const sig of this.signals) {
      if (Math.abs(this.s - sig.bellS) <= 34.0 || (this.s >= sig.stopS - 20 && this.s <= sig.sEnd)) {
        if (!sig.belled) {
          sig.belled = true;
          this.showToast(`叮噹！通過「${sig.name}」已鳴警鈴 ✓`, 2.2);
          matched = true;
        }
      }
    }
    if (!matched) this.showToast("叮噹！（提醒路口人車）", 1.1);
  }

  showToast(msg, duration = 2.4) {
    this.elToast.textContent = msg;
    this.elToast.hidden = false;
    this.toastTimer = duration;
  }

  issueSeriousWarning(reason) {
    if (this.warningCooldown > 0) return;
    this.seriousWarnings += 1;
    this.warningCooldown = 3.5;
    this.score = Math.max(0, this.score - 12);
    this.camShake = Math.max(this.camShake, 7.0);
    this.audio.playWarnBeep();
    this.elComplaint.textContent = `🚨 嚴重警告（第 ${this.seriousWarnings} 次）：${reason}`;
    this.elComplaint.hidden = false;
    this.complaintTimer = 3.2;
    this.elVignette.className = "danger-vignette is-danger";
  }

  triggerComplaint(msg, comfortDrop, shakePower = 1.0) {
    this.comfort = Math.max(0, this.comfort - comfortDrop);
    this.complaints += 1;
    this.complaintCooldown = 2.4;
    this.score = Math.max(0, this.score - Math.round(comfortDrop * 0.25));
    this.camShake = Math.max(this.camShake, shakePower * 5.0);
    this.elComplaint.textContent = msg;
    this.elComplaint.hidden = false;
    this.complaintTimer = 2.6;
    this.audio.playWarnBeep();

    if (this.comfort <= 0) {
      // 先改為嚴重警告，不直接結束遊戲；適度恢復至 15% 提醒玩家平穩駕駛
      this.comfort = 15;
      this.issueSeriousWarning("車內乘客過度不適！請放緩加減速力道！");
    }
  }

  triggerFired(reason) {
    if (this.fired || this.endingPhase !== "none") return;
    // 不瞬間定格！先鎖定操控、強制執行 EB 緊急煞停過程，停妥後再靜止 2 秒才緩緩浮現 YOU ARE FIRED.
    this.endingPhase = "braking";
    this.endingReason = reason;
    this.endingSpeedKmh = Math.round(this.speed * 3.6);
    this.endingPos = this.s;
    this.endingTimer = 0;
    this.handleVal = -125;
    this.elSlider.value = "-125";
    this.elNotch.textContent = "EB 緊急";
    this.elAccelCmd.textContent = "EB";
    this.camShake = 16.0;
    this.audio.playFiredAlarm();
    this.elComplaint.textContent = `⚠ 緊急制動介入：${reason}`;
    this.elComplaint.hidden = false;
    this.complaintTimer = 12.0;
    this.elVignette.className = "danger-vignette is-danger";
  }

  openFiredModal() {
    this.fired = true;
    this.endingPhase = "shown";
    this.elCenterWarn.hidden = true;
    document.getElementById("fired-reason").textContent = this.endingReason;
    document.getElementById("fired-pos").textContent = `${this.endingPos.toFixed(1)} m`;
    document.getElementById("fired-speed").textContent = `${this.endingSpeedKmh} km/h`;
    document.getElementById("fired-comfort").textContent = `${Math.round(this.comfort)}%`;
    document.getElementById("fired-complaints").textContent = `${this.complaints} 次`;
    if (typeof this.dlgFired.showModal === "function") {
      this.dlgFired.showModal();
    }
  }

  resetRun() {
    this.s = this.manifest ? this.manifest.route.start_s : 66.0;
    this.speed = 0.0;
    this.direction = 1;
    this.reverseUsed = false;
    if (this.elBtnDirF && this.elBtnDirR) {
      this.elBtnDirF.classList.add("is-active");
      this.elBtnDirF.setAttribute("aria-pressed", "true");
      this.elBtnDirR.classList.remove("is-active", "is-rev");
      this.elBtnDirR.setAttribute("aria-pressed", "false");
    }
    this.accel = 0.0;
    this.prevAccel = 0.0;
    this.jerk = 0.0;
    this.handleVal = 0;
    this.elSlider.value = "0";
    this.comfort = 100.0;
    this.complaints = 0;
    this.complaintCooldown = 0;
    this.seriousWarnings = 0;
    this.warningCooldown = 0;
    this.score = 100;
    this.elapsed = 0.0;
    this.started = false;
    this.finishedC27 = false;
    this.fired = false;
    this.endingPhase = "none";
    this.endingTimer = 0;
    this.endingReason = "";
    this.arrivalPending = false;
    this.arrivalTimer = 0;
    this.unlockedTreeHole = false;
    this.overspeedCount = 0;
    this.overspeedCooldown = 0;
    this.severeOverspeedTimer = 0;
    this.overshootWarned = false;
    this.ebHighSpeedCount = 0;
    this.camPitch = 0;
    this.camShake = 0;
    this.signals = createSignals();
    this.hazard = { active: false, triggered: false, resolved: false, crossingS: 332.0, offsetR: 13.5, lateralSpeed: 5.4, wheelAngle: 0, worldPos: [0, 0, 0] };
    if (this.taxiMesh) this.taxiMesh.visible = false;
    this.elCenterWarn.hidden = true;
    this.elComplaint.hidden = true;
    this.elStopPanel.hidden = true;
    this.elVignette.className = "danger-vignette";
    this.handleVal = -999; // 強制讓 setHandle(0) 重新更新所有快捷段位按鈕高亮為 N
    this.setHandle(0, false);
    this.showToast("已回到 C28 高雄高工站！平穩推推桿 W 發車吧", 2.8);
  }

  async bootstrap() {
    try {
      const resp = await fetch("./packs/manifest.json");
      if (!resp.ok) throw new Error("找不到 ./packs/manifest.json");
      this.manifest = await resp.json();
      this.frames = this.manifest.frames;
      this.uniforms.uZMax.value = this.manifest.z_max || 250.0;
      this.s = this.manifest.route.start_s;

      const sparsePack = this.manifest.packs.find((p) => p.sparse);
      this.elBootStatus.textContent = `載入稀疏關鍵影格（${sparsePack.count} 張，${(sparsePack.color_bytes / 1048576).toFixed(1)} MB）…`;
      this.elBootBar.style.inlineSize = "35%";
      await this.loadPack(sparsePack);
      this.elBootBar.style.inlineSize = "75%";

      // 預先只解碼起點附近的 4 張影格即可開玩（顯存僅 ~12MB！）
      const initialList = this.getBracketingMetaSorted(this.s, 4);
      await Promise.all(initialList.map((m) => this.decodeFrameToGpu(m)));

      this.elBootBar.style.inlineSize = "100%";
      this.elBoot.classList.add("is-hidden");
      this.updateLoadPill();
      this.showToast("已就緒！溫柔推桿加速避免甩傷乘客，注意左上專用號誌！", 3.6);

      this.lastTick = performance.now();
      requestAnimationFrame((t) => this.loop(t));
      this.streamRemainingPacks();
    } catch (err) {
      this.elBootStatus.textContent = `載入失敗：${err.message}`;
      console.error(err);
    }
  }

  async loadPack(pack) {
    const [cResp, dResp] = await Promise.all([fetch(pack.color_url), fetch(pack.depth_url)]);
    if (!cResp.ok || !dResp.ok) throw new Error(`封包 ${pack.id} 下載失敗`);
    const [cBytes, dBytes] = await Promise.all([
      cResp.arrayBuffer().then((b) => new Uint8Array(b)),
      dResp.arrayBuffer().then((b) => new Uint8Array(b)),
    ]);
    // 僅保留壓縮後原始位元組，絕不一次把 528 張塞進 GPU 顯存！
    this.rawPacks.set(pack.id, { cBytes, dBytes });
    for (const f of this.frames) {
      if (f.p === pack.id) this.availableFrames.set(f.idx, f);
    }
    this.updateLoadPill();
  }

  async decodeFrameToGpu(meta) {
    if (!meta) return null;
    if (this.texCache.has(meta.idx)) {
      const hit = this.texCache.get(meta.idx);
      this.texCache.delete(meta.idx);
      this.texCache.set(meta.idx, hit);
      return hit;
    }
    if (this.decodingSet.has(meta.idx)) return null;
    const raw = this.rawPacks.get(meta.p);
    if (!raw) return null;
    this.decodingSet.add(meta.idx);
    try {
      const [dw, dh] = this.manifest.depth_resolution;
      const blob = new Blob([raw.cBytes.subarray(meta.co, meta.co + meta.cl)], { type: "image/webp" });
      // 無選項解碼相容所有手機瀏覽器（V 軸翻轉交由 GLSL Shader 統一處理）
      const bitmap = await createImageBitmap(blob);
      const colorTex = new THREE.Texture(bitmap);
      colorTex.colorSpace = THREE.SRGBColorSpace;
      colorTex.minFilter = THREE.LinearFilter;
      colorTex.magFilter = THREE.LinearFilter;
      colorTex.generateMipmaps = false;
      colorTex.flipY = false;
      colorTex.needsUpdate = true;

      const rawZ = await inflateZlib(raw.dBytes.subarray(meta.do, meta.do + meta.dl));
      const rgbaZ = new Uint8Array(dw * dh * 4);
      for (let y = 0; y < dh; y++) {
        const srcRow = (dh - 1 - y) * dw * 2;
        const dstRow = y * dw * 4;
        for (let x = 0; x < dw; x++) {
          rgbaZ[dstRow + x * 4] = rawZ[srcRow + x * 2];
          rgbaZ[dstRow + x * 4 + 1] = rawZ[srcRow + x * 2 + 1];
          rgbaZ[dstRow + x * 4 + 2] = 0;
          rgbaZ[dstRow + x * 4 + 3] = 255;
        }
      }
      const depthTex = new THREE.DataTexture(rgbaZ, dw, dh, THREE.RGBAFormat, THREE.UnsignedByteType);
      depthTex.minFilter = THREE.NearestFilter;
      depthTex.magFilter = THREE.NearestFilter;
      depthTex.generateMipmaps = false;
      depthTex.needsUpdate = true;

      const entry = { colorTex, depthTex, bitmap, meta };
      this.texCache.set(meta.idx, entry);
      this.evictOldGpuFrames();
      return entry;
    } catch (e) {
      console.warn("影格解碼略過:", meta.idx, e);
      return null;
    } finally {
      this.decodingSet.delete(meta.idx);
    }
  }

  evictOldGpuFrames() {
    while (this.texCache.size > this.maxGpuFrames) {
      const oldestKey = this.texCache.keys().next().value;
      if (oldestKey === this.lastActiveIdx[0] || oldestKey === this.lastActiveIdx[1]) {
        // 保護當前畫面使用中的兩張，移至尾端改踢下一張
        const keep = this.texCache.get(oldestKey);
        this.texCache.delete(oldestKey);
        this.texCache.set(oldestKey, keep);
        continue;
      }
      const old = this.texCache.get(oldestKey);
      this.texCache.delete(oldestKey);
      if (old) {
        old.colorTex.dispose();
        old.depthTex.dispose();
        if (old.bitmap && typeof old.bitmap.close === "function") old.bitmap.close();
      }
    }
  }

  getBracketingMetaSorted(targetS, prefetchCount = 4) {
    const avail = Array.from(this.availableFrames.values()).sort((a, b) => a.s - b.s);
    if (avail.length === 0) return [];
    let pos = avail.findIndex((f) => f.s >= targetS);
    if (pos === -1) pos = avail.length - 1;
    const out = [];
    const seen = new Set();
    const pushIdx = (i) => {
      if (i >= 0 && i < avail.length && !seen.has(avail[i].idx)) {
        seen.add(avail[i].idx);
        out.push(avail[i]);
      }
    };
    pushIdx(pos - 1);
    pushIdx(pos);
    const dirStep = this.direction === -1 ? -1 : 1;
    for (let k = 1; k <= prefetchCount; k++) pushIdx(pos + k * dirStep);
    pushIdx(pos - dirStep);
    return out;
  }

  async streamRemainingPacks() {
    const isCoarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    for (const p of this.manifest.packs.filter((x) => !x.sparse)) {
      try {
        await this.loadPack(p);
        if (isCoarse) await new Promise((r) => setTimeout(r, 180));
      } catch (e) {
        console.warn("背景封包略過:", p.id, e);
      }
    }
  }

  updateLoadPill() {
    const n = this.availableFrames.size;
    const tot = this.manifest ? this.manifest.total_frames : n;
    this.elLoadPill.textContent = n >= tot ? `影格就緒 ${n}/${tot}` : `串流中 ${n}/${tot}`;
  }

  currentSpeedLimit() {
    for (const sig of this.signals) {
      if (this.s >= sig.stopS - 14 && this.s <= sig.sEnd + 6) return sig.limit;
    }
    if (this.s < 120 || this.s > 725) return 25;
    return 40;
  }

  updateSignals(dt) {
    for (const sig of this.signals) {
      const dist = sig.stopS - this.s;

      // 莊敬路口：模擬真實大順路紅燈截斷／優先號誌感應觸動！
      if (sig.name === "莊敬路口" && !sig.passed) {
        if (!sig.callTriggered && dist <= 115 && dist > 0) {
          sig.callTriggered = true;
          sig.state = "confirm_flash";
          sig.timer = 0;
          this.showToast("莊敬路口已感應輕軌！三角閃爍準備轉綠，先滑行減速", 3.0);
        }
        if (sig.callTriggered) {
          sig.timer += dt;
          if (sig.state === "confirm_flash" && sig.timer >= 5.2) {
            sig.state = "prepare_solid";
          } else if (sig.state === "prepare_solid" && sig.timer >= 7.4) {
            sig.state = "go_solid";
            this.showToast("莊敬路口已轉「直線通行」✓", 2.0);
          }
        }
      }

      // 冒進紅燈改為「嚴重警告」，不直接結束遊戲
      const isStopState = sig.state === "stop_bar" || sig.state === "confirm_flash" || sig.state === "prepare_solid";
      if (!sig.passed && this.s > sig.stopS + 1.2) {
        sig.passed = true;
        if (isStopState && this.speed > 1.0 && !this.unlockedTreeHole) {
          this.issueSeriousWarning(`冒進「${sig.name}」橫線停止號誌！請注意左上燈號！`);
        }
      }
    }

    // 找下一個尚未通過的路口更新駕駛台放大號誌燈箱（依草圖移除多餘文字，靠白燈圖形判讀！）
    const nextSig = this.signals.find((x) => !x.passed) || this.signals[this.signals.length - 1];
    const dist = Math.max(0, nextSig.stopS - this.s);
    this.elSigName.textContent = nextSig.name;
    this.elSigDist.textContent = nextSig.passed ? "已通過" : `距停止線 ${dist.toFixed(1)} m`;

    this.elSigTri.classList.remove("is-blink");
    this.elSigVer.classList.remove("is-blink");
    this.elSigTri.setAttribute("fill", "none");
    this.elSigTri.setAttribute("stroke", "#303840");
    this.elSigHor.setAttribute("fill", "#2a3036");
    this.elSigVer.setAttribute("fill", "#2a3036");
    this.elSigBox.className = "signal-repeater";

    if (nextSig.state === "stop_bar") {
      this.elSigHor.setAttribute("fill", "#f8fafc");
      this.elSigBox.classList.add("is-stop");
    } else if (nextSig.state === "confirm_flash") {
      this.elSigHor.setAttribute("fill", "#f8fafc");
      this.elSigTri.setAttribute("fill", "#fde047");
      this.elSigTri.setAttribute("stroke", "#fef08a");
      this.elSigTri.classList.add("is-blink");
      this.elSigBox.classList.add("is-warn");
    } else if (nextSig.state === "prepare_solid") {
      this.elSigHor.setAttribute("fill", "#f8fafc");
      this.elSigTri.setAttribute("fill", "#f8fafc");
      this.elSigTri.setAttribute("stroke", "#f8fafc");
      this.elSigBox.classList.add("is-warn");
    } else if (nextSig.state === "go_solid") {
      this.elSigVer.setAttribute("fill", "#f8fafc");
      this.elSigBox.classList.add("is-go");
    } else if (nextSig.state === "go_flash") {
      this.elSigVer.setAttribute("fill", "#fde047");
      this.elSigVer.classList.add("is-blink");
      this.elSigBox.classList.add("is-warn");
    }
  }

  stepPhysics(dt) {
    if (this.fired || this.endingPhase === "shown") return;

    // 階段式事故終局：先真實急煞停妥 → 靜止沉澱 2.0 秒 → 再緩緩浮現 YOU ARE FIRED.
    if (this.endingPhase === "braking" || this.endingPhase === "pause") {
      if (this.endingPhase === "braking") {
        this.accel = -2.50;
        this.speed = Math.max(0.0, this.speed + this.accel * dt);
        const endMax = this.manifest ? this.manifest.route.end_s : 823.0;
        this.s = Math.min(endMax, this.s + this.speed * dt);
        this.camPitch += (-this.accel * 5.0 - this.camPitch) * Math.min(1, dt * 8);
        this.camShake = Math.max(this.speed > 0.2 ? 4.5 : 0, this.camShake - dt * 12);
        this.audio.updateMotor(this.speed * 3.6);
        this.elSpeed.textContent = String(Math.round(this.speed * 3.6));
        if (this.speed <= 0.02) {
          this.speed = 0;
          this.accel = 0;
          this.endingPhase = "pause";
          this.endingTimer = 0;
          this.endingPos = this.s;
          this.audio.updateMotor(0);
          this.elVignette.className = "danger-vignette is-fadeout";
        }
      } else {
        this.camPitch += (0 - this.camPitch) * Math.min(1, dt * 4);
        this.camShake = Math.max(0, this.camShake - dt * 16);
        this.endingTimer += dt;
        if (this.endingTimer >= 2.0) {
          this.openFiredModal();
        }
      }
      return;
    }

    // 正常到站停妥後也保留 1.4 秒緩衝，讓玩家先感受停穩與看見樹洞月台再緩緩浮現結算
    if (this.arrivalPending) {
      this.arrivalTimer += dt;
      this.camPitch += (0 - this.camPitch) * Math.min(1, dt * 5);
      if (this.arrivalTimer >= 1.4) {
        this.arrivalPending = false;
        this.openResultDialog(this.arrivalRemM);
      }
      return;
    }

    const kmhNow = this.speed * 3.6;
    const limit = this.currentSpeedLimit();

    // Citadis 305 真實目標加速度計算
    let targetAccel = 0;
    const h = this.handleVal;
    if (h > 5) {
      const pFrac = h / 100;
      // 高速恆功率曲線略微衰減，貼近真實輕軌牽引力
      const powerTaper = Math.max(0.45, 1.0 - (kmhNow / 80) * 0.55);
      targetAccel = 1.30 * pFrac * powerTaper;
      // 限速輔助：僅在手動開啟時自動收力維持限速；預設關閉可自由超速
      if (this.limitAssist && kmhNow >= limit - 0.8) {
        const diff = limit - kmhNow;
        targetAccel = Math.max(-0.25, Math.min(targetAccel, diff * 0.45));
      }
    } else if (h <= -115) {
      targetAccel = -2.50; // EB 緊急煞車（電磁軌煞＋撒砂）
    } else if (h < -5) {
      const bFrac = Math.min(1.0, Math.abs(h) / 100);
      targetAccel = -1.20 * bFrac;
    } else {
      // N 惰行：真實鋼輪／鋼軌極低滾動阻力（40 km/h 下約 -0.07 m/s²，每 4 秒掉約 1 km/h！）
      targetAccel = this.speed > 0.04 ? -0.015 - 0.00045 * this.speed * this.speed : 0;
    }

    // 急衝值限制與慣性爬升（讓車身真正有加減速慣性與頓挫）
    const rawDa = targetAccel - this.accel;
    const maxJerkApply = h <= -115 ? 7.5 : 3.2; // 刻意允許太猛的推拉造成明顯 Jerk
    const stepA = Math.max(-maxJerkApply * dt, Math.min(maxJerkApply * dt, rawDa));
    this.prevAccel = this.accel;
    this.accel += stepA;
    if (this.speed <= 0.01 && targetAccel <= 0) this.accel = 0;
    this.jerk = (this.accel - this.prevAccel) / dt;

    // 速度與里程更新（前進上限 Citadis 305 設計極速 70 km/h；倒車限速 5 km/h = 1.39 m/s）
    const maxV = this.direction === -1 ? 1.39 : 19.44;
    this.speed = Math.max(0.0, Math.min(maxV, this.speed + this.accel * dt));
    const minS = this.manifest ? this.manifest.route.start_s : 66.0;
    const maxS = this.unlockedTreeHole ? this.manifest.route.end_s : this.manifest.route.c27_stop_s + 13.0;
    this.s = Math.max(minS, Math.min(maxS, this.s + this.speed * this.direction * dt));
    if ((this.s >= maxS && this.direction === 1) || (this.s <= minS && this.direction === -1)) {
      if (this.speed > 0) this.speed = 0;
    }

    if (this.started && !this.finishedC27) this.elapsed += dt;

    const kmh = this.speed * 3.6;
    this.audio.updateMotor(kmh);

    // ---------- 乘客慣性、抱怨與危險判定（目前以嚴重警告為主，不中斷遊戲） ----------
    this.complaintCooldown = Math.max(0, this.complaintCooldown - dt);
    this.warningCooldown = Math.max(0, this.warningCooldown - dt);
    const absA = Math.abs(this.accel);
    const absJ = Math.abs(this.jerk);
    const isEmergency = h <= -115 && this.speed > 2.2;

    if (isEmergency && this.complaintCooldown <= 0) {
      // 閃避突發闖入車輛時的急煞視為「合理防禦駕駛」，大幅減免扣分並給予正向回饋！
      if (this.hazard.active && this.hazard.state !== "escaping") {
        this.triggerComplaint("「好險！司機大哥反應超快！」", 6, 1.5);
      } else {
        this.ebHighSpeedCount += 1;
        if (this.ebHighSpeedCount >= 2 || kmh > 36) {
          this.triggerComplaint("「啊——！！緊急煞車差點摔倒了！」", 18, 1.8);
        } else {
          this.triggerComplaint("「幹嘛突然急煞啦！！嚇死人！」", 14, 1.5);
        }
      }
    } else if (this.speed > 1.2 && (absJ > 2.8 || absA > 1.22) && this.complaintCooldown <= 0) {
      const msg = COMPLAINTS[this.complaints % COMPLAINTS.length];
      this.triggerComplaint(msg, absJ > 3.2 ? 12 : 8, 1.0);
    } else if (absA <= 1.0 && absJ <= 1.4) {
      // 平穩駕駛穩定回復舒適度
      this.comfort = Math.min(100, this.comfort + dt * 2.2);
    }

    // ---------- 突發意外狀況：真實 3D 黃色計程車自右側車道連續橫越灣中街口（絕不在鐵軌上傻停！） ----------
    const hz = this.hazard;
    if (!hz.triggered && this.s >= hz.crossingS - 72 && this.s < hz.crossingS - 18) {
      hz.triggered = true;
      hz.active = true;
      hz.offsetR = 13.5; // 從右側車道加速開進來
      hz.wheelAngle = 0;
      this.audio.playWarnBeep();
      this.camShake = Math.max(this.camShake, 4.5);
    }

    if (hz.active) {
      const distToCar = hz.crossingS - this.s;
      // 連續橫越（絕不停在鐵軌中間！若列車減速則維持穩定橫穿車速駛離到左側車道）
      hz.offsetR -= hz.lateralSpeed * dt;
      hz.wheelAngle += (hz.lateralSpeed / 0.33) * dt;

      const tb = this.getTrackBasisAtS(hz.crossingS);
      if (tb && this.taxiMesh) {
        const wx = tb.x + tb.rx * hz.offsetR;
        const wy = tb.y + tb.ry * hz.offsetR;
        hz.worldPos = [wx, wy, 0.0];
        this.taxiMesh.position.set(wx, wy, 0.02);
        // 車頭朝向 (-rx, -ry) 從右側開向左側
        const heading = Math.atan2(-tb.ry, -tb.rx);
        this.taxiMesh.rotation.set(0, 0, heading);
        this.taxiMesh.visible = true;
        for (const wg of this.taxiWheels) wg.rotation.y = hz.wheelAngle;
      }

      // 擦撞判定：僅當計程車車體橫跨主軌道（|offsetR| <= 2.6m）且車頭進入危險距離時才判定撞上
      if (!hz.resolved && distToCar <= 5.2 && distToCar >= -1.8 && Math.abs(hz.offsetR) <= 2.6 && this.speed > 2.0) {
        hz.resolved = true;
        this.triggerFired("未及時煞停撞上橫越灣中街口之計程車，發生重大行車事故！");
        return;
      }

      // 已安全駛離左側車道或被列車驚險讓過
      if (hz.offsetR < -16.5 || distToCar < -5.5) {
        if (!hz.resolved) {
          hz.resolved = true;
          this.score = Math.min(100, this.score + 10);
          this.showToast("✓ 漂亮防禦駕駛！計程車已從車頭前驚險通過！", 3.4);
        }
        hz.active = false;
        if (this.taxiMesh) this.taxiMesh.visible = false;
      }
    }

    // ---------- 畫面正中央大型醒目警告號誌（優先級：闖入 > 停止號誌 > 超速 +5 寬容外） ----------
    const nextSigForWarn = this.signals.find((x) => !x.passed);
    const sigDistWarn = nextSigForWarn ? nextSigForWarn.stopS - this.s : 999;
    const isNextStop = nextSigForWarn && (nextSigForWarn.state === "stop_bar" || nextSigForWarn.state === "confirm_flash" || nextSigForWarn.state === "prepare_solid");
    if (hz.active && hz.offsetR > -3.5) {
      this.elCenterWarn.hidden = false;
      this.elCenterWarn.className = "center-warning";
      this.elCwIcon.textContent = "🚨";
      this.elCwTitle.textContent = "車輛自右側橫越闖入！減速急煞！";
      this.elCwSub.textContent = `距路口 ${Math.max(0, hz.crossingS - this.s).toFixed(1)} m · 按 E 或 EB`;
    } else if (this.direction === -1 && this.speed > 0.05) {
      this.elCenterWarn.hidden = false;
      this.elCenterWarn.className = "center-warning is-amber";
      this.elCwIcon.textContent = "↺";
      this.elCwTitle.textContent = "倒車對位中（限速 5 km/h）";
      this.elCwSub.textContent = "請注意後方安全並慢速對齊停止線";
    } else if (isNextStop && sigDistWarn <= 55 && sigDistWarn >= 0 && this.speed > 0.8) {
      this.elCenterWarn.hidden = false;
      this.elCenterWarn.className = "center-warning";
      this.elCwIcon.textContent = "🛑";
      this.elCwTitle.textContent = "前方停止號誌（橫線）";
      this.elCwSub.textContent = `距 ${nextSigForWarn.name} ${sigDistWarn.toFixed(1)} m，請減速停車`;
    } else if (kmh > limit + 5.0 && this.direction === 1) {
      this.elCenterWarn.hidden = false;
      this.elCenterWarn.className = "center-warning is-amber";
      this.elCwIcon.textContent = "⚠";
      this.elCwTitle.textContent = "超速警告！";
      this.elCwSub.textContent = `目前 ${Math.round(kmh)} km/h ／ 限速 ${limit}（容許 ${limit + 5}）`;
    } else {
      this.elCenterWarn.hidden = true;
    }

    // 畫面俯仰點頭 + 單節車廂 8 名乘客與 8 條拉環隨慣性同步搖晃
    const targetPitch = -this.accel * 6.5;
    this.camPitch += (targetPitch - this.camPitch) * Math.min(1, dt * 7);
    this.camShake = Math.max(0, this.camShake - dt * 20);
    const baseAngle = -this.accel * 15 - this.jerk * 2.2;
    const tSec = performance.now() / 1000;
    for (let i = 0; i < this.elPaxList.length; i++) {
      const g = this.elPaxList[i];
      const px = g.dataset.x;
      const mul = parseFloat(g.dataset.mul || "1");
      const sway = this.speed > 0.3 ? Math.sin(tSec * 4.5 + i * 0.9) * Math.min(3.0, this.speed * 0.25) : 0;
      const ang = Math.max(-34, Math.min(34, baseAngle * mul + sway));
      g.setAttribute("transform", `rotate(${ang.toFixed(1)} ${px} 44)`);
    }
    const strapDx = Math.max(-7.5, Math.min(7.5, -this.accel * 3.8 - this.jerk * 0.6));
    for (let i = 0; i < this.elStrapList.length; i++) {
      const st = this.elStrapList[i];
      const sx = parseFloat(st.dataset.x);
      const wave = this.speed > 0.3 ? Math.sin(tSec * 5.2 + i * 0.7) * 0.9 : 0;
      st.setAttribute("d", `M${sx},12 L${(sx + strapDx + wave).toFixed(1)},21`);
    }

    // 紅黃框警示
    if (this.comfort < 35 || isEmergency || absA > 1.15) this.elVignette.className = "danger-vignette is-danger";
    else if (this.comfort < 68 || absA > 1.0) this.elVignette.className = "danger-vignette is-warn";
    else this.elVignette.className = "danger-vignette";

    // 超速警示：+5 km/h 容許值寬容帶（25→30 / 40→45 皆不警告、不扣分！）
    const effLimit = this.direction === -1 ? 5 : limit;
    const warnLimit = effLimit + (this.direction === -1 ? 0.5 : 5.0);
    this.overspeedCooldown = Math.max(0, this.overspeedCooldown - dt);
    if (kmh > warnLimit && this.overspeedCooldown <= 0) {
      this.overspeedCount++;
      this.score = Math.max(0, this.score - 5);
      this.overspeedCooldown = 3.0;
      this.showToast(`超速警告！此區段限速 ${effLimit} km/h（容許至 ${effLimit + 5}）`, 2.0);
    }
    if (kmh > limit + 15.0 && this.direction === 1) {
      this.severeOverspeedTimer += dt;
      if (this.severeOverspeedTimer >= 4.0) {
        this.severeOverspeedTimer = 0;
        this.issueSeriousWarning(`嚴重超速（限速 ${limit} km/h，實際 ${Math.round(kmh)} km/h）！請減速！`);
      }
    } else {
      this.severeOverspeedTimer = Math.max(0, this.severeOverspeedTimer - dt * 2);
    }

    // 過走闖入鼎山街口：僅在移動中觸發「單次」嚴重警告，避免停妥後無限重複跳警告
    const c27Stop = this.manifest.route.c27_stop_s;
    const remM = c27Stop - this.s;
    if (!this.unlockedTreeHole && !this.finishedC27 && !this.overshootWarned && remM < -10.0 && this.speed > 0.1) {
      this.overshootWarned = true;
      this.issueSeriousWarning(`超出 C27 停止線 ${Math.abs(remM).toFixed(1)} m，請盡快煞停！`);
    }

    // 只要進入 C27 區域（含過走 13m 範圍內）且完全停妥，就正常在 1.4 秒後進入結算（不再無限卡住！）
    if (!this.finishedC27 && !this.arrivalPending && this.started && this.speed < 0.06 && remM <= 10.0 && this.s > 730.0) {
      this.finishedC27 = true;
      this.arrivalPending = true;
      this.arrivalTimer = 0;
      this.arrivalRemM = remM;
      this.audio.playArrivalChime();
      if (remM < -10.0) {
        this.showToast(`⚠ 已停妥，但嚴重過走 ${Math.abs(remM).toFixed(1)} m！正在結算…`, 2.2);
      } else {
        this.showToast("✓ C27 灣仔內站停妥，車門開啟中…", 2.0);
      }
    }

    // 路口更新
    this.updateSignals(dt);

    // 更新儀表 UI
    this.elSpeed.textContent = String(Math.round(kmh));
    this.elLimit.textContent = `限速 ${limit}`;
    const gaugeMax = 70;
    const limPct = (limit / gaugeMax) * 100;
    const tolPct = (5.0 / gaugeMax) * 100;
    this.elSpeedSafe.style.inlineSize = `${limPct}%`;
    this.elSpeedTol.style.insetInlineStart = `${limPct}%`;
    this.elSpeedTol.style.inlineSize = `${tolPct}%`;
    this.elSpeedTick.style.insetInlineStart = `${limPct}%`;
    this.elSpeedFill.style.inlineSize = `${Math.min(100, (kmh / gaugeMax) * 100)}%`;
    this.elSpeedFill.style.background = kmh > limit + 5.0 ? "#e5484d" : kmh > limit ? "#f4b429" : "#34d06f";
    this.elScore.textContent = `評分 ${this.score}`;

    this.elComfortPct.textContent = `${Math.round(this.comfort)}%`;
    this.elComfortBar.style.inlineSize = `${this.comfort}%`;
    this.elComfortBar.style.background = this.comfort < 35 ? "#e5484d" : this.comfort < 68 ? "#f4b429" : "#34d06f";
    this.elComfortBox.className = "cabin-comfort-card" + (this.comfort < 35 ? " is-danger" : this.comfort < 68 ? " is-warn" : "");
    this.elGForce.textContent = `${this.accel >= 0 ? "+" : ""}${this.accel.toFixed(2)} m/s²`;

    this.elDist.textContent = this.unlockedTreeHole
      ? `樹洞段 ${(this.manifest.route.end_s - this.s).toFixed(1)} m`
      : remM >= 0 ? `距 C27 ${remM.toFixed(1)} m` : `過線 ${Math.abs(remM).toFixed(1)} m`;

    // 進站倒數尺 + 即時預估煞停點 + 俯視 CCTV
    if (!this.unlockedTreeHole && remM <= 65 && remM >= -10.5) {
      this.elStopPanel.hidden = false;
      this.elStopDist.textContent = `${remM >= 0 ? "" : "+"}${Math.abs(remM).toFixed(1)} m`;
      const pct = Math.max(0, Math.min(100, ((35 - remM) / 45) * 100));
      this.elRulerMarker.style.insetInlineStart = `${pct}%`;
      this.elCctvTrain.style.insetInlineStart = `${pct}%`;

      if (this.speed > 0.3) {
        const effDecel = this.accel < -0.15 ? Math.abs(this.accel) : 1.0; // 若尚未煞車，預設以常用 1.0 m/s² 估算
        const stopDist = (this.speed * this.speed) / (2 * effDecel);
        const predRem = remM - stopDist;
        const predPct = Math.max(0, Math.min(100, ((35 - predRem) / 45) * 100));
        this.elRulerPred.style.display = "block";
        this.elRulerPred.style.insetInlineStart = `${predPct}%`;
        this.elPredCaption.textContent = `預估停點：${predRem >= 0 ? "線前 " : "過頭 "}${Math.abs(predRem).toFixed(1)} m`;
      } else {
        this.elRulerPred.style.display = "none";
        this.elPredCaption.textContent = Math.abs(remM) <= 0.5 ? "✓ 完美進入 S 級範圍！" : `誤差 ${Math.abs(remM * 100).toFixed(0)} cm`;
      }
    } else {
      this.elStopPanel.hidden = true;
    }

    const [a] = this.findBracketingLoadedFrames(this.s);
    if (a && a.meta.zone) this.elZone.textContent = ZONE_LABELS[a.meta.zone] || a.meta.zone;
  }

  openResultDialog(remM) {
    const errCm = Math.abs(remM * 100);
    let grade = "C";
    let bonus = 0;
    if (errCm <= 50 && this.comfort >= 85) { grade = "S"; bonus = 20; }
    else if (errCm <= 150) { grade = "A"; bonus = 10; }
    else if (errCm <= 400) { grade = "B"; bonus = 0; }
    else if (remM < -10.0) { grade = "D"; bonus = -20; }
    else { grade = "C"; bonus = -10; }

    const bellsOk = this.signals.filter((x) => x.belled).length;
    const totalScore = Math.max(0, Math.min(100, this.score + bonus + bellsOk * 2 - 8));
    const mm = String(Math.floor(this.elapsed / 60)).padStart(2, "0");
    const ss = String(Math.floor(this.elapsed % 60)).padStart(2, "0");

    document.getElementById("res-grade").textContent = grade;
    document.getElementById("res-error").textContent = `${errCm.toFixed(1)} cm（${remM >= 0 ? "線前" : "過頭"}）`;
    document.getElementById("res-time").textContent = `${mm}:${ss}`;
    document.getElementById("res-comfort").textContent = `${Math.round(this.comfort)}%`;
    document.getElementById("res-bells").textContent = `${bellsOk} / ${this.signals.length}`;
    document.getElementById("res-overspeed").textContent = `${this.overspeedCount} 次（嚴重警告 ${this.seriousWarnings} 次）`;
    document.getElementById("res-score").textContent = `${totalScore} 分`;
    if (typeof this.dlgResult.showModal === "function") this.dlgResult.showModal();
  }

  findBracketingLoadedFrames(targetS) {
    // 觸發滑動視窗預先解碼前方／後方鄰近影格（上限 16 張 GPU 紋理）
    const wantList = this.getBracketingMetaSorted(targetS, 4);
    for (const m of wantList) {
      if (!this.texCache.has(m.idx) && !this.decodingSet.has(m.idx)) {
        this.decodeFrameToGpu(m);
      }
    }
    let bestLow = null, bestHigh = null;
    for (const entry of this.texCache.values()) {
      const fs = entry.meta.s;
      if (fs <= targetS && (!bestLow || fs > bestLow.meta.s)) bestLow = entry;
      if (fs >= targetS && (!bestHigh || fs < bestHigh.meta.s)) bestHigh = entry;
    }
    if (!bestLow && !bestHigh) return [this.lastShownEntry, null];
    if (!bestLow) return [bestHigh, null];
    if (!bestHigh || bestLow.meta.idx === bestHigh.meta.idx) return [bestLow, null];
    return [bestLow, bestHigh];
  }

  // 依 manifest 影格內精準 3D 軌道座標插值出任一里程 s 的中心點與水平右法向量
  getTrackBasisAtS(targetS) {
    if (!this.frames || this.frames.length === 0) return null;
    let lo = this.frames[0], hi = this.frames[this.frames.length - 1];
    for (let i = 0; i < this.frames.length; i++) {
      const f = this.frames[i];
      if (f.s <= targetS) lo = f;
      if (f.s >= targetS) { hi = f; break; }
    }
    const span = Math.max(1e-4, hi.s - lo.s);
    const t = Math.max(0, Math.min(1, (targetS - lo.s) / span));
    const lerp3 = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const p = lerp3(lo.pos, hi.pos);
    const rRaw = lerp3(lo.right, hi.right);
    const rLen = Math.hypot(rRaw[0], rRaw[1]) || 1;
    return { x: p[0], y: p[1], z: 0.0, rx: rRaw[0] / rLen, ry: rRaw[1] / rLen };
  }

  // 將世界 3D 點投影到 #fx-canvas 螢幕像素座標（完全對齊 WebGL coverUv + fov）
  projectWorldToCanvas(wx, wy, wz, camFrame) {
    const dx = wx - camFrame.pos[0];
    const dy = wy - camFrame.pos[1];
    const dz = wz - camFrame.pos[2];
    const depth = dx * camFrame.fwd[0] + dy * camFrame.fwd[1] + dz * camFrame.fwd[2];
    if (depth <= 0.6) return null;
    const xc = dx * camFrame.right[0] + dy * camFrame.right[1] + dz * camFrame.right[2];
    const yc = dx * camFrame.up[0] + dy * camFrame.up[1] + dz * camFrame.up[2];
    const tanX = Math.tan((camFrame.fov * Math.PI) / 360);
    const srcAspect = 16 / 9;
    const tanY = tanX / srcAspect;
    const u = 0.5 + 0.5 * (xc / (depth * tanX));
    const v = 0.5 - 0.5 * (yc / (depth * tanY));

    const w = this.fxCanvas.width;
    const h = this.fxCanvas.height;
    const viewAspect = w / Math.max(1, h);
    let sx, sy;
    if (viewAspect > srcAspect) {
      sx = u * w;
      sy = ((v - 0.5) * (viewAspect / srcAspect) + 0.5) * h;
    } else {
      sx = ((u - 0.5) * (srcAspect / viewAspect) + 0.5) * w;
      sy = v * h;
    }
    return { x: sx, y: sy, depth };
  }

  renderArOverlays(ctx, camFrame, nowSec) {
    if (!camFrame) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const blinkOn = Math.floor(nowSec * 3.6) % 2 === 0;

    // 若 3D 黃色計程車正在橫越，在車頂上方精準投影一個簡潔紅色警示三角標記（不遮擋 3D 車體）
    if (this.hazard.active && this.hazard.offsetR > -3.5) {
      const wp = this.hazard.worldPos;
      const pTopCar = this.projectWorldToCanvas(wp[0], wp[1], 2.25, camFrame);
      if (pTopCar) {
        ctx.save();
        const r = Math.max(10, 14 * dpr);
        ctx.fillStyle = blinkOn ? "#ff3b30" : "#facc15";
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(pTopCar.x, pTopCar.y - r);
        ctx.lineTo(pTopCar.x - r * 0.9, pTopCar.y + r * 0.65);
        ctx.lineTo(pTopCar.x + r * 0.9, pTopCar.y + r * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 繪製前方最近尚未通過的路口：1) 實景號誌鎖定方框＋即時燈號  2) 軌道停止線透視標線＋距離公尺
    const targets = this.signals.filter((sg) => sg.stopS >= this.s - 1.5 && sg.stopS - this.s <= 130);
    for (const sig of targets.slice(0, 1)) {
      const tb = this.getTrackBasisAtS(sig.stopS);
      if (!tb) continue;
      const dist = Math.max(0, sig.stopS - this.s);

      // (1) 3D 號誌燈箱鎖定框（軌道右側 +1.92m，高 2.45..3.35m，中心 z=2.90m）
      const px = tb.x + tb.rx * 1.92;
      const py = tb.y + tb.ry * 1.92;
      const pTop = this.projectWorldToCanvas(px, py, 3.35, camFrame);
      const pBot = this.projectWorldToCanvas(px, py, 2.45, camFrame);
      if (pTop && pBot) {
        const boxH = Math.max(26 * dpr, Math.abs(pBot.y - pTop.y) * 1.18);
        const boxW = Math.max(22 * dpr, boxH * 0.56);
        const cx = (pTop.x + pBot.x) * 0.5;
        const cy = (pTop.y + pBot.y) * 0.5;

        const isStop = sig.state === "stop_bar";
        const isWarn = sig.state === "confirm_flash" || sig.state === "prepare_solid" || sig.state === "go_flash";
        const strokeCol = isStop ? "#ff4d4f" : isWarn ? "#facc15" : "#34d06f";

        ctx.save();
        // 實景號誌動態燈箱內芯（讓遠方 Blender 固定白燈看起來真的在變燈！）
        ctx.fillStyle = "rgba(10, 14, 18, 0.88)";
        ctx.fillRect(cx - boxW * 0.34, cy - boxH * 0.40, boxW * 0.68, boxH * 0.80);

        if (isStop || sig.state === "confirm_flash" || sig.state === "prepare_solid") {
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(cx - boxW * 0.24, cy + boxH * 0.08, boxW * 0.48, Math.max(3, boxH * 0.11));
        }
        if (sig.state === "confirm_flash" || sig.state === "prepare_solid") {
          if (sig.state === "prepare_solid" || blinkOn) {
            ctx.fillStyle = sig.state === "confirm_flash" ? "#fde047" : "#f8fafc";
            ctx.beginPath();
            ctx.moveTo(cx, cy - boxH * 0.30);
            ctx.lineTo(cx - boxW * 0.20, cy - boxH * 0.02);
            ctx.lineTo(cx + boxW * 0.20, cy - boxH * 0.02);
            ctx.closePath();
            ctx.fill();
          }
        }
        if (sig.state === "go_solid" || (sig.state === "go_flash" && blinkOn)) {
          ctx.fillStyle = sig.state === "go_flash" ? "#fde047" : "#f8fafc";
          ctx.fillRect(cx - Math.max(2.5, boxW * 0.08), cy - boxH * 0.28, Math.max(5, boxW * 0.16), boxH * 0.56);
        }

        // 外層醒目鎖定方框 [ ]
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = Math.max(2, 2.6 * dpr);
        ctx.shadowColor = strokeCol;
        ctx.shadowBlur = 10 * dpr;
        ctx.strokeRect(cx - boxW * 0.55, cy - boxH * 0.56, boxW * 1.1, boxH * 1.12);
        ctx.restore();
      }

      // (2) 3D 軌道停止線透視標線 + 大字剩餘公尺（如草圖上的「33M」！）
      if (dist <= 92) {
        const stopS = sig.name === "鼎山街口" && this.manifest ? this.manifest.route.c27_stop_s : sig.stopS;
        const sb = this.getTrackBasisAtS(stopS);
        if (sb) {
          const pL = this.projectWorldToCanvas(sb.x - sb.rx * 1.35, sb.y - sb.ry * 1.35, 0.08, camFrame);
          const pR = this.projectWorldToCanvas(sb.x + sb.rx * 1.35, sb.y + sb.ry * 1.35, 0.08, camFrame);
          if (pL && pR) {
            const isC27 = sig.name === "鼎山街口";
            const lineCol = isC27 ? "#34d06f" : (sig.state === "go_solid" ? "#a7f3d0" : "#ff4d4f");
            ctx.save();
            ctx.strokeStyle = lineCol;
            ctx.lineWidth = Math.max(3, 5.2 * dpr);
            ctx.shadowColor = lineCol;
            ctx.shadowBlur = 12 * dpr;
            ctx.beginPath();
            ctx.moveTo(pL.x, pL.y);
            ctx.lineTo(pR.x, pR.y);
            ctx.stroke();

            // 停止線下方清楚大字距離（安全夾限在底部控制台之上，絕不被切一半！）
            const mx = Math.max(44 * dpr, Math.min(this.fxCanvas.width - 44 * dpr, (pL.x + pR.x) * 0.5));
            const dockPx = this.elBottomDock ? (this.elBottomDock.getBoundingClientRect().height * (this.fxCanvas.height / Math.max(1, this.fxCanvas.clientHeight))) : 0;
            const maxSafeY = this.fxCanvas.height - dockPx - 20 * dpr;
            const rawY = Math.max(pL.y, pR.y) + 14 * dpr;
            const my = Math.min(rawY, maxSafeY);
            const txt = dist >= 15 ? `${Math.round(dist)} m` : `${dist.toFixed(1)} m`;
            ctx.font = `900 ${Math.round(15 * dpr)}px "Noto Sans TC", system-ui, sans-serif`;
            const tw = ctx.measureText(txt).width + 16 * dpr;
            const th = 22 * dpr;
            ctx.shadowBlur = 0;
            ctx.fillStyle = "rgba(10, 16, 22, 0.82)";
            ctx.strokeStyle = lineCol;
            ctx.lineWidth = 1.8 * dpr;
            ctx.beginPath();
            ctx.roundRect(mx - tw * 0.5, my - th * 0.5, tw, th, 99);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#fff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(txt, mx, my + 0.5 * dpr);
            ctx.restore();
          }
        }
      }
    }
  }

  renderLeaves(dt, camFrame, nowSec) {
    const ctx = this.fxCtx, w = this.fxCanvas.width, h = this.fxCanvas.height;
    ctx.clearRect(0, 0, w, h);
    this.renderArOverlays(ctx, camFrame, nowSec);
    const speedBoost = 1 + (this.speed / 12) * 1.6;
    for (const lf of this.leaves) {
      lf.x += lf.vx * dt * speedBoost;
      lf.y += lf.vy * dt * speedBoost;
      lf.rot += lf.vrot * dt;
      if (lf.x > 1.05 || lf.y > 1.05) { lf.x = -0.05 + Math.random() * 0.6; lf.y = -0.04; }
      ctx.save();
      ctx.translate(lf.x * w, lf.y * h);
      ctx.rotate(lf.rot);
      ctx.fillStyle = lf.col;
      ctx.beginPath();
      ctx.ellipse(0, 0, lf.size * 1.35, lf.size * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTick) / 1000));
    this.lastTick = now;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.hidden = true;
    }
    if (this.complaintTimer > 0) {
      this.complaintTimer -= dt;
      if (this.complaintTimer <= 0) this.elComplaint.hidden = true;
    }

    this.stepPhysics(dt);

    // 慣性點頭位移與震動效果
    const sx = (Math.random() - 0.5) * this.camShake;
    const sy = this.camPitch + (Math.random() - 0.5) * this.camShake;
    this.viewRig.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;

    const [entryA, entryB] = this.findBracketingLoadedFrames(this.s);
    if (entryA) {
      this.lastShownEntry = entryA;
      this.lastActiveIdx = [entryA.meta.idx, entryB ? entryB.meta.idx : -1];
      this.uniforms.uColorA.value = entryA.colorTex;
      this.uniforms.uDepthA.value = entryA.depthTex;
      this.uniforms.uFovA.value = entryA.meta.fov;
      if (entryB) {
        const ds = Math.max(0.001, entryB.meta.s - entryA.meta.s);
        this.uniforms.uColorB.value = entryB.colorTex;
        this.uniforms.uDepthB.value = entryB.depthTex;
        this.uniforms.uFovB.value = entryB.meta.fov;
        this.uniforms.uDeltaS.value = ds;
        this.uniforms.uBlend.value = Math.max(0, Math.min(1, (this.s - entryA.meta.s) / ds));
        this.uniforms.uHasTwo.value = 1.0;
      } else {
        this.uniforms.uHasTwo.value = 0.0;
      }
    }

    this.uniforms.uTime.value = now / 1000;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    // 計算插值攝影機姿態供 3D AR 號誌方框、停止線與 3D 立體計程車 100% 精準對齊
    let camFrame = null;
    if (entryA) {
      if (entryB) {
        const t = this.uniforms.uBlend.value;
        const l3 = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        camFrame = {
          pos: l3(entryA.meta.pos, entryB.meta.pos),
          fwd: l3(entryA.meta.fwd, entryB.meta.fwd),
          right: l3(entryA.meta.right, entryB.meta.right),
          up: l3(entryA.meta.up, entryB.meta.up),
          fov: entryA.meta.fov + (entryB.meta.fov - entryA.meta.fov) * t,
        };
      } else {
        camFrame = entryA.meta;
      }
    }
    // 同步 Three.js 3D 疊加攝影機（與 Blender 16:9 cover 視角完全對齊）
    if (camFrame && this.taxiMesh && this.taxiMesh.visible) {
      const viewAspect = this.uniforms.uAspect.value;
      const srcAspect = 16 / 9;
      const tanHalfSrcX = Math.tan((camFrame.fov * Math.PI) / 360);
      const tanHalfSrcY = tanHalfSrcX / srcAspect;
      // cover 模式垂直 FOV 推導：視窗較窄時垂直 FOV 維持與 16:9 相同；視窗較寬時依比例裁切垂直 FOV
      const effTanY = viewAspect > srcAspect ? tanHalfSrcY * (srcAspect / viewAspect) : tanHalfSrcY;
      this.overlayCamera.fov = (Math.atan(effTanY) * 2 * 180) / Math.PI;
      this.overlayCamera.aspect = viewAspect;
      this.overlayCamera.position.set(camFrame.pos[0], camFrame.pos[1], camFrame.pos[2]);
      this.overlayCamera.up.set(camFrame.up[0], camFrame.up[1], camFrame.up[2]);
      this.overlayCamera.lookAt(
        camFrame.pos[0] + camFrame.fwd[0] * 10,
        camFrame.pos[1] + camFrame.fwd[1] * 10,
        camFrame.pos[2] + camFrame.fwd[2] * 10
      );
      this.overlayCamera.updateProjectionMatrix();
      this.renderer.clearDepth();
      this.renderer.render(this.overlayScene, this.overlayCamera);
    }
    this.renderLeaves(dt, camFrame, now / 1000);
    requestAnimationFrame((t) => this.loop(t));
  }
}

new LrtSimulatorV2();
