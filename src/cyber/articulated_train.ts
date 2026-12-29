import * as THREE from "three";
import type { TrackData, TrackPose } from "./types.ts";
import { sampleTrackPose } from "./track_network.ts";

// 5 個獨立節段相對於第 1 節車頭中心 (s) 的里程偏移（公尺）與在單體模型中的 Z 區間
interface SegmentSpec {
  name: string;
  offset: number;
  zMin: number;
  zMax: number;
  centerZ: number;
}

const SEGMENT_SPECS: SegmentSpec[] = [
  { name: "Car_0", offset: 0.0, zMin: -Infinity, zMax: 4.65, centerZ: 0.0 },
  { name: "Coupler_0", offset: -5.1, zMin: 4.65, zMax: 5.55, centerZ: 5.1 },
  { name: "Car_1", offset: -10.2, zMin: 5.55, zMax: 14.85, centerZ: 10.2 },
  { name: "Coupler_1", offset: -15.3, zMin: 14.85, zMax: 15.75, centerZ: 15.3 },
  { name: "Car_2", offset: -20.4, zMin: 15.75, zMax: Infinity, centerZ: 20.4 },
];

const _negTan = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _qBase = new THREE.Quaternion();
const _qBank = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

// 針對同一個 glTF 範本只拆節一次並共享幾何體，玩家與所有 AI 列車零額外顯存開銷
const _splitCache = new WeakMap<THREE.Object3D, THREE.Group[]>();

function splitSingleMeshIntoSegments(root: THREE.Object3D): THREE.Group[] {
  const cached = _splitCache.get(root);
  if (cached) return cached;

  root.updateMatrixWorld(true);
  const segGroups = SEGMENT_SPECS.map((spec) => {
    const g = new THREE.Group();
    g.name = spec.name;
    return g;
  });

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  const nC = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const geo = obj.geometry as THREE.BufferGeometry;
    const posAttr = geo.getAttribute("position");
    if (!posAttr) return;
    const normAttr = geo.getAttribute("normal");
    const uvAttr = geo.getAttribute("uv");
    const idxAttr = geo.getIndex();

    const matWorld = obj.matrixWorld;
    normalMat.getNormalMatrix(matWorld);

    const triCount = idxAttr ? idxAttr.count / 3 : posAttr.count / 3;
    const buckets = SEGMENT_SPECS.map(() => ({
      pos: [] as number[],
      norm: [] as number[],
      uv: [] as number[],
    }));

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

      const cz = (vA.z + vB.z + vC.z) / 3;
      let segIdx = 0;
      for (let s = 0; s < SEGMENT_SPECS.length; s++) {
        if (cz >= SEGMENT_SPECS[s].zMin && cz < SEGMENT_SPECS[s].zMax) {
          segIdx = s;
          break;
        }
      }

      const centerZ = SEGMENT_SPECS[segIdx].centerZ;
      const b = buckets[segIdx];
      b.pos.push(
        vA.x, vA.y, vA.z - centerZ,
        vB.x, vB.y, vB.z - centerZ,
        vC.x, vC.y, vC.z - centerZ,
      );

      if (normAttr) {
        nA.fromBufferAttribute(normAttr, i0).applyMatrix3(normalMat).normalize();
        nB.fromBufferAttribute(normAttr, i1).applyMatrix3(normalMat).normalize();
        nC.fromBufferAttribute(normAttr, i2).applyMatrix3(normalMat).normalize();
        b.norm.push(nA.x, nA.y, nA.z, nB.x, nB.y, nB.z, nC.x, nC.y, nC.z);
      }

      if (uvAttr) {
        b.uv.push(
          uvAttr.getX(i0), uvAttr.getY(i0),
          uvAttr.getX(i1), uvAttr.getY(i1),
          uvAttr.getX(i2), uvAttr.getY(i2),
        );
      }
    }

    for (let s = 0; s < SEGMENT_SPECS.length; s++) {
      const b = buckets[s];
      if (b.pos.length === 0) continue;
      const subGeo = new THREE.BufferGeometry();
      subGeo.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      if (b.norm.length > 0) {
        subGeo.setAttribute("normal", new THREE.Float32BufferAttribute(b.norm, 3));
      } else {
        subGeo.computeVertexNormals();
      }
      if (b.uv.length > 0) {
        subGeo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      }
      subGeo.computeBoundingSphere();
      const subMesh = new THREE.Mesh(subGeo, obj.material);
      segGroups[s].add(subMesh);
    }
  });

  // 略微拉長連接囊 Z 軸（1.35x）確保大坡度起伏或急彎時車廂間緊密相連不露空縫
  segGroups[1].scale.z = 1.35;
  segGroups[3].scale.z = 1.35;

  _splitCache.set(root, segGroups);
  return segGroups;
}

