import * as THREE from "three";
import { GROUND_Y } from "./city_chunks.ts";
import type { AtcStatus, HubSpec, PerfSnapshot, TrackData, TrackPose } from "./types.ts";
import { sampleTrackPose } from "./track_network.ts";

interface WorldBranchTag {
  el: HTMLButtonElement;
  worldPt: THREE.Vector3;
  track: TrackData;
  offX: number;
  offY: number;
}

export class CyberHudController {
  private worldBranchTags: WorldBranchTag[] = [];
  private readonly projVec = new THREE.Vector3();
  private toastTimer = 0;
  private perfEl: HTMLElement | null = null;

  constructor() {
    this.ensurePerfBadge();
  }

  private ensurePerfBadge(): void {
    const existing = document.getElementById("hud-perf");
    if (existing) {
      this.perfEl = existing;
      return;
    }
    const tr = document.querySelector(".hud-tr");
    if (!tr) return;
    const el = document.createElement("div");
    el.id = "hud-perf";
    el.className = "glass-pill perf-pill";
    el.style.cssText =
      "font-size:11px;font-family:ui-monospace,Consolas,monospace;padding:5px 10px;opacity:0.86;letter-spacing:0.02em;white-space:nowrap;";
    el.textContent = "FPS -- · DC -- · Chunks --";
    tr.appendChild(el);
    this.perfEl = el;
  }

  showToast(text: string): void {
    const el = document.getElementById("hud-toast");
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    this.toastTimer = 2.4;
  }

