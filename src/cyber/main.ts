// Neo-Kaohsiung 2099｜3D 賽博城市立體高空軌道風景模擬器（TypeScript + Chunk 串流 + 多節鉸接列車 + 自由環繞視角）

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

import { ArticulatedTrain } from "./articulated_train.ts";
import { CyberAudio } from "./audio.ts";
import { CityChunkManager, GROUND_Y, TrackClearanceGrid } from "./city_chunks.ts";
import { CyberHudController } from "./hud.ts";
import {
  buildTrackMesh3D,
  buildTrackNetwork,
  loadCyberNetworkFile,
  sampleSeamlessPose,
  sampleTrackPose,
} from "./track_network.ts";
import {
  canAdvanceWithoutOverlap,
  computeSafeSpeed,
  CyberTrafficController,
  findLeadVehicle,
  HARD_GAP,
} from "./traffic_ai.ts";
import type {
  AtcStatus,
  BranchDir,
  CyberNetworkFile,
  HubSpec,
  PerfSnapshot,
  TrackData,
  TrackVisual,
  VehicleRef,
} from "./types.ts";
import {
  createCyberSunsetSky,
  createTrackMaterials,
  makeCityGroundGridTexture,
  makeFlowingHoloTexture,
  makeHoloBillboardTexture,
} from "./visuals.ts";

interface FloatingBillboard {
  mesh: THREE.Mesh;
  baseY: number;
  phase: number;
}

class CyberScenicSim {
  private readonly audio = new CyberAudio();
  private readonly hud = new CyberHudController();
  private readonly traffic = new CyberTrafficController();

  private started = false;
  private autoCruise = true;
  private handleVal = 50;
  private speed = 24;
  private camMode: "cockpit" | "chase" = "cockpit";
  private curBank = 0;
  private lastTs = performance.now();
  private elapsedSec = 0;

  // 自由視角旋轉 / 縮放 / 自動環繞特寫控制
  private autoOrbit = false;
  private orbitYaw = 0.24; // 追尾水平偏移角（rad，0 為正後方）
  private orbitPitch = 0.24; // 追尾俯仰角（rad）
  private orbitDist = 24.0; // 追尾縮放距離（9m ~ 58m）
  private cockpitYaw = 0.0; // 駕駛座左右轉頭
  private cockpitPitch = 0.0; // 駕駛座上下看
  private cockpitFov = 68.0; // 駕駛座 FOV 縮放（42° ~ 85°）
  private isDragging = false;
  private dragLastX = 0;
  private dragLastY = 0;
  private pinchDist = 0;
  private btnOrbitEl: HTMLButtonElement | null = null;

  private hubs: Record<string, HubSpec> = {};
  private tracks = new Map<string, TrackData>();
  private outgoing = new Map<string, TrackData[]>();
  private trackVisuals = new Map<string, TrackVisual>();
  private billboards: FloatingBillboard[] = [];

  private curTrack!: TrackData;
  private prevTrack: TrackData | null = null;
  private s = 0;
  private selectedNextIdx = 0;
  private atcStatus: AtcStatus = { following: false, gap: Infinity };

  private canvas!: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;

  private texCyanFlow!: THREE.CanvasTexture;
  private texSelFlow!: THREE.CanvasTexture;
  private playerTrain: ArticulatedTrain | null = null;
  private chunkManager!: CityChunkManager;

  // 深淵飛車光流（600 輛發光穿梭艇在 y = -245m ~ -32m 的高樓峽谷間流動，僅佔 1 Draw Call）
  private abyssCarsMesh: THREE.InstancedMesh | null = null;
  private abyssCarsData: Array<{
    axis: "x" | "z";
    lane: number;
    y: number;
    pos: number;
    speed: number;
    len: number;
  }> = [];
  private readonly abyssDummy = new THREE.Object3D();

  // 預先配置的暫存向量，減少每幀 GC 抖動
  private smoothLook: THREE.Vector3 | null = null;
  private smoothCamPos: THREE.Vector3 | null = null;
  private readonly desiredEye = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly tmpOrbitOffset = new THREE.Vector3();
  private readonly tmpLookDir = new THREE.Vector3();
  private readonly tmpCenter = new THREE.Vector3();

