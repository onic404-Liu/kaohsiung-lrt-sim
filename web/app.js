// 高雄輕軌駕駛模擬器 v7｜極簡玻璃擬態 HUD + 時間倍速解耦 + ATP 超速防護 + 累積制動態舒適度
// - 整合 Blender 精雕 5 節 Alstom Citadis 305（citadis305.glb）與雙向專用五態白燈號誌
// - 保留十大超人氣車站精華線（5.32 km，支援順行／逆行自由選站與跳站）

import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  STATIONS,
  TOTAL_LENGTH,
  getPoseAtS,
  curvatureAtS,
  createTop10Signals,
  getSpeedLimitAtS,
  wrapS,
  signedLoopDelta,
} from "./modules/route_top10.js";
import { buildModularWorld } from "./modules/scenery.js";
import { buildAllHeroStations } from "./modules/stations.js";
import { createCityTraffic } from "./modules/traffic.js";
import { createPlayerTrain } from "./modules/player_train.js";
import { loadCockpitGlb } from "./modules/asset_loader.js";
import { createLoopMinimap } from "./modules/minimap.js";

// ---------- 舊版瀏覽器原生 dialog / command 兼容 ----------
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
    const t = Math.min(1, speedKmh / 55);
    this.motorOsc.frequency.setTargetAtTime(108 + t * 245, this.ctx.currentTime, 0.08);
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
    g.gain.setValueAtTime(0.032, ctx.currentTime);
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
    g.gain.setValueAtTime(0.048, t0);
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
  "「過彎太快囉，好晃！」",
];

// 連續段位對照（P4..P1 / N / B1..B4 / EB）
const NOTCH_VALS = [-125, -100, -75, -50, -25, 0, 25, 50, 75, 100];
const CAM_ORDER = ["cockpit", "front", "side", "back", "cabin"];
const CAM_LABELS = {
  cockpit: "駕駛座",
  front: "車頭",
  side: "側視",
  back: "尾端",
  cabin: "車廂",
};

class LrtSimulatorV7 {
  constructor() {
    this.audio = new LrtAudio();

    // 路線與方向狀態
    this.routeDir = 1; // 1 = 順行（C3 → C27） | -1 = 逆行（C27 → C3）
    this.selectedStartIdx = 0;
    this.gameStarted = false;
    this.currentStationIdx = 0;
    this.targetStationIdx = 1;
    this.clearedGrades = new Map();

    // 物理狀態（Citadis 305）
    this.s = STATIONS[0].s + 2.0;
    this.speed = 0.0; // m/s（真實物理車速，絕不乘上倍速！）
    this.direction = 1; // 1 = F 前進 | -1 = R 慢速倒車（5 km/h）
    this.accel = 0.0;
    this.prevAccel = 0.0;
    this.jerk = 0.0;
    this.latG = 0.0;
    this.handleVal = 0; // -125 (EB) .. -100 (B4) .. 0 (N) .. +100 (P4)

    // 系統設定
    this.timeScale = 1; // 1 | 2 | 3（僅調整 simDt = dt * timeScale）
    this.testMode = false;
    this.limitAssist = false;
    this.showCabFrame = true;
    this.cameraMode = "cockpit";
    // 自由視角偏移（目標與平滑插值）＋ 側視環繞距離
    this.camYawOff = 0;
    this.camPitchOff = 0;
    this.camYawCur = 0;
    this.camPitchCur = 0;
    this.sideDist = 31;
    this.qualityLevel = "high";
    this.bufferWarned = false;
    this.showPerfHud = false;
    this._perfFrames = 0;
    this._perfAcc = 0;
    this._hudAcc = 0;
    this._hudCache = {};
    this._tmpProj = new THREE.Vector3();
    this._upAxis = new THREE.Vector3(0, 1, 0);
    this._localRight = new THREE.Vector3();
    this._lookDir = new THREE.Vector3();

    // 評分（1000 分制）與累積制動態舒適度
    this.score = 1000;
    this.comfort = 100.0;
    this.complaints = 0;
    this.complaintCooldown = 0;
    this.warningCooldown = 0;
    this.overspeedCount = 0;
    this.overspeedCooldown = 0;
    this.severeOverspeedSec = 0;
    this.atpActive = false;
    this.overshootWarned = false;
    this.doorOpened = false;
    this.doorTimer = 0;
    this.stationSettled = false;
    this.segmentElapsed = 0.0;
    this.started = false;

    // UI 自動展開與計時
    this.comfortManualOpen = false;
    this.comfortExpandTimer = 0;
    this.toastTimer = 0;
    this.complaintTimer = 0;
    this.deltaPopTimer = 0;
    this.camPitch = 0;
    this.camShake = 0;
    this.wiperPhase = 0;

    this.signals = createTop10Signals();

    // 動態闖入 3D 黃色計程車
    this.hazard = {
      active: false,
      crossingS: 0,
      offsetR: 16.0,
      lateralSpeed: 5.8,
      wheelAngle: 0,
      triggeredCrossings: new Set(),
    };

    this.cacheDom();
    this.initThree();
    this.buildStationMenu();
    this.bindEvents();
    this.bootstrap();
  }

