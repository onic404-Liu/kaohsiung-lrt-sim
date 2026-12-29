// Neo-Kaohsiung 2099｜3D 賽博城市立體高空軌道風景模擬器
// - 完全連續的 3D 立體空間軌道網路（THREE.CatmullRomCurve3）：5 座立體樞紐 × 10 條風格迥異的風景支線！
// - 超大高低差（y = 5m 低空運河 ~ y = 64m 雲端摩天樓頂）＋ 90° 大左彎／大右彎穿梭高樓峽谷！
// - 零紅色斷軌懲罰：每個分岔點自由選擇上／下／左／右分支，所選分支即時亮起金色流光導引，平順滑入！
// - 城市其他支線上同時有 8 列 AI 磁浮列車高空交錯巡航，打造活生生的立體未來都會風景大片！

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// ---------- 1. 定義 5 座立體樞紐節點（位置＋切線方向，確保分岔與匯流 100% 平滑連續無折角！） ----------
const HUBS = {
  // H0: 亞灣光門（中層 18m，朝 -Z 北進城）
  H0: { pos: [0, 18, 0], dir: [0, 0, -1], name: "亞灣光門樞紐" },
  // H1: 雲端天際塔環（超高空 62m，位於城北摩天樓頂端，朝 +X 東轉）
  H1: { pos: [40, 62, -520], dir: [1, 0, 0], name: "85 雲端天際環" },
  // H2: 低空愛河運河口（超低空 6m，位於城西水岸，朝 -Z 轉 +X）
  H2: { pos: [-260, 6, -340], dir: [0.4, 0, -0.92], name: "愛河低空運河口" },
  // H3: 霓虹中央大峽谷（中層 26m，位於城東高樓核心，朝 +Z 南返）
  H3: { pos: [340, 26, -320], dir: [0, 0, 1], name: "霓虹摩天大峽谷" },
  // H4: 夕陽海港跨海橋（中低層 16m，位於南端海港，朝 -X 西返轉北）
  H4: { pos: [160, 16, 180], dir: [-1, 0, 0], name: "夕陽海港跨海橋" },
};

// 10 條全連通 3D 風景支線：每座樞紐都有 2~3 條可自由挑選的方向（上/下/左/右），高低差最大達 56m！
const TRACK_SPECS = [
  // 從 H0 (0,18,0) 朝北出發 → 三向立體分岔（上爬 62m / 左彎俯衝 6m / 右彎穿樓 26m）！
  {
    id: "H0_SKY", from: "H0", to: "H1", key: "up", arrow: "▲",
    name: "雲端天際拉升線", sub: "大爬升 +44m → 樓頂晚霞",
    mid: [[0, 26, -130], [-18, 46, -290], [-10, 60, -450]],
  },
  {
    id: "H0_LEFT_LOW", from: "H0", to: "H2", key: "left", arrow: "↙",
    name: "愛河大左彎俯衝線", sub: "90° 左彎下切 -12m → 水岸",
    mid: [[-45, 16, -120], [-160, 10, -170], [-255, 6, -240]],
  },
  {
    id: "H0_RIGHT_MID", from: "H0", to: "H3", key: "right", arrow: "▶",
    name: "霓虹摩天右彎線", sub: "大右彎穿梭雙塔 +8m",
    mid: [[65, 21, -130], [210, 32, -210], [325, 28, -390]],
  },

  // 從 H1 (40,62,-520) 超高空 62m 朝東出發 → 雙向大俯衝分岔（左繞雲端俯衝 / 右陡降入峽谷）！
  {
    id: "H1_DIVE_CANYON", from: "H1", to: "H3", key: "down", arrow: "↘",
    name: "62m 高空大俯衝峽谷", sub: "陡降 -36m 大右彎衝入高樓",
    mid: [[190, 58, -520], [320, 44, -470], [345, 32, -400]],
  },
  {
    id: "H1_SKY_LOOP", from: "H1", to: "H4", key: "forward", arrow: "↑",
    name: "高空跨海霓虹全景線", sub: "維持高空直行盤旋再俯衝海港",
    mid: [[240, 66, -540], [460, 52, -260], [420, 28, 120], [280, 18, 180]],
  },

  // 從 H2 (-260,6,-340) 低空運河 6m 出發 → 雙向分岔（大幅度拉升上雲端 / 貼海右轉回亞灣）！
  {
    id: "H2_CLIMB_SKY", from: "H2", to: "H1", key: "up", arrow: "▲",
    name: "量子雲端大爬升線", sub: "從 6m 一口氣拉升 +56m！",
    mid: [[-210, 16, -460], [-130, 42, -540], [-40, 60, -530]],
  },
  {
    id: "H2_HARBOR_LOW", from: "H2", to: "H0", key: "right", arrow: "▶",
    name: "低空運河迴廊線", sub: "繞行西岸低空橋底回光門 +12m",
    mid: [[-210, 8, -440], [-170, 12, -260], [-145, 15, 60], [-35, 17, 115], [0, 18, 70]],
  },

  // 從 H3 (340,26,-320) 霓虹大峽谷朝南出發 → 雙向分岔（左轉直穿城心 / 右俯衝夕陽跨海橋）！
  {
    id: "H3_SEA_BRIDGE", from: "H3", to: "H4", key: "down", arrow: "▼",
    name: "夕陽跨海大橋俯衝線", sub: "大右彎下切 -10m → 海面",
    mid: [[340, 24, -120], [320, 18, 90], [250, 16, 175]],
  },
  {
    id: "H3_UPPER_ARC", from: "H3", to: "H0", key: "right", arrow: "▶",
    name: "中空高樓S彎快線", sub: "穿梭摩天樓群中段回光門",
    mid: [[330, 34, -140], [180, 38, -20], [60, 24, 120], [0, 18, 90]],
  },

  // 從 H4 (160,16,180) 夕陽海港朝西出發 → 雙向分岔（右轉爬升回光門 / 左轉直衝低空運河）！
  {
    id: "H4_TO_GATE", from: "H4", to: "H0", key: "right", arrow: "▶",
    name: "亞灣夕陽大右彎線", sub: "海港大右彎平順進城",
    mid: [[40, 17, 180], [-10, 18, 125], [0, 18, 65]],
  },
  {
    id: "H4_TO_CANAL", from: "H4", to: "H2", key: "left", arrow: "↙",
    name: "港灣低空大左彎線", sub: "貼水低飛 -10m → 運河口",
    mid: [[-40, 14, 170], [-220, 9, 40], [-285, 6, -160]],
  },
];

