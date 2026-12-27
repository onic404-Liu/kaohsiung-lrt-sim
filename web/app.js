// 高雄輕軌駕駛模擬器 v4｜十大超人氣車站模組化即時 3D 引擎
// - 完整保留 v3.5 Alstom Citadis 305 連續無段推桿物理、5 燈號系統、AR 號誌框、8 人車廂、車輛闖入與手機介面
// - 升級為即時 3D Three.js 模組化世界：10 座專屬精繪高雄地標站台 + 自由跳站 / 10 站連續營運

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";
import {
  STATIONS,
  TOTAL_LENGTH,
  getPoseAtS,
  createTop10Signals,
  getSpeedLimitAtS,
  getZoneLabelAtS,
} from "./modules/route_top10.js";
import { buildModularWorld } from "./modules/scenery.js";
import { buildAllHeroStations } from "./modules/stations.js";
import { createCityTraffic } from "./modules/traffic.js";
import { createPlayerTrain } from "./modules/player_train.js";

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

const COMPLAINTS = [
  "「唉唷！阿伯差點飛出去啦！」",
  "「司機大哥順一點好不好～」",
  "「我的珍珠奶茶打翻了啦！」",
  "「抓緊扶手！剛剛煞太猛了！」",
  "「好晃喔～乘客都要吐了！」",
  "「喂！你是在開雲霄飛車逆？」",
];

class LrtTop10Simulator {
  constructor() {
    this.audio = new LrtAudio();

    // 10 站狀態管理
    this.routeDir = 1;          // 1 = 順行（C3 ➔ C27，0m 軌） | -1 = 逆行（C27 ➔ C3，-5.35m 軌）
    this.selectedStartIdx = 0;  // 開場選單預選起始站索引
    this.gameStarted = false;   // 是否已從開場發車設定畫面按下「開始發車」
    this.currentStationIdx = 0; // 起點站索引（0 = C3 前鎮之星）
    this.targetStationIdx = 1;  // 下一目標停靠站索引（1 = C5 夢時代）
    this.clearedGrades = new Map(); // stationIdx -> "S"|"A"|"B"|"C"|"D"

    // Citadis 305 物理狀態
    this.s = STATIONS[0].s + 2.0;
    this.speed = 0.0;
    this.direction = 1; // 1 = F 前進 | -1 = R 慢速倒車（5 km/h）
    this.accel = 0.0;
    this.prevAccel = 0.0;
    this.jerk = 0.0;
    this.handleVal = 0; // -125 (EB) .. 0 (N) .. +100 (P4)
    this.limitAssist = false;
    this.cameraMode = "front"; // front | left | right | top | back | cabin
    this.qualityLevel = "high"; // high | medium | low
    this.testMode = false;
    this.testSpeedMul = 1; // 1 | 2 | 3
    this.bufferWarned = false;

    // 評分與安全狀態
    this.comfort = 100.0;
    this.complaints = 0;
    this.complaintCooldown = 0;
    this.seriousWarnings = 0;
    this.warningCooldown = 0;
    this.score = 100;
    this.segmentElapsed = 0.0;
    this.started = false;
    this.overspeedCount = 0;
    this.overspeedCooldown = 0;
    this.overshootWarned = false;
    this.arrivalPending = false;
    this.arrivalTimer = 0;
    this.arrivalRemM = 0;
    this.stationSettled = false;
    this.toastTimer = 0;
    this.complaintTimer = 0;
    this.camPitch = 0;
    this.camShake = 0;

    this.signals = createTop10Signals();

    // 動態 3D 計程車闖入事件（在標記 hasHazard 的路口觸發！）
    this.hazard = {
      active: false,
      crossingS: 0,
      offsetR: 16.0,
      lateralSpeed: 5.8,
      wheelAngle: 0,
      triggeredCrossings: new Set(),
    };

    // DOM 參照
    this.viewRig = document.getElementById("view-rig");
    this.glCanvas = document.getElementById("gl-canvas");
    this.fxCanvas = document.getElementById("fx-canvas");
    this.fxCtx = this.fxCanvas.getContext("2d");
    this.elVignette = document.getElementById("danger-vignette");
    this.elRoute = document.getElementById("hud-route");
    this.elZone = document.getElementById("hud-zone");
    this.elLoadPill = document.getElementById("load-pill");
    this.elBoot = document.getElementById("boot-overlay");
    this.elBootLoading = document.getElementById("boot-loading");
    this.elStartSetup = document.getElementById("start-setup");
    this.elStartStationGrid = document.getElementById("start-station-grid");
    this.elBtnStartDrive = document.getElementById("btn-start-drive");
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

    this.elComfortBox = document.getElementById("comfort-widget");
    this.elComfortBar = document.getElementById("comfort-bar");
    this.elComfortPct = document.getElementById("comfort-pct");
    this.elGForce = document.getElementById("gforce-label");
    this.elPaxList = Array.from(document.querySelectorAll("#cabin-passengers .pax-person"));
    this.elStrapList = Array.from(document.querySelectorAll("#cabin-straps .strap"));

    this.elStopPanel = document.getElementById("stop-panel");
    this.elStopPanelTitle = document.getElementById("stop-panel-title");
    this.elStopDist = document.getElementById("stop-dist-text");
    this.elRulerMarker = document.getElementById("ruler-marker");
    this.elRulerPred = document.getElementById("ruler-pred");
    this.elPredCaption = document.getElementById("pred-caption");
    this.elCctvTrain = document.getElementById("cctv-train");
    this.elCctvLabel = document.getElementById("cctv-platform-label");

    this.dlgStation = document.getElementById("station-dialog");
    this.elStationGrid = document.getElementById("station-grid");
    this.dlgResult = document.getElementById("result-dialog");

    // 手機版右下角單拇指圓弧推桿元素
    this.elArcSvg = document.getElementById("thumb-arc-svg");
    this.elArcHit = document.getElementById("thumb-arc-hit");
    this.elArcFill = document.getElementById("arc-fill");
    this.elArcKnob = document.getElementById("arc-knob");
    this.elArcReadout = document.getElementById("arc-readout");
    this.elBtnArcN = document.getElementById("btn-arc-n");
    this.elBtnArcEb = document.getElementById("btn-arc-eb");

    this.leaves = Array.from({ length: 16 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 2.5 + Math.random() * 3.2,
      vx: 0.045 + Math.random() * 0.05,
      vy: 0.03 + Math.random() * 0.032,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 3.0,
      col: Math.random() > 0.45 ? "rgba(128,176,84,0.62)" : "rgba(186,204,96,0.54)",
    }));