  cacheDom() {
    this.viewRig = document.getElementById("view-rig");
    this.glCanvas = document.getElementById("gl-canvas");
    this.fxCanvas = document.getElementById("fx-canvas");
    this.fxCtx = this.fxCanvas.getContext("2d");
    this.elCabOverlay = document.getElementById("cab-overlay");
    this.elCabWiper = document.getElementById("cab-wiper");
    this.elVignette = document.getElementById("danger-vignette");

    this.elRoute = document.getElementById("hud-route");
    this.elSigBox = document.getElementById("signal-repeater");
    this.elSigTri = document.getElementById("sig-tri");
    this.elSigHor = document.getElementById("sig-hor");
    this.elSigVer = document.getElementById("sig-ver");
    this.elSigNameDist = document.getElementById("sig-name-dist");
    this.elDist = document.getElementById("hud-dist");

    this.elCamLabel = document.getElementById("cam-label");
    this.elComfortPill = document.getElementById("comfort-pill");
    this.elComfortPct = document.getElementById("comfort-pct");
    this.elScore = document.getElementById("hud-score");
    this.elScoreDelta = document.getElementById("score-delta-pop");
    this.elPerfPill = document.getElementById("perf-pill");
    this.elBtnPerfHud = document.getElementById("btn-perf-hud");
    this.elComfortDrawer = document.getElementById("comfort-drawer");
    this.elComfortBar = document.getElementById("comfort-bar");
    this.elGForce = document.getElementById("gforce-label");
    this.elComplaint = document.getElementById("complaint-bubble");
    this.elPaxList = Array.from(document.querySelectorAll("#cabin-passengers .pax-person"));
    this.elStrapList = Array.from(document.querySelectorAll("#cabin-straps .strap"));

    this.elToast = document.getElementById("event-toast");
    this.elCenterWarn = document.getElementById("center-warning");
    this.elCwIcon = document.getElementById("cw-icon");
    this.elCwTitle = document.getElementById("cw-title");
    this.elCwSub = document.getElementById("cw-sub");

    this.elMcTrack = document.getElementById("mc-track");
    this.elMcFill = document.getElementById("mc-fill");
    this.elMcHandle = document.getElementById("mc-handle");
    this.elBtnEb = document.getElementById("btn-eb");
    this.elNotchBtns = Array.from(document.querySelectorAll(".mc-notch"));

    this.elSpeed = document.getElementById("hud-speed");
    this.elLimit = document.getElementById("hud-limit");
    this.elSpeedFill = document.getElementById("speed-fill");
    this.elSpeedTick = document.getElementById("speed-limit-tick");
    this.elAtpBadge = document.getElementById("atp-badge");

    this.elStopPanel = document.getElementById("stop-panel");
    this.elStopPanelTitle = document.getElementById("stop-panel-title");
    this.elStopDist = document.getElementById("stop-dist-text");
    this.elRulerMarker = document.getElementById("ruler-marker");
    this.elRulerPred = document.getElementById("ruler-pred");

    this.elBtnBell = document.getElementById("btn-bell");
    this.elBtnDoor = document.getElementById("btn-door");

    // 設定彈窗內控制項
    this.dlgSettings = document.getElementById("settings-dialog");
    this.elBtnDirF = document.getElementById("btn-dir-f");
    this.elBtnDirR = document.getElementById("btn-dir-r");
    this.elReverserHint = document.getElementById("reverser-lock-hint");
    this.elBtnTest = document.getElementById("btn-test-mode");
    this.elBtnAssist = document.getElementById("btn-assist");
    this.elBtnCabFrame = document.getElementById("btn-cab-frame");
    this.elBtnAudio = document.getElementById("btn-audio");

    // 啟動與選站／結算 Dialog
    this.elBoot = document.getElementById("boot-overlay");
    this.elBootLoading = document.getElementById("boot-loading");
    this.elStartSetup = document.getElementById("start-setup");
    this.elStartStationGrid = document.getElementById("start-station-grid");
    this.elBtnStartDrive = document.getElementById("btn-start-drive");
    this.elBootStatus = document.getElementById("boot-status");
    this.elBootBar = document.getElementById("boot-bar");
    this.dlgStation = document.getElementById("station-dialog");
    this.elStationGrid = document.getElementById("station-grid");
    this.dlgResult = document.getElementById("result-dialog");
    this.dlgInfo = document.getElementById("info-dialog");

    this.leaves = Array.from({ length: 14 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 2.2 + Math.random() * 2.8,
      vx: 0.045 + Math.random() * 0.045,
      vy: 0.025 + Math.random() * 0.028,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 2.8,
      col: Math.random() > 0.45 ? "rgba(128,176,84,0.58)" : "rgba(186,204,96,0.5)",
    }));
  }

  build3dTaxi() {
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
    body.castShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.6, 1.62), matYellow);
    cabin.position.set(0.15, 1.3, 0);
    cabin.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.46, 1.54), matGlass);
    glass.position.set(0.15, 1.32, 0);
    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.62), matRoofSign);
    roofSign.position.set(0.15, 1.72, 0);
    car.add(body, cabin, glass, roofSign);

    const headL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.34), matHead);
    headL.position.set(-2.26, 0.68, -0.58);
    const headR = headL.clone(); headR.position.z = 0.58;
    const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.34), matTail);
    tailL.position.set(2.26, 0.68, -0.58);
    const tailR = tailL.clone(); tailR.position.z = 0.58;
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 1.86), matDark);
    bumperF.position.set(-2.25, 0.38, 0);
    car.add(headL, headR, tailL, tailR, bumperF);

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
    this.renderer.toneMappingExposure = 0.72;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xc8def0, 0.00072);

    // 物理大氣天空 Sky + PMREM 適中環境反射（清澈高雄藍天，不泛白過曝）
    const sky = new Sky();
    sky.scale.setScalar(4600);
    const skyUniforms = sky.material.uniforms;
    skyUniforms["turbidity"].value = 2.2;
    skyUniforms["rayleigh"].value = 2.6;
    skyUniforms["mieCoefficient"].value = 0.003;
    skyUniforms["mieDirectionalG"].value = 0.78;
    const sunVec = new THREE.Vector3();
    sunVec.setFromSphericalCoords(1, THREE.MathUtils.degToRad(58), THREE.MathUtils.degToRad(142));
    skyUniforms["sunPosition"].value.copy(sunVec);
    this.sky = sky;
    this.scene.add(sky);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const skyClone = sky.clone();
    skyClone.scale.setScalar(100);
    envScene.add(skyClone);
    this.envTex = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();

    // 攝影機（near 設 0.12 讓 3D 駕駛室 A 柱與雨刷不被裁切）
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.12, 5400);
    this.scene.add(this.camera);

    // 獨立的 3D 駕駛室錨點（固定在車頭朝向，自由轉頭時 A 柱與儀表台留在車頭更真實！）
    this.cabAnchor = new THREE.Group();
    this.scene.add(this.cabAnchor);

    // 載入 Blender 3D 駕駛室座艙（取代 2D SVG 窗框，讓陽光真實灑在立體 A 柱與儀表台！）
    this.cockpit3d = null;
    this.cockpitWiper3d = null;
    loadCockpitGlb()
      .then(({ root, wiper }) => {
        this.cockpit3d = root;
        this.cockpitWiper3d = wiper;
        this.cabAnchor.add(root);
        this.syncCabOverlayVisibility();
      })
      .catch((err) => console.warn("Cockpit GLB load fallback:", err));

    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x5c6e58, 0.56);
    this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff0d0, 1.55);
    this.sunLight.position.set(90, 115, 55);
    this.sunLight.castShadow = true;
    const isCoarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 16;
    this.sunLight.shadow.camera.far = 220;
    const sHalf = 46;
    this.sunLight.shadow.camera.left = -sHalf;
    this.sunLight.shadow.camera.right = sHalf;
    this.sunLight.shadow.camera.top = sHalf;
    this.sunLight.shadow.camera.bottom = -sHalf;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.world = buildModularWorld(this.scene, this.signals);
    this.heroStations = buildAllHeroStations(this.scene);
    this.traffic = createCityTraffic(this.scene, this.signals);
    this.playerTrain = createPlayerTrain(this.scene);
    this.minimap = createLoopMinimap(
      document.getElementById("minimap-canvas"),
      document.getElementById("minimap-mode")
    );
    this.boardingStationIdx = -1;

    this.taxiMesh = this.build3dTaxi();
    this.taxiMesh.visible = false;
    this.scene.add(this.taxiMesh);

    // Three.js 電影級後處理管線（半解析度 UnrealBloomPass 省 50%+ GPU 填充率！）
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.08, 0.35, 1.05);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.resize();
    this.applyQuality(isCoarse ? "medium" : "high", false);
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const w = this.viewRig.clientWidth || window.innerWidth;
    const h = this.viewRig.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.fxCanvas.width = Math.round(w * dpr);
    this.fxCanvas.height = Math.round(h * dpr);
    this.fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- 雙向軌道座標與號誌輔助 ----------
  getTrackPose(sRaw) {
    const base = getPoseAtS(sRaw);
    if (this.routeDir === 1) return base;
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
    this.syncCabOverlayVisibility();
    this.syncControllerUi();
    if (this.elBootLoading) this.elBootLoading.hidden = true;
    if (this.elStartSetup) this.elStartSetup.hidden = false;
    this.elBoot.classList.add("is-ready");
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this.loop(ts));
  }

  // ---------- 視角 / 畫質 / 時間倍速 / 測試漫遊 ----------
  setCameraMode(mode) {
    if (!CAM_ORDER.includes(mode)) return;
    this.cameraMode = mode;
    this.camYawOff = 0;
    this.camPitchOff = 0;
    if (this.elCamLabel) this.elCamLabel.textContent = CAM_LABELS[mode];
    document.querySelectorAll("#cam-popover .cam-opt[data-cam]").forEach((btn) => {
      const active = btn.dataset.cam === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    });
    this.syncCabOverlayVisibility();
    this.showToast(`視角：${CAM_LABELS[mode]}`, 1.2);
  }

  resetCameraLook(announce = true) {
    this.camYawOff = 0;
    this.camPitchOff = 0;
    if (this.cameraMode === "side") this.sideDist = 31;
    if (announce) this.showToast("視角已回正", 1.1);
  }

  adjustSideZoom(delta) {
    if (this.cameraMode !== "side") {
      this.setCameraMode("side");
    }
    this.sideDist = Math.max(14, Math.min(58, this.sideDist + delta));
  }

  setCamMenuOpen(open) {
    const pop = document.getElementById("cam-popover");
    const btn = document.getElementById("btn-cam-menu");
    if (!pop || !btn) return;
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  }

  cycleCameraMode() {
    const idx = CAM_ORDER.indexOf(this.cameraMode);
    this.setCameraMode(CAM_ORDER[(idx + 1) % CAM_ORDER.length]);
  }

  syncCabOverlayVisibility() {
    const show = this.cameraMode === "cockpit" && this.showCabFrame;
    if (this.cockpit3d) {
      // 有 Blender 3D 座艙時隱藏 2D SVG 窗框，改顯示真實 3D A 柱與儀表台！
      this.cockpit3d.visible = show;
      if (this.elCabOverlay) this.elCabOverlay.hidden = true;
    } else if (this.elCabOverlay) {
      this.elCabOverlay.hidden = !show;
    }
  }

  setTimeScale(mul) {
    const next = mul === 2 ? 2 : (mul === 3 ? 3 : 1);
    this.timeScale = next;
    document.querySelectorAll("#speed-mul-group .seg-btn").forEach((b) => {
      const active = Number(b.dataset.mul) === next;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    this.showToast(`模擬時間倍速：${next}x（真實車速不失真）`, 1.6);
  }

  setTestMode(on) {
    this.testMode = Boolean(on);
    if (this.elBtnTest) {
      this.elBtnTest.classList.toggle("is-on", this.testMode);
      this.elBtnTest.setAttribute("aria-pressed", String(this.testMode));
      this.elBtnTest.textContent = this.testMode ? "開" : "關";
    }
    if (this.testMode) {
      this.direction = 1;
      this.syncReverserUi();
      this.hazard.active = false;
      this.taxiMesh.visible = false;
      this.stationSettled = false;
      this.doorOpened = false;
      this.overshootWarned = false;
      this.severeOverspeedSec = 0;
      this.atpActive = false;
      this.started = true;
      this.showToast(`測試漫遊啟動：以真實 42 km/h 自動巡航（可搭配 ${this.timeScale}x 倍速）`, 2.4);
    } else {
      this.showToast("已關閉測試漫遊，恢復手動駕駛", 1.6);
    }
  }

  applyQuality(level, announce = true) {
    if (!["high", "medium", "low"].includes(level)) return;
    this.qualityLevel = level;
    // 上限 1.5 DPR 兼顧銳利度與 GPU 填充率（比 2.0 省下 44% 像素運算）
    const dprMax = level === "high" ? 1.5 : (level === "medium" ? 1.25 : 1.0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprMax));
    if (this.composer) this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprMax));

    if (level === "high") {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      if (this.sunLight.shadow.map) { this.sunLight.shadow.map.dispose(); this.sunLight.shadow.map = null; }
      this.scene.environment = this.envTex;
      this.scene.fog.density = 0.00072;
      this.traffic.setDensity("high");
    } else if (level === "medium") {
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      if (this.sunLight.shadow.map) { this.sunLight.shadow.map.dispose(); this.sunLight.shadow.map = null; }
      this.scene.environment = this.envTex;
      this.scene.fog.density = 0.00088;
      this.traffic.setDensity("medium");
    } else {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.scene.environment = null;
      this.scene.fog.density = 0.0011;
      this.traffic.setDensity("low");
    }

    document.querySelectorAll("#quality-group .seg-opt").forEach((b) => {
      const on = b.dataset.q === level;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", String(on));
    });
    if (announce) {
      const names = { high: "最高畫質（半解析 Bloom / 陰影）", medium: "次高畫質（直出高效能）", low: "一般畫質（極速省電）" };
      this.showToast(`畫質：${names[level]}`, 1.5);
    }
  }

  // ---------- 順行 / 逆行與選站 ----------
  setRouteDir(dir, fromStart = false) {
    this.routeDir = dir === -1 ? -1 : 1;
    this.syncRouteDirUi();
    this.renderStartStationMenu();
    this.buildStationMenu();

    if (fromStart) {
      this.selectedStartIdx = this.routeDir === 1 ? 0 : STATIONS.length - 1;
      this.renderStartStationMenu();
      this.jumpToStation(this.selectedStartIdx, false);
    } else {
      this.jumpToStation(this.currentStationIdx, true);
    }
  }

  syncRouteDirUi() {
    for (const [id, d] of [["start-dir-cw", 1], ["start-dir-ccw", -1], ["dlg-dir-cw", 1], ["dlg-dir-ccw", -1]]) {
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
      btn.innerHTML = `
        <span class="badge-lrt">${st.id}</span>
        <div class="station-card-meta">
          <strong>${st.name}${pos === order.length - 1 ? "（終點）" : ""}</strong>
          <span>${st.tag}</span>
        </div>
      `;
      btn.addEventListener("click", () => {
        this.audio.ensure();
        this.audio.playClick();
        this.selectedStartIdx = idx;
        this.elStartStationGrid.querySelectorAll(".station-card-btn").forEach((c, i) => {
          c.classList.toggle("is-current", order[i] === idx);
        });
        this.jumpToStation(idx, false);
      });
      this.elStartStationGrid.appendChild(btn);
    });
  }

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
    this.elStationGrid.querySelectorAll(".station-card-btn").forEach((card) => {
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
    const safeIdx = ((idx % STATIONS.length) + STATIONS.length) % STATIONS.length;
    const st = STATIONS[safeIdx];
    this.currentStationIdx = safeIdx;
    this.s = wrapS(st.s + 2.0 * this.routeDir);
    this.targetStationIdx = (safeIdx + this.routeDir + STATIONS.length) % STATIONS.length;

    this.speed = 0;
    this.direction = 1;
    this.accel = 0;
    this.prevAccel = 0;
    this.jerk = 0;
    this.latG = 0;
    this.setHandle(0, false);
    this.segmentElapsed = 0;
    this.doorOpened = false;
    this.doorTimer = 0;
    this.stationSettled = false;
    this.overshootWarned = false;
    this.bufferWarned = false;
    this.severeOverspeedSec = 0;
    this.atpActive = false;
    this.hazard.active = false;
    this.taxiMesh.visible = false;

    for (const sig of this.signals) {
      const dist = signedLoopDelta(this.s, this.getSignalStopS(sig)) * this.routeDir;
      if (dist >= -5 && dist < 4000) {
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
      const target = STATIONS[this.targetStationIdx];
      this.showToast(`已切換至 ${st.id} ${st.name}（前往 ${target.id} ${target.name}）`, 2.4);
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
    if (this.currentStationIdx === this.targetStationIdx) {
      this.elRoute.textContent = `進站 → ${tgt.id} ${tgt.name}`;
    } else {
      this.elRoute.textContent = `${cur.id} ${cur.name} → ${tgt.id} ${tgt.name}`;
    }
    if (this.elStopPanelTitle) this.elStopPanelTitle.textContent = `${tgt.id} ${tgt.name} 停車尺`;
    const btnDir = document.getElementById("btn-quick-dir");
    if (btnDir) {
      btnDir.textContent = this.routeDir === 1 ? "↻ 順行" : "↺ 逆行";
      btnDir.classList.toggle("is-ccw", this.routeDir === -1);
    }
  }

  // ---------- 事件綁定 ----------
  bindEvents() {
    // 啟動發車設定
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
    this.elBtnStartDrive.addEventListener("click", () => {
      this.audio.ensure();
      this.gameStarted = true;
      this.elBoot.classList.add("is-hidden");
      this.jumpToStation(this.selectedStartIdx, true);
    });

    // 右上系統列：倍速 / 視角展開選單 / 折疊乘客狀態
    document.querySelectorAll("#speed-mul-group .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.playClick();
        this.setTimeScale(Number(btn.dataset.mul));
        btn.blur();
      });
    });

    // 左上快捷列：◀ 上站 / 📍 選站 / 下站 ▶ / ↻ 順逆行
    document.getElementById("btn-quick-prev")?.addEventListener("click", (e) => {
      const prevIdx = (this.currentStationIdx - this.routeDir + STATIONS.length) % STATIONS.length;
      this.jumpToStation(prevIdx, true);
      e.currentTarget.blur();
    });
    document.getElementById("btn-quick-pick")?.addEventListener("click", (e) => {
      this.audio.playClick();
      this.dlgStation.showModal();
      e.currentTarget.blur();
    });
    document.getElementById("btn-quick-next")?.addEventListener("click", (e) => {
      this.skipToNextStation();
      e.currentTarget.blur();
    });
    document.getElementById("btn-quick-dir")?.addEventListener("click", (e) => {
      this.routeDir = this.routeDir === 1 ? -1 : 1;
      this.audio.playBell();
      this.jumpToStation(this.currentStationIdx, false);
      const cur = STATIONS[this.currentStationIdx];
      const tgt = STATIONS[this.targetStationIdx];
      this.showToast(`已切換為${this.routeDir === 1 ? "順行" : "逆行"}：${cur.id} ${cur.name} → ${tgt.id} ${tgt.name}`, 2.4);
      e.currentTarget.blur();
    });

    // 關閉設定彈窗時自動清除焦點，避免 Space 鳴鈴誤觸重開設定！
    this.dlgSettings?.addEventListener("close", () => {
      if (document.activeElement && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
    });
    const btnCamMenu = document.getElementById("btn-cam-menu");
    const camPopover = document.getElementById("cam-popover");
    if (btnCamMenu && camPopover) {
      btnCamMenu.addEventListener("click", (e) => {
        e.stopPropagation();
        this.audio.playClick();
        this.setCamMenuOpen(camPopover.hidden);
      });
      camPopover.querySelectorAll(".cam-opt[data-cam]").forEach((opt) => {
        opt.addEventListener("click", () => {
          this.audio.playClick();
          this.setCameraMode(opt.dataset.cam);
          this.setCamMenuOpen(false);
        });
      });
      document.getElementById("btn-cam-reset")?.addEventListener("click", () => {
        this.audio.playClick();
        this.resetCameraLook(true);
        this.setCamMenuOpen(false);
      });
      document.getElementById("btn-cam-zoom-in")?.addEventListener("click", () => {
        this.audio.playClick();
        this.adjustSideZoom(-6);
      });
      document.getElementById("btn-cam-zoom-out")?.addEventListener("click", () => {
        this.audio.playClick();
        this.adjustSideZoom(6);
      });
      document.addEventListener("pointerdown", (e) => {
        if (!camPopover.hidden && !camPopover.contains(e.target) && !btnCamMenu.contains(e.target)) {
          this.setCamMenuOpen(false);
        }
      });
    }

    // 3D 畫布自由拖曳轉頭 / 側視 360° 環繞 / 雙指捏合縮放 / 雙擊回正
    const activePtrs = new Map();
    let prevPinchDist = null;
    this.glCanvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.setCamMenuOpen(false);
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { this.glCanvas.setPointerCapture(e.pointerId); } catch {}
      this.glCanvas.classList.add("is-dragging");
      if (activePtrs.size === 2) {
        const [a, b] = Array.from(activePtrs.values());
        prevPinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    this.glCanvas.addEventListener("pointermove", (e) => {
      if (!activePtrs.has(e.pointerId)) return;
      const prev = activePtrs.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePtrs.size === 2 && this.cameraMode === "side") {
        const [a, b] = Array.from(activePtrs.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (prevPinchDist !== null) {
          this.sideDist = Math.max(14, Math.min(58, this.sideDist - (dist - prevPinchDist) * 0.08));
        }
        prevPinchDist = dist;
        return;
      }

      if (this.cameraMode === "side") {
        this.camYawOff -= dx * 0.0065;
        this.camPitchOff = Math.max(-0.22, Math.min(0.95, this.camPitchOff + dy * 0.005));
      } else {
        this.camYawOff = Math.max(-1.92, Math.min(1.92, this.camYawOff - dx * 0.005));
        this.camPitchOff = Math.max(-0.44, Math.min(0.78, this.camPitchOff - dy * 0.0045));
      }
    });
    const endCamDrag = (e) => {
      activePtrs.delete(e.pointerId);
      try { this.glCanvas.releasePointerCapture(e.pointerId); } catch {}
      if (activePtrs.size < 2) prevPinchDist = null;
      if (activePtrs.size === 0) this.glCanvas.classList.remove("is-dragging");
    };
    this.glCanvas.addEventListener("pointerup", endCamDrag);
    this.glCanvas.addEventListener("pointercancel", endCamDrag);
    this.glCanvas.addEventListener("dblclick", () => {
      this.audio.playClick();
      this.resetCameraLook(true);
    });

    this.elComfortPill.addEventListener("click", () => {
      this.comfortManualOpen = !this.comfortManualOpen;
      this.syncComfortDrawer();
    });

    // 左側直立式單柄主控推桿（點擊段位 + 軌道垂直拖曳）
    this.elNotchBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.ensure();
        this.setHandle(Number(btn.dataset.val), true);
      });
    });
    this.elBtnEb.addEventListener("click", () => {
      this.audio.ensure();
      this.setHandle(-125, true);
      this.applyScoreDelta(-15, "緊急煞車 EB");
      this.comfort = Math.max(0, this.comfort - 8);
      this.expandComfortTemporarily(4.0);
      this.showToast("🚨 緊急煞車 EB！", 1.8);
    });

    if (this.elMcTrack) {
      const applyTrackPointer = (e) => {
        const rect = this.elMcTrack.getBoundingClientRect();
        if (rect.height <= 0) return;
        const pad = 10;
        const norm = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top - pad) / Math.max(1, rect.height - pad * 2)));
        let val = Math.round((norm * 2 - 1) * 100);
        if (Math.abs(val) <= 7) val = 0; // 中央 N 柔順磁吸
        this.setHandle(val, false);
      };
      let dragging = false;
      this.elMcTrack.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.audio.ensure();
        dragging = true;
        try { this.elMcTrack.setPointerCapture(e.pointerId); } catch {}
        applyTrackPointer(e);
      });
      this.elMcTrack.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        e.preventDefault();
        applyTrackPointer(e);
      });
      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        try { this.elMcTrack.releasePointerCapture(e.pointerId); } catch {}
      };
      this.elMcTrack.addEventListener("pointerup", endDrag);
      this.elMcTrack.addEventListener("pointercancel", endDrag);
    }

    // 右下角互動鍵：警鈴 + 車門
    this.elBtnBell.addEventListener("click", () => this.triggerBell());
    this.elBtnDoor.addEventListener("click", () => this.triggerOpenDoors());

    // 設定彈窗內各項控制
    document.querySelectorAll("#quality-group .seg-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.audio.playClick();
        this.applyQuality(btn.dataset.q, true);
      });
    });
    this.elBtnDirF.addEventListener("click", () => this.setDirection(1));
    this.elBtnDirR.addEventListener("click", () => this.setDirection(-1));
    this.elBtnTest.addEventListener("click", () => {
      this.audio.playClick();
      this.setTestMode(!this.testMode);
    });
    this.elBtnAssist.addEventListener("click", () => {
      this.limitAssist = !this.limitAssist;
      this.elBtnAssist.classList.toggle("is-on", this.limitAssist);
      this.elBtnAssist.setAttribute("aria-pressed", String(this.limitAssist));
      this.elBtnAssist.textContent = this.limitAssist ? "開" : "關";
      this.audio.playClick();
    });
    this.elBtnCabFrame.addEventListener("click", () => {
      this.showCabFrame = !this.showCabFrame;
      this.elBtnCabFrame.classList.toggle("is-on", this.showCabFrame);
      this.elBtnCabFrame.setAttribute("aria-pressed", String(this.showCabFrame));
      this.elBtnCabFrame.textContent = this.showCabFrame ? "開" : "關";
      this.syncCabOverlayVisibility();
      this.audio.playClick();
    });
    this.elBtnAudio.addEventListener("click", () => {
      this.audio.enabled = !this.audio.enabled;
      this.elBtnAudio.classList.toggle("is-on", this.audio.enabled);
      this.elBtnAudio.setAttribute("aria-pressed", String(this.audio.enabled));
      this.elBtnAudio.textContent = this.audio.enabled ? "🔊 音效：開" : "🔇 音效：關";
      if (!this.audio.enabled) this.audio.updateMotor(0);
    });
    if (this.elBtnPerfHud) {
      this.elBtnPerfHud.addEventListener("click", () => {
        this.showPerfHud = !this.showPerfHud;
        this.elBtnPerfHud.classList.toggle("is-on", this.showPerfHud);
        this.elBtnPerfHud.setAttribute("aria-pressed", String(this.showPerfHud));
        this.elBtnPerfHud.textContent = this.showPerfHud ? "開" : "關";
        if (this.elPerfPill) this.elPerfPill.hidden = !this.showPerfHud;
        this.audio.playClick();
      });
    }
    document.getElementById("btn-open-stations").addEventListener("click", () => {
      this.dlgSettings.close();
      this.dlgStation.showModal();
    });
    document.getElementById("btn-reset-top").addEventListener("click", () => {
      this.dlgSettings.close();
      this.jumpToStation(this.currentStationIdx, true);
    });
    document.getElementById("btn-open-info").addEventListener("click", () => {
      this.dlgSettings.close();
      this.dlgInfo.showModal();
    });
    document.getElementById("btn-skip-next").addEventListener("click", () => this.skipToNextStation());

    // 滑鼠滾輪調整推桿（不誤觸 EB）
    window.addEventListener("wheel", (e) => {
      if (this.dlgResult.open || this.dlgStation.open || this.dlgSettings.open || this.dlgInfo.open) return;
      if (Math.abs(e.deltaY) < 1) return;
      e.preventDefault();
      this.audio.ensure();
      const step = e.shiftKey ? 5 : 10;
      const dir = e.deltaY < 0 ? 1 : -1;
      const prev = this.handleVal;
      let next = prev + dir * step;
      if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) next = 0;
      this.setHandle(Math.max(-100, Math.min(100, next)), false);
    }, { passive: false });

    // 鍵盤操作：W/S 上下推桿、A/D 切段、X 回 N、E 急煞、Space 警鈴、C 視角、Enter 開車門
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
      const step = fine ? 5 : 25;
      const prev = this.handleVal;
      let next = prev + dir * step;
      if ((prev < 0 && next > 0) || (prev > 0 && next < 0)) next = 0;
      this.setHandle(Math.max(-100, Math.min(100, next)), true);
    };

    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
      if (e.code === "KeyW" || e.code === "ArrowUp") { e.preventDefault(); fineStepHandle(1, e.shiftKey); }
      else if (e.code === "KeyS" || e.code === "ArrowDown") { e.preventDefault(); fineStepHandle(-1, e.shiftKey); }
      else if (e.code === "KeyD" || e.code === "ArrowRight") { e.preventDefault(); shiftNotch(1); }
      else if (e.code === "KeyA" || e.code === "ArrowLeft") { e.preventDefault(); shiftNotch(-1); }
      else if (e.code === "KeyX") { e.preventDefault(); this.setHandle(0, true); }
      else if (e.code === "KeyE") {
        e.preventDefault();
        this.setHandle(-125, true);
        this.applyScoreDelta(-15, "緊急煞車 EB");
        this.comfort = Math.max(0, this.comfort - 8);
        this.expandComfortTemporarily(4.0);
      }
      else if (e.code === "KeyF") { e.preventDefault(); this.setDirection(1); }
      else if (e.code === "KeyB") { e.preventDefault(); this.setDirection(-1); }
      else if (e.code === "KeyC") { e.preventDefault(); this.cycleCameraMode(); }
      else if (e.code === "KeyV") { e.preventDefault(); this.resetCameraLook(true); }
      else if (e.code === "Escape") { this.setCamMenuOpen(false); }
      else if (e.code === "Digit1") { this.setCameraMode("cockpit"); }
      else if (e.code === "Digit2") { this.setCameraMode("front"); }
      else if (e.code === "Digit3") { this.setCameraMode("side"); }
      else if (e.code === "Digit4") { this.setCameraMode("back"); }
      else if (e.code === "Digit5") { this.setCameraMode("cabin"); }
      else if (e.code === "Space") { e.preventDefault(); this.triggerBell(); }
      else if (e.code === "Enter" && !this.elBtnDoor.disabled && this.gameStarted && !this.dlgResult.open) {
        e.preventDefault();
        this.triggerOpenDoors();
      }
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
          this.doorOpened = false;
          this.doorTimer = 0;
          this.stationSettled = false;
          this.overshootWarned = false;
          this.updateRouteHud();
          this.refreshStationMenuState();
          const nxt = STATIONS[this.targetStationIdx];
          this.showToast(`車門已關！發車前往 ${nxt.id} ${nxt.name}`, 2.6);
          this.audio.playBell();
        } else {
          this.showToast("已完成全線 10 站！可繼續欣賞或切換方向重遊", 3.0);
        }
      }
    });
  }

  // ---------- 推桿與操作防呆 ----------
  setHandle(val, playSound = true) {
    this.handleVal = Math.max(-125, Math.min(100, Math.round(val)));
    if (playSound) this.audio.playClick();
    if (this.handleVal > 0 && !this.started) this.started = true;
    this.syncControllerUi();
  }

  syncControllerUi() {
    const v = this.handleVal;
    const isEb = v <= -115;
    const clamped = Math.max(-100, Math.min(100, v));
    // 位置：+100 在頂部 (6%)，0 在中央 (50%)，-100 在底部 (94%)
    const handleTopPct = 50 - (clamped / 100) * 44;
    if (this.elMcHandle) this.elMcHandle.style.insetBlockStart = `${handleTopPct.toFixed(1)}%`;
    if (this.elMcFill) {
      if (clamped > 0) {
        this.elMcFill.style.insetBlockStart = `${handleTopPct.toFixed(1)}%`;
        this.elMcFill.style.blockSize = `${(50 - handleTopPct).toFixed(1)}%`;
        this.elMcFill.style.backgroundColor = "#34d06f";
      } else if (clamped < 0) {
        this.elMcFill.style.insetBlockStart = "50%";
        this.elMcFill.style.blockSize = `${(handleTopPct - 50).toFixed(1)}%`;
        this.elMcFill.style.backgroundColor = "#f49f29";
      } else {
        this.elMcFill.style.insetBlockStart = "50%";
        this.elMcFill.style.blockSize = "0%";
      }
    }
    if (this.elMcTrack) this.elMcTrack.setAttribute("aria-valuenow", String(clamped));
    if (this.elBtnEb) this.elBtnEb.classList.toggle("is-active", isEb);

    let closest = null;
    let minDiff = Infinity;
    this.elNotchBtns.forEach((b) => {
      const diff = Math.abs(Number(b.dataset.val) - clamped);
      if (!isEb && diff < minDiff) { minDiff = diff; closest = b; }
      b.classList.remove("is-active");
    });
    if (closest) closest.classList.add("is-active");
  }

  setDirection(dir) {
    if (this.direction === dir) return;
    if (this.speed * 3.6 > 0.1) {
      this.audio.playWarnBeep();
      this.showToast("行進中鎖定換向！請完全煞停至 0 km/h", 2.0);
      return;
    }
    this.direction = dir;
    this.audio.playClick();
    this.syncReverserUi();
    this.showToast(dir === -1 ? "已切換【R 倒車檔】（限速 5 km/h）" : "已切回【F 前進檔】", 1.8);
  }

  syncReverserUi() {
    const locked = this.speed * 3.6 > 0.1;
    this.elBtnDirF.disabled = locked;
    this.elBtnDirR.disabled = locked;
    if (this.elReverserHint) this.elReverserHint.hidden = !locked;
    this.elBtnDirF.classList.toggle("is-active", this.direction === 1);
    this.elBtnDirF.setAttribute("aria-pressed", String(this.direction === 1));
    this.elBtnDirR.classList.toggle("is-active", this.direction === -1);
    this.elBtnDirR.setAttribute("aria-pressed", String(this.direction === -1));
  }

  canOpenDoors() {
    const tgt = STATIONS[this.targetStationIdx];
    const remM = signedLoopDelta(this.s, tgt.s) * this.routeDir;
    return !this.testMode && !this.stationSettled && !this.doorOpened && this.speed * 3.6 <= 0.1 && remM <= 22 && remM >= -16;
  }

  triggerOpenDoors() {
    if (!this.canOpenDoors()) return;
    this.doorOpened = true;
    this.doorTimer = 0;
    this.boardingStationIdx = this.targetStationIdx;
    this.audio.playArrivalChime();
    const tgt = STATIONS[this.targetStationIdx];
    this.showToast(`🚪 車門開啟，${tgt.id} ${tgt.name} 乘客上車中…`, 1.8);
  }

  triggerBell() {
    this.audio.playBell();
    // 接近闖入計程車提前鳴鈴 → 安全加分 +10！
    if (this.hazard.active && Math.abs(this.hazard.crossingS - this.s) < 70 && !this.hazard.belled) {
      this.hazard.belled = true;
      this.applyScoreDelta(10, "提前鳴鈴警示");
      return;
    }
    for (const sig of this.signals) {
      if (!sig.belled && Math.abs(this.s - sig.bellS) < 42) {
        sig.belled = true;
        this.applyScoreDelta(10, `${sig.name} 鳴鈴`);
        return;
      }
    }
    this.showToast("🔔 叮噹！", 1.0);
  }

  applyScoreDelta(delta, reason) {
    if (this.testMode) return;
    this.score = Math.max(0, Math.min(1000, this.score + delta));
    if (this.elScoreDelta) {
      this.elScoreDelta.hidden = false;
      this.elScoreDelta.classList.toggle("is-plus", delta > 0);
      this.elScoreDelta.textContent = `${delta > 0 ? "+" : ""}${delta} ${reason}`;
      this.deltaPopTimer = 2.4;
    }
    if (delta < 0) this.expandComfortTemporarily(3.6);
  }

  expandComfortTemporarily(sec = 3.5) {
    this.comfortExpandTimer = Math.max(this.comfortExpandTimer, sec);
    this.syncComfortDrawer();
  }

  syncComfortDrawer() {
    if (!this.elComfortDrawer) return;
    const open = this.comfortManualOpen || this.comfortExpandTimer > 0;
    this.elComfortDrawer.hidden = !open;
    this.elComfortPill.setAttribute("aria-expanded", String(open));
  }

  showToast(text, sec = 2.0) {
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
    this.complaintTimer = 2.8;
    this.expandComfortTemporarily(3.8);
    this.audio.playWarnBeep();
  }

  triggerSeriousWarning(title, reason) {
    if (this.warningCooldown > 0 || this.testMode) return;
    this.warningCooldown = 3.0;
    this.applyScoreDelta(-20, title);
    this.comfort = Math.max(0, this.comfort - 6);
    this.audio.playWarnBeep();
    this.elVignette.classList.add("is-danger");
    setTimeout(() => this.elVignette.classList.remove("is-danger"), 900);
    this.triggerComplaint(`${title}：${reason}`);
  }

  // ---------- 專用五態白燈號誌狀態機 ----------
  updateSignals(dt) {
    const blink = Math.floor(performance.now() / 420) % 2 === 0;
    for (const sig of this.signals) {
      const stopS = this.getSignalStopS(sig);
      const dist = signedLoopDelta(this.s, stopS) * this.routeDir;
      if (dist > 400 && sig.passed) {
        sig.passed = false;
        sig.callTriggered = false;
        sig.belled = false;
      }
      if (!sig.passed && dist < -3.0 && dist > -60.0) {
        sig.passed = true;
        if (!this.testMode && (sig.state === "stop_bar" || sig.state === "confirm_flash")) {
          this.triggerSeriousWarning("闖越橫線紅燈", sig.name);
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

    const onCol = 0xffffff;
    const offCol = 0x20252a;
    for (const item of this.world.signalMeshes || []) {
      const st = item.sig.state;
      item.matHor.color.setHex((st === "stop_bar" || st === "confirm_flash" || st === "prepare_solid") ? onCol : offCol);
      item.matVer.color.setHex((st === "go_solid" || (st === "go_flash" && blink)) ? onCol : offCol);
      item.matTri.color.setHex((st === "prepare_solid" || (st === "confirm_flash" && blink)) ? onCol : offCol);
    }
  }

  getNextSignal() {
    let best = null;
    let bestDist = Infinity;
    for (const sig of this.signals) {
      const d = signedLoopDelta(this.s, this.getSignalStopS(sig)) * this.routeDir;
      if (d >= -2.0 && d < bestDist) {
        bestDist = d;
        best = sig;
      }
    }
    return best;
  }

  updateHazard(dt) {
    if (this.testMode) {
      this.hazard.active = false;
      this.taxiMesh.visible = false;
      return;
    }
    if (!this.hazard.active) {
      for (const sig of this.signals) {
        if (!sig.hasHazard || this.hazard.triggeredCrossings.has(sig.name)) continue;
        const dist = (this.getSignalStopS(sig) - this.s) * this.routeDir;
        if (dist < 62 && dist > 18 && this.speed > 4.2 && this.direction === 1) {
          this.hazard.active = true;
          this.hazard.belled = false;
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
      this.taxiMesh.position.copy(p.pos.clone().addScaledVector(p.right, this.hazard.offsetR));
      this.taxiMesh.rotation.y = p.yaw;
      for (const w of this.taxiMesh.userData.wheels) w.rotation.z = this.hazard.wheelAngle;
      if (Math.abs(this.hazard.offsetR) < 2.8 && Math.abs(this.hazard.crossingS - this.s) < 4.5 && this.speed > 1.0) {
        this.triggerSeriousWarning("擦撞闖入車輛", "未及時急煞避讓");
      }
      if (this.hazard.offsetR < -22.0) {
        this.hazard.active = false;
        this.taxiMesh.visible = false;
      }
    }
  }

  // ---------- 核心物理迴圈（時間倍速完全解耦 + ATP 超速防護 + 累積制動態舒適度） ----------
  stepPhysics(dt) {
    if (!this.gameStarted || this.dlgResult.open || this.dlgStation.open) {
      this.audio.updateMotor(0);
      return;
    }

    // 測試漫遊模式：真實 42 km/h 巡航（倍速只加速 simDt，絕不扭曲時速或誤扣分！）
    if (this.testMode) {
      const cruiseMs = 42 / 3.6;
      this.direction = 1;
      this.speed += (cruiseMs - this.speed) * Math.min(1, dt * 3.5);
      this.accel = 0;
      this.jerk = 0;
      this.latG = this.speed * this.speed * Math.abs(curvatureAtS(this.s));
      this.s = wrapS(this.s + this.routeDir * this.speed * dt);
      const tgtSt = STATIONS[this.targetStationIdx];
      const remLoop = signedLoopDelta(this.s, tgtSt.s) * this.routeDir;
      if (remLoop <= 12 && remLoop > -200) {
        this.currentStationIdx = this.targetStationIdx;
        this.targetStationIdx = (this.currentStationIdx + this.routeDir + STATIONS.length) % STATIONS.length;
        this.updateRouteHud();
      }
      this.audio.updateMotor(this.speed * 3.6);
      this.camPitch = 0;
      this.camShake = Math.sin(performance.now() * 0.022) * 0.008;
      return;
    }

    if (this.started) this.segmentElapsed += dt;

    const limitKmh = getSpeedLimitAtS(this.s, this.signals);
    const maxDesignMs = this.direction === -1 ? (5.0 / 3.6) : (70.0 / 3.6); // 實車極速 70 km/h
    const limitMs = limitKmh / 3.6;
    const speedKmhNow = this.speed * 3.6;

    // 目標加速度（1.30 加速 / 1.25 常用煞車 / 2.55 EB）
    let targetA = 0;
    if (this.handleVal > 0) targetA = (this.handleVal / 100) * 1.30;
    else if (this.handleVal <= -115) targetA = -2.55;
    else if (this.handleVal < 0) targetA = (this.handleVal / 100) * 1.25;

    // 限速輔助
    if (this.limitAssist && this.handleVal > 0 && this.speed >= limitMs - 0.08) {
      targetA = Math.min(targetA, 0);
    }

    // 持續嚴重超速（> 限速 + 12 km/h 逾 2.0 秒）自動 ATP 介入減速
    if (speedKmhNow > limitKmh + 12.0) {
      this.severeOverspeedSec += dt;
      if (this.severeOverspeedSec >= 2.0) {
        this.atpActive = true;
      }
    } else if (speedKmhNow <= limitKmh + 2.0) {
      this.severeOverspeedSec = Math.max(0, this.severeOverspeedSec - dt * 1.5);
      this.atpActive = false;
    }
    if (this.atpActive) {
      targetA = Math.min(targetA, -1.35);
    }

    // 鋼軌低阻力滑行
    const drag = this.speed > 0.05 ? -(0.015 + 0.00045 * this.speed * this.speed) : 0;
    let rawA = targetA + drag;
    if (this.speed <= 0.02 && rawA < 0) rawA = 0;

    this.prevAccel = this.accel;
    const tau = this.handleVal <= -115 ? 0.14 : 0.24;
    this.accel += (rawA - this.accel) * Math.min(1, dt / tau);
    this.jerk = (this.accel - this.prevAccel) / Math.max(0.008, dt);

    this.speed = Math.max(0, Math.min(maxDesignMs, this.speed + this.accel * dt));
    if (this.speed < 0.01 && this.handleVal <= 0) {
      this.speed = 0;
      this.accel = 0;
    }

    // 閉合環狀線無縫繞圈（跨過 C37 -> C1 或 C1 -> C37 自動連續循環！）
    const moveDir = this.routeDir * this.direction;
    this.s = wrapS(this.s + moveDir * this.speed * dt);
    this.bufferWarned = false;

    const speedKmh = this.speed * 3.6;
    this.audio.updateMotor(speedKmh);

    // 過彎側向離心力計算（a_lat = v^2 * |κ|）
    this.latG = this.speed * this.speed * Math.abs(curvatureAtS(this.s));

    // 累積制動態乘客舒適度（Jerk / 過大加速度 / EB / 超速震動 / 過彎離心力）
    const absA = Math.abs(this.accel);
    const absJ = Math.abs(this.jerk);
    let lossRate = 0;
    if (absJ > 2.4) lossRate += (absJ - 2.4) * 3.2;
    if (absA > 1.35) lossRate += (absA - 1.35) * 9.5;
    if (this.handleVal <= -115 && this.speed > 0.5) lossRate += 11.0;
    if (speedKmh > limitKmh + 5.0) lossRate += (speedKmh - (limitKmh + 5.0)) * 0.45;
    if (this.latG > 0.65) lossRate += (this.latG - 0.65) * 14.0;

    if (lossRate > 0) {
      this.comfort = Math.max(0, this.comfort - lossRate * dt);
      if (lossRate > 6.5) this.expandComfortTemporarily(3.2);
      if (absA > 1.9 || absJ > 4.2 || this.latG > 1.1) this.triggerComplaint();
    } else if (speedKmh <= limitKmh + 5.0 && absA < 1.1 && absJ < 1.8 && this.latG < 0.55) {
      // 僅於車速合理且操作平順時緩慢回復
      this.comfort = Math.min(100, this.comfort + 1.4 * dt);
    }

    // 超速檢測（> 限速 + 5 km/h）
    if (this.overspeedCooldown > 0) this.overspeedCooldown -= dt;
    if (this.warningCooldown > 0) this.warningCooldown -= dt;
    if (this.complaintCooldown > 0) this.complaintCooldown -= dt;

    if (speedKmh > limitKmh + 5.0 && this.overspeedCooldown <= 0) {
      this.overspeedCount += 1;
      this.overspeedCooldown = 3.0;
      this.applyScoreDelta(-10, this.atpActive ? "ATP 嚴重超速" : "超速");
      this.audio.playWarnBeep();
    }

    // 過走偵測
    const tgt = STATIONS[this.targetStationIdx];
    const remM = signedLoopDelta(this.s, tgt.s) * this.routeDir;
    if (remM < -10.0 && !this.overshootWarned && !this.stationSettled && this.speed > 0.5) {
      this.overshootWarned = true;
      this.triggerSeriousWarning("超出停止線", `已過走 ${tgt.id} ${Math.abs(remM).toFixed(1)} m`);
    }

    // 車門已開啟 → 上下客倒數後開啟結算
    if (this.doorOpened && !this.stationSettled) {
      this.doorTimer += dt;
      if (this.doorTimer >= 1.6) {
        this.doorOpened = false;
        this.boardingStationIdx = -1;
        this.stationSettled = true;
        this.showArrivalResult(tgt, remM);
      }
    }

    // 檢查是否闖紅燈撞上平交路口橫向車流！
    if (this.speed > 0.8 && this.traffic && this.traffic.checkCrossCollision) {
      const hitCross = this.traffic.checkCrossCollision(this.s, this.routeDir);
      if (hitCross) {
        this.triggerSeriousWarning("擦撞橫向車流", `於 ${hitCross} 未禮讓橫越汽機車`);
      }
    }

    // 視覺點頭與輕微震動
    const targetPitch = -this.accel * 0.9;
    this.camPitch += (targetPitch - this.camPitch) * Math.min(1, dt * 7);
    this.camShake = (this.speed / 15) * Math.sin(performance.now() * 0.024) * 0.011;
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
    document.getElementById("res-error").textContent = `${remM >= 0 ? "線前" : "過線"} ${absErr < 1 ? `${(absErr * 100).toFixed(0)} cm` : `${absErr.toFixed(1)} m`}`;
    const mins = String(Math.floor(this.segmentElapsed / 60)).padStart(2, "0");
    const secs = String(Math.floor(this.segmentElapsed % 60)).padStart(2, "0");
    document.getElementById("res-time").textContent = `${mins}:${secs}`;
    document.getElementById("res-comfort").textContent = `${Math.round(this.comfort)}%`;
    document.getElementById("res-bells").textContent = `${this.clearedGrades.size} / ${STATIONS.length}`;
    document.getElementById("res-overspeed").textContent = `${this.overspeedCount} 次`;
    document.getElementById("res-score").textContent = String(Math.round(this.score));

    const btnNext = document.getElementById("res-btn-next");
    const tip = document.getElementById("res-tip");
    const hasNext = this.routeDir === 1 ? this.targetStationIdx < STATIONS.length - 1 : this.targetStationIdx > 0;
    if (hasNext) {
      const nxt = STATIONS[this.targetStationIdx + this.routeDir];
      btnNext.textContent = `繼續前往 ${nxt.id} ${nxt.name} →`;
      tip.textContent = `下一站「${nxt.id} ${nxt.name}」：${nxt.desc}`;
    } else {
      btnNext.textContent = "完成旅程欣賞風景 →";
      tip.textContent = "恭喜完成高雄輕軌十大超人氣車站終點！可隨時從設定選站或切換方向重遊。";
    }
    this.dlgResult.showModal();
  }

  // ---------- 3D 渲染（5 明確視角 + 自由轉頭 / 360° 環繞縮放）與 AR 號誌框 ----------
  updateCameraAndRender(simDt) {
    const pose = this.getTrackPose(this.s);
    const eye = pose.pos.clone();
    const lookTarget = pose.pos.clone();

    // 平滑插值自由視角偏移（避免拖曳與回正時生硬跳動）
    const lerpK = Math.min(1, simDt * 12);
    this.camYawCur += (this.camYawOff - this.camYawCur) * lerpK;
    this.camPitchCur += (this.camPitchOff - this.camPitchCur) * lerpK;

    if (this.cameraMode === "cockpit" || this.cameraMode === "front") {
      eye.y += 2.15 + this.camShake;
      const ahead = this.getTrackPose(wrapS(this.s + 22 * this.routeDir));
      lookTarget.copy(ahead.pos);
      lookTarget.y += 1.65 + this.camPitch * 0.28;
    } else if (this.cameraMode === "side") {
      // 360° 球面環繞整列 33.4m Blender 5 節 Citadis 305！
      const center = pose.pos.clone().addScaledVector(pose.tangent, -12);
      center.y += 1.8;
      const baseAz = pose.yaw + Math.PI + 0.48 + this.camYawCur;
      const elev = Math.max(0.08, Math.min(1.38, 0.42 + this.camPitchCur));
      const horiz = this.sideDist * Math.cos(elev);
      eye.set(
        center.x - Math.sin(baseAz) * horiz,
        center.y + this.sideDist * Math.sin(elev),
        center.z - Math.cos(baseAz) * horiz
      );
      lookTarget.copy(center);
    } else if (this.cameraMode === "back") {
      eye.y += 2.3 + this.camShake;
      const behind = this.getTrackPose(wrapS(this.s - 22 * this.routeDir));
      lookTarget.copy(behind.pos);
      lookTarget.y += 1.8;
    } else if (this.cameraMode === "cabin") {
      // 明亮高雄輕軌車廂視角：平視走道、雙側坐站乘客與車頂 LED 顯示屏
      eye.copy(pose.pos).addScaledVector(pose.tangent, -1.35);
      eye.y += 1.92;
      lookTarget.copy(pose.pos).addScaledVector(pose.tangent, -9.2);
      lookTarget.y += 1.66;
    }

    // 非側視模式套用自由轉頭偏移（重用預配暫存向量，零每幀 GC！）
    if (this.cameraMode !== "side" && (Math.abs(this.camYawCur) > 0.0005 || Math.abs(this.camPitchCur) > 0.0005)) {
      this._lookDir.subVectors(lookTarget, eye).normalize();
      this._lookDir.applyAxisAngle(this._upAxis, this.camYawCur);
      this._localRight.crossVectors(this._lookDir, this._upAxis).normalize();
      this._lookDir.applyAxisAngle(this._localRight, this.camPitchCur);
      lookTarget.copy(eye).addScaledVector(this._lookDir, 22);
    }

    // 更新固定於車頭的 3D 駕駛室錨點（不含轉頭偏移，轉頭時真實留在車頭！）
    if (this.cabAnchor) {
      const cabPos = pose.pos.clone();
      cabPos.y += 2.15 + this.camShake;
      const ahead = this.getTrackPose(wrapS(this.s + 22 * this.routeDir));
      const cabLook = ahead.pos.clone();
      cabLook.y += 1.65 + this.camPitch * 0.28;
      this.cabAnchor.position.copy(cabPos);
      this.cabAnchor.lookAt(cabLook);
    }

    this.camera.position.copy(eye);
    this.camera.lookAt(lookTarget);

    // 駕駛室雨刷隨速度微微震動（同時支援 3D 與 2D fallback）
    if (this.cameraMode === "cockpit" && this.showCabFrame) {
      this.wiperPhase += simDt * (0.4 + this.speed * 0.3);
      const jitter = Math.sin(this.wiperPhase * 8) * Math.min(0.6, this.speed * 0.04);
      if (this.cockpitWiper3d) {
        this.cockpitWiper3d.rotation.z = THREE.MathUtils.degToRad(jitter * 2.2);
      } else if (this.elCabWiper) {
        this.elCabWiper.style.transform = `rotate(${(-4 + jitter).toFixed(2)}deg)`;
      }
    }

    if (this.playerTrain) {
      const nearStation = STATIONS.some((st) => Math.abs(signedLoopDelta(this.s, st.s)) < 22);
      const pantoLift = (!this.testMode && nearStation && this.speed < 0.15) ? 1.0 : 0.0;
      const routeTxt = this.elRoute ? this.elRoute.textContent : "";
      this.playerTrain.update(getPoseAtS(this.s), this.accel, this.cameraMode, this.routeDir, pantoLift, routeTxt);
    }
    if (this.minimap) {
      this.minimap.update(pose, STATIONS[this.targetStationIdx], this.routeDir);
    }

    if (this.sky) this.sky.position.copy(eye);
    if (this.sunLight) {
      const snap = 2.0;
      const sx = Math.round(pose.pos.x / snap) * snap;
      const sz = Math.round(pose.pos.z / snap) * snap;
      this.sunLight.target.position.set(sx, pose.pos.y, sz);
      this.sunLight.position.set(sx + 68, pose.pos.y + 92, sz + 44);
      this.sunLight.target.updateMatrixWorld();
    }

    this.world.update(simDt, this.s);
    this.heroStations.update(simDt, performance.now() * 0.001, this.s, this.doorOpened);
    this.traffic.update(simDt, this.s, this.routeDir);

    if (this.qualityLevel === "high" && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.drawFxAndArOverlay(simDt);
  }

  drawFxAndArOverlay(dt) {
    const ctx = this.fxCtx;
    const w = this.viewRig.clientWidth || window.innerWidth;
    const h = this.viewRig.clientHeight || window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    // 柔和飄葉
    const inLeafyZone = (this.s >= 3620 && this.s <= 4060) || this.s >= 4840;
    const leafCount = inLeafyZone ? this.leaves.length : 4;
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
      ctx.ellipse(0, 0, lf.size * 1.4, lf.size * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 前方我方方向 3D 號誌 AR 框（防呆處理：改用真實軌道座標投影，絕不因缺少 signalMeshes 崩潰！）
    const nextSig = this.getNextSignal();
    const safeBottomY = h - 108;
    if (nextSig) {
      const stopS = this.getSignalStopS(nextSig);
      const dist = signedLoopDelta(this.s, stopS) * this.routeDir;
      if (dist > 1.5 && dist < 115) {
        const sigItem = (this.world.signalMeshes || []).find((m) => m.sig === nextSig && m.dir === this.routeDir);
        if (sigItem) {
          this._tmpProj.copy(sigItem.worldHeadPos).project(this.camera);
        } else {
          const sp = this.getTrackPose(stopS);
          this._tmpProj.copy(sp.pos).addScaledVector(sp.right, 2.2);
          this._tmpProj.y += 3.6;
          this._tmpProj.project(this.camera);
        }
        if (this._tmpProj.z <= 1) {
          const sx = (this._tmpProj.x * 0.5 + 0.5) * w;
          const sy = (-this._tmpProj.y * 0.5 + 0.5) * h;
          if (sx > 24 && sx < w - 24 && sy > 24 && sy < safeBottomY) {
            const boxR = Math.max(16, Math.min(36, 1150 / Math.max(16, dist)));
            const isStop = nextSig.state === "stop_bar" || nextSig.state === "confirm_flash";
            const col = isStop ? "#ff5b61" : (nextSig.state === "prepare_solid" ? "#f4b429" : "#34d06f");
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.2;
            ctx.strokeRect(sx - boxR * 0.72, sy - boxR, boxR * 1.44, boxR * 2);
            ctx.fillStyle = "rgba(10,16,22,0.82)";
            ctx.fillRect(sx - 46, sy - boxR - 20, 92, 17);
            ctx.fillStyle = col;
            ctx.font = "700 10.5px 'Noto Sans TC', sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(`${nextSig.name} ${dist.toFixed(0)}m`, sx, sy - boxR - 8);
          }
        }
      }
    }
  }

  // ---------- HUD 同步（18 Hz 節流＋髒檢查，根治越玩越慢與過度重繪！） ----------
  setTextCached(key, el, val) {
    if (this._hudCache[key] !== val) {
      this._hudCache[key] = val;
      el.textContent = val;
    }
  }

  updateHud(realDt) {
    // 計時器每幀更新確保倒數準確
    if (this.toastTimer > 0) {
      this.toastTimer -= realDt;
      if (this.toastTimer <= 0) this.elToast.hidden = true;
    }
    if (this.complaintTimer > 0) {
      this.complaintTimer -= realDt;
      if (this.complaintTimer <= 0) this.elComplaint.hidden = true;
    }
    if (this.deltaPopTimer > 0) {
      this.deltaPopTimer -= realDt;
      if (this.deltaPopTimer <= 0) this.elScoreDelta.hidden = true;
    }
    if (this.comfortExpandTimer > 0) {
      this.comfortExpandTimer -= realDt;
      if (this.comfortExpandTimer <= 0) this.syncComfortDrawer();
    }

    // FPS 與 Draw Calls 效能統計（每 0.5 秒更新一次）
    this._perfFrames += 1;
    this._perfAcc += realDt;
    if (this._perfAcc >= 0.5) {
      const fps = Math.round(this._perfFrames / this._perfAcc);
      if (this.showPerfHud && this.elPerfPill) {
        this.elPerfPill.textContent = `${fps} FPS · ${this.renderer.info.render.calls} calls`;
      }
      this._perfFrames = 0;
      this._perfAcc = 0;
    }

    // HUD DOM 節流至 ~18 Hz（55ms），大幅減少瀏覽器 Layout/Repaint 負擔！
    this._hudAcc += realDt;
    if (this._hudAcc < 0.055) return;
    this._hudAcc = 0;

    const speedKmh = this.speed * 3.6;
    const limitKmh = getSpeedLimitAtS(this.s, this.signals);
    const tgt = STATIONS[this.targetStationIdx];
    const remM = signedLoopDelta(this.s, tgt.s) * this.routeDir;
    const isOverspeed = !this.testMode && speedKmh > limitKmh + 5.0;

    // 底部中央極簡儀表（髒檢查）
    this.setTextCached("spd", this.elSpeed, String(Math.round(speedKmh)));
    this.setTextCached("lim", this.elLimit, String(limitKmh));
    this.elLimit.classList.toggle("is-overspeed", isOverspeed);
    this.elVignette.classList.toggle("is-overspeed", isOverspeed);
    this.elAtpBadge.hidden = !this.atpActive;

    const fillW = `${Math.min(100, (speedKmh / 70) * 100).toFixed(1)}%`;
    if (this._hudCache.fillW !== fillW) { this._hudCache.fillW = fillW; this.elSpeedFill.style.inlineSize = fillW; }
    const tickX = `${Math.min(100, (limitKmh / 70) * 100).toFixed(1)}%`;
    if (this._hudCache.tickX !== tickX) { this._hudCache.tickX = tickX; this.elSpeedTick.style.insetInlineStart = tickX; }
    const fillCol = isOverspeed ? "#e5484d" : (speedKmh > limitKmh ? "#f4b429" : "#34d06f");
    if (this._hudCache.fillCol !== fillCol) { this._hudCache.fillCol = fillCol; this.elSpeedFill.style.backgroundColor = fillCol; }

    // 左上角整合號誌與下站距離
    this.setTextCached("dist", this.elDist, remM >= 0 ? `距 ${tgt.id} ${remM.toFixed(0)}m` : `過線 ${Math.abs(remM).toFixed(1)}m`);

    const nextSig = this.getNextSignal();
    const blink = Math.floor(performance.now() / 420) % 2 === 0;
    if (nextSig) {
      const sd = signedLoopDelta(this.s, this.getSignalStopS(nextSig)) * this.routeDir;
      this.setTextCached("sig", this.elSigNameDist, sd >= 0 ? `${nextSig.name} ${sd.toFixed(0)}m` : `${nextSig.name} 通過中`);
      const st = nextSig.state;
      const isStop = st === "stop_bar" || st === "confirm_flash";
      this.elSigBox.classList.toggle("is-stop", isStop);
      this.elSigBox.classList.toggle("is-warn", st === "prepare_solid" || st === "go_flash");
      this.elSigBox.classList.toggle("is-go", st === "go_solid");
      const sigKey = `${st}_${blink}`;
      if (this._hudCache.sigKey !== sigKey) {
        this._hudCache.sigKey = sigKey;
        this.elSigHor.setAttribute("fill", (st === "stop_bar" || st === "confirm_flash" || st === "prepare_solid") ? "#ffffff" : "#2a3036");
        this.elSigVer.setAttribute("fill", (st === "go_solid" || (st === "go_flash" && blink)) ? "#ffffff" : "#2a3036");
        this.elSigTri.setAttribute("stroke", (st === "prepare_solid" || (st === "confirm_flash" && blink)) ? "#ffffff" : "#303840");
      }
    } else {
      this.setTextCached("sig", this.elSigNameDist, "前方無路口");
      this.elSigBox.classList.remove("is-stop", "is-warn", "is-go");
    }

    // 右上折疊式舒適度與評分膠囊
    this.setTextCached("comf", this.elComfortPct, `${Math.round(this.comfort)}%`);
    this.setTextCached("scr", this.elScore, String(Math.round(this.score)));
    this.elComfortPill.classList.toggle("is-warn", (this.comfort < 75 && this.comfort >= 45) || (this.score < 600 && this.score >= 300));
    this.elComfortPill.classList.toggle("is-danger", this.comfort < 45 || this.score < 300);

    // 僅在迷你車廂展開時才更新 8 人 SVG 搖晃（平時收合零 DOM 負擔！）
    if (!this.elComfortDrawer.hidden) {
      this.elComfortBar.style.inlineSize = `${this.comfort.toFixed(1)}%`;
      this.elComfortBar.style.backgroundColor = this.comfort < 45 ? "#e5484d" : (this.comfort < 75 ? "#f4b429" : "#34d06f");
      this.setTextCached("gf", this.elGForce, `${this.accel >= 0 ? "+" : ""}${this.accel.toFixed(2)} m/s²`);
      const swayDeg = Math.max(-24, Math.min(24, -this.accel * 10.5));
      this.elPaxList.forEach((g) => {
        const px = Number(g.dataset.x);
        const mul = Number(g.dataset.mul || 1);
        g.setAttribute("transform", `rotate(${(swayDeg * mul).toFixed(1)} ${px} 40)`);
      });
      this.elStrapList.forEach((path) => {
        const sx = Number(path.dataset.x);
        path.setAttribute("d", `M${sx},10 L${(sx + swayDeg * 0.12).toFixed(1)},18`);
      });
    }

    // F/R 換向鎖定與車門按鈕狀態防呆
    this.syncReverserUi();
    const doorReady = this.canOpenDoors();
    if (this._hudCache.doorReady !== doorReady) {
      this._hudCache.doorReady = doorReady;
      this.elBtnDoor.disabled = !doorReady;
      this.elBtnDoor.classList.toggle("is-ready", doorReady);
    }

    // 進站精準停車尺（距下一站 < 100m 自動浮現）
    if (remM < 100 && remM >= -16) {
      this.elStopPanel.hidden = false;
      this.setTextCached("stopD", this.elStopDist, remM >= 0 ? `${remM.toFixed(1)} m` : `過線 ${Math.abs(remM).toFixed(1)} m`);
      const pct = Math.max(0, Math.min(100, ((35 - remM) / 45) * 100));
      this.elRulerMarker.style.insetInlineStart = `${pct.toFixed(1)}%`;
      if (this.speed > 0.3 && this.accel < -0.1) {
        const stopDist = (this.speed * this.speed) / (2 * Math.abs(this.accel));
        const predRem = remM - stopDist;
        this.elRulerPred.style.display = "block";
        this.elRulerPred.style.insetInlineStart = `${Math.max(0, Math.min(100, ((35 - predRem) / 45) * 100)).toFixed(1)}%`;
      } else {
        this.elRulerPred.style.display = "none";
      }
    } else {
      this.elStopPanel.hidden = true;
    }

    // 中央大型警告（測試模式完全隱藏）
    let cwShow = false;
    if (!this.testMode) {
      if (this.hazard.active && Math.abs(this.hazard.crossingS - this.s) < 65) {
        cwShow = true;
        this.elCenterWarn.classList.remove("is-amber");
        this.setTextCached("cwi", this.elCwIcon, "🚕");
        this.setTextCached("cwt", this.elCwTitle, "前方計程車闖入軌道！");
        this.setTextCached("cws", this.elCwSub, "請鳴鈴（Space）並立即減速避讓");
      } else if (isOverspeed) {
        cwShow = true;
        this.elCenterWarn.classList.remove("is-amber");
        this.setTextCached("cwi", this.elCwIcon, "⚠");
        this.setTextCached("cwt", this.elCwTitle, this.atpActive ? "ATP 自動限速減速中" : "超速警告");
        this.setTextCached("cws", this.elCwSub, `目前 ${Math.round(speedKmh)} km/h ／ 限速 ${limitKmh}`);
      } else if (nextSig && (nextSig.state === "stop_bar" || nextSig.state === "confirm_flash") && (this.getSignalStopS(nextSig) - this.s) * this.routeDir < 42 && this.speed > 2.5) {
        cwShow = true;
        this.elCenterWarn.classList.add("is-amber");
        this.setTextCached("cwi", this.elCwIcon, "🛑");
        this.setTextCached("cwt", this.elCwTitle, `${nextSig.name} 橫線停止`);
        this.setTextCached("cws", this.elCwSub, `距停止線 ${((this.getSignalStopS(nextSig) - this.s) * this.routeDir).toFixed(1)} m`);
      }
    }
    this.elCenterWarn.hidden = !cwShow;
  }

  loop(ts) {
    requestAnimationFrame((t) => this.loop(t));
    try {
      const realDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      const simDt = realDt * this.timeScale;

      // 子步長積分（最高 3x 時仍維持穩定物理）
      const subSteps = Math.max(1, Math.ceil(simDt / 0.025));
      const stepDt = simDt / subSteps;
      for (let i = 0; i < subSteps; i++) {
        this.updateSignals(stepDt);
        this.updateHazard(stepDt);
        this.stepPhysics(stepDt);
      }

      this.updateCameraAndRender(simDt);
      this.updateHud(realDt);
    } catch (err) {
      console.error("[LRT Loop Error]", err);
    }
  }
}

const bootSim = () => {
  window.__lrtSim = new LrtSimulatorV7();
};
if (document.readyState === "loading") {
  window.addEventListener("DOMContentLoaded", bootSim);
} else {
  bootSim();
}