/**
 * 支援向後跨軌取樣（當車頭剛切過分岔口，車尾還在 prevTrack 尾端時，依然 100% 沿前一條支線彎折！）
 */
function sampleArticulatedPose(
  curTrack: TrackData,
  prevTrack: TrackData | null,
  nextTrack: TrackData | null,
  s: number,
): TrackPose {
  if (s < 0 && prevTrack) {
    const prevS = Math.max(0.01, prevTrack.length + s);
    return sampleTrackPose(prevTrack, prevS, curTrack);
  }
  if (s > curTrack.length && nextTrack) {
    const nextS = Math.min(nextTrack.length - 0.01, s - curTrack.length);
    return sampleTrackPose(nextTrack, nextS, null);
  }
  return sampleTrackPose(curTrack, Math.max(0.01, Math.min(curTrack.length - 0.01, s)), nextTrack);
}

/**
 * 多節 3D 鉸接磁浮列車：
 * 每一節車廂（Car_0 / Car_1 / Car_2）與連接囊（Coupler_0 / Coupler_1）都各自沿 3D 曲線取樣，
 * 在左右轉彎、上下爬升／俯衝、跨越分岔口時自然彎折、上下錯落起伏並壓車側傾！
 */
export class ArticulatedTrain {
  readonly group = new THREE.Group();
  private readonly segments: Array<{ obj: THREE.Object3D; offset: number }> = [];

  constructor(template: THREE.Object3D) {
    const hasPreSplit = SEGMENT_SPECS.every((spec) => Boolean(template.getObjectByName(spec.name)));

    if (hasPreSplit) {
      const cloneRoot = template.clone(true);
      for (const spec of SEGMENT_SPECS) {
        const node = cloneRoot.getObjectByName(spec.name)!;
        node.position.set(0, 0, 0);
        node.rotation.set(0, 0, 0);
        this.group.add(node);
        this.segments.push({ obj: node, offset: spec.offset });
      }
    } else {
      const splitTemplates = splitSingleMeshIntoSegments(template);
      for (let i = 0; i < SEGMENT_SPECS.length; i++) {
        const segClone = splitTemplates[i].clone(true);
        this.group.add(segClone);
        this.segments.push({ obj: segClone, offset: SEGMENT_SPECS[i].offset });
      }
    }
  }

  get visible(): boolean {
    return this.group.visible;
  }

  set visible(v: boolean) {
    this.group.visible = v;
  }

  update(
    curTrack: TrackData,
    prevTrack: TrackData | null,
    nextTrack: TrackData | null,
    s: number,
    bankScale = 1.0,
  ): void {
    for (let i = 0; i < this.segments.length; i++) {
      const { obj, offset } = this.segments[i];
      const sp = sampleArticulatedPose(curTrack, prevTrack, nextTrack, s + offset);
      obj.position.copy(sp.pos);
      _negTan.copy(sp.tangent).negate();
      _basis.makeBasis(sp.right, sp.up, _negTan);
      _qBase.setFromRotationMatrix(_basis);
      _qBank.setFromAxisAngle(_zAxis, sp.bankRoll * bankScale);
      obj.quaternion.copy(_qBase).multiply(_qBank);
    }
  }
}
