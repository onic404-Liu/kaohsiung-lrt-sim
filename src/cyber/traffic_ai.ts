import * as THREE from "three";
import { ArticulatedTrain } from "./articulated_train.ts";
import type { AiTrain, AtcStatus, TrackData, VehicleRef } from "./types.ts";
import { sampleSeamlessPose } from "./track_network.ts";

// 3 節磁浮列車真實幾何長度：車頭 +8.2m ~ 車尾 -28.6m（全長 36.8m，幾何中心約在 -10.2m）
export const TRAIN_CENTER_OFFSET = -10.2;
export const HARD_GAP = 46; // 同軌／跨軌硬性防撞底線（全長 36.8m + 約 9m 可見淨空）
export const SAFE_GAP = 68; // 舒適安全跟車距離
export const DETECT_GAP = 145; // 預警減速偵測距離
export const BODY_3D_CLEARANCE = 44; // 3D 空間絕對禁止重疊中心距離

export interface LeadVehicleInfo {
  gap: number;
  lead: VehicleRef;
}

export interface SafeSpeedResult {
  speed: number;
  following: boolean;
  gap: number;
}

interface VehicleSpatial {
  ref: VehicleRef;
  pos: THREE.Vector3;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
}

function getVehicleCenter(track: TrackData, nextTrack: TrackData | null, s: number): {
  pos: THREE.Vector3;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
} {
  const sp = sampleSeamlessPose(track, nextTrack, s);
  const center = sp.pos.clone().addScaledVector(sp.tangent, TRAIN_CENTER_OFFSET);
  return { pos: sp.pos, center, tangent: sp.tangent };
}

function buildSpatialList(vehicles: VehicleRef[]): VehicleSpatial[] {
  return vehicles.map((ref) => {
    const g = getVehicleCenter(ref.track, ref.nextTrack, ref.s);
    return { ref, ...g };
  });
}

/**
 * 決定兩台幾乎並排車輛的通行優先權：
 * 1. 更接近目標樞紐者優先
 * 2. 若玩家與 AI 幾乎同距，玩家優先（避免 AI 搶道切進玩家車頭）
 */
function hasYieldPriority(self: VehicleRef, other: VehicleRef): boolean {
  const selfRem = self.track.length - self.s;
  const otherRem = other.track.length - other.s;
  if (Math.abs(otherRem - selfRem) > 2.0) {
    return otherRem < selfRem;
  }
  if (other.id === "player") return true;
  if (self.id === "player") return false;
  return other.id < self.id;
}

/**
 * 綜合「1D 軌道拓樸（同軌 / 預選下軌 / 匯流支線）」與「真實 3D 車體中心距離」的前車偵測
 */
export function findLeadVehicle(
  self: VehicleRef,
  vehicles: VehicleRef[],
  spatials?: VehicleSpatial[],
): LeadVehicleInfo | null {
  const spList = spatials ?? buildSpatialList(vehicles);
  const selfSp = spList.find((x) => x.ref.id === self.id);
  if (!selfSp) return null;

  let bestGap = Infinity;
  let bestLead: VehicleRef | null = null;
  const selfRem = self.track.length - self.s;
  const toOther = new THREE.Vector3();

  for (const otherSp of spList) {
    const other = otherSp.ref;
    if (other.id === self.id) continue;

    let gap = Infinity;

    // 1. 同一條支線上的前車
    if (other.track.id === self.track.id) {
      if (other.s > self.s) {
        gap = other.s - self.s;
      }
    }
    // 2. 預判即將切入的下一條支線起點是否有前車
    else if (self.nextTrack && other.track.id === self.nextTrack.id) {
      gap = selfRem + other.s;
    }
    // 3. 兩條支線同時匯流至同一座樞紐（無多餘 +38m 膨脹，以真實距離禮讓！）
    else if (other.track.to === self.track.to && selfRem < 140) {
      const otherRem = other.track.length - other.s;
      if (otherRem < 140 && hasYieldPriority(self, other)) {
        gap = Math.max(0, selfRem - otherRem);
      }
    }

    // 4. 真實 3D 車體空間檢查（徹底消除匯流並排、分岔近距與平行光軌盲區）
    toOther.subVectors(otherSp.center, selfSp.center);
    const dist3d = toOther.length();
    if (dist3d < 85) {
      const forwardProj = toOther.dot(selfSp.tangent);
      const headingDot = selfSp.tangent.dot(otherSp.tangent);
      // 對方在自己前方（或在 3D 危險半徑內且對方路權優先）
      if (forwardProj > 2.0 && headingDot > 0.15) {
        gap = Math.min(gap, dist3d);
      } else if (dist3d < BODY_3D_CLEARANCE + 8 && Math.abs(forwardProj) <= 8.0 && hasYieldPriority(self, other)) {
        gap = Math.min(gap, dist3d * 0.5);
      }
    }

    if (gap < bestGap) {
      bestGap = gap;
      bestLead = other;
    }
  }

  return bestLead ? { gap: bestGap, lead: bestLead } : null;
}