  refreshBranchUi(
    opts: TrackData[],
    selectedNextIdx: number,
    onSelect: (index: number) => void,
  ): void {
    const panel = document.getElementById("branch-panel");
    const overlay = document.getElementById("branch-overlay");
    if (!panel || !overlay) return;

    panel.innerHTML = "";
    overlay.innerHTML = "";
    this.worldBranchTags = [];

    const availDirs = new Set(opts.map((o) => o.key));
    const chosen = opts[selectedNextIdx] || opts[0];

    document.querySelectorAll<HTMLElement>("#top-nav-hud [data-dir]").forEach((el) => {
      const dir = el.dataset.dir;
      const isAvail = Boolean(dir && availDirs.has(dir as TrackData["key"]));
      const isSel = Boolean(chosen && chosen.key === dir);
      el.classList.toggle("is-available", isAvail && !isSel);
      el.classList.toggle("is-selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    });

    opts.forEach((tr, i) => {
      const isSel = i === selectedNextIdx;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `branch-btn ${isSel ? "is-selected" : ""}`;
      btn.innerHTML = `<span class="branch-dir">${tr.arrow}</span><div class="branch-info"><strong>${tr.name}</strong><small>${tr.sub}</small></div>`;
      btn.addEventListener("click", (e) => {
        onSelect(i);
        (e.currentTarget as HTMLButtonElement).blur();
      });
      panel.appendChild(btn);

      const tag = document.createElement("button");
      tag.type = "button";
      tag.className = `world-branch-tag ${isSel ? "is-selected" : ""}`;
      tag.innerHTML = `<span class="tag-key">${tr.arrow}</span><div><div class="tag-name">${tr.name}</div><div class="tag-sub">${tr.sub}</div></div>`;
      tag.hidden = true;
      tag.addEventListener("click", (e) => {
        onSelect(i);
        (e.currentTarget as HTMLButtonElement).blur();
      });
      overlay.appendChild(tag);

      const anchorPose = sampleTrackPose(tr, Math.min(tr.length * 0.34, 130));
      const worldPt = anchorPose.pos.clone().addScaledVector(anchorPose.up, 5.2);
      const offX = tr.key === "left" ? -115 : tr.key === "right" ? 115 : 0;
      const offY = tr.key === "up" ? -56 : tr.key === "down" ? 44 : 0;
      this.worldBranchTags.push({ el: tag, worldPt, track: tr, offX, offY });
    });
  }

  updateFrame(params: {
    dt: number;
    camera: THREE.PerspectiveCamera;
    curTrack: TrackData;
    s: number;
    speed: number;
    pose: TrackPose;
    chosenNext: TrackData | null;
    hubs: Record<string, HubSpec>;
    atcStatus: AtcStatus;
  }): void {
    const { dt, camera, curTrack, s, speed, pose, chosenNext, hubs, atcStatus } = params;
    const remM = Math.max(0, Math.round(curTrack.length - s));
    const showTags = remM > 8 && remM < 260;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    for (const item of this.worldBranchTags) {
      if (!showTags) {
        item.el.hidden = true;
        continue;
      }
      this.projVec.copy(item.worldPt).project(camera);
      if (this.projVec.z > 1.0 || this.projVec.z < -1.0) {
        item.el.hidden = true;
        continue;
      }
      const sx = Math.max(
        110,
        Math.min(vw - 240, (this.projVec.x * 0.5 + 0.5) * vw + item.offX),
      );
      const sy = Math.max(
        168,
        Math.min(vh - 100, (-this.projVec.y * 0.5 + 0.5) * vh + item.offY),
      );
      item.el.hidden = false;
      item.el.style.left = `${sx.toFixed(1)}px`;
      item.el.style.top = `${sy.toFixed(1)}px`;
    }

    const routeNameEl = document.getElementById("hud-route-name");
    if (routeNameEl) routeNameEl.textContent = curTrack.name;

    const speedEl = document.getElementById("hud-speed");
    if (speedEl) speedEl.textContent = String(Math.round(speed * 3.6));

    const altEl = document.getElementById("hud-alt");
    if (altEl) altEl.textContent = `${(pose.pos.y - GROUND_Y).toFixed(1)}m`;

    const slopeEl = document.getElementById("hud-slope");
    if (slopeEl) {
      if (pose.pitchDeg > 2.5) slopeEl.textContent = `▲ 爬升 +${pose.pitchDeg.toFixed(0)}°`;
      else if (pose.pitchDeg < -2.5) slopeEl.textContent = `▼ 俯衝 ${pose.pitchDeg.toFixed(0)}°`;
      else slopeEl.textContent = `平緩 ${pose.pitchDeg.toFixed(0)}°`;
    }

    const hubName = hubs[curTrack.to]?.name || "前方分岔";
    const navArrow = document.getElementById("nav-arrow");
    if (navArrow) navArrow.textContent = chosenNext ? chosenNext.arrow : "✦";
    const navTitle = document.getElementById("nav-title");
    if (navTitle) navTitle.textContent = chosenNext ? `預計切入：${chosenNext.name}` : "高空巡航";
    const navSub = document.getElementById("nav-sub");
    if (navSub) navSub.textContent = `距「${hubName}」分岔口 ${remM}m`;

    const topCap = document.getElementById("top-nav-caption");
    if (topCap) {
      topCap.textContent = chosenNext ? `${chosenNext.name} · ${remM}m` : `前方分岔 · ${remM}m`;
    }

    const atcEl = document.getElementById("atc-pill");
    if (atcEl) {
      if (atcStatus.following && Number.isFinite(atcStatus.gap)) {
        atcEl.hidden = false;
        atcEl.textContent = `🛡️ 同向跟車防撞 · 距前車 ${Math.round(atcStatus.gap)}m`;
      } else {
        atcEl.hidden = true;
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        const toastEl = document.getElementById("hud-toast");
        if (toastEl) toastEl.hidden = true;
      }
    }
  }

  updatePerf(snap: PerfSnapshot): void {
    if (!this.perfEl) return;
    const triK = (snap.triangles / 1000).toFixed(1);
    this.perfEl.textContent =
      `FPS ${snap.fps} · DC ${snap.calls} · ${triK}k Tri · ${snap.activeChunks} Chunks · ${snap.visibleBuildings} 棟`;
  }
}