  // 效能採樣器
  private perfFrames = 0;
  private perfAccumSec = 0;
  public lastPerf: PerfSnapshot = {
    fps: 0,
    calls: 0,
    triangles: 0,
    geometries: 0,
    activeChunks: 0,
    visibleBuildings: 0,
  };

  async init(): Promise<void> {
    this.initThree();
    const netFile = await loadCyberNetworkFile("./data/cyber_network.json");
    this.buildWorld(netFile);
    this.bindUi();
    this.bindCameraControls();
    this.refreshBranchUi();
    this.lastTs = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private initThree(): void {
    this.canvas = document.getElementById("cyber-canvas") as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x281338, 0.00055);

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.3, 6200);
    this.scene.add(createCyberSunsetSky());

    this.scene.add(new THREE.HemisphereLight(0x88c0ff, 0x3b1c45, 0.95));
    const sun = new THREE.DirectionalLight(0xff9b54, 2.0);
    sun.position.set(-220, 95, -260);
    this.scene.add(sun);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.4, 0.45, 0.74);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private buildWorld(netFile: CyberNetworkFile): void {
    const net = buildTrackNetwork(netFile);
    this.hubs = net.hubs;
    this.tracks = net.tracks;
    this.outgoing = net.outgoing;

    const startTr = this.tracks.get(netFile.startTrackId) || [...this.tracks.values()][0];
    this.curTrack = startTr;
    this.s = Math.max(0, startTr.length - (netFile.startRemainingMeters ?? 160));

    // 1. 320m 深淵底部的發光賽博城市地表街道棋盤網格
    const groundTex = makeCityGroundGridTexture();
    const matGround = new THREE.MeshStandardMaterial({
      map: groundTex,
      emissiveMap: groundTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.95,
      roughness: 0.25,
      metalness: 0.62,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), matGround);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, GROUND_Y, -180);
    this.scene.add(ground);

    // 1b. 深淵飛車光流（600 輛低空穿梭艇，1 個 InstancedMesh 強化 300m+ 垂直空間深度）
    this.buildAbyssTrafficStream();

    // 2. 2D 空間雜湊避障 + 500m 區塊串流城市（5 種建築原型 + 遠景剪影環）
    const clearance = new TrackClearanceGrid(this.tracks.values(), 32);
    this.chunkManager = new CityChunkManager(this.scene, clearance, netFile.districts);
    const initPose = sampleTrackPose(this.curTrack, this.s);
    this.chunkManager.update(initPose.pos.x, initPose.pos.z);

    // 3. 空中巨型全息繁中看板
    for (const bb of netFile.billboards) {
      const tex = makeHoloBillboardTexture(bb.title, bb.sub, bb.color);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(34, 17),
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        }),
      );
      mesh.position.set(bb.pos[0], bb.pos[1], bb.pos[2]);
      mesh.rotation.y = bb.ry;
      this.scene.add(mesh);
      this.billboards.push({ mesh, baseY: bb.pos[1], phase: bb.pos[0] * 0.05 });
    }

    // 4. 建造整座城市的 3D 透明發光軌道網（含 InstancedMesh 肋框合併）
    this.texCyanFlow = makeFlowingHoloTexture(false);
    this.texSelFlow = makeFlowingHoloTexture(true);
    const trackMats = createTrackMaterials(this.texCyanFlow, this.texSelFlow);

    for (const tr of this.tracks.values()) {
      const vis = buildTrackMesh3D(tr, trackMats);
      this.scene.add(vis.group);
      this.trackVisuals.set(tr.id, vis);
    }

    // 5. 多節獨立鉸接玩家列車 + AI 磁浮列車群（加查詢版本防快取舊單體模型）
    const allTracks = [...this.tracks.values()];
    new GLTFLoader().load("./models/cyber_maglev.glb?v=2", (gltf) => {
      this.playerTrain = new ArticulatedTrain(gltf.scene);
      this.playerTrain.visible = this.camMode === "chase";
      this.scene.add(this.playerTrain.group);

      this.traffic.spawnFromTemplate(
        this.scene,
        gltf.scene,
        allTracks,
        this.outgoing,
        this.curTrack.id,
        6,
      );
    });
  }

  private buildAbyssTrafficStream(): void {
    const count = 600;
    const geo = new THREE.BoxGeometry(1.1, 0.75, 5.2);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const col = new THREE.Color();
    const palette = [0x38bdf8, 0x67e8f9, 0xf472b6, 0xfb923c, 0xfde047, 0xe2e8f0];

    let seed = 4242;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    this.abyssCarsData = [];
    for (let i = 0; i < count; i++) {
      const axis: "x" | "z" = i % 2 === 0 ? "x" : "z";
      const lane = -900 + rand() * 1800;
      const y = -245 + rand() * 212; // 分布於軌道下方 38m ~ 250m 的深淵各層
      const pos = -950 + rand() * 1900;
      const dir = rand() < 0.5 ? 1 : -1;
      const speed = dir * (28 + rand() * 52);
      const len = 0.8 + rand() * 1.4;
      this.abyssCarsData.push({ axis, lane, y, pos, speed, len });

      col.setHex(palette[Math.floor(rand() * palette.length)]);
      inst.setColorAt(i, col);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    this.scene.add(inst);
    this.abyssCarsMesh = inst;
  }

  private stepAbyssTraffic(dt: number): void {
    if (!this.abyssCarsMesh) return;
    const dummy = this.abyssDummy;
    for (let i = 0; i < this.abyssCarsData.length; i++) {
      const car = this.abyssCarsData[i];
      car.pos += car.speed * dt;
      if (car.pos > 1000) car.pos = -1000;
      else if (car.pos < -1000) car.pos = 1000;

      if (car.axis === "x") {
        dummy.position.set(car.pos, car.y, car.lane - 180);
        dummy.rotation.set(0, Math.PI / 2, 0);
      } else {
        dummy.position.set(car.lane, car.y, car.pos - 180);
        dummy.rotation.set(0, 0, 0);
      }
      dummy.scale.set(1, 1, car.len);
      dummy.updateMatrix();
      this.abyssCarsMesh.setMatrixAt(i, dummy.matrix);
    }
    this.abyssCarsMesh.instanceMatrix.needsUpdate = true;
  }

  private setCamMode(mode: "cockpit" | "chase"): void {
    this.camMode = mode;
    const btnCam = document.getElementById("btn-cam");
    if (btnCam) {
      btnCam.textContent = mode === "cockpit" ? "📹 駕駛座 (C)" : "🚀 追尾全車 (C)";
    }
    const cockpit = document.getElementById("cyber-cockpit");
    if (cockpit) cockpit.hidden = mode !== "cockpit";
    if (this.playerTrain) this.playerTrain.visible = mode === "chase";
    if (mode === "cockpit" && this.autoOrbit) {
      this.setAutoOrbit(false);
    }
  }

  private setAutoOrbit(on: boolean): void {
    this.autoOrbit = on;
    if (on && this.camMode !== "chase") {
      this.setCamMode("chase");
    }
    if (this.btnOrbitEl) {
      this.btnOrbitEl.textContent = on ? "🎬 自動環繞：開" : "🎬 自動環繞 (R)";
      this.btnOrbitEl.classList.toggle("is-on", on);
    }
  }

  private resetView(): void {
    this.orbitYaw = 0.24;
    this.orbitPitch = 0.24;
    this.orbitDist = 24.0;
    this.cockpitYaw = 0.0;
    this.cockpitPitch = 0.0;
    this.cockpitFov = 68.0;
    this.camera.fov = 68.0;
    this.camera.updateProjectionMatrix();
    this.hud.showToast("🎯 視角已回正");
  }

  private bindUi(): void {
    const startOverlay = document.getElementById("start-overlay")!;
    document.getElementById("btn-start")!.addEventListener("click", () => {
      this.audio.ensure();
      startOverlay.hidden = true;
      this.started = true;
    });

    // 在右上按鈕列動態加入「🎬 自動環繞 (R)」按鈕，一鍵開關自動旋轉＋縮放特寫
    const sysRow = document.querySelector(".hud-tr .sys-row");
    if (sysRow && !document.getElementById("btn-orbit")) {
      const btn = document.createElement("button");
      btn.id = "btn-orbit";
      btn.type = "button";
      btn.className = "glass-btn";
      btn.title = "開啟後自動 360° 環繞並縮放查看列車細節；拖曳滑鼠可隨時手動接管 (R)";
      btn.textContent = "🎬 自動環繞 (R)";
      btn.addEventListener("click", (e) => {
        this.setAutoOrbit(!this.autoOrbit);
        this.hud.showToast(
          this.autoOrbit
            ? "🎬 自動環繞縮放中（拖曳或滾輪可隨時手動操控）"
            : "🖱️ 已切換手動自由視角（拖曳旋轉／滾輪縮放／雙擊回正）",
        );
        (e.currentTarget as HTMLButtonElement).blur();
      });
      const btnCam = document.getElementById("btn-cam");
      if (btnCam && btnCam.nextSibling) sysRow.insertBefore(btn, btnCam.nextSibling);
      else sysRow.appendChild(btn);
      this.btnOrbitEl = btn;
    }

    document.getElementById("btn-cam")!.addEventListener("click", (e) => {
      this.setCamMode(this.camMode === "cockpit" ? "chase" : "cockpit");
      (e.currentTarget as HTMLButtonElement).blur();
    });

    document.getElementById("btn-auto")!.addEventListener("click", (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      this.autoCruise = !this.autoCruise;
      btn.textContent = this.autoCruise ? "✨ 巡航：開" : "✨ 巡航：關";
      btn.classList.toggle("is-on", this.autoCruise);
      btn.blur();
    });

    document.querySelectorAll<HTMLButtonElement>(".mc-step").forEach((b) => {
      b.addEventListener("click", () => {
        this.autoCruise = false;
        const btnAuto = document.getElementById("btn-auto")!;
        btnAuto.textContent = "✨ 巡航：關";
        btnAuto.classList.remove("is-on");
        this.setHandle(Number(b.dataset.val));
      });
    });

    document.querySelectorAll<HTMLButtonElement>("#top-nav-hud [data-dir]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const el = e.currentTarget as HTMLButtonElement;
        const dir = el.dataset.dir as BranchDir | undefined;
        if (dir) this.pickBranchByKey(dir);
        el.blur();
      });
    });

    window.addEventListener("keydown", (e) => {
      if (!this.started) return;
      if (e.code === "KeyW") {
        e.preventDefault();
        this.autoCruise = false;
        this.shiftHandle(1);
      } else if (e.code === "KeyS") {
        e.preventDefault();
        this.autoCruise = false;
        this.shiftHandle(-1);
      } else if (e.code === "KeyC") {
        e.preventDefault();
        this.setCamMode(this.camMode === "cockpit" ? "chase" : "cockpit");
      } else if (e.code === "KeyR") {
        e.preventDefault();
        this.setAutoOrbit(!this.autoOrbit);
      } else if (e.code === "KeyV") {
        e.preventDefault();
        this.resetView();
      } else if (e.code === "ArrowUp" || e.code === "KeyQ") {
        e.preventDefault();
        this.pickBranchByKey("up");
      } else if (e.code === "ArrowDown" || e.code === "KeyE") {
        e.preventDefault();
        this.pickBranchByKey("down");
      } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
        e.preventDefault();
        this.pickBranchByKey("left");
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        e.preventDefault();
        this.pickBranchByKey("right");
      } else if (e.code === "Space") {
        e.preventDefault();
        this.pickBranchByKey("forward");
      }
    });
  }

  /**
   * 畫布自由旋轉與縮放互動：
   * - 滑鼠左鍵拖曳 / 單指拖曳：360° 環繞（追尾）或自由轉頭（駕駛座）
   * - 滑鼠滾輪 / 雙指捏合：無段縮放距離（9m 特寫 ~ 58m 遠景）或駕駛座視野 FOV
   * - 雙擊畫面：平滑回正
   */
  private bindCameraControls(): void {
    const cvs = this.canvas;
    cvs.style.cursor = "grab";

    cvs.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      cvs.style.cursor = "grabbing";
      if (this.autoOrbit) this.setAutoOrbit(false);
    });

    window.addEventListener("pointermove", (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragLastX;
      const dy = e.clientY - this.dragLastY;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;

      if (this.camMode === "chase") {
        this.orbitYaw -= dx * 0.0075;
        this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.0055, -0.32, 1.18);
      } else {
        this.cockpitYaw = THREE.MathUtils.clamp(this.cockpitYaw - dx * 0.005, -1.35, 1.35);
        this.cockpitPitch = THREE.MathUtils.clamp(this.cockpitPitch - dy * 0.004, -0.55, 0.72);
      }
    });

    const endDrag = () => {
      if (!this.isDragging) return;
      this.isDragging = false;
      cvs.style.cursor = "grab";
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    cvs.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (this.autoOrbit) this.setAutoOrbit(false);
        if (this.camMode === "chase") {
          this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.025, 9.0, 58.0);
        } else {
          this.cockpitFov = THREE.MathUtils.clamp(this.cockpitFov + e.deltaY * 0.03, 42.0, 85.0);
          this.camera.fov = this.cockpitFov;
          this.camera.updateProjectionMatrix();
        }
      },
      { passive: false },
    );

    // 觸控雙指捏合縮放
    cvs.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 2) {
          this.isDragging = false;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          this.pinchDist = Math.hypot(dx, dy);
          if (this.autoOrbit) this.setAutoOrbit(false);
        }
      },
      { passive: true },
    );

    cvs.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && this.pinchDist > 0) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const d = Math.hypot(dx, dy);
          const delta = this.pinchDist - d;
          this.pinchDist = d;
          if (this.camMode === "chase") {
            this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + delta * 0.12, 9.0, 58.0);
          } else {
            this.cockpitFov = THREE.MathUtils.clamp(this.cockpitFov + delta * 0.12, 42.0, 85.0);
            this.camera.fov = this.cockpitFov;
            this.camera.updateProjectionMatrix();
          }
        }
      },
      { passive: true },
    );

    cvs.addEventListener("dblclick", () => this.resetView());
  }

  private setHandle(val: number): void {
    this.handleVal = Math.max(-100, Math.min(100, val));
    document.querySelectorAll<HTMLButtonElement>(".mc-step").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.val) === this.handleVal);
    });
  }

  private shiftHandle(dir: number): void {
    const steps = [-100, -50, 0, 25, 50, 75, 100];
    const idx = steps.reduce(
      (best, v, i) => (Math.abs(v - this.handleVal) < Math.abs(steps[best] - this.handleVal) ? i : best),
      4,
    );
    this.setHandle(steps[Math.max(0, Math.min(steps.length - 1, idx + dir))]);
  }

  private getNextOptions(): TrackData[] {
    return this.outgoing.get(this.curTrack.to) || [];
  }

  private pickBranchByKey(dirKey: BranchDir): void {
    const opts = this.getNextOptions();
    if (!opts.length) return;
    let found = opts.findIndex((o) => o.key === dirKey);
    if (found < 0 && dirKey === "up") found = opts.findIndex((o) => o.key === "forward");
    if (found < 0) return;
    this.selectBranch(found);
  }

  private selectBranch(idx: number): void {
    const opts = this.getNextOptions();
    if (!opts.length) return;
    this.selectedNextIdx = ((idx % opts.length) + opts.length) % opts.length;
    this.audio.playSelect();
    this.refreshBranchUi();
  }

  private refreshBranchUi(): void {
    const opts = this.getNextOptions();
    const chosen = opts[this.selectedNextIdx] || opts[0] || null;
    this.hud.refreshBranchUi(opts, this.selectedNextIdx, (i) => this.selectBranch(i));

    for (const [id, vis] of this.trackVisuals.entries()) {
      vis.setHighlight(Boolean(chosen && id === chosen.id));
    }
  }

  private step(dt: number): void {
    const flowSpeed = 0.65 + this.speed * 0.04;
    this.texCyanFlow.offset.y = (this.texCyanFlow.offset.y - dt * flowSpeed) % 1;
    this.texSelFlow.offset.y = (this.texSelFlow.offset.y - dt * flowSpeed * 1.45) % 1;

    this.elapsedSec = (this.elapsedSec + dt) % (Math.PI * 200);
    for (const bb of this.billboards) {
      bb.mesh.position.y = bb.baseY + Math.sin(this.elapsedSec * 1.1 + bb.phase) * 0.7;
    }
    this.stepAbyssTraffic(dt);

    const opts = this.getNextOptions();
    const playerNext = opts[this.selectedNextIdx] || opts[0] || null;
    const playerRef: VehicleRef = {
      id: "player",
      track: this.curTrack,
      nextTrack: playerNext,
      s: this.s,
      speed: this.speed,
    };

    const { vehicles } = this.traffic.stepAiTrains(playerRef, this.outgoing, dt);

    if (!this.started) {
      this.atcStatus = { following: false, gap: Infinity };
      return;
    }

    let desiredSpd = this.speed;
    if (this.autoCruise) {
      const targetSpd = 26.5;
      desiredSpd = this.speed + (targetSpd - this.speed) * Math.min(1, dt * 2.5);
    } else {
      let accel = 0;
      if (this.handleVal > 0) accel = (this.handleVal / 100) * 7.5;
      else if (this.handleVal < 0) accel = (this.handleVal / 100) * 9.0;
      const drag = this.speed > 0.2 ? -(0.06 + 0.0015 * this.speed * this.speed) : 0;
      desiredSpd = Math.max(0, Math.min(135 / 3.6, this.speed + (accel + drag) * dt));
    }

    const playerLead = findLeadVehicle(playerRef, vehicles);
    const safeRes = computeSafeSpeed(desiredSpd, this.speed, playerLead, dt);
    this.speed = safeRes.speed;
    this.atcStatus = { following: safeRes.following, gap: safeRes.gap };

    const candS = this.s + this.speed * dt;
    if (canAdvanceWithoutOverlap(playerRef, candS, vehicles)) {
      this.s = candS;
    } else {
      this.speed = playerLead ? Math.min(this.speed, Math.max(0, playerLead.lead.speed * 0.5)) : 0;
      this.atcStatus = {
        following: true,
        gap: playerLead ? playerLead.gap : HARD_GAP,
      };
    }

    if (this.s >= this.curTrack.length) {
      const overflow = this.s - this.curTrack.length;
      const nextTrack = opts[this.selectedNextIdx] || opts[0];
      if (nextTrack) {
        const blockedAtEntry = vehicles.some(
          (v) => v.id !== "player" && v.track.id === nextTrack.id && v.s - overflow < HARD_GAP,
        );
        if (blockedAtEntry) {
          this.s = this.curTrack.length - 0.5;
          this.speed = 0;
          this.atcStatus = { following: true, gap: HARD_GAP };
        } else {
          this.prevTrack = this.curTrack;
          this.curTrack = nextTrack;
          this.s = Math.min(overflow, nextTrack.length * 0.25);
          this.selectedNextIdx = 0;
          this.audio.playSwitch();
          this.hud.showToast(`✨ 進入：${nextTrack.name}`);
          this.refreshBranchUi();
        }
      }
    }
  }

  private updateCameraAndHud(dt: number): void {
    const opts = this.getNextOptions();
    const nextTrack = opts[this.selectedNextIdx] || opts[0] || null;
    const sp = sampleTrackPose(this.curTrack, this.s, nextTrack);
    const spAhead = sampleSeamlessPose(this.curTrack, nextTrack, this.s + 26);

    // 依玩家座標動態串流周邊 500m 建築區塊
    this.chunkManager.update(sp.pos.x, sp.pos.z);

    // 更新玩家多節鉸接列車（讓 3 節車廂與 2 組連接囊各自沿 3D 曲線自然彎折＋上下起伏！）
    if (this.playerTrain && this.camMode === "chase") {
      this.playerTrain.update(this.curTrack, this.prevTrack, nextTrack, this.s, 1.0);
    }

    this.curBank += (sp.bankRoll - this.curBank) * Math.min(1, dt * 5.0);

    if (this.camMode === "cockpit") {
      this.desiredEye.copy(sp.pos).addScaledVector(sp.up, 2.35);
      // 支援駕駛座內自由轉頭看窗外風景
      this.tmpLookDir.subVectors(spAhead.pos, sp.pos).normalize();
      if (Math.abs(this.cockpitYaw) > 0.001 || Math.abs(this.cockpitPitch) > 0.001) {
        const qYaw = new THREE.Quaternion().setFromAxisAngle(sp.up, this.cockpitYaw);
        const qPitch = new THREE.Quaternion().setFromAxisAngle(sp.right, this.cockpitPitch);
        this.tmpLookDir.applyQuaternion(qYaw).applyQuaternion(qPitch).normalize();
      }
      this.desiredLook.copy(this.desiredEye).addScaledVector(this.tmpLookDir, 32);
    } else {
      // 自動電影環繞模式：優雅 360° 旋轉 ＋ 呼吸式拉近拉遠特寫（13m ↔ 34m）＋ 微幅仰俯
      if (this.autoOrbit) {
        this.orbitYaw = (this.orbitYaw + dt * 0.28) % (Math.PI * 2);
        this.orbitDist = 23.5 + Math.sin(this.elapsedSec * 0.42) * 10.5;
        this.orbitPitch = 0.28 + Math.sin(this.elapsedSec * 0.29) * 0.18;
      }

      // 環繞中心對準第 2 節中車中心（整列車幾何中心約在 s - 10.2m）
      const spMid =
        this.s - 10.2 < 0 && this.prevTrack
          ? sampleTrackPose(this.prevTrack, Math.max(0.01, this.prevTrack.length + this.s - 10.2), this.curTrack)
          : sampleTrackPose(this.curTrack, Math.max(0.01, this.s - 10.2), nextTrack);
      this.tmpCenter.copy(spMid.pos).addScaledVector(spMid.up, 1.9);

      const cosP = Math.cos(this.orbitPitch);
      const sinP = Math.sin(this.orbitPitch);
      const back = Math.cos(this.orbitYaw) * cosP * this.orbitDist;
      const side = Math.sin(this.orbitYaw) * cosP * this.orbitDist;
      const elev = sinP * this.orbitDist;

      this.tmpOrbitOffset
        .set(0, 0, 0)
        .addScaledVector(spMid.tangent, -back)
        .addScaledVector(spMid.right, side)
        .addScaledVector(spMid.up, elev);

      this.desiredEye.copy(this.tmpCenter).add(this.tmpOrbitOffset);
      this.desiredLook.copy(this.tmpCenter);
    }

    if (!this.smoothCamPos || !this.smoothLook) {
      this.smoothCamPos = this.desiredEye.clone();
      this.smoothLook = this.desiredLook.clone();
    } else {
      const k = Math.min(1, dt * 14);
      this.smoothCamPos.lerp(this.desiredEye, this.camMode === "cockpit" ? 0.65 : k);
      this.smoothLook.lerp(this.desiredLook, k);
    }

    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLook);
    if (this.camMode === "cockpit") {
      this.camera.rotateZ(this.curBank * 0.55);
    }

    this.hud.updateFrame({
      dt,
      camera: this.camera,
      curTrack: this.curTrack,
      s: this.s,
      speed: this.speed,
      pose: sp,
      chosenNext: nextTrack,
      hubs: this.hubs,
      atcStatus: this.atcStatus,
    });
  }

  private samplePerf(dt: number): void {
    this.perfFrames++;
    this.perfAccumSec += dt;
    if (this.perfAccumSec >= 0.5) {
      const fps = Math.round(this.perfFrames / this.perfAccumSec);
      const info = this.renderer.info;
      this.lastPerf = {
        fps,
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        activeChunks: this.chunkManager.activeChunkCount,
        visibleBuildings: this.chunkManager.visibleBuildingCount,
      };
      this.hud.updatePerf(this.lastPerf);
      this.perfFrames = 0;
      this.perfAccumSec = 0;
    }
  }

  private loop(ts: number): void {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    this.step(dt);
    this.updateCameraAndHud(dt);
    this.renderer.info.reset();
    this.composer.render();
    this.samplePerf(dt);
  }
}

const sim = new CyberScenicSim();
(window as unknown as { __cyberSim?: CyberScenicSim }).__cyberSim = sim;
sim.init().catch((err) => {
  console.error("[Neo-Kaohsiung 2099] 初始化失敗：", err);
});