export function computeSafeSpeed(
  desiredSpeed: number,
  curSpeed: number,
  leadInfo: LeadVehicleInfo | null,
  dt: number,
): SafeSpeedResult {
  if (!leadInfo || leadInfo.gap > DETECT_GAP) {
    return { speed: desiredSpeed, following: false, gap: Infinity };
  }
  const { gap, lead } = leadInfo;

  let maxAllowed = desiredSpeed;
  if (gap <= HARD_GAP) {
    // 進入硬性底線：立即強煞至低於前車（若距離 < 40m 直接煞停等待）
    maxAllowed = gap < BODY_3D_CLEARANCE ? 0 : Math.min(lead.speed * 0.5, Math.max(0, lead.speed - 8));
  } else if (gap < SAFE_GAP) {
    const ratio = (gap - HARD_GAP) / (SAFE_GAP - HARD_GAP);
    maxAllowed = Math.max(0, lead.speed * (0.55 + 0.45 * ratio));
  } else {
    const ratio = (gap - SAFE_GAP) / (DETECT_GAP - SAFE_GAP);
    maxAllowed = lead.speed + (desiredSpeed - lead.speed) * ratio;
  }

  const capped = Math.min(desiredSpeed, maxAllowed);
  const maxDecel = gap <= HARD_GAP ? 38 : gap < SAFE_GAP ? 22 : 12;
  const nextSpd =
    capped < curSpeed
      ? Math.max(capped, curSpeed - maxDecel * dt)
      : curSpeed + (capped - curSpeed) * Math.min(1, dt * 3.5);
  return { speed: Math.max(0, nextSpd), following: gap < 115, gap };
}

/**
 * 推進前 3D 硬性零重疊閘門（Zero-Overlap Gate）：
 * 檢查車輛移動到 candidateS（含跨過樞紐進 nextTrack）後的真實 3D 車體中心，
 * 若會侵入任何前方／優先權車輛的 44m 空間，直接禁止前進並回傳 false。
 */
export function canAdvanceWithoutOverlap(
  self: VehicleRef,
  candidateS: number,
  vehicles: VehicleRef[],
  spatials?: VehicleSpatial[],
): boolean {
  const spList = spatials ?? buildSpatialList(vehicles);
  const cand = getVehicleCenter(self.track, self.nextTrack, candidateS);
  const cur = getVehicleCenter(self.track, self.nextTrack, self.s);
  const diff = new THREE.Vector3();

  for (const otherSp of spList) {
    const other = otherSp.ref;
    if (other.id === self.id) continue;

    // 1. 同軌硬鎖：不可超過前車 s - HARD_GAP
    if (other.track.id === self.track.id && other.s > self.s - 2) {
      if (candidateS > other.s - HARD_GAP) return false;
    }

    // 2. 跨入下一條軌道硬鎖：若即將跨越樞紐，新軌起點 HARD_GAP 內不可有車
    if (candidateS >= self.track.length && self.nextTrack && other.track.id === self.nextTrack.id) {
      const overflow = candidateS - self.track.length;
      if (other.s - overflow < HARD_GAP) return false;
    }

    // 3. 真實 3D 空間距離硬鎖：如果推進後比現在更靠近對方且小於 BODY_3D_CLEARANCE，禁止推進！
    const curDist = cur.center.distanceTo(otherSp.center);
    const nextDist = cand.center.distanceTo(otherSp.center);
    if (nextDist < BODY_3D_CLEARANCE && nextDist <= curDist + 0.05) {
      diff.subVectors(otherSp.center, cur.center);
      const isInFront = diff.dot(cur.tangent) > -4.0;
      if (isInFront || hasYieldPriority(self, other)) {
        return false;
      }
    }
  }

  return true;
}