// 根據起終點切線建立平滑 3D CatmullRomCurve3 軌道網路
function buildTrackNetwork() {
  const tracks = new Map();
  const outgoing = new Map();
  for (const hKey of Object.keys(HUBS)) outgoing.set(hKey, []);

  for (const spec of TRACK_SPECS) {
    const hA = HUBS[spec.from];
    const hB = HUBS[spec.to];
    const pA = new THREE.Vector3(...hA.pos);
    const dA = new THREE.Vector3(...hA.dir).normalize();
    const pB = new THREE.Vector3(...hB.pos);
    const dB = new THREE.Vector3(...hB.dir).normalize();

    // 在起點前方 +8m、+28m 與終點後方 -28m、-8m 放入雙重切線錨點，嚴格保證所有分岔與匯流處 C1 切線 100% 連續（0° 折角！）
    const ctrlPts = [
      pA,
      pA.clone().addScaledVector(dA, 8),
      pA.clone().addScaledVector(dA, 28),
      ...spec.mid.map((m) => new THREE.Vector3(...m)),
      pB.clone().addScaledVector(dB, -28),
      pB.clone().addScaledVector(dB, -8),
      pB,
    ];
    const curve = new THREE.CatmullRomCurve3(ctrlPts, false, "centripetal", 0.5);
    const length = curve.getLength();
    const tr = { ...spec, curve, length };
    tracks.set(spec.id, tr);
    outgoing.get(spec.from).push(tr);
  }
  return { tracks, outgoing };
}

// 跨軌無縫取樣：當 s > track.length 時自動接續讀取 nextTrack，徹底消除過分岔口最後 26m 鏡頭卡死閃跳！
function sampleSeamlessPose(track, nextTrack, s) {
  if (s > track.length && nextTrack) {
    const rem = s - track.length;
    return sampleTrackPose(nextTrack, Math.min(nextTrack.length - 0.1, rem));
  }
  return sampleTrackPose(track, Math.max(0.01, Math.min(track.length - 0.01, s)));
}

// 取得 3D 軌道上某里程 s 的位置、切線、右向量、俯仰角與曲率側傾角（Roll Bank）
function sampleTrackPose(track, s, nextTrack = null) {
  const u = Math.max(0.0001, Math.min(0.9999, s / track.length));
  const pos = track.curve.getPointAt(u);
  const tangent = track.curve.getTangentAt(u).normalize();
  const upWorld = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(tangent, upWorld);
  if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
  else right.normalize();
  const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

  // 跨軌預覽前方 18m 切線計算彎道壓車側傾（過分岔點也完全平順不跳動！）
  let t2;
  if (s + 18 > track.length && nextTrack) {
    const uNext = Math.min(0.9999, (s + 18 - track.length) / nextTrack.length);
    t2 = nextTrack.curve.getTangentAt(uNext);
  } else {
    const u2 = Math.min(0.9999, (s + 18) / track.length);
    t2 = track.curve.getTangentAt(u2);
  }
  const turnSign = right.dot(t2);
  const bankRoll = THREE.MathUtils.clamp(-turnSign * 0.55, -0.28, 0.28);
  const pitchDeg = Math.asin(THREE.MathUtils.clamp(tangent.y, -0.95, 0.95)) * (180 / Math.PI);

  return { pos, tangent, right, up, bankRoll, pitchDeg };
}