    this.initThree();
    this.buildStationMenu();
    this.bindEvents();
    this.bootstrap();
  }

  build3dTaxi() {
    // Y-up 真實立體亮黃色計程車（車頭朝 -X 橫越軌道）
    const car = new THREE.Group();
    const matYellow = new THREE.MeshStandardMaterial({ color: 0xf6c51c, roughness: 0.34, metalness: 0.18 });
    const matGlass = new THREE.MeshStandardMaterial({ color: 0x1d2b36, roughness: 0.14, metalness: 0.65 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.85 });
    const matWheel = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.92 });
    const matHead = new THREE.MeshBasicMaterial({ color: 0xfff8c4 });
    const matTail = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    const matRoofSign = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.72, 1.85), matYellow);
    body.position.y = 0.66;
    car.add(body);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.6, 1.62), matYellow);
    cabin.position.set(0.15, 1.3, 0);
    car.add(cabin);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.46, 1.54), matGlass);
    glass.position.set(0.15, 1.32, 0);
    car.add(glass);

    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.62), matRoofSign);
    roofSign.position.set(0.15, 1.72, 0);
    car.add(roofSign);

    const headL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.34), matHead);
    headL.position.set(-2.26, 0.68, -0.58);
    const headR = headL.clone();
    headR.position.z = 0.58;
    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.34), matTail);
    tailL.position.set(2.26, 0.68, -0.58);
    const tailR = tailL.clone();
    tailR.position.z = 0.58;
    car.add(headL, headR, tailL, tailR);

    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 1.86), matDark);
    bumperF.position.set(-2.25, 0.38, 0);
    car.add(bumperF);

    const wGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12);
    wGeo.rotateX(Math.PI / 2);
    car.userData.wheels = [];
    for (const [wx, wz] of [[-1.38, -0.92], [-1.38, 0.92], [1.38, -0.92], [1.38, 0.92]]) {
      const w = new THREE.Mesh(wGeo, matWheel);
      w.position.set(wx, 0.34, wz);
      car.add(w);
      car.userData.wheels.push(w);
    }
    return car;
  }

  initThree() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.glCanvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xd6e5f2, 0.00115);

    // 輕量程式化藍天環境反射貼圖（PMREM），讓玻璃、鋼軌與水面自然反光
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x9bc0dc);
    const envTop = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial({ color: 0x3f7fb8, side: THREE.DoubleSide })
    );
    envTop.rotation.x = Math.PI / 2;
    envTop.position.y = 10;
    const envSun = new THREE.Mesh(
      new THREE.SphereGeometry(2.4, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff3d4 })
    );
    envSun.position.set(12, 14, 6);
    envScene.add(envTop, envSun);
    this.envTex = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environment = this.envTex;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 5200);

    // 晴朗高雄日光照明 + 跟隨列車的動態陰影（PCFShadowMap，像素對齊防閃爍）
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0xadb5aa, 0.88);
    this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.85);
    this.sunLight.position.set(90, 115, 55);
    this.sunLight.castShadow = true;
    const isCoarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const shadowSize = isCoarse ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 280;
    const sHalf = 68;
    this.sunLight.shadow.camera.left = -sHalf;
    this.sunLight.shadow.camera.right = sHalf;
    this.sunLight.shadow.camera.top = sHalf;
    this.sunLight.shadow.camera.bottom = -sHalf;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 建置模組化街景、10 座特色地標站台、動態城市車流與玩家 3D 列車（含 8 位車廂乘客）
    this.world = buildModularWorld(this.scene, this.signals);
    this.heroStations = buildAllHeroStations(this.scene);
    this.traffic = createCityTraffic(this.scene);
    this.playerTrain = createPlayerTrain(this.scene);

    // 動態闖入 3D 黃色計程車
    this.taxiMesh = this.build3dTaxi();
    this.taxiMesh.visible = false;
    this.scene.add(this.taxiMesh);

    this.resize();
    this.applyQuality(isCoarse ? "medium" : "high", false);
    window.addEventListener("resize", () => this.resize());
  }

  // ---------- 6 種視角切換 ----------
  setCameraMode(mode) {
    const valid = ["front", "left", "right", "top", "back", "cabin"];
    if (!valid.includes(mode)) return;
    this.cameraMode = mode;
    document.querySelectorAll("#cam-bar .cam-btn").forEach((b) => {
      const on = b.dataset.cam === mode;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    const labels = {
      front: "往前（駕駛室）",
      left: "往左看景觀／月台",
      right: "往右看地標／街景",
      top: "上方俯視列車",
      back: "往後回望軌道",
      cabin: "車廂內 8 位乘客",
    };
    this.showToast(`📷 視角：${labels[mode]}`, 1.4);
  }

  // ---------- 3 檔畫質切換（最高 / 次高 / 一般） ----------
  applyQuality(level, announce = true) {
    if (!["high", "medium", "low"].includes(level)) return;
    this.qualityLevel = level;
    const dprMax = level === "high" ? 2 : (level === "medium" ? 1.5 : 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprMax));

    if (level === "high") {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      if (this.sunLight.shadow.map) { this.sunLight.shadow.map.dispose(); this.sunLight.shadow.map = null; }
      this.scene.environment = this.envTex;
      if (this.world.leafCardInstA) this.world.leafCardInstA.visible = true;
      if (this.world.leafCardInstB) this.world.leafCardInstB.visible = true;
      if (this.world.skyMat) this.world.skyMat.uniforms.uTime.value = this.world.skyMat.uniforms.uTime.value;
      this.scene.fog.density = 0.00105;
      this.traffic.setDensity("high");
    } else if (level === "medium") {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      if (this.sunLight.shadow.map) { this.sunLight.shadow.map.dispose(); this.sunLight.shadow.map = null; }
      this.scene.environment = this.envTex;
      if (this.world.leafCardInstA) this.world.leafCardInstA.visible = true;
      if (this.world.leafCardInstB) this.world.leafCardInstB.visible = false;
      this.scene.fog.density = 0.00125;
      this.traffic.setDensity("medium");
    } else {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.scene.environment = null;
      if (this.world.leafCardInstA) this.world.leafCardInstA.visible = false;
      if (this.world.leafCardInstB) this.world.leafCardInstB.visible = false;
      this.scene.fog.density = 0.00155;
      this.traffic.setDensity("low");
    }

    document.querySelectorAll("#quality-group .seg-btn").forEach((b) => {
      const on = b.dataset.q === level;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    if (announce) {
      const names = {
        high: "最高畫質（2048 陰影 / 環境反射 / 全車流）",
        medium: "次高畫質（1024 陰影 / 平衡車流）",
        low: "一般畫質（無陰影 / 省電高幀率）",
      };
      this.showToast(`🎨 ${names[level]}`, 2.0);
    }
  }

  // ---------- 測試漫遊模式（無視紅燈/闖入/扣分/彈窗，1× / 2× / 3×） ----------
  setTestMode(on) {
    this.testMode = Boolean(on);
    const btn = document.getElementById("btn-test-mode");
    const grp = document.getElementById("speed-mul-group");
    if (btn) {
      btn.classList.toggle("is-test-on", this.testMode);
      btn.setAttribute("aria-pressed", String(this.testMode));
      btn.textContent = this.testMode ? "⏹ 測試漫遊：開" : "▶ 測試漫遊：關";
    }
    if (grp) grp.hidden = !this.testMode;

    if (this.testMode) {
      this.direction = 1;
      this.syncReverserUi();
      this.hazard.active = false;
      this.taxiMesh.visible = false;
      this.stationSettled = false;
      this.overshootWarned = false;
      this.arrivalPending = false;
      this.started = true;
      this.showToast(`🚀 測試漫遊啟動（${this.testSpeedMul}× 倍速）：自動往前巡航全線 10 站`, 2.6);
    } else {
      this.testSpeedMul = 1;
      this.syncSpeedMulUi();
      this.showToast("已關閉測試漫遊模式，恢復手動駕駛", 1.8);
    }
  }

  setTestSpeedMul(mul) {
    this.testSpeedMul = mul;
    this.syncSpeedMulUi();
    this.showToast(`⏩ 巡航倍速：${mul}×`, 1.2);
  }

  syncSpeedMulUi() {
    document.querySelectorAll("#speed-mul-group .seg-btn").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.mul) === this.testSpeedMul);
    });
  }

  resize() {
    const w = this.viewRig.clientWidth || window.innerWidth;
    const h = this.viewRig.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.fxCanvas.width = Math.round(w * dpr);
    this.fxCanvas.height = Math.round(h * dpr);
    this.fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- 雙向軌道座標與號誌輔助 ----------
  getTrackPose(sRaw) {
    const base = getPoseAtS(sRaw);
    if (this.routeDir === 1) return base;
    // 逆行：切換至 -5.35m 對向正線軌道，並將切線、右向量與朝向翻轉 180°
    return {
      pos: base.pos.clone().addScaledVector(base.right, -5.35),
      tangent: base.tangent.clone().negate(),
      right: base.right.clone().negate(),
      up: base.up.clone(),
      yaw: base.yaw + Math.PI,
      s: base.s,
    };
  }

  getSignalStopS(sig) {
    return this.routeDir === 1 ? sig.stopS : sig.sEnd;
  }

  bootstrap() {
    this.elBootBar.style.inlineSize = "100%";
    this.elBootStatus.textContent = "10 座特色站台與 5.32 km 路線已就緒！";
    this.jumpToStation(0, false);
    this.renderStartStationMenu();
    this.syncRouteDirUi();
    if (this.elBootLoading) this.elBootLoading.hidden = true;
    if (this.elStartSetup) this.elStartSetup.hidden = false;
    this.elBoot.classList.add("is-ready");
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  setRouteDir(dir, fromStart = false) {
    const nextDir = dir === -1 ? -1 : 1;
    this.routeDir = nextDir;
    this.syncRouteDirUi();
    this.renderStartStationMenu();
    this.buildStationMenu();

    if (fromStart) {
      this.selectedStartIdx = nextDir === 1 ? 0 : STATIONS.length - 1;
      this.renderStartStationMenu();
      this.jumpToStation(this.selectedStartIdx, false);
    } else {
      this.jumpToStation(this.currentStationIdx, true);
    }
  }

  syncRouteDirUi() {
    const ids = [
      ["start-dir-cw", 1],
      ["start-dir-ccw", -1],
      ["dlg-dir-cw", 1],
      ["dlg-dir-ccw", -1],
    ];
    for (const [id, d] of ids) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      const active = this.routeDir === d;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  getOrderedStationIndices() {
    const indices = STATIONS.map((_, i) => i);
    return this.routeDir === 1 ? indices : indices.reverse();
  }

  renderStartStationMenu() {
    if (!this.elStartStationGrid) return;
    this.elStartStationGrid.innerHTML = "";
    const order = this.getOrderedStationIndices();
    order.forEach((idx, pos) => {
      const st = STATIONS[idx];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "station-card-btn";
      btn.classList.toggle("is-current", idx === this.selectedStartIdx);
      btn.dataset.idx = String(idx);
      const isEnd = pos === order.length - 1;
      btn.innerHTML = `
        <span class="badge-lrt">${st.id}</span>
        <div class="station-card-meta">
          <strong>${st.name}${isEnd ? "（終點）" : ""}</strong>
          <span>${st.tag}</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        this.audio.ensure();
        this.audio.playClick();
        this.selectedStartIdx = idx;
        this.elStartStationGrid.querySelectorAll(".station-card-btn").forEach((c) => {
          c.classList.toggle("is-current", Number(c.dataset.idx) === idx);
        });
        this.jumpToStation(idx, false);
      });
      this.elStartStationGrid.appendChild(btn);
    });
  }

  // ---------- 自由選站 / 跳站選單 ----------
  buildStationMenu() {
    this.elStationGrid.innerHTML = "";
    const order = this.getOrderedStationIndices();
    order.forEach((idx) => {
      const st = STATIONS[idx];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "station-card-btn";
      btn.dataset.idx = String(idx);
      btn.innerHTML = `
        <span class="badge-lrt">${st.id}</span>
        <div class="station-card-meta">
          <strong>${st.name}</strong>
          <span>${st.tag}</span>
        </div>
        <span class="station-grade-tag" hidden></span>
      `;
      btn.addEventListener("click", () => {
        this.jumpToStation(idx, true);
        if (this.dlgStation.open) this.dlgStation.close();
      });
      this.elStationGrid.appendChild(btn);
    });
    this.refreshStationMenuState();
  }

  refreshStationMenuState() {
    const cards = this.elStationGrid.querySelectorAll(".station-card-btn");
    cards.forEach((card) => {
      const idx = Number(card.dataset.idx);
      card.classList.toggle("is-current", idx === this.currentStationIdx);
      const badge = card.querySelector(".station-grade-tag");
      const g = this.clearedGrades.get(idx);
      if (g) {
        badge.hidden = false;
        badge.textContent = `${g} 級`;
      } else {
        badge.hidden = true;
      }
    });
  }

  jumpToStation(idx, announce = true) {
    const safeIdx = Math.max(0, Math.min(STATIONS.length - 1, idx));
    const st = STATIONS[safeIdx];
    const isEnd = (this.routeDir === 1 && safeIdx === STATIONS.length - 1) || (this.routeDir === -1 && safeIdx === 0);
    this.currentStationIdx = safeIdx;

    if (isEnd) {
      // 若跳到該方向終點站，停在進站前 180m 讓玩家體驗進站！
      this.s = st.s - 180 * this.routeDir;
      this.targetStationIdx = safeIdx;
    } else {
      this.s = st.s + 2.0 * this.routeDir;
      this.targetStationIdx = safeIdx + this.routeDir;
    }

    this.speed = 0;
    this.direction = 1;
    this.accel = 0;
    this.prevAccel = 0;
    this.jerk = 0;
    this.setHandle(0, false);
    this.segmentElapsed = 0;
    this.arrivalPending = false;
    this.arrivalTimer = 0;
    this.stationSettled = false;
    this.overshootWarned = false;
    this.bufferWarned = false;
    this.hazard.active = false;
    this.taxiMesh.visible = false;

    // 重置前方路口的號誌狀態
    for (const sig of this.signals) {
      const dist = (this.getSignalStopS(sig) - this.s) * this.routeDir;
      if (dist >= -5) {
        sig.passed = false;
        sig.belled = false;
        sig.callTriggered = false;
        sig.timer = 0;
      } else {
        sig.passed = true;
      }
    }

    this.updateRouteHud();
    this.refreshStationMenuState();
    this.syncReverserUi();
    if (announce) {
      this.audio.playBell();
      const dirText = this.routeDir === 1 ? "順行" : "逆行";
      const target = STATIONS[this.targetStationIdx];
      this.showToast(`🚉 ${dirText}・已切換至 ${st.id} ${st.name}（目標 ➔ ${target.id} ${target.name}）`, 3.2);
    }
  }

  skipToNextStation() {
    const nextIdx = (this.currentStationIdx + this.routeDir + STATIONS.length) % STATIONS.length;
    this.jumpToStation(nextIdx, true);
    if (this.dlgStation.open) this.dlgStation.close();
  }

  updateRouteHud() {
    const cur = STATIONS[this.currentStationIdx];
    const tgt = STATIONS[this.targetStationIdx];
    const dirLabel = this.routeDir === 1 ? "順行" : "逆行";
    const stepNo = this.routeDir === 1
      ? this.currentStationIdx + 1
      : STATIONS.length - this.currentStationIdx;
    if (this.currentStationIdx === this.targetStationIdx) {
      this.elRoute.textContent = `${dirLabel} · 進站 ➔ ${tgt.id} ${tgt.name}`;
    } else {
      this.elRoute.textContent = `${dirLabel} · ${cur.id} ${cur.name} ➔ ${tgt.id} ${tgt.name}`;
    }
    this.elLoadPill.textContent = `第 ${stepNo} / ${STATIONS.length} 站`;
    if (this.elStopPanelTitle) this.elStopPanelTitle.textContent = `${tgt.id} ${tgt.name} 停止線對位`;
    if (this.elCctvLabel) this.elCctvLabel.textContent = `${tgt.id} 月台`;
  }

  // ---------- 事件綁定 ----------
  bindEvents() {
    const notchBtns = document.querySelectorAll(".notch-btn");
    notchBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.ensure();
        this.setHandle(Number(btn.dataset.val));
      });
    });

    this.elSlider.addEventListener("input", () => {
      this.audio.ensure();
      this.setHandle(Number(this.elSlider.value), false);
    });

    document.getElementById("btn-accel").addEventListener("click", () => this.stepHandle(15));
    document.getElementById("btn-brake").addEventListener("click", () => this.stepHandle(-15));
    document.getElementById("btn-coast").addEventListener("click", () => this.setHandle(0));

    document.getElementById("btn-eb-quick").addEventListener("click", () => {
      this.audio.ensure();
      this.setHandle(-125);
      this.showToast("已拉至緊急煞車 EB！", 1.8);
    });

    // 手機版右下角「單拇指圓弧推桿」Pointer 觸控拖曳與點選（放開維持目前檔位）
    if (this.elArcHit && this.elArcSvg) {
      const applyArcPointer = (e) => {
        const rect = this.elArcSvg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const sx = ((e.clientX - rect.left) / rect.width) * 210;
        const sy = ((e.clientY - rect.top) / rect.height) * 210;
        let deg = (Math.atan2(sy - 196, sx - 196) * 180) / Math.PI;
        if (deg > 90) deg = -180;
        else if (deg > -90) deg = -96;
        const clamped = Math.max(-174, Math.min(-96, deg));
        const t = (clamped - (-174)) / 78; // 0 = -100% 煞車, 0.5 = 0% N, 1 = +100% 加速
        let val = Math.round((t * 2 - 1) * 100);
        // 中央 N 空檔柔和磁吸定位（±7% 吸附至 0）
        if (Math.abs(val) <= 7) val = 0;
        this.setHandle(val, false);
      };

      let arcDragging = false;
      this.elArcHit.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.audio.ensure();
        arcDragging = true;
        try { this.elArcHit.setPointerCapture(e.pointerId); } catch {}
        applyArcPointer(e);
      });
      this.elArcHit.addEventListener("pointermove", (e) => {
        if (!arcDragging) return;
        e.preventDefault();
        applyArcPointer(e);
      });
      const endDrag = (e) => {
        if (!arcDragging) return;
        arcDragging = false;
        try { this.elArcHit.releasePointerCapture(e.pointerId); } catch {}
      };
      this.elArcHit.addEventListener("pointerup", endDrag);
      this.elArcHit.addEventListener("pointercancel", endDrag);
    }

    if (this.elBtnArcN) {
      this.elBtnArcN.addEventListener("click", () => {
        this.audio.ensure();
        this.setHandle(0);
      });
    }
    if (this.elBtnArcEb) {
      this.elBtnArcEb.addEventListener("click", () => {
        this.audio.ensure();
        this.setHandle(-125);
        this.showToast("🚨 已按下緊急停 EB！", 1.8);
      });
    }

    document.getElementById("btn-skip-next").addEventListener("click", () => this.skipToNextStation());

    // 開場發車設定：順行 / 逆行 + 開始發車
    for (const [id, dir, fromStart] of [
      ["start-dir-cw", 1, true],
      ["start-dir-ccw", -1, true],
      ["dlg-dir-cw", 1, false],
      ["dlg-dir-ccw", -1, false],
    ]) {
      const btn = document.getElementById(id);
      if (btn) {
        btn.addEventListener("click", () => {
          this.audio.ensure();
          this.audio.playClick();
          this.setRouteDir(dir, fromStart);
        });
      }
    }
    if (this.elBtnStartDrive) {
      this.elBtnStartDrive.addEventListener("click", () => {
        this.audio.ensure();
        this.gameStarted = true;
        this.elBoot.classList.add("is-hidden");
        this.jumpToStation(this.selectedStartIdx, true);
      });
    }

    // 6 視角切換按鈕
    document.querySelectorAll("#cam-bar .cam-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.playClick();
        this.setCameraMode(btn.dataset.cam);
      });
    });

    // 3 檔畫質切換按鈕
    document.querySelectorAll("#quality-group .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.playClick();
        this.applyQuality(btn.dataset.q, true);
      });
    });

    // 測試漫遊模式 & 1×/2×/3× 倍速切換
    const btnTest = document.getElementById("btn-test-mode");
    if (btnTest) {
      btnTest.addEventListener("click", () => {
        this.audio.playClick();
        this.setTestMode(!this.testMode);
      });
    }
    document.querySelectorAll("#speed-mul-group .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.playClick();
        this.setTestSpeedMul(Number(btn.dataset.mul));
      });
    });

    this.elBtnDirF.addEventListener("click", () => this.setDirection(1));
    this.elBtnDirR.addEventListener("click", () => this.setDirection(-1));

    const btnAssist = document.getElementById("btn-assist");
    btnAssist.addEventListener("click", () => {
      this.limitAssist = !this.limitAssist;
      btnAssist.classList.toggle("is-on", this.limitAssist);
      btnAssist.setAttribute("aria-pressed", String(this.limitAssist));
      btnAssist.textContent = this.limitAssist ? "限速輔助：開" : "限速輔助：關";
      this.audio.playClick();
      this.showToast(
        this.limitAssist ? "限速輔助已開啟：自動貼齊速限" : "限速輔助已關閉：純手動控速（可飆至 70 km/h）",
        2.4
      );
    });

    document.getElementById("btn-bell").addEventListener("click", () => this.triggerBell());
    document.getElementById("btn-reset-top").addEventListener("click", () => this.jumpToStation(this.currentStationIdx, true));

    const btnAudio = document.getElementById("btn-audio");
    const audioLabel = btnAudio.querySelector(".audio-label");
    btnAudio.addEventListener("click", () => {
      this.audio.enabled = !this.audio.enabled;
      btnAudio.setAttribute("aria-pressed", String(this.audio.enabled));
      if (audioLabel) audioLabel.textContent = this.audio.enabled ? "音效開" : "靜音";
      if (!this.audio.enabled) this.audio.updateMotor(0);
    });

    // 滑鼠滾輪細緻調整推桿（±5%，按住 Shift ±1%，N 檔吸附，不誤觸 EB）
    window.addEventListener("wheel", (e) => {
      if (this.dlgResult.open || this.dlgStation.open || document.getElementById("info-dialog").open) return;
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      this.audio.ensure();
      const step = e.shiftKey ? 1 : 5;
      const dir = e.deltaY < 0 ? 1 : -1;
      const prev = this.handleVal;
      let next = prev + dir * step;
      if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) next = 0;
      next = Math.max(-100, Math.min(100, next));
      this.setHandle(next, false);
    }, { passive: false });

    // 鍵盤操作：A/D 切換離散檔位、W/S 做 5% 微調（Shift+W/S 做 1% 微調）
    const NOTCH_VALS = [-125, -100, -70, -35, 0, 25, 55, 80, 100];
    const shiftNotch = (dir) => {
      this.audio.ensure();
      const cur = this.handleVal;
      if (dir > 0) {
        const next = NOTCH_VALS.find((v) => v > cur);
        this.setHandle(next !== undefined ? next : 100, true);
      } else {
        const prev = [...NOTCH_VALS].reverse().find((v) => v < cur);
        this.setHandle(prev !== undefined ? prev : -125, true);
      }
    };
    const fineStepHandle = (dir, fine) => {
      this.audio.ensure();
      const step = fine ? 1 : 5;
      const prev = this.handleVal;
      let next = prev + dir * step;
      if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) next = 0;
      next = Math.max(-100, Math.min(100, next));
      this.setHandle(next, false);
    };

    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
      if (e.code === "KeyD" || e.code === "ArrowRight") { e.preventDefault(); shiftNotch(1); }
      else if (e.code === "KeyA" || e.code === "ArrowLeft") { e.preventDefault(); shiftNotch(-1); }
      else if (e.code === "KeyW" || e.code === "ArrowUp") { e.preventDefault(); fineStepHandle(1, e.shiftKey); }
      else if (e.code === "KeyS" || e.code === "ArrowDown") { e.preventDefault(); fineStepHandle(-1, e.shiftKey); }
      else if (e.code === "KeyX") { e.preventDefault(); this.setHandle(0); }
      else if (e.code === "KeyE") { e.preventDefault(); this.setHandle(-125); }
      else if (e.code === "KeyF") { e.preventDefault(); this.setDirection(1); }
      else if (e.code === "KeyB") { e.preventDefault(); this.setDirection(-1); }
      else if (e.code === "KeyC") {
        e.preventDefault();
        const order = ["front", "left", "right", "top", "back", "cabin"];
        this.setCameraMode(order[(order.indexOf(this.cameraMode) + 1) % order.length]);
      }
      else if (e.code === "Digit1") this.setCameraMode("front");
      else if (e.code === "Digit2") this.setCameraMode("left");
      else if (e.code === "Digit3") this.setCameraMode("right");
      else if (e.code === "Digit4") this.setCameraMode("top");
      else if (e.code === "Digit5") this.setCameraMode("back");
      else if (e.code === "Digit6") this.setCameraMode("cabin");
      else if (e.code === "Space") { e.preventDefault(); this.triggerBell(); }
      else if (e.code === "KeyR") { e.preventDefault(); this.jumpToStation(this.currentStationIdx, true); }
    });

    // 到站結算彈窗動作
    this.dlgResult.addEventListener("close", () => {
      const val = this.dlgResult.returnValue;
      if (val === "pick") {
        this.dlgStation.showModal();
      } else if (val === "restart") {
        this.jumpToStation(this.currentStationIdx, true);
      } else if (val === "continue") {
        const hasNext = this.routeDir === 1
          ? this.targetStationIdx < STATIONS.length - 1
          : this.targetStationIdx > 0;
        if (hasNext) {
          this.currentStationIdx = this.targetStationIdx;
          this.targetStationIdx = this.currentStationIdx + this.routeDir;
          this.segmentElapsed = 0;
          this.stationSettled = false;
          this.overshootWarned = false;
          this.updateRouteHud();
          this.refreshStationMenuState();
          const nxt = STATIONS[this.targetStationIdx];
          this.showToast(`🔔 車門已關閉！發車前往 ${nxt.id} ${nxt.name}（${nxt.tag}）`, 3.2);
          this.audio.playBell();
        } else {
          // 已完成全部 10 站，允許繼續滑進 C27 樹洞月台欣賞
          this.showToast("🌳 歡迎繼續慢速滑入 C27 灣仔內雨豆樹洞欣賞！", 3.5);
        }
      }
    });
  }

  setHandle(val, playSound = true) {
    this.handleVal = Math.max(-125, Math.min(100, Math.round(val)));
    this.elSlider.value = String(this.handleVal);
    if (playSound) this.audio.playClick();
    if (this.handleVal > 0 && !this.started) this.started = true;
    this.syncControllerUi();
  }

  stepHandle(delta) {
    this.audio.ensure();
    this.setHandle(this.handleVal + delta, true);
  }

  setDirection(dir) {
    if (this.direction === dir) return;
    if (this.speed > 0.15) {
      this.audio.playWarnBeep();
      this.showToast("必須完全煞停（0 km/h）才能切換 F/R 行駛方向！", 2.2);
      return;
    }
    this.direction = dir;
    this.audio.playClick();
    this.syncReverserUi();
    this.showToast(
      dir === -1 ? "已切換【R 慢速倒車檔】（限速 5 km/h）" : "已切回【F 前進檔】",
      2.0
    );
  }

  syncReverserUi() {
    this.elBtnDirF.classList.toggle("is-active", this.direction === 1);
    this.elBtnDirF.setAttribute("aria-pressed", String(this.direction === 1));
    this.elBtnDirR.classList.toggle("is-active", this.direction === -1);
    this.elBtnDirR.classList.toggle("is-rev", this.direction === -1);
    this.elBtnDirR.setAttribute("aria-pressed", String(this.direction === -1));
  }

  syncControllerUi() {
    const v = this.handleVal;
    let label = "N 惰行";
    if (v <= -115) label = "EB 緊急";
    else if (v < -80) label = "B5 強煞";
    else if (v < -50) label = "B3 中煞";
    else if (v < 0) label = "B1 輕煞";
    else if (v === 0) label = "N 惰行";
    else if (v <= 30) label = "P1 微催";
    else if (v <= 60) label = "P2 加速";
    else if (v <= 85) label = "P3 強力";
    else label = "P4 全速";
    this.elNotch.textContent = label;
    this.elAccelCmd.textContent = v <= -115 ? "EB" : `${v > 0 ? "+" : ""}${v}%`;

    const btns = document.querySelectorAll(".notch-btn");
    let closest = null;
    let minDiff = Infinity;
    btns.forEach((b) => {
      const diff = Math.abs(Number(b.dataset.val) - v);
      if (diff < minDiff) { minDiff = diff; closest = b; }
      b.classList.remove("is-active");
    });
    if (closest) closest.classList.add("is-active");
    this.syncThumbArcUi();
  }

  syncThumbArcUi() {
    if (!this.elArcKnob || !this.elArcFill) return;
    const v = this.handleVal;
    const isEb = v <= -115;
    const clampedV = Math.max(-100, Math.min(100, v));
    const cx = 196;
    const cy = 196;
    const R = 136;
    const toXY = (deg) => {
      const rad = (deg * Math.PI) / 180;
      return [cx + R * Math.cos(rad), cy + R * Math.sin(rad)];
    };

    const t = (clampedV + 100) / 200;
    const deg = -174 + t * 78;
    const [kx, ky] = toXY(deg);
    this.elArcKnob.setAttribute("transform", `translate(${kx.toFixed(1)}, ${ky.toFixed(1)})`);

    const ring = this.elArcKnob.querySelector("circle");
    const col = isEb ? "#e5484d" : (v > 0 ? "#34d06f" : (v < 0 ? "#f4b429" : "#d8e6de"));
    if (ring) ring.setAttribute("stroke", col);

    // 從中央 N (-135°) 畫發光弧到目前角度
    if (Math.abs(clampedV) < 2) {
      this.elArcFill.setAttribute("d", "");
    } else {
      const [nx, ny] = toXY(-135);
      const sweep = clampedV > 0 ? 1 : 0;
      this.elArcFill.setAttribute("d", `M ${nx.toFixed(1)} ${ny.toFixed(1)} A ${R} ${R} 0 0 ${sweep} ${kx.toFixed(1)} ${ky.toFixed(1)}`);
      this.elArcFill.setAttribute("stroke", col);
    }

    if (this.elArcReadout) {
      this.elArcReadout.textContent = isEb ? "EB 急停" : (v === 0 ? "N 空檔" : (v > 0 ? `+${v}%` : `${v}%`));
      this.elArcReadout.style.color = isEb ? "#ff8b8f" : (v > 0 ? "#8cf5b0" : (v < 0 ? "#ffd97d" : "#e6f7ec"));
    }
    if (this.elBtnArcN) this.elBtnArcN.classList.toggle("is-active", v === 0);
    if (this.elBtnArcEb) this.elBtnArcEb.classList.toggle("is-active", isEb);
  }

  triggerBell() {
    this.audio.playBell();
    for (const sig of this.signals) {
      if (!sig.belled && Math.abs(this.s - sig.bellS) < 35) {
        sig.belled = true;
        this.score = Math.min(100, this.score + 2);
        this.showToast(`🔔 ${sig.name} 鳴放警示鈴 (+2)`, 1.6);
        return;
      }
    }
    this.showToast("🔔 叮噹！", 1.1);
  }

  showToast(text, sec = 2.4) {
    this.elToast.textContent = text;
    this.elToast.hidden = false;
    this.toastTimer = sec;
  }

  triggerComplaint(msg) {
    if (this.complaintCooldown > 0) return;
    this.complaints += 1;
    this.complaintCooldown = 2.6;
    this.elComplaint.textContent = msg || COMPLAINTS[Math.floor(Math.random() * COMPLAINTS.length)];
    this.elComplaint.hidden = false;
    this.complaintTimer = 2.4;
    this.audio.playWarnBeep();
  }

  triggerSeriousWarning(title, reason) {
    if (this.warningCooldown > 0) return;
    this.seriousWarnings += 1;
    this.warningCooldown = 3.0;
    this.score = Math.max(0, this.score - 12);
    this.audio.playWarnBeep();
    this.elVignette.classList.add("is-danger");
    setTimeout(() => this.elVignette.classList.remove("is-danger"), 900);
    this.triggerComplaint(`🚨 嚴重警告：${title}（${reason}）`);
  }

  // ---------- 專用五態白燈號誌狀態機 + 3D 實體燈面同步 ----------
  updateSignals(dt) {
    const blink = Math.floor(performance.now() / 420) % 2 === 0;
    for (const sig of this.signals) {
      const stopS = this.getSignalStopS(sig);
      const dist = (stopS - this.s) * this.routeDir;
      if (!sig.passed && dist < -3.0) {
        sig.passed = true;
        if (!this.testMode && (sig.state === "stop_bar" || sig.state === "confirm_flash")) {
          this.triggerSeriousWarning("闖越橫線紅燈", `於 ${sig.name} 未停等號誌`);
        }
      }
      if (!sig.passed && dist < 85 && dist > -3) {
        if (sig.state === "stop_bar" && !sig.callTriggered) {
          sig.callTriggered = true;
          sig.state = "confirm_flash";
          sig.timer = 0;
        }
      }
      if (sig.callTriggered && !sig.passed) {
        sig.timer += dt;
        if (sig.state === "confirm_flash" && sig.timer >= 2.2) {
          sig.state = "prepare_solid";
          sig.timer = 0;
        } else if (sig.state === "prepare_solid" && sig.timer >= 1.5) {
          sig.state = "go_solid";
          sig.timer = 0;
        }
      }
    }

    // 同步 3D 實體號誌燈面顏色
    const onCol = 0xffffff;
    const offCol = 0x20252a;
    for (const item of this.world.signalMeshes) {
      const st = item.sig.state;
      const horOn = st === "stop_bar" || st === "confirm_flash" || st === "prepare_solid";
      const verOn = st === "go_solid" || (st === "go_flash" && blink);
      const triOn = st === "prepare_solid" || (st === "confirm_flash" && blink);
      item.matHor.color.setHex(horOn ? onCol : offCol);
      item.matVer.color.setHex(verOn ? onCol : offCol);
      item.matTri.color.setHex(triOn ? onCol : offCol);
    }
  }

  getNextSignal() {
    if (this.routeDir === 1) {
      for (const sig of this.signals) {
        if (this.getSignalStopS(sig) >= this.s - 2.0) return sig;
      }
    } else {
      for (let i = this.signals.length - 1; i >= 0; i--) {
        const sig = this.signals[i];
        if (this.getSignalStopS(sig) <= this.s + 2.0) return sig;
      }
    }
    return null;
  }

  // ---------- 動態計程車闖入事件 ----------
  updateHazard(dt) {
    if (this.testMode) {
      this.hazard.active = false;
      this.taxiMesh.visible = false;
      return;
    }
    // 檢查是否接近任一設有闖入事件的路口
    if (!this.hazard.active) {
      for (const sig of this.signals) {
        if (!sig.hasHazard || this.hazard.triggeredCrossings.has(sig.name)) continue;
        const dist = (this.getSignalStopS(sig) - this.s) * this.routeDir;
        if (dist < 62 && dist > 18 && this.speed > 4.2 && this.direction === 1) {
          this.hazard.active = true;
          this.hazard.crossingS = (sig.stopS + sig.sEnd) * 0.5;
          this.hazard.offsetR = 16.0;
          this.hazard.triggeredCrossings.add(sig.name);
          this.taxiMesh.visible = true;
          this.audio.playWarnBeep();
          break;
        }
      }
    }

    if (this.hazard.active) {
      this.hazard.offsetR -= this.hazard.lateralSpeed * dt;
      this.hazard.wheelAngle += (this.hazard.lateralSpeed / 0.34) * dt;

      const p = getPoseAtS(this.hazard.crossingS);
      const worldPos = p.pos.clone().addScaledVector(p.right, this.hazard.offsetR);
      this.taxiMesh.position.copy(worldPos);
      this.taxiMesh.rotation.y = p.yaw;
      for (const w of this.taxiMesh.userData.wheels) w.rotation.z = this.hazard.wheelAngle;

      // 若計程車在軌道上 (|offsetR| < 3.0) 且列車衝過去 -> 嚴重警告！
      const distToCar = Math.abs(this.hazard.crossingS - this.s);
      if (Math.abs(this.hazard.offsetR) < 2.8 && distToCar < 4.5 && this.speed > 1.0) {
        this.triggerSeriousWarning("擦撞闖入車輛", "未及時急煞避讓橫越計程車");
      }

      if (this.hazard.offsetR < -22.0) {
        this.hazard.active = false;
        this.taxiMesh.visible = false;
      }
    }
  }

  // ---------- 主物理迴圈（Citadis 305 + 雙向順逆行 + 邊界止衝擋修復 + 測試漫遊倍速） ----------
  stepPhysics(dt) {
    if (!this.gameStarted || this.dlgResult.open || this.dlgStation.open) {
      this.audio.updateMotor(0);
      return;
    }

    // 測試漫遊模式：自動以 1×/2×/3× 倍速沿順行／逆行巡航全線，無干擾看遍 10 站！
    if (this.testMode) {
      const cruiseMs = (42 / 3.6) * this.testSpeedMul;
      this.direction = 1;
      this.speed += (cruiseMs - this.speed) * Math.min(1, dt * 4.0);
      this.accel = 0;
      this.jerk = 0;
      this.s += this.routeDir * this.speed * dt;
      if (this.routeDir === 1 && this.s >= TOTAL_LENGTH - 12) {
        this.s = STATIONS[0].s + 2.0; // 順行完循環回 C3 前鎮之星
        this.currentStationIdx = 0;
        this.targetStationIdx = 1;
        this.showToast("🔄 已完成順行 10 站巡航，循環回到 C3 前鎮之星", 2.4);
      } else if (this.routeDir === -1 && this.s <= 12) {
        this.s = STATIONS[STATIONS.length - 1].s - 2.0; // 逆行完循環回 C27 灣仔內
        this.currentStationIdx = STATIONS.length - 1;
        this.targetStationIdx = STATIONS.length - 2;
        this.showToast("🔄 已完成逆行 10 站巡航，循環回到 C27 灣仔內", 2.4);
      }
      // 自動更新目前經過的車站區段標題
      if (this.routeDir === 1) {
        for (let i = STATIONS.length - 1; i >= 0; i--) {
          if (this.s >= STATIONS[i].s - 20) {
            if (this.currentStationIdx !== i) {
              this.currentStationIdx = i;
              this.targetStationIdx = Math.min(STATIONS.length - 1, i + 1);
              this.updateRouteHud();
            }
            break;
          }
        }
      } else {
        for (let i = 0; i < STATIONS.length; i++) {
          if (this.s <= STATIONS[i].s + 20) {
            if (this.currentStationIdx !== i) {
              this.currentStationIdx = i;
              this.targetStationIdx = Math.max(0, i - 1);
              this.updateRouteHud();
            }
            break;
          }
        }
      }
      this.comfort = 100;
      this.audio.updateMotor(Math.min(50, this.speed * 3.6));
      this.camPitch = 0;
      this.camShake = Math.sin(performance.now() * 0.02) * 0.008;
      return;
    }

    if (this.started) this.segmentElapsed += dt;

    const limitKmh = getSpeedLimitAtS(this.s, this.signals);
    const maxDesignMs = this.direction === -1 ? (5.0 / 3.6) : (70.0 / 3.6);
    const limitMs = limitKmh / 3.6;

    // 目標加速度（1.30 加速 / 1.20 常用煞車 / 2.50 EB）
    let targetA = 0;
    if (this.handleVal > 0) {
      targetA = (this.handleVal / 100) * 1.30;
    } else if (this.handleVal <= -115) {
      targetA = -2.50;
    } else if (this.handleVal < 0) {
      targetA = (this.handleVal / 100) * 1.20;
    }

    // 限速輔助模式（若玩家手動開啟）
    if (this.limitAssist && this.handleVal > 0 && this.speed >= limitMs - 0.1) {
      targetA = Math.min(targetA, 0);
    }

    // 鋼軌真實極低滑行阻力（N 檔滑行非常順暢！）
    const drag = this.speed > 0.05 ? -(0.015 + 0.00045 * this.speed * this.speed) : 0;
    let rawA = targetA + drag;
    if (this.speed <= 0.02 && rawA < 0) rawA = 0;

    // 一階平滑響應（模擬馬達與氣壓煞車建立時間）
    this.prevAccel = this.accel;
    const tau = this.handleVal <= -115 ? 0.14 : 0.24;
    this.accel += (rawA - this.accel) * Math.min(1, dt / tau);
    this.jerk = (this.accel - this.prevAccel) / Math.max(0.008, dt);

    this.speed = Math.max(0, Math.min(maxDesignMs, this.speed + this.accel * dt));
    if (this.speed < 0.01 && this.handleVal <= 0) {
      this.speed = 0;
      this.accel = 0;
    }

    const moveDir = this.routeDir * this.direction;
    const nextS = this.s + moveDir * this.speed * dt;
    const minS = 4.0;
    const maxS = TOTAL_LENGTH - 8.0;
    if (nextS <= minS && moveDir === -1) {
      // 抵達路線起點端（C3 側）緩衝止衝擋：立刻歸零速度、加速度與推桿
      this.s = minS;
      this.speed = 0;
      this.accel = 0;
      this.jerk = 0;
      if (this.handleVal > 0) this.setHandle(0, false);
      if (!this.bufferWarned) {
        this.bufferWarned = true;
        this.audio.playWarnBeep();
        this.showToast(
          this.routeDir === 1
            ? "🛑 已抵達起點緩衝止衝擋，請切回【F 前進檔】"
            : "🛑 已抵達終點緩衝止衝擋，請重來或切【R 退】",
          3.0
        );
      }
    } else if (nextS >= maxS && moveDir === 1) {
      this.s = maxS;
      this.speed = 0;
      this.accel = 0;
      this.jerk = 0;
      if (this.handleVal > 0) this.setHandle(0, false);
      if (!this.bufferWarned) {
        this.bufferWarned = true;
        this.audio.playWarnBeep();
        this.showToast(
          this.routeDir === 1
            ? "🛑 已抵達終點緩衝止衝擋，請重來或切【R 退】"
            : "🛑 已抵達起點緩衝止衝擋，請切回【F 前進檔】",
          3.0
        );
      }
    } else {
      this.s = nextS;
      this.bufferWarned = false;
    }
    const speedKmh = this.speed * 3.6;
    this.audio.updateMotor(speedKmh);

    // 乘客舒適度與慣性急衝計算
    const absA = Math.abs(this.accel);
    const absJ = Math.abs(this.jerk);
    if (absA > 1.55 || absJ > 2.8) {
      const loss = (Math.max(0, absA - 1.55) * 12 + Math.max(0, absJ - 2.8) * 3.5) * dt;
      this.comfort = Math.max(5, this.comfort - loss);
      if (absA > 1.85 || absJ > 4.2) this.triggerComplaint();
    } else if (this.comfort < 100) {
      this.comfort = Math.min(100, this.comfort + 1.8 * dt);
    }

    // 超速檢測（+5 km/h 黃色寬容帶不罰！）
    if (this.overspeedCooldown > 0) this.overspeedCooldown -= dt;
    if (this.warningCooldown > 0) this.warningCooldown -= dt;
    if (this.complaintCooldown > 0) this.complaintCooldown -= dt;

    if (!this.testMode && speedKmh > limitKmh + 5.0 && this.overspeedCooldown <= 0) {
      this.overspeedCount += 1;
      this.overspeedCooldown = 3.0;
      this.score = Math.max(0, this.score - 5);
      this.audio.playWarnBeep();
    }

    // 進站對位與到站停妥判定
    const tgt = STATIONS[this.targetStationIdx];
    const remM = (tgt.s - this.s) * this.routeDir;

    if (remM < -10.0 && !this.overshootWarned && !this.stationSettled && this.speed > 0.5) {
      this.overshootWarned = true;
      this.triggerSeriousWarning("超出停止線", `已過走 ${tgt.id} ${Math.abs(remM).toFixed(1)} m，請停妥或按 R 退回`);
    }

    // 停在目標車站範圍內（[-16m, +22m]）且已停穩 -> 觸發結算（保留 1.1 秒緩衝）
    if (!this.stationSettled && this.started && remM <= 22.0 && remM >= -16.0 && this.speed < 0.08 && this.handleVal <= 0) {
      if (!this.arrivalPending) {
        this.arrivalPending = true;
        this.arrivalTimer = 0;
        this.arrivalRemM = remM;
        this.audio.playArrivalChime();
        this.showToast(`🚉 已停靠 ${tgt.id} ${tgt.name}，車門開啟上下客中…`, 1.5);
      } else {
        this.arrivalTimer += dt;
        if (this.arrivalTimer >= 1.2) {
          this.arrivalPending = false;
          this.stationSettled = true;
          this.showArrivalResult(tgt, this.arrivalRemM);
        }
      }
    } else if (this.speed > 0.25) {
      this.arrivalPending = false;
    }

    // 視覺點頭與輕微震動
    const targetPitch = -this.accel * 0.9;
    this.camPitch += (targetPitch - this.camPitch) * Math.min(1, dt * 7);
    this.camShake = (this.speed / 14) * Math.sin(performance.now() * 0.025) * 0.012;
  }

  showArrivalResult(st, remM) {
    const absErr = Math.abs(remM);
    let grade = "D";
    if (absErr <= 0.6 && this.comfort >= 85) grade = "S";
    else if (absErr <= 2.0) grade = "A";
    else if (absErr <= 5.0) grade = "B";
    else if (absErr <= 10.0) grade = "C";

    this.clearedGrades.set(this.targetStationIdx, grade);
    this.refreshStationMenuState();

    document.getElementById("res-station-badge").textContent = `${st.id} ${st.name}站`;
    document.getElementById("res-grade").textContent = grade;
    const errText = absErr < 1 ? `${(absErr * 100).toFixed(0)} cm` : `${absErr.toFixed(1)} m`;
    document.getElementById("res-error").textContent = `${remM >= 0 ? "線前" : "過線"} ${errText}`;

    const mins = String(Math.floor(this.segmentElapsed / 60)).padStart(2, "0");
    const secs = String(Math.floor(this.segmentElapsed % 60)).padStart(2, "0");
    document.getElementById("res-time").textContent = `${mins}:${secs}`;
    document.getElementById("res-comfort").textContent = `${Math.round(this.comfort)}%`;
    document.getElementById("res-bells").textContent = `${this.clearedGrades.size} / ${STATIONS.length}`;
    document.getElementById("res-overspeed").textContent = `${this.overspeedCount} 次`;
    document.getElementById("res-score").textContent = String(Math.round(this.score));

    const btnNext = document.getElementById("res-btn-next");
    const tip = document.getElementById("res-tip");
    const hasNext = this.routeDir === 1
      ? this.targetStationIdx < STATIONS.length - 1
      : this.targetStationIdx > 0;
    if (hasNext) {
      const nxt = STATIONS[this.targetStationIdx + this.routeDir];
      btnNext.textContent = `繼續前往 ${nxt.id} ${nxt.name} ➔`;
      tip.textContent = `下一站「${nxt.id} ${nxt.name}」特色：${nxt.desc}`;
    } else {
      btnNext.textContent = this.routeDir === 1 ? "滑入 C27 樹洞月台欣賞 ➔" : "繼續欣賞 C3 前鎮之星 ➔";
      tip.textContent = "🎉 恭喜完成高雄輕軌十大超人氣車站終點！可繼續前進欣賞，或點「跳過幾站／選站」切換方向重遊任一地標！";
    }
    this.dlgResult.showModal();
  }

  // ---------- 3D 攝影機（6 種視角，支援順行／逆行）、2D AR 號誌框與 HUD 更新 ----------
  updateCameraAndRender(dt) {
    const pose = this.getTrackPose(this.s);
    const eye = pose.pos.clone();
    const lookTarget = pose.pos.clone();

    if (this.cameraMode === "front") {
      eye.y += 2.15 + this.camShake;
      const aheadS = Math.max(0, Math.min(TOTAL_LENGTH, this.s + 22 * this.routeDir));
      const ahead = this.getTrackPose(aheadS);
      lookTarget.copy(ahead.pos);
      lookTarget.y += 1.65 + this.camPitch * 0.28;
    } else if (this.cameraMode === "left") {
      eye.y += 2.15 + this.camShake;
      eye.addScaledVector(pose.right, -0.8);
      lookTarget.copy(eye).addScaledVector(pose.right, -28).addScaledVector(pose.tangent, 6);
      lookTarget.y += 0.4;
    } else if (this.cameraMode === "right") {
      eye.y += 2.15 + this.camShake;
      eye.addScaledVector(pose.right, 0.8);
      lookTarget.copy(eye).addScaledVector(pose.right, 28).addScaledVector(pose.tangent, 6);
      lookTarget.y += 0.4;
    } else if (this.cameraMode === "top") {
      // 從斜上方往下看著自己的綠白高雄輕軌列車！
      eye.copy(pose.pos).addScaledVector(pose.tangent, -26).addScaledVector(pose.right, 10);
      eye.y += 18;
      lookTarget.copy(pose.pos).addScaledVector(pose.tangent, -6);
      lookTarget.y += 1.8;
    } else if (this.cameraMode === "back") {
      // 往後回望剛離開的軌道與車站
      eye.y += 2.3 + this.camShake;
      const behindS = Math.max(0, Math.min(TOTAL_LENGTH, this.s - 22 * this.routeDir));
      const behind = this.getTrackPose(behindS);
      lookTarget.copy(behind.pos);
      lookTarget.y += 1.8;
    } else if (this.cameraMode === "cabin") {
      // 車廂內看著 8 位隨慣性搖晃的 3D 乘客與窗外流動風景
      eye.copy(pose.pos).addScaledVector(pose.tangent, -1.6).addScaledVector(pose.right, 0.06);
      eye.y += 2.02;
      lookTarget.copy(pose.pos).addScaledVector(pose.tangent, -8.5);
      lookTarget.y += 1.48;
    }

    this.camera.position.copy(eye);
    this.camera.lookAt(lookTarget);

    // 更新玩家 3D 列車外觀／內裝顯示與 8 位乘客慣性傾斜（使用原始 pose + routeDir 定位雙軌）
    if (this.playerTrain) {
      this.playerTrain.update(getPoseAtS(this.s), this.accel, this.cameraMode, this.routeDir);
    }

    // 讓天空球與太陽陰影相機跟隨列車（像素對齊避免陰影閃爍！）
    this.world.skyDome.position.copy(eye);
    if (this.sunLight) {
      const snap = 2.0;
      const sx = Math.round(pose.pos.x / snap) * snap;
      const sz = Math.round(pose.pos.z / snap) * snap;
      this.sunLight.target.position.set(sx, pose.pos.y, sz);
      this.sunLight.position.set(sx + 68, pose.pos.y + 92, sz + 44);
      this.sunLight.target.updateMatrixWorld();
    }

    // 更新飄動雲層、流動水面、旋轉摩天輪與對向輕軌／車流
    this.world.update(dt);
    this.heroStations.update(dt);
    this.traffic.update(dt, this.s, this.routeDir);

    this.renderer.render(this.scene, this.camera);
    this.drawFxAndArOverlay(dt);
  }

  drawFxAndArOverlay(dt) {
    const ctx = this.fxCtx;
    const w = this.viewRig.clientWidth || window.innerWidth;
    const h = this.viewRig.clientHeight || window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // 1. 柔和飄葉（龍貓隧道與大順路雨豆樹段加倍浪漫）
    const inLeafyZone = (this.s >= 3620 && this.s <= 4060) || this.s >= 4840;
    const leafCount = inLeafyZone ? this.leaves.length : 6;
    for (let i = 0; i < leafCount; i++) {
      const lf = this.leaves[i];
      lf.x = (lf.x + lf.vx * dt) % 1.05;
      lf.y = (lf.y + lf.vy * dt) % 1.05;
      lf.rot += lf.vrot * dt;
      ctx.save();
      ctx.translate(lf.x * w, lf.y * h);
      ctx.rotate(lf.rot);
      ctx.fillStyle = lf.col;
      ctx.beginPath();
      ctx.ellipse(0, 0, lf.size * 1.5, lf.size * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. 3D -> 2D 投影工具
    const proj = (vec3) => {
      const v = vec3.clone().project(this.camera);
      if (v.z > 1) return null;
      return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, z: v.z };
    };

    // 3. 前方平交路口 3D AR 號誌目標框 + 停止線距離標註
    const nextSig = this.getNextSignal();
    const dockRect = this.elBottomDock ? this.elBottomDock.getBoundingClientRect() : null;
    const safeBottomY = dockRect ? dockRect.top - 18 : h - 160;

    if (nextSig) {
      const dist = (this.getSignalStopS(nextSig) - this.s) * this.routeDir;
      if (dist > 1.5 && dist < 110) {
        const sigItem = this.world.signalMeshes.find((m) => m.sig === nextSig);
        if (sigItem) {
          const sp = proj(sigItem.worldHeadPos);
          if (sp && sp.x > 20 && sp.x < w - 20 && sp.y > 20 && sp.y < safeBottomY) {
            const boxR = Math.max(18, Math.min(40, 1200 / Math.max(15, dist)));
            const isStop = nextSig.state === "stop_bar" || nextSig.state === "confirm_flash";
            const strokeCol = isStop ? "#ff5b61" : (nextSig.state === "prepare_solid" ? "#f4b429" : "#34d06f");
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(sp.x - boxR * 0.72, sp.y - boxR, boxR * 1.44, boxR * 2);
            ctx.fillStyle = "rgba(11,17,24,0.82)";
            ctx.fillRect(sp.x - 42, sp.y - boxR - 22, 84, 18);
            ctx.fillStyle = strokeCol;
            ctx.font = "700 11px 'Noto Sans TC', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`${nextSig.name} ${dist.toFixed(0)}m`, sp.x, sp.y - boxR - 9);
          }
        }
      }
    }

    // 4. 目標車站停止線 AR 距離標示
    const tgt = STATIONS[this.targetStationIdx];
    const remM = (tgt.s - this.s) * this.routeDir;
    if (remM > 1.0 && remM < 130) {
      const pStop = this.getTrackPose(tgt.s);
      const pL = proj(pStop.pos.clone().addScaledVector(pStop.right, -1.2).add(new THREE.Vector3(0, 0.15, 0)));
      const pR = proj(pStop.pos.clone().addScaledVector(pStop.right, 1.2).add(new THREE.Vector3(0, 0.15, 0)));
      if (pL && pR) {
        const yClamped = Math.min(safeBottomY, (pL.y + pR.y) * 0.5);
        ctx.strokeStyle = "#34d06f";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(pL.x, Math.min(safeBottomY, pL.y));
        ctx.lineTo(pR.x, Math.min(safeBottomY, pR.y));
        ctx.stroke();

        const cx = (pL.x + pR.x) * 0.5;
        const label = `${tgt.id} ${tgt.name} 停止線 ${remM.toFixed(1)} m`;
        ctx.font = "800 13px 'Noto Sans TC', sans-serif";
        const tw = ctx.measureText(label).width + 18;
        ctx.fillStyle = "rgba(12, 20, 28, 0.86)";
        ctx.beginPath();
        ctx.roundRect(cx - tw / 2, yClamped - 30, tw, 24, 12);
        ctx.fill();
        ctx.strokeStyle = "#34d06f";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = "#b7f5ca";
        ctx.textAlign = "center";
        ctx.fillText(label, cx, yClamped - 14);
      }
    }
  }

  updateHud(dt) {
    const speedKmh = this.speed * 3.6;
    const limitKmh = getSpeedLimitAtS(this.s, this.signals);
    const tgt = STATIONS[this.targetStationIdx];
    const remM = (tgt.s - this.s) * this.routeDir;

    this.elSpeed.textContent = String(Math.round(speedKmh));
    this.elLimit.textContent = `限速 ${limitKmh}`;
    this.elZone.textContent = getZoneLabelAtS(this.s);
    this.elDist.textContent = remM >= 0
      ? `距 ${tgt.id} ${remM.toFixed(1)} m`
      : `過線 ${Math.abs(remM).toFixed(1)} m`;
    this.elScore.textContent = `評分 ${Math.round(this.score)}`;

    // 三色速限帶（0..70 km/h）
    const safePct = (limitKmh / 70) * 100;
    const tolPct = (5 / 70) * 100;
    const fillPct = Math.min(100, (speedKmh / 70) * 100);
    this.elSpeedSafe.style.inlineSize = `${safePct}%`;
    this.elSpeedTol.style.insetInlineStart = `${safePct}%`;
    this.elSpeedTol.style.inlineSize = `${tolPct}%`;
    this.elSpeedTick.style.insetInlineStart = `${safePct}%`;
    this.elSpeedFill.style.inlineSize = `${fillPct}%`;
    this.elSpeedFill.style.backgroundColor = speedKmh > limitKmh + 5 ? "#e5484d" : (speedKmh > limitKmh ? "#f4b429" : "#34d06f");

    // 8 人車廂乘客同步搖晃
    this.elComfortPct.textContent = `${Math.round(this.comfort)}%`;
    this.elComfortBar.style.inlineSize = `${this.comfort}%`;
    this.elComfortBar.style.backgroundColor = this.comfort < 45 ? "#e5484d" : (this.comfort < 75 ? "#f4b429" : "#34d06f");
    this.elComfortBox.classList.toggle("is-warn", this.comfort < 75 && this.comfort >= 45);
    this.elComfortBox.classList.toggle("is-danger", this.comfort < 45);
    this.elGForce.textContent = `${this.accel >= 0 ? "+" : ""}${this.accel.toFixed(2)} m/s²`;

    const swayDeg = Math.max(-24, Math.min(24, -this.accel * 10.5));
    this.elPaxList.forEach((g) => {
      const px = Number(g.dataset.x);
      const mul = Number(g.dataset.mul || 1);
      g.setAttribute("transform", `rotate(${(swayDeg * mul).toFixed(1)} ${px} 44)`);
    });
    this.elStrapList.forEach((path) => {
      const sx = Number(path.dataset.x);
      const dx = swayDeg * 0.14;
      path.setAttribute("d", `M${sx},12 L${(sx + dx).toFixed(1)},21`);
    });

    // 左上專用五態白燈號誌預告器
    const nextSig = this.getNextSignal();
    const blink = Math.floor(performance.now() / 420) % 2 === 0;
    if (nextSig) {
      const sd = (this.getSignalStopS(nextSig) - this.s) * this.routeDir;
      this.elSigBox.hidden = false;
      this.elSigName.textContent = nextSig.name;
      this.elSigDist.textContent = sd >= 0 ? `距停止線 ${sd.toFixed(1)} m` : "通過路口中";
      const st = nextSig.state;
      const isStop = st === "stop_bar" || st === "confirm_flash";
      this.elSigBox.classList.toggle("is-stop", isStop);
      this.elSigBox.classList.toggle("is-warn", st === "prepare_solid" || st === "go_flash");
      this.elSigBox.classList.toggle("is-go", st === "go_solid");

      this.elSigHor.setAttribute("fill", (st === "stop_bar" || st === "confirm_flash" || st === "prepare_solid") ? "#ffffff" : "#2a3036");
      this.elSigVer.setAttribute("fill", (st === "go_solid" || (st === "go_flash" && blink)) ? "#ffffff" : "#2a3036");
      this.elSigTri.setAttribute("stroke", (st === "prepare_solid" || (st === "confirm_flash" && blink)) ? "#ffffff" : "#303840");
    } else {
      this.elSigBox.hidden = true;
    }

    // 畫面正中央大型醒目警告號誌（測試模式中完全隱藏，專心看景！）
    let cwShow = false;
    if (!this.testMode) {
      if (this.hazard.active && Math.abs(this.hazard.crossingS - this.s) < 65) {
        cwShow = true;
        this.elCenterWarn.classList.remove("is-amber");
        this.elCwIcon.textContent = "🚕";
        this.elCwTitle.textContent = "前方計程車闖入軌道！";
        this.elCwSub.textContent = "請立即鳴鈴並煞車避讓（按 E 緊急煞車）";
      } else if (speedKmh > limitKmh + 5.0) {
        cwShow = true;
        this.elCenterWarn.classList.remove("is-amber");
        this.elCwIcon.textContent = "⚠";
        this.elCwTitle.textContent = "超速警告";
        this.elCwSub.textContent = `目前 ${Math.round(speedKmh)} km/h ／ 限速 ${limitKmh}（容許 ${limitKmh + 5}）`;
      } else if (nextSig && (nextSig.state === "stop_bar" || nextSig.state === "confirm_flash") && (this.getSignalStopS(nextSig) - this.s) * this.routeDir < 42 && this.speed > 2.5) {
        cwShow = true;
        this.elCenterWarn.classList.add("is-amber");
        this.elCwIcon.textContent = "🛑";
        this.elCwTitle.textContent = `前方 ${nextSig.name} 橫線停止`;
        this.elCwSub.textContent = `距停止線 ${((this.getSignalStopS(nextSig) - this.s) * this.routeDir).toFixed(1)} m，請減速停等`;
      }
    }
    this.elCenterWarn.hidden = !cwShow;

    // 進站倒數距離尺 + 預估煞停點 + 俯視 CCTV（距目標站 55m 內自動浮現）
    if (remM <= 55 && remM >= -16) {
      this.elStopPanel.hidden = false;
      this.elStopDist.textContent = remM >= 0 ? `${remM.toFixed(1)} m` : `過線 ${Math.abs(remM).toFixed(1)} m`;
      const pct = Math.max(0, Math.min(100, ((35 - remM) / 45) * 100));
      this.elRulerMarker.style.insetInlineStart = `${pct}%`;
      this.elCctvTrain.style.insetInlineStart = `${pct}%`;

      if (this.speed > 0.3 && this.accel < -0.1) {
        const stopDist = (this.speed * this.speed) / (2 * Math.abs(this.accel));
        const predRem = remM - stopDist;
        const predPct = Math.max(0, Math.min(100, ((35 - predRem) / 45) * 100));
        this.elRulerPred.style.display = "block";
        this.elRulerPred.style.insetInlineStart = `${predPct}%`;
        this.elPredCaption.textContent = `預估煞停：${predRem >= 0 ? "線前" : "過線"} ${Math.abs(predRem).toFixed(1)} m`;
      } else {
        this.elRulerPred.style.display = "none";
        this.elPredCaption.textContent = "預估煞停：—";
      }
    } else {
      this.elStopPanel.hidden = true;
    }

    // Toast 與抱怨氣泡自動倒數隱藏
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.hidden = true;
    }
    if (this.complaintTimer > 0) {
      this.complaintTimer -= dt;
      if (this.complaintTimer <= 0) this.elComplaint.hidden = true;
    }
  }

  loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;

    this.updateSignals(dt);
    this.updateHazard(dt);
    this.stepPhysics(dt);
    this.updateCameraAndRender(dt);
    this.updateHud(dt);

    requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.__lrtSim = new LrtTop10Simulator();
});
