import * as THREE from "three";

export interface TrackMaterialSet {
  floor: THREE.MeshBasicMaterial;
  wall: THREE.MeshBasicMaterial;
  edge: THREE.MeshBasicMaterial;
  selFloor: THREE.MeshBasicMaterial;
  selWall: THREE.MeshBasicMaterial;
  selEdge: THREE.MeshBasicMaterial;
}

export function makeFlowingHoloTexture(isSelected = false): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 512);
  ctx.fillStyle = isSelected ? "rgba(52, 211, 153, 0.24)" : "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(0, 0, 256, 512);

  ctx.strokeStyle = isSelected ? "rgba(253, 224, 71, 0.5)" : "rgba(103, 232, 249, 0.32)";
  ctx.lineWidth = 2;
  for (let x = 32; x < 256; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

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

export function makeHoloBillboardTexture(
  title: string,
  sub: string,
  accent = "#38bdf8",
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d")!;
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

export function createCyberSunsetSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(5600, 32, 20);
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

/**
 * 產製賽博建築立面貼圖（以灰白明度與冷暖色窗格為主，搭配 InstancedMesh 的 instanceColor 可變化出各城區色調）
 */
export function makeCyberBuildingTexture(variant: "glass" | "neon_grid" | "vertical_strip"): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;

  ctx.fillStyle = variant === "glass" ? "#0d1324" : variant === "neon_grid" ? "#111022" : "#121826";
  ctx.fillRect(0, 0, 256, 512);

  const cols =
    variant === "glass"
      ? ["#93c5fd", "#67e8f9", "#e2e8f0", "#38bdf8"]
      : variant === "neon_grid"
        ? ["#f9a8d4", "#67e8f9", "#fde047", "#fb923c"]
        : ["#e2e8f0", "#38bdf8", "#a5f3fc", "#fca5a5"];

  if (variant === "vertical_strip") {
    // 現代科技高塔：細長垂直幕牆光帶
    for (let x = 10; x < 246; x += 24) {
      ctx.fillStyle = "#1c2540";
      ctx.fillRect(x, 0, 14, 512);
      for (let y = 12; y < 500; y += 22) {
        const hash = (x * 29 + y * 17) % 100;
        if (hash < 44) {
          ctx.fillStyle = cols[hash % cols.length];
          ctx.globalAlpha = 0.55 + (hash % 4) * 0.1;
          ctx.fillRect(x + 2, y, 10, 12);
        }
      }
    }
    // 建築中段水平發光飾帶
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#67e8f9";
    ctx.fillRect(0, 160, 256, 4);
    ctx.fillRect(0, 352, 256, 4);
  } else {
    // 標準／高密度賽博窗格
    const rowStep = variant === "neon_grid" ? 12 : 16;
    const colStep = variant === "neon_grid" ? 18 : 22;
    for (let y = 8; y < 504; y += rowStep) {
      const litRow = (y * 17) % 5 !== 0;
      for (let x = 8; x < 248; x += colStep) {
        const hash = (x * 31 + y * 13) % 100;
        if (litRow && hash < (variant === "neon_grid" ? 56 : 44)) {
          ctx.fillStyle = cols[hash % cols.length];
          ctx.globalAlpha = 0.52 + (hash % 5) * 0.1;
          ctx.fillRect(x, y, colStep - 7, rowStep - 6);
        } else {
          ctx.fillStyle = "#1b2238";
          ctx.globalAlpha = 1;
          ctx.fillRect(x, y, colStep - 7, rowStep - 6);
        }
      }
    }
  }

  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // 配合 350m~500m 超深淵摩天大樓，垂直重複 3.5 倍讓每層樓窗格細密不拉長
  tex.repeat.set(1, 3.5);
  return tex;
}

/**
 * 320m 深淵底部的發光賽博城市街道棋盤網格貼圖，從高空俯視可見壯觀都市脈絡
 */
export function makeCityGroundGridTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d")!;

  ctx.fillStyle = "#080d1e";
  ctx.fillRect(0, 0, 512, 512);

  // 次級街區暗格與微亮建物基座
  for (let y = 16; y < 512; y += 64) {
    for (let x = 16; x < 512; x += 64) {
      const h = (x * 13 + y * 29) % 100;
      ctx.fillStyle = h < 35 ? "#111b36" : h < 65 ? "#171432" : "#0d162c";
      ctx.fillRect(x, y, 42, 42);
      if (h % 3 === 0) {
        ctx.fillStyle = h % 2 === 0 ? "rgba(56, 189, 248, 0.28)" : "rgba(244, 114, 182, 0.24)";
        ctx.fillRect(x + 8, y + 8, 26, 26);
      }
    }
  }

  // 發光主幹道與次幹道光帶
  ctx.strokeStyle = "rgba(56, 189, 248, 0.42)";
  ctx.lineWidth = 4;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // 十字路口霓虹樞紐光點
  for (let y = 0; y <= 512; y += 128) {
    for (let x = 0; x <= 512; x += 128) {
      ctx.fillStyle = (x + y) % 256 === 0 ? "#fde047" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  return tex;
}

export function createTrackMaterials(
  texCyanFlow: THREE.CanvasTexture,
  texSelFlow: THREE.CanvasTexture,
): TrackMaterialSet {
  return {
    floor: new THREE.MeshBasicMaterial({
      map: texCyanFlow,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    wall: new THREE.MeshBasicMaterial({
      color: 0x5ce6ff,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    edge: new THREE.MeshBasicMaterial({ color: 0x67e8f9 }),
    selFloor: new THREE.MeshBasicMaterial({
      map: texSelFlow,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    selWall: new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    selEdge: new THREE.MeshBasicMaterial({ color: 0xfde047 }),
  };
}