// ---------- 視覺貼圖與天空 ----------
function makeFlowingHoloTexture(isSelected = false) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = isSelected ? "rgba(52, 211, 153, 0.24)" : "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(0, 0, 256, 512);

  ctx.strokeStyle = isSelected ? "rgba(253, 224, 71, 0.5)" : "rgba(103, 232, 249, 0.32)";
  ctx.lineWidth = 2;
  for (let x = 32; x < 256; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
  for (let y = 0; y < 512; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }

  ctx.strokeStyle = isSelected ? "#fde047" : "#67e8f9";
  ctx.lineWidth = isSelected ? 10 : 6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let y = 64; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(42, y + 40);
    ctx.lineTo(128, y - 16);
    ctx.lineTo(214, y + 40);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeHoloBillboardTexture(title, sub, accent = "#38bdf8") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgba(8, 14, 30, 0.78)";
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  for (let y = 12; y < 244; y += 8) ctx.fillRect(12, y, 488, 2);
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = accent;
  ctx.shadowBlur = 16;
  ctx.font = "900 72px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title, 256, 108);
  ctx.fillStyle = accent;
  ctx.font = "800 30px 'Segoe UI', sans-serif";
  ctx.fillText(sub, 256, 188);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCyberSunsetSky() {
  const geo = new THREE.SphereGeometry(5200, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uSunDir: { value: new THREE.Vector3(-0.68, 0.14, -0.72).normalize() } },
    vertexShader: `
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSunDir;
      void main() {
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 colTop = vec3(0.06, 0.04, 0.19);
        vec3 colMid = vec3(0.44, 0.16, 0.43);
        vec3 colHor = vec3(0.98, 0.46, 0.25);
        vec3 col = mix(colHor, colMid, smoothstep(0.0, 0.28, h));
        col = mix(col, colTop, smoothstep(0.24, 0.72, h));
        float sunDot = max(0.0, dot(normalize(vDir), uSunDir));
        col += vec3(1.0, 0.72, 0.42) * pow(sunDot, 22.0) * 0.78;
        col += vec3(1.0, 0.92, 0.75) * smoothstep(0.996, 0.9992, sunDot) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function makeCyberBuildingTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#101425";
  ctx.fillRect(0, 0, 256, 512);
  const cols = ["#38bdf8", "#22d3ee", "#f472b6", "#fb923c", "#e2e8f0"];
  for (let y = 10; y < 504; y += 14) {
    const litRow = (y * 17) % 5 !== 0;
    for (let x = 8; x < 248; x += 20) {
      const hash = ((x * 31 + y * 13) % 100);
      if (litRow && hash < 48) {
        ctx.fillStyle = cols[hash % cols.length];
        ctx.globalAlpha = 0.5 + (hash % 5) * 0.1;
        ctx.fillRect(x, y, 13, 6);
      } else {
        ctx.fillStyle = "#1b2138";
        ctx.globalAlpha = 1;
        ctx.fillRect(x, y, 13, 6);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// 沿 3D CatmullRomCurve3 生成連續半透明「光軌隧道壁」＋ 每隔 32m 一道發光肋框！
function buildTrackMesh3D(track, mats) {
  const group = new THREE.Group();
  const step = 8.0;
  const count = Math.max(4, Math.ceil(track.length / step) + 1);
  const hw = 3.2;
  const wallH = 3.8;

  const samples = [];
  for (let i = 0; i < count; i++) {
    const s = i === count - 1 ? track.length : i * step;
    samples.push({ s, ...sampleTrackPose(track, s) });
  }

  const makeStrip = (rL, rR, uL, uR) => {
    const pos = new Float32Array(count * 6);
    const uv = new Float32Array(count * 4);
    const idx = [];
    for (let i = 0; i < count; i++) {
      const sp = samples[i];
      const pL = sp.pos.clone().addScaledVector(sp.right, rL).addScaledVector(sp.up, uL);
      const pR = sp.pos.clone().addScaledVector(sp.right, rR).addScaledVector(sp.up, uR);
      pos[i * 6 + 0] = pL.x; pos[i * 6 + 1] = pL.y; pos[i * 6 + 2] = pL.z;
      pos[i * 6 + 3] = pR.x; pos[i * 6 + 4] = pR.y; pos[i * 6 + 5] = pR.z;
      uv[i * 4 + 0] = 0; uv[i * 4 + 1] = sp.s * 0.055;
      uv[i * 4 + 2] = 1; uv[i * 4 + 3] = sp.s * 0.055;
      if (i < count - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  const floorMesh = new THREE.Mesh(makeStrip(-hw, hw, 0, 0), mats.floor);
  const wallL = new THREE.Mesh(makeStrip(-hw, -hw, 0, wallH), mats.wall);
  const wallR = new THREE.Mesh(makeStrip(hw, hw, 0, wallH), mats.wall);
  const edgeLB = new THREE.Mesh(makeStrip(-hw - 0.14, -hw + 0.14, 0.05, 0.05), mats.edge);
  const edgeRB = new THREE.Mesh(makeStrip(hw - 0.14, hw + 0.14, 0.05, 0.05), mats.edge);
  const edgeLT = new THREE.Mesh(makeStrip(-hw - 0.08, -hw + 0.08, wallH, wallH), mats.edge);
  const edgeRT = new THREE.Mesh(makeStrip(hw - 0.08, hw + 0.08, wallH, wallH), mats.edge);
  group.add(floorMesh, wallL, wallR, edgeLB, edgeRB, edgeLT, edgeRT);

  // 每 36m 放一道發光矩形肋框，強化空間穿梭深度感！
  const ribMeshes = [];
  const geoTop = new THREE.BoxGeometry(6.5, 0.11, 0.11);
  const geoSide = new THREE.BoxGeometry(0.11, 3.9, 0.11);
  for (let s = 26; s < track.length - 20; s += 36) {
    const sp = sampleTrackPose(track, s);
    const rg = new THREE.Group();
    rg.position.copy(sp.pos);
    const m = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tangent.clone().negate());
    rg.quaternion.setFromRotationMatrix(m);

    const tBar = new THREE.Mesh(geoTop, mats.edge);
    tBar.position.y = 3.85;
    const lBar = new THREE.Mesh(geoSide, mats.edge);
    lBar.position.set(-3.2, 1.92, 0);
    const rBar = new THREE.Mesh(geoSide, mats.edge);
    rBar.position.set(3.2, 1.92, 0);
    rg.add(tBar, lBar, rBar);
    group.add(rg);
    ribMeshes.push(tBar, lBar, rBar);
  }

  return {
    group,
    setHighlight(isSel) {
      floorMesh.material = isSel ? mats.selFloor : mats.floor;
      wallL.material = isSel ? mats.selWall : mats.wall;
      wallR.material = isSel ? mats.selWall : mats.wall;
      const eMat = isSel ? mats.selEdge : mats.edge;
      edgeLB.material = eMat;
      edgeRB.material = eMat;
      edgeLT.material = eMat;
      edgeRT.material = eMat;
      for (const r of ribMeshes) r.material = eMat;
    },
  };
}

class CyberAudio {
  constructor() { this.ctx = null; }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  playSelect() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(520, t0);
    osc.frequency.exponentialRampToValueAtTime(860, t0 + 0.11);
    g.gain.setValueAtTime(0.05, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.14);
  }
  playSwitch() {
    const ctx = this.ensure();
    if (!ctx) return;
    [440, 659.25, 880].forEach((f, i) => {
      const t0 = ctx.currentTime + i * 0.05;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.045, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
      osc.connect(g).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.25);
    });
  }
}

class CyberScenicSim {
  constructor() {
    this.audio = new CyberAudio();
    this.started = false;
    this.autoCruise = true;
    this.handleVal = 50;
    this.speed = 24; // m/s (~86 km/h)
    this.camMode = "cockpit";
    this.curBank = 0;
    this.toastTimer = 0;
    this.lastTs = performance.now();

    const net = buildTrackNetwork();
    this.tracks = net.tracks;
    this.outgoing = net.outgoing;

    // 起始位於 H4_TO_GATE 尾段，一出發不到 5 秒就立刻迎接第一個「三向立體分岔（上拉升62m / 左俯衝6m / 右穿樓26m）」！
    this.curTrack = this.tracks.get("H4_TO_GATE");
    this.s = Math.max(0, this.curTrack.length - 160);
    this.selectedNextIdx = 0;
    this.worldBranchTags = [];
    this._projVec = new THREE.Vector3();
    this._smoothLook = null;
    this._smoothCamPos = null;

    this.initThree();
    this.buildWorld();
    this.bindUi();
    this.refreshBranchUi();
    requestAnimationFrame((t) => this.loop(t));
  }

  initThree() {
    this.canvas = document.getElementById("cyber-canvas");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x32173d, 0.00095);

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.3, 5600);
    this.scene.add(createCyberSunsetSky());

    this.scene.add(new THREE.HemisphereLight(0x88c0ff, 0x3b1c45, 0.95));
    const sun = new THREE.DirectionalLight(0xff9b54, 2.0);
    sun.position.set(-220, 95, -260);
    this.scene.add(sun);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.40, 0.45, 0.74);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  buildWorld() {
    // 1. 城市底層水面（西側愛河與南側高雄港反光海面）＋ 東側未來都市陸地
    const matSea = new THREE.MeshStandardMaterial({
      color: 0x142240, roughness: 0.16, metalness: 0.78, emissive: 0x261232, emissiveIntensity: 0.35,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), matSea);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, -1.5, -180);
    this.scene.add(sea);

    // 2. 佈滿全城的 3D 賽博摩天大樓群（自動避開所有 10 條 3D 光軌 16m 淨空，確保絕不穿模又能近距離擦身穿梭！）
    const trackSamplePts = [];
    for (const tr of this.tracks.values()) {
      for (let s = 0; s <= tr.length; s += 16) {
        const p = tr.curve.getPointAt(Math.min(1, s / tr.length));
        trackSamplePts.push([p.x, p.z]);
      }
    }
    const isClearOfTracks = (x, z, minClear = 22) => {
      const r2 = minClear * minClear;
      for (let i = 0; i < trackSamplePts.length; i++) {
        const dx = x - trackSamplePts[i][0];
        const dz = z - trackSamplePts[i][1];
        if (dx * dx + dz * dz < r2) return false;
      }
      return true;
    };

    const bTex = makeCyberBuildingTexture();
    const matBld = new THREE.MeshStandardMaterial({
      map: bTex, emissiveMap: bTex, emissive: 0xffffff, emissiveIntensity: 0.72, roughness: 0.32, metalness: 0.46,
    });
    const bMatrices = [];
    const dummy = new THREE.Object3D();
    let seed = 1337;
    const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let gx = -520; gx <= 620; gx += 44) {
      for (let gz = -740; gz <= 360; gz += 44) {
        const bx = gx + (rand() - 0.5) * 18;
        const bz = gz + (rand() - 0.5) * 18;
        // 保留南側海港開闊水域（z > 220）與西南愛河出海口
        if (bz > 235 && bx < 240) continue;
        if (!isClearOfTracks(bx, bz, 25)) continue;
        const bw = 18 + rand() * 18;
        const bd = 18 + rand() * 18;
        const bh = 38 + rand() * 105; // 38m ~ 143m 巨型摩天樓！
        dummy.position.set(bx, bh * 0.5 - 1.5, bz);
        dummy.rotation.set(0, (Math.floor(rand() * 4)) * (Math.PI / 2), 0);
        dummy.scale.set(bw, bh, bd);
        dummy.updateMatrix();
        bMatrices.push(dummy.matrix.clone());
      }
    }
    const bInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matBld, bMatrices.length);
    for (let i = 0; i < bMatrices.length; i++) bInst.setMatrixAt(i, bMatrices[i]);
    bInst.instanceMatrix.needsUpdate = true;
    this.scene.add(bInst);

    // 3. 高雄 2099 空中巨型全息繁中看板（分布於各樞紐高空）
    this.billboards = [];
    const signs = [
      ["亞灣星港", "BAY-2099 HUB", "#38bdf8", [44, 34, -40], -0.4],
      ["85 雲端塔", "SKY-85 · 62M", "#fde047", [12, 74, -490], 0.3],
      ["愛河光岸", "LOVE RIVER CANAL", "#f472b6", [-210, 22, -310], 0.6],
      ["霓虹峽谷", "NEON CANYON", "#22d3ee", [290, 44, -290], -0.5],
      ["夕陽海港", "SUNSET HARBOR", "#fb923c", [160, 32, 130], 0.1],
      ["打狗磁浮", "TAKAO SKY-RAIL", "#38bdf8", [180, 48, -140], -0.3],
    ];
    for (const [title, sub, col, pos, ry] of signs) {
      const tex = makeHoloBillboardTexture(title, sub, col);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(34, 17),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
      );
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.y = ry;
      this.scene.add(mesh);
      this.billboards.push({ mesh, baseY: pos[1], phase: pos[0] * 0.05 });
    }

    // 4. 建造整座城市的 10 條連續 3D 透明發光軌道網！
    this.texCyanFlow = makeFlowingHoloTexture(false);
    this.texSelFlow = makeFlowingHoloTexture(true);
    const trackMats = {
      floor: new THREE.MeshBasicMaterial({ map: this.texCyanFlow, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
      wall: new THREE.MeshBasicMaterial({ color: 0x5ce6ff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }),
      edge: new THREE.MeshBasicMaterial({ color: 0x67e8f9 }),
      selFloor: new THREE.MeshBasicMaterial({ map: this.texSelFlow, transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: false }),
      selWall: new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.15, side: THREE.DoubleSide, depthWrite: false }),
      selEdge: new THREE.MeshBasicMaterial({ color: 0xfde047 }),
    };

    this.trackVisuals = new Map();
    for (const tr of this.tracks.values()) {
      const vis = buildTrackMesh3D(tr, trackMats);
      this.scene.add(vis.group);
      this.trackVisuals.set(tr.id, vis);
    }

    // 5. 玩家列車 + 6 列全面同向、具備防碰撞安全跟車系統的 AI 磁浮列車
    this.trainMesh = new THREE.Group();
    this.trainMesh.visible = false;
    this.scene.add(this.trainMesh);

    this.aiTrains = [];
    const allTracks = [...this.tracks.values()];
    new GLTFLoader().load("./models/cyber_maglev.glb", (gltf) => {
      this.trainMesh.add(gltf.scene.clone(true));
      // 挑選避開玩家初始區間的 6 條不同支線出生，全部與軌道完全同向，並預選下一個分支
      const spawnCandidates = allTracks.filter((t) => t.id !== this.curTrack.id);
      for (let i = 0; i < 6; i++) {
        const tr = spawnCandidates[(i * 2) % spawnCandidates.length];
        const m = gltf.scene.clone(true);
        this.scene.add(m);
        const baseSpeed = 20 + (i % 3) * 4.5;
        const nextList = this.outgoing.get(tr.to) || [];
        const nextTrack = nextList[i % Math.max(1, nextList.length)] || tr;
        const initS = Math.min(tr.length - 70, Math.max(70, tr.length * (0.28 + (i % 2) * 0.34)));
        this.aiTrains.push({
          id: `ai-${i}`,
          mesh: m,
          track: tr,
          nextTrack,
          s: initS,
          speed: baseSpeed,
          cruiseSpeed: baseSpeed,
        });
      }
    });
  }

  bindUi() {
    const startOverlay = document.getElementById("start-overlay");
    document.getElementById("btn-start").addEventListener("click", () => {
      this.audio.ensure();
      startOverlay.hidden = true;
      this.started = true;
    });

    document.getElementById("btn-cam").addEventListener("click", (e) => {
      this.camMode = this.camMode === "cockpit" ? "chase" : "cockpit";
      e.currentTarget.textContent = this.camMode === "cockpit" ? "📹 駕駛座 (C)" : "🚀 追尾全車 (C)";
      document.getElementById("cyber-cockpit").hidden = this.camMode !== "cockpit";
      this.trainMesh.visible = this.camMode === "chase";
      e.currentTarget.blur();
    });

    document.getElementById("btn-auto").addEventListener("click", (e) => {
      this.autoCruise = !this.autoCruise;
      e.currentTarget.textContent = this.autoCruise ? "✨ 巡航：開" : "✨ 巡航：關";
      e.currentTarget.classList.toggle("is-on", this.autoCruise);
      e.currentTarget.blur();
    });

    document.querySelectorAll(".mc-step").forEach((b) => {
      b.addEventListener("click", () => {
        this.autoCruise = false;
        const btnAuto = document.getElementById("btn-auto");
        btnAuto.textContent = "✨ 巡航：關";
        btnAuto.classList.remove("is-on");
        this.setHandle(Number(b.dataset.val));
      });
    });

    // 畫面正中央上方五向分岔導航鈕點擊綁定
    document.querySelectorAll("#top-nav-hud [data-dir]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        const dir = e.currentTarget.dataset.dir;
        if (dir) this.pickBranchByKey(dir);
        e.currentTarget.blur();
      });
    });

    // 鍵盤方向鍵直接選擇前方分岔口的對應方向路線！
    window.addEventListener("keydown", (e) => {
      if (!this.started) return;
      if (e.code === "KeyW") { e.preventDefault(); this.autoCruise = false; this.shiftHandle(1); }
      else if (e.code === "KeyS") { e.preventDefault(); this.autoCruise = false; this.shiftHandle(-1); }
      else if (e.code === "KeyC") { e.preventDefault(); document.getElementById("btn-cam").click(); }
      else if (e.code === "ArrowUp" || e.code === "KeyQ") { e.preventDefault(); this.pickBranchByKey("up"); }
      else if (e.code === "ArrowDown" || e.code === "KeyE") { e.preventDefault(); this.pickBranchByKey("down"); }
      else if (e.code === "ArrowLeft" || e.code === "KeyA") { e.preventDefault(); this.pickBranchByKey("left"); }
      else if (e.code === "ArrowRight" || e.code === "KeyD") { e.preventDefault(); this.pickBranchByKey("right"); }
      else if (e.code === "Space") { e.preventDefault(); this.pickBranchByKey("forward"); }
    });
  }

  setHandle(val) {
    this.handleVal = Math.max(-100, Math.min(100, val));
    document.querySelectorAll(".mc-step").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.val) === this.handleVal);
    });
  }

  shiftHandle(dir) {
    const steps = [-100, -50, 0, 25, 50, 75, 100];
    let idx = steps.reduce((best, v, i) => (Math.abs(v - this.handleVal) < Math.abs(steps[best] - this.handleVal) ? i : best), 4);
    this.setHandle(steps[Math.max(0, Math.min(steps.length - 1, idx + dir))]);
  }

  getNextOptions() {
    return this.outgoing.get(this.curTrack.to) || [];
  }

  pickBranchByKey(dirKey) {
    const opts = this.getNextOptions();
    if (!opts.length) return;
    let found = opts.findIndex((o) => o.key === dirKey);
    // 若按了 ↑ 但該路口沒有 up 而有 forward（直行），自動切到直行更直覺
    if (found < 0 && dirKey === "up") found = opts.findIndex((o) => o.key === "forward");
    if (found < 0) return;
    this.selectBranch(found);
  }

  selectBranch(idx) {
    const opts = this.getNextOptions();
    if (!opts.length) return;
    this.selectedNextIdx = ((idx % opts.length) + opts.length) % opts.length;
    this.audio.playSelect();
    this.refreshBranchUi();
  }

  refreshBranchUi() {
    const opts = this.getNextOptions();
    const panel = document.getElementById("branch-panel");
    const overlay = document.getElementById("branch-overlay");
    panel.innerHTML = "";
    overlay.innerHTML = "";
    this.worldBranchTags = [];

    const availDirs = new Set(opts.map((o) => o.key));
    const chosen = opts[this.selectedNextIdx] || opts[0];

    // 更新畫面正中央上方「五向分岔導航指示器（UP / 左彎 / 直行 / 右彎 / DOWN）」
    document.querySelectorAll("#top-nav-hud [data-dir]").forEach((el) => {
      const dir = el.dataset.dir;
      const isAvail = availDirs.has(dir);
      const isSel = Boolean(chosen && chosen.key === dir);
      el.classList.toggle("is-available", isAvail && !isSel);
      el.classList.toggle("is-selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    });

    opts.forEach((tr, i) => {
      const isSel = i === this.selectedNextIdx;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `branch-btn ${isSel ? "is-selected" : ""}`;
      btn.innerHTML = `<span class="branch-dir">${tr.arrow}</span><div class="branch-info"><strong>${tr.name}</strong><small>${tr.sub}</small></div>`;
      btn.addEventListener("click", (e) => { this.selectBranch(i); e.currentTarget.blur(); });
      panel.appendChild(btn);

      // 畫面內 3D 空間浮動選路標籤（直接釘在該條分岔光軌起點前方正上方）
      const tag = document.createElement("button");
      tag.type = "button";
      tag.className = `world-branch-tag ${isSel ? "is-selected" : ""}`;
      tag.innerHTML = `<span class="tag-key">${tr.arrow}</span><div><div class="tag-name">${tr.name}</div><div class="tag-sub">${tr.sub}</div></div>`;
      tag.hidden = true;
      tag.addEventListener("click", (e) => { this.selectBranch(i); e.currentTarget.blur(); });
      overlay.appendChild(tag);

      const anchorPose = sampleTrackPose(tr, Math.min(tr.length * 0.34, 130));
      const worldPt = anchorPose.pos.clone().addScaledVector(anchorPose.up, 5.2);
      const offX = tr.key === "left" ? -115 : (tr.key === "right" ? 115 : 0);
      const offY = tr.key === "up" ? -56 : (tr.key === "down" ? 44 : 0);
      this.worldBranchTags.push({ el: tag, worldPt, track: tr, offX, offY });
    });

    // 即時點亮「玩家選中的下一條分岔光軌」為青綠／金色流光！
    for (const [id, vis] of this.trackVisuals.entries()) {
      vis.setHighlight(Boolean(chosen && id === chosen.id));
    }
  }

  // ---------- 同向防碰撞安全跟車系統（涵蓋玩家與所有 AI 列車） ----------
  getAllVehicles() {
    const opts = this.getNextOptions();
    const playerNext = opts[this.selectedNextIdx] || opts[0] || null;
    const list = [{
      id: "player",
      track: this.curTrack,
      nextTrack: playerNext,
      s: this.s,
      speed: this.speed,
    }];
    for (const ai of this.aiTrains) {
      list.push(ai);
    }
    return list;
  }

  // 偵測同軌前方、下一條預選支線起點，以及同樞紐匯流處離路口更近的前車
  findLeadVehicle(self, vehicles) {
    let bestGap = Infinity;
    let bestLead = null;
    const selfRem = self.track.length - self.s;

    for (const other of vehicles) {
      if (other.id === self.id) continue;

      let gap = Infinity;
      if (other.track.id === self.track.id) {
        if (other.s > self.s) {
          gap = other.s - self.s;
        }
      } else if (self.nextTrack && other.track.id === self.nextTrack.id) {
        // 預判前方即將切入的支線起始段上是否有前車
        gap = selfRem + other.s;
      } else if (other.track.to === self.track.to && selfRem < 95) {
        // 兩條支線同時匯流至同一座樞紐：若對方離樞紐更近（或同距時 ID 優先），自動禮讓跟車
        const otherRem = other.track.length - other.s;
        if (otherRem < selfRem || (Math.abs(otherRem - selfRem) < 0.5 && other.id < self.id)) {
          gap = Math.max(12, selfRem - otherRem + 38);
        }
      }

      if (gap < bestGap) {
        bestGap = gap;
        bestLead = other;
      }
    }

    return bestLead ? { gap: bestGap, lead: bestLead } : null;
  }

  computeSafeSpeed(desiredSpeed, curSpeed, leadInfo, dt) {
    if (!leadInfo || leadInfo.gap > 110) return { speed: desiredSpeed, following: false, gap: Infinity };
    const SAFE_GAP = 54; // 車心安全車距（列車長約 26m，淨空 ~28m）
    const HARD_GAP = 36; // 硬性防撞底線
    const { gap, lead } = leadInfo;

    let maxAllowed = desiredSpeed;
    if (gap <= HARD_GAP) {
      maxAllowed = Math.min(lead.speed * 0.65, Math.max(0, lead.speed - 6));
    } else if (gap < SAFE_GAP) {
      const ratio = (gap - HARD_GAP) / (SAFE_GAP - HARD_GAP);
      maxAllowed = Math.max(0, lead.speed * (0.7 + 0.3 * ratio));
    } else {
      const ratio = (gap - SAFE_GAP) / (110 - SAFE_GAP);
      maxAllowed = lead.speed + (desiredSpeed - lead.speed) * ratio;
    }

    const capped = Math.min(desiredSpeed, maxAllowed);
    // 平滑煞車但確保足夠減速度不會撞上
    const maxDecel = gap < SAFE_GAP ? 18 : 11;
    const nextSpd = capped < curSpeed
      ? Math.max(capped, curSpeed - maxDecel * dt)
      : curSpeed + (capped - curSpeed) * Math.min(1, dt * 3.5);
    return { speed: Math.max(0, nextSpd), following: gap < 95, gap };
  }

  showToast(text) {
    const el = document.getElementById("hud-toast");
    el.textContent = text;
    el.hidden = false;
    this.toastTimer = 2.4;
  }

  step(dt) {
    const flowSpeed = 0.65 + this.speed * 0.04;
    this.texCyanFlow.offset.y -= dt * flowSpeed;
    this.texSelFlow.offset.y -= dt * (flowSpeed * 1.45);
    const nowSec = performance.now() * 0.001;
    for (const bb of this.billboards) {
      bb.mesh.position.y = bb.baseY + Math.sin(nowSec * 1.1 + bb.phase) * 0.7;
    }

    const vehicles = this.getAllVehicles();

    // 1. 更新所有 AI 列車（嚴格同向行駛＋自動跟車防碰撞，絕不追撞玩家或彼此相撞！）
    for (const ai of this.aiTrains) {
      const leadInfo = this.findLeadVehicle(ai, vehicles);
      const res = this.computeSafeSpeed(ai.cruiseSpeed, ai.speed, leadInfo, dt);
      ai.speed = res.speed;
      ai.s += ai.speed * dt;

      // 硬性防撞位置夾緊（同軌絕不越過前車減去 36m）
      if (leadInfo && leadInfo.lead.track.id === ai.track.id && leadInfo.lead.s > ai.s - 2) {
        const hardMaxS = Math.max(0, leadInfo.lead.s - 36);
        if (ai.s > hardMaxS) {
          ai.s = hardMaxS;
          ai.speed = Math.min(ai.speed, leadInfo.lead.speed);
        }
      }

      if (ai.s >= ai.track.length) {
        ai.track = ai.nextTrack || ai.track;
        ai.s = Math.min(ai.s - ai.track.length, 4);
        if (ai.s < 0) ai.s = 0;
        const nextList = this.outgoing.get(ai.track.to) || [];
        ai.nextTrack = nextList[Math.floor(Math.random() * nextList.length)] || ai.track;
      }
      const sp = sampleTrackPose(ai.track, ai.s, ai.nextTrack);
      ai.mesh.position.copy(sp.pos);
      const m = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tangent.clone().negate());
      ai.mesh.quaternion.setFromRotationMatrix(m);
    }

    if (!this.started) {
      this.atcStatus = { following: false, gap: Infinity };
      return;
    }

    // 2. 更新玩家列車（具備自動跟車防碰撞保護，前方有車時保持安全距離不撞上！）
    let desiredSpd = this.speed;
    if (this.autoCruise) {
      const targetSpd = 26.5; // ~95 km/h 優雅高空漫遊巡航
      desiredSpd = this.speed + (targetSpd - this.speed) * Math.min(1, dt * 2.5);
    } else {
      let accel = 0;
      if (this.handleVal > 0) accel = (this.handleVal / 100) * 7.5;
      else if (this.handleVal < 0) accel = (this.handleVal / 100) * 9.0;
      const drag = this.speed > 0.2 ? -(0.06 + 0.0015 * this.speed * this.speed) : 0;
      desiredSpd = Math.max(0, Math.min(135 / 3.6, this.speed + (accel + drag) * dt));
    }

    const playerLead = this.findLeadVehicle(vehicles[0], vehicles);
    const safeRes = this.computeSafeSpeed(desiredSpd, this.speed, playerLead, dt);
    this.speed = safeRes.speed;
    this.atcStatus = { following: safeRes.following, gap: safeRes.gap };

    this.s += this.speed * dt;

    // 玩家硬性防撞位置夾緊（同軌絕不撞上前車）
    if (playerLead && playerLead.lead.track.id === this.curTrack.id && playerLead.lead.s > this.s - 2) {
      const hardMaxS = Math.max(0, playerLead.lead.s - 36);
      if (this.s > hardMaxS) {
        this.s = hardMaxS;
        this.speed = Math.min(this.speed, playerLead.lead.speed);
      }
    }

    // 抵達立體分岔點 → 0 誤差絲滑切入玩家挑選的下一條 3D 風景光軌！
    if (this.s >= this.curTrack.length) {
      const overflow = this.s - this.curTrack.length;
      const opts = this.getNextOptions();
      const nextTrack = opts[this.selectedNextIdx] || opts[0];
      if (nextTrack) {
        this.curTrack = nextTrack;
        this.s = Math.min(overflow, nextTrack.length * 0.25);
        this.selectedNextIdx = 0;
        this.audio.playSwitch();
        this.showToast(`✨ 進入：${nextTrack.name}`);
        this.refreshBranchUi();
      }
    }
  }

  updateCameraAndHud(dt) {
    const opts = this.getNextOptions();
    const nextTrack = opts[this.selectedNextIdx] || opts[0] || null;
    const sp = sampleTrackPose(this.curTrack, this.s, nextTrack);
    // 跨軌無縫前瞻 26m（過分岔點前後 0 跳動、絕不卡死在終點！）
    const spAhead = sampleSeamlessPose(this.curTrack, nextTrack, this.s + 26);

    this.curBank += (sp.bankRoll - this.curBank) * Math.min(1, dt * 5.0);

    const desiredEye = new THREE.Vector3();
    const desiredLook = spAhead.pos.clone().addScaledVector(spAhead.up, this.camMode === "cockpit" ? 2.1 : 1.8);

    if (this.camMode === "cockpit") {
      desiredEye.copy(sp.pos).addScaledVector(sp.up, 2.35);
    } else {
      this.trainMesh.position.copy(sp.pos);
      const basis = new THREE.Matrix4().makeBasis(sp.right, sp.up, sp.tangent.clone().negate());
      const qBase = new THREE.Quaternion().setFromRotationMatrix(basis);
      const qBank = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.curBank);
      this.trainMesh.quaternion.copy(qBase).multiply(qBank);

      desiredEye.copy(sp.pos)
        .addScaledVector(sp.tangent, -22)
        .addScaledVector(sp.up, 6.8)
        .addScaledVector(sp.right, 5.2);
    }

    // 絲滑阻尼追蹤（就算切分支瞬間選別條路，鏡頭也優雅轉向、絕不硬閃！）
    if (!this._smoothCamPos) {
      this._smoothCamPos = desiredEye.clone();
      this._smoothLook = desiredLook.clone();
    } else {
      const k = Math.min(1, dt * 14);
      this._smoothCamPos.lerp(desiredEye, this.camMode === "cockpit" ? 0.65 : k);
      this._smoothLook.lerp(desiredLook, k);
    }

    this.camera.position.copy(this._smoothCamPos);
    this.camera.lookAt(this._smoothLook);
    if (this.camMode === "cockpit") {
      this.camera.rotateZ(this.curBank * 0.55);
    }

    // 投影畫面內 3D 分岔路標籤（距離分岔口 10m ~ 240m 內直接浮現在各條分岔光軌正上方！）
    const remM = Math.max(0, Math.round(this.curTrack.length - this.s));
    const showTags = remM > 8 && remM < 260;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const item of this.worldBranchTags) {
      if (!showTags) {
        item.el.hidden = true;
        continue;
      }
      this._projVec.copy(item.worldPt).project(this.camera);
      if (this._projVec.z > 1.0 || this._projVec.z < -1.0) {
        item.el.hidden = true;
        continue;
      }
      const sx = Math.max(110, Math.min(vw - 240, (this._projVec.x * 0.5 + 0.5) * vw + (item.offX || 0)));
      const sy = Math.max(168, Math.min(vh - 100, (-this._projVec.y * 0.5 + 0.5) * vh + (item.offY || 0)));
      item.el.hidden = false;
      item.el.style.left = `${sx.toFixed(1)}px`;
      item.el.style.top = `${sy.toFixed(1)}px`;
    }

    // 更新 HUD
    document.getElementById("hud-route-name").textContent = this.curTrack.name;
    document.getElementById("hud-speed").textContent = String(Math.round(this.speed * 3.6));
    document.getElementById("hud-alt").textContent = `${sp.pos.y.toFixed(1)}m`;

    const slopeEl = document.getElementById("hud-slope");
    if (sp.pitchDeg > 2.5) slopeEl.textContent = `▲ 爬升 +${sp.pitchDeg.toFixed(0)}°`;
    else if (sp.pitchDeg < -2.5) slopeEl.textContent = `▼ 俯衝 ${sp.pitchDeg.toFixed(0)}°`;
    else slopeEl.textContent = `平緩 ${sp.pitchDeg.toFixed(0)}°`;

    const chosen = opts[this.selectedNextIdx];
    const hubName = HUBS[this.curTrack.to]?.name || "前方分岔";
    document.getElementById("nav-arrow").textContent = chosen ? chosen.arrow : "✦";
    document.getElementById("nav-title").textContent = chosen ? `預計切入：${chosen.name}` : "高空巡航";
    document.getElementById("nav-sub").textContent = `距「${hubName}」分岔口 ${remM}m`;

    // 更新畫面正中央上方五向分岔導航器字幕
    const topCap = document.getElementById("top-nav-caption");
    if (topCap) {
      topCap.textContent = chosen ? `${chosen.name} · ${remM}m` : `前方分岔 · ${remM}m`;
    }

    // 更新底部同向跟車防撞提示膠囊
    const atcEl = document.getElementById("atc-pill");
    if (atcEl) {
      if (this.atcStatus && this.atcStatus.following && Number.isFinite(this.atcStatus.gap)) {
        atcEl.hidden = false;
        atcEl.textContent = `🛡️ 同向跟車防撞 · 距前車 ${Math.round(this.atcStatus.gap)}m`;
      } else {
        atcEl.hidden = true;
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) document.getElementById("hud-toast").hidden = true;
    }
  }

  loop(ts) {
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    this.step(dt);
    this.updateCameraAndHud(dt);
    this.composer.render();
  }
}

window.__cyberSim = new CyberScenicSim();