export class CyberTrafficController {
  readonly aiTrains: AiTrain[] = [];

  spawnFromTemplate(
    scene: THREE.Scene,
    template: THREE.Object3D,
    allTracks: TrackData[],
    outgoing: Map<string, TrackData[]>,
    avoidTrackId: string,
    count = 6,
  ): void {
    const candidates = allTracks.filter((t) => t.id !== avoidTrackId);
    if (candidates.length === 0) return;

    const spawned: VehicleRef[] = [];

    for (let i = 0; i < count; i++) {
      const tr = candidates[(i * 2) % candidates.length];
      const initS = Math.min(tr.length - 95, Math.max(95, tr.length * (0.3 + (i % 2) * 0.34)));
      const nextList = outgoing.get(tr.to) || [];
      const nextTrack = nextList[i % Math.max(1, nextList.length)] || tr;

      // 出生位置也檢查 3D 淨空，避免初始就疊車
      const candCenter = getVehicleCenter(tr, nextTrack, initS).center;
      const tooClose = spawned.some(
        (v) => getVehicleCenter(v.track, v.nextTrack, v.s).center.distanceTo(candCenter) < BODY_3D_CLEARANCE + 15,
      );
      if (tooClose) continue;

      const train = new ArticulatedTrain(template);
      scene.add(train.group);
      const baseSpeed = 20 + (i % 3) * 4.5;

      const ai: AiTrain = {
        id: `ai-${i}`,
        train,
        track: tr,
        prevTrack: null,
        nextTrack,
        s: initS,
        speed: baseSpeed,
        cruiseSpeed: baseSpeed,
      };
      this.aiTrains.push(ai);
      spawned.push(ai);
    }
  }

  stepAiTrains(
    playerRef: VehicleRef,
    outgoing: Map<string, TrackData[]>,
    dt: number,
  ): { vehicles: VehicleRef[]; playerAtc: AtcStatus } {
    const vehicles: VehicleRef[] = [playerRef, ...this.aiTrains];

    for (const ai of this.aiTrains) {
      const spatials = buildSpatialList(vehicles);
      const leadInfo = findLeadVehicle(ai, vehicles, spatials);
      const res = computeSafeSpeed(ai.cruiseSpeed, ai.speed, leadInfo, dt);
      ai.speed = res.speed;

      const candS = ai.s + ai.speed * dt;
      if (canAdvanceWithoutOverlap(ai, candS, vehicles, spatials)) {
        ai.s = candS;
      } else {
        ai.speed = leadInfo ? Math.min(ai.speed, Math.max(0, leadInfo.lead.speed * 0.5)) : 0;
      }

      if (ai.s >= ai.track.length) {
        const overflow = Math.max(0, Math.min(ai.s - ai.track.length, 4));
        const targetTrack = ai.nextTrack || ai.track;
        const blockedAtEntry = vehicles.some(
          (v) => v.id !== ai.id && v.track.id === targetTrack.id && v.s - overflow < HARD_GAP,
        );
        if (blockedAtEntry) {
          ai.s = ai.track.length - 0.5;
          ai.speed = 0;
        } else {
          ai.prevTrack = ai.track;
          ai.track = targetTrack;
          ai.s = overflow;
          const nextList = outgoing.get(ai.track.to) || [];
          ai.nextTrack = nextList[Math.floor(Math.random() * nextList.length)] || ai.track;
        }
      }

      ai.train.update(ai.track, ai.prevTrack, ai.nextTrack, ai.s, 0.85);
    }

    return { vehicles, playerAtc: { following: false, gap: Infinity } };
  }
}
