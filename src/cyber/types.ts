import type * as THREE from "three";

export type BranchDir = "up" | "down" | "left" | "right" | "forward";

export type Vec3Tuple = [number, number, number];
export type Vec2Tuple = [number, number];

export interface DistrictSpec {
  id: string;
  name: string;
  center: Vec2Tuple;
  radius: number;
  accentHex: string;
  heightRange: [number, number];
  density: number;
}

export interface HubSpec {
  pos: Vec3Tuple;
  dir: Vec3Tuple;
  name: string;
  district?: string;
}

export interface TrackSpec {
  id: string;
  from: string;
  to: string;
  key: BranchDir;
  arrow: string;
  name: string;
  sub: string;
  mid: Vec3Tuple[];
}

export interface BillboardSpec {
  title: string;
  sub: string;
  color: string;
  pos: Vec3Tuple;
  ry: number;
}

export interface CyberNetworkFile {
  version: string;
  cityName: string;
  startTrackId: string;
  startRemainingMeters: number;
  districts: DistrictSpec[];
  hubs: Record<string, HubSpec>;
  tracks: TrackSpec[];
  billboards: BillboardSpec[];
}

export interface TrackData extends TrackSpec {
  curve: THREE.CatmullRomCurve3;
  length: number;
}

export interface TrackPose {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  bankRoll: number;
  pitchDeg: number;
}

export interface TrackVisual {
  group: THREE.Group;
  setHighlight: (isSelected: boolean) => void;
  dispose: () => void;
}

export interface VehicleRef {
  id: string;
  track: TrackData;
  nextTrack: TrackData | null;
  s: number;
  speed: number;
}

export interface AiTrain extends VehicleRef {
  train: {
    group: THREE.Group;
    update: (
      curTrack: TrackData,
      prevTrack: TrackData | null,
      nextTrack: TrackData | null,
      s: number,
      bankScale?: number,
    ) => void;
  };
  prevTrack: TrackData | null;
  cruiseSpeed: number;
}

export interface AtcStatus {
  following: boolean;
  gap: number;
}

export interface PerfSnapshot {
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
  activeChunks: number;
  visibleBuildings: number;
}
