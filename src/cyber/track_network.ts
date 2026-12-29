import * as THREE from "three";
import type { CyberNetworkFile, HubSpec, TrackData, TrackPose, TrackVisual } from "./types.ts";
import type { TrackMaterialSet } from "./visuals.ts";

export interface BuiltTrackNetwork {
  hubs: Record<string, HubSpec>;
  tracks: Map<string, TrackData>;
  outgoing: Map<string, TrackData[]>;
}

const _upWorld = new THREE.Vector3(0, 1, 0);
const _ribTopGeo = new THREE.BoxGeometry(6.5, 0.11, 0.11);
const _ribSideGeo = new THREE.BoxGeometry(0.11, 3.9, 0.11);

export async function loadCyberNetworkFile(url = "./data/cyber_network.json"): Promise<CyberNetworkFile> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`無法載入軌道網路設定檔 (${res.status}): ${url}`);
  }
  return (await res.json()) as CyberNetworkFile;
}

export function buildTrackNetwork(netFile: CyberNetworkFile): BuiltTrackNetwork {
  const hubs = netFile.hubs;
  const tracks = new Map<string, TrackData>();
  const outgoing = new Map<string, TrackData[]>();
  for (const hKey of Object.keys(hubs)) outgoing.set(hKey, []);

  for (const spec of netFile.tracks) {
    const hA = hubs[spec.from];
    const hB = hubs[spec.to];
    if (!hA || !hB) continue;

    const pA = new THREE.Vector3(...hA.pos);
    const dA = new THREE.Vector3(...hA.dir).normalize();
    const pB = new THREE.Vector3(...hB.pos);
    const dB = new THREE.Vector3(...hB.dir).normalize();

    // 起點 +8m/+28m 與終點 -28m/-8m 雙重切線錨點，保證分岔與匯流處 C1 連續（0° 折角）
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
    const tr: TrackData = { ...spec, curve, length };
    tracks.set(spec.id, tr);
    outgoing.get(spec.from)!.push(tr);
  }

  return { hubs, tracks, outgoing };
}

export function sampleTrackPose(
  track: TrackData,
  s: number,
  nextTrack: TrackData | null = null,
): TrackPose {
  const u = Math.max(0.0001, Math.min(0.9999, s / track.length));
  const pos = track.curve.getPointAt(u);
  const tangent = track.curve.getTangentAt(u).normalize();
  const right = new THREE.Vector3().crossVectors(tangent, _upWorld);
  if (right.lengthSq() < 0.0001) right.set(1, 0, 0);
  else right.normalize();
  const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

  let t2: THREE.Vector3;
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

export function sampleSeamlessPose(
  track: TrackData,
  nextTrack: TrackData | null,
  s: number,
): TrackPose {
  if (s > track.length && nextTrack) {
    const rem = s - track.length;
    return sampleTrackPose(nextTrack, Math.min(nextTrack.length - 0.1, rem));
  }
  return sampleTrackPose(track, Math.max(0.01, Math.min(track.length - 0.01, s)));
}

/**
 * 沿 3D CatmullRomCurve3 生成連續光軌隧道壁，並將整條軌道的發光肋框合併為 2 個 InstancedMesh，
 * 徹底消除軌道擴展時的 Draw Calls 爆炸。
 */
export function buildTrackMesh3D(track: TrackData, mats: TrackMaterialSet): TrackVisual {
  const group = new THREE.Group();
  const step = 8.0;
  const count = Math.max(4, Math.ceil(track.length / step) + 1);
  const hw = 3.2;
  const wallH = 3.8;

  const samples: Array<{ s: number } & TrackPose> = [];
  for (let i = 0; i < count; i++) {
    const s = i === count - 1 ? track.length : i * step;
    samples.push({ s, ...sampleTrackPose(track, s) });
  }

  const ownedGeos: THREE.BufferGeometry[] = [];
  const makeStrip = (rL: number, rR: number, uL: number, uR: number): THREE.BufferGeometry => {
    const pos = new Float32Array(count * 6);
    const uv = new Float32Array(count * 4);
    const idx: number[] = [];
    for (let i = 0; i < count; i++) {
      const sp = samples[i];
      const pL = sp.pos.clone().addScaledVector(sp.right, rL).addScaledVector(sp.up, uL);
      const pR = sp.pos.clone().addScaledVector(sp.right, rR).addScaledVector(sp.up, uR);
      pos[i * 6 + 0] = pL.x;
      pos[i * 6 + 1] = pL.y;
      pos[i * 6 + 2] = pL.z;
      pos[i * 6 + 3] = pR.x;
      pos[i * 6 + 4] = pR.y;
      pos[i * 6 + 5] = pR.z;
      uv[i * 4 + 0] = 0;
      uv[i * 4 + 1] = sp.s * 0.055;
      uv[i * 4 + 2] = 1;
      uv[i * 4 + 3] = sp.s * 0.055;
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
    ownedGeos.push(g);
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

  // 將每 36m 一道的發光肋框合併成 2 個 InstancedMesh（上橫樑 + 左右立柱）
  const ribPositions: number[] = [];
  for (let s = 26; s < track.length - 20; s += 36) ribPositions.push(s);

  let topInst: THREE.InstancedMesh | null = null;
  let sideInst: THREE.InstancedMesh | null = null;

  if (ribPositions.length > 0) {
    topInst = new THREE.InstancedMesh(_ribTopGeo, mats.edge, ribPositions.length);
    sideInst = new THREE.InstancedMesh(_ribSideGeo, mats.edge, ribPositions.length * 2);

    const basisM = new THREE.Matrix4();
    const localM = new THREE.Matrix4();
    const finalM = new THREE.Matrix4();
    const negTan = new THREE.Vector3();

    for (let i = 0; i < ribPositions.length; i++) {
      const sp = sampleTrackPose(track, ribPositions[i]);
      negTan.copy(sp.tangent).negate();
      basisM.makeBasis(sp.right, sp.up, negTan);
      basisM.setPosition(sp.pos);

      localM.makeTranslation(0, 3.85, 0);
      finalM.multiplyMatrices(basisM, localM);
      topInst.setMatrixAt(i, finalM);

      localM.makeTranslation(-3.2, 1.92, 0);
      finalM.multiplyMatrices(basisM, localM);
      sideInst.setMatrixAt(i * 2, finalM);

      localM.makeTranslation(3.2, 1.92, 0);
      finalM.multiplyMatrices(basisM, localM);
      sideInst.setMatrixAt(i * 2 + 1, finalM);
    }

    topInst.instanceMatrix.needsUpdate = true;
    sideInst.instanceMatrix.needsUpdate = true;
    topInst.computeBoundingSphere();
    sideInst.computeBoundingSphere();
    group.add(topInst, sideInst);
  }

  return {
    group,
    setHighlight(isSel: boolean) {
      floorMesh.material = isSel ? mats.selFloor : mats.floor;
      wallL.material = isSel ? mats.selWall : mats.wall;
      wallR.material = isSel ? mats.selWall : mats.wall;
      const eMat = isSel ? mats.selEdge : mats.edge;
      edgeLB.material = eMat;
      edgeRB.material = eMat;
      edgeLT.material = eMat;
      edgeRT.material = eMat;
      if (topInst) topInst.material = eMat;
      if (sideInst) sideInst.material = eMat;
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      topInst?.dispose();
      sideInst?.dispose();
    },
  };
}
