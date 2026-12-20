import * as THREE from 'three';

function getMaxAnisotropy(renderer: THREE.WebGLRenderer): number {
  return Math.min(16, renderer.capabilities.getMaxAnisotropy());
}

function applyTextureDefaults(
  tex: THREE.CanvasTexture,
  renderer: THREE.WebGLRenderer,
  srgb = true,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltTexture(
  renderer: THREE.WebGLRenderer,
  roadHex: string,
  laneColor: string
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = roadHex;
  ctx.fillRect(0, 0, size, size);
  // Deepen tarmac tone slightly so sunlit highlights never wash out
  ctx.fillStyle = 'rgba(8, 12, 20, 0.28)';
  ctx.fillRect(0, 0, size, size);

  // Dual high-speed racing rubber grooves & shoulder shading
  const groove = ctx.createLinearGradient(0, 0, size, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0.48)');
  groove.addColorStop(0.12, 'rgba(0,0,0,0.06)');
  groove.addColorStop(0.32, 'rgba(0,0,0,0.34)');
  groove.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  groove.addColorStop(0.68, 'rgba(0,0,0,0.34)');
  groove.addColorStop(0.88, 'rgba(0,0,0,0.06)');
  groove.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, size, size);

  // Subtle bridge deck expansion joints & patched tarmac variation
  ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  for (let y = 0; y < size; y += 256) {
    ctx.fillRect(0, y, size, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fillRect(0, y + 3, size, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
  }

  // Fine high-density asphalt aggregate speckles for 4K crispness
  for (let i = 0; i < 28000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const light = Math.random() > 0.48;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.15)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle longitudinal tire scrub lines inside racing lanes
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 56; i++) {
    const lx = (i < 28 ? 225 : 615) + Math.random() * 180;
    ctx.fillRect(lx, 0, 2 + Math.random() * 3, size);
  }

  // Crisp outer white boundary lines + double inner highlight
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(26, 0, 28, size);
  ctx.fillRect(size - 54, 0, 28, size);

  // Bold dashed center racing line with soft edge anti-alias glow
  ctx.fillStyle = laneColor;
  for (let y = 32; y < size; y += 256) {
    ctx.fillRect(size / 2 - 14, y, 28, 144);
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 90);
}

export function createAsphaltRoughnessTexture(
  renderer: THREE.WebGLRenderer,
  wetPatches = false
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = wetPatches ? '#909090' : '#b2b2b2';
  ctx.fillRect(0, 0, size, size);

  // Glossier polished rubber tracks along racing lines
  const sheen = ctx.createLinearGradient(0, 0, size, 0);
  sheen.addColorStop(0, 'rgba(235,235,235,0.42)');
  sheen.addColorStop(0.32, 'rgba(72,72,72,0.55)');
  sheen.addColorStop(0.5, 'rgba(175,175,175,0.22)');
  sheen.addColorStop(0.68, 'rgba(72,72,72,0.55)');
  sheen.addColorStop(1, 'rgba(235,235,235,0.42)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  if (wetPatches) {
    // Organic rain-slicked mirror-like puddles reflecting city neon & streetlights
    for (let i = 0; i < 24; i++) {
      const px = 50 + Math.random() * (size - 100);
      const py = Math.random() * size;
      const rx = 24 + Math.random() * 48;
      const ry = 38 + Math.random() * 78;
      const grad = ctx.createRadialGradient(px, py, 4, px, py, ry);
      grad.addColorStop(0, 'rgba(10, 10, 10, 0.96)');
      grad.addColorStop(0.68, 'rgba(34, 34, 34, 0.52)');
      grad.addColorStop(1, 'rgba(140, 140, 140, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (let i = 0; i < 10000; i++) {
    const v = 115 + Math.floor(Math.random() * 115);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, false, 1, 90);
}

export function createAsphaltNormalTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Generate tileable deterministic micro-grain heightfield
  const heights = new Float32Array(size * size);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = (nextRand() - 0.5) * 0.9;
      const longitudinalGroove = Math.sin((x / size) * Math.PI * 24) * 0.12;
      heights[y * size + x] = grain + longitudinalGroove;
    }
  }

  const img = ctx.createImageData(size, size);
  const strength = 1.65;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const invLen = 1 / Math.hypot(-dx, -dy, 1);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, false, 1, 90);
}

export function createCurbTexture(
  renderer: THREE.WebGLRenderer,
  colorA: string,
  colorB: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 256, 256, 256);

  // Crisp beveled grip ribs & edge wear
  for (let y = 0; y < 512; y += 32) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, y, 256, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, y + 6, 256, 3);
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 145);
}

export function createTerrainTexture(
  renderer: THREE.WebGLRenderer,
  baseHex: string,
  accentHex: string,
  isNight: boolean
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  if (isNight) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= size; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.14)';
    ctx.lineWidth = 1.5;
    for (let i = 64; i < size; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(244, 114, 182, 0.3)';
    for (let i = 0; i < size; i += 256) {
      for (let j = 0; j < size; j += 256) {
        ctx.fillRect(i + 52, j + 52, 18, 18);
      }
    }
  } else {
    ctx.fillStyle = accentHex;
    for (let i = 0; i < 2400; i++) {
      ctx.globalAlpha = 0.12 + Math.random() * 0.22;
      const r = 4 + Math.random() * 24;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 40, 40);
}

export function createSkyGradientTexture(
  topHex: string,
  horizonHex: string,
  isNight: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.52, horizonHex);
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 1024);

  if (isNight) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 180; i++) {
      ctx.globalAlpha = 0.35 + Math.random() * 0.65;
      const sz = Math.random() > 0.85 ? 2.5 : 1.5;
      ctx.fillRect(Math.random() * 128, Math.random() * 460, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSunHaloTexture(isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 18, 256, 256, 248);
  if (isNight) {
    grad.addColorStop(0, 'rgba(244, 114, 182, 0.95)');
    grad.addColorStop(0.32, 'rgba(168, 85, 247, 0.48)');
    grad.addColorStop(0.65, 'rgba(34, 211, 238, 0.18)');
    grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
    grad.addColorStop(0.28, 'rgba(253, 224, 71, 0.45)');
    grad.addColorStop(0.62, 'rgba(251, 146, 60, 0.15)');
    grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSynthSunTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.beginPath();
  ctx.arc(256, 256, 240, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 16, 0, 496);
  grad.addColorStop(0, '#fef08a');
  grad.addColorStop(0.42, '#fb7185');
  grad.addColorStop(1, '#a855f7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) {
    const y = 272 + i * 38;
    const h = 6 + i * 4.4;
    ctx.fillRect(0, y, 512, h);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createOceanTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1100; i++) {
    ctx.fillStyle =
      i % 5 === 0
        ? 'rgba(224, 242, 254, 0.22)'
        : i % 2 === 0
          ? 'rgba(125, 211, 252, 0.26)'
          : 'rgba(14, 116, 144, 0.3)';
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.beginPath();
    ctx.ellipse(x, y, 28 + Math.random() * 44, 5 + Math.random() * 8, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 24, 24);
}

export function createCyberWindowTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, w, h);

  for (let y = 26; y < h - 20; y += 44) {
    for (let x = 24; x < w - 24; x += 48) {
      if (Math.random() > 0.24) {
        const pick = Math.random();
        ctx.fillStyle = pick > 0.65 ? '#22d3ee' : pick > 0.3 ? '#f472b6' : '#fde047';
        ctx.fillRect(x, y, 30, 26);
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(x, y, 30, 5);
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x, y, 30, 26);
      }
    }
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 2);
}

export function createChevronSignTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 488, 232);

  ctx.fillStyle = '#facc15';
  for (let i = 0; i < 3; i++) {
    const ox = 84 + i * 136;
    ctx.beginPath();
    ctx.moveTo(ox, 48);
    ctx.lineTo(ox + 68, 128);
    ctx.lineTo(ox, 208);
    ctx.lineTo(ox - 36, 208);
    ctx.lineTo(ox + 32, 128);
    ctx.lineTo(ox - 36, 48);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createSponsorBoardTexture(
  renderer: THREE.WebGLRenderer,
  label: string,
  bgHex: string,
  fgHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 996, 228);

  ctx.fillStyle = fgHex;
  ctx.font = 'italic 900 124px "Chakra Petch", Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 512, 132);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createCheckerTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const size = 64;
  for (let y = 0; y < 256; y += size) {
    for (let x = 0; x < 512; x += size) {
      const dark = (x / size + y / size) % 2 === 0;
      ctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createBoostPadTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#082f49';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 24;
  ctx.strokeRect(16, 16, size - 32, size - 32);

  for (let i = 0; i < 3; i++) {
    const cy = 116 + i * 136;
    ctx.fillStyle = i === 1 ? '#fde047' : '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(96, cy + 56);
    ctx.lineTo(256, cy - 44);
    ctx.lineTo(416, cy + 56);
    ctx.lineTo(372, cy + 88);
    ctx.lineTo(256, cy + 16);
    ctx.lineTo(140, cy + 88);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createGantryBannerTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const w = 2048;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#090d16');
  grad.addColorStop(0.5, '#e10600');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 0, w, 28);
  ctx.fillRect(0, h - 28, w, 28);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 216px "Chakra Petch", Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RACE NOW 3D', w / 2, h / 2 + 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = getMaxAnisotropy(renderer);
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 40, 256, 256, 244);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.74)');
  grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCarbonWeaveTexture(anisotropy = 8): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#11151d';
  ctx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = (x / cell + y / cell) % 2 === 0;
      ctx.fillStyle = diag ? '#1e2533' : '#0b0e14';
      ctx.fillRect(x, y, cell - 1, cell - 1);
      ctx.fillStyle = diag ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.02)';
      ctx.fillRect(x, y, cell / 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createWaterNormalsTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const heights = new Float32Array(size * size);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ny = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * twoPi;
      const w1 = Math.sin(nx * 3 + ny * 2) * 0.42;
      const w2 = Math.cos(nx * 5 - ny * 4) * 0.28;
      const w3 = Math.sin(nx * 9 + ny * 7) * 0.16;
      const w4 = Math.cos(nx * 14 - ny * 11) * 0.09;
      heights[y * size + x] = w1 + w2 + w3 + w4;
    }
  }

  const img = ctx.createImageData(size, size);
  const strength = 2.4;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, false, 1, 1);
}

export function createTerrainNormalTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const heights = new Float32Array(size * size);
  let seed = 4049;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < heights.length; i++) {
    heights[i] = (nextRand() - 0.5) * 0.8;
  }

  const img = ctx.createImageData(size, size);
  const strength = 1.4;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, false, 40, 40);
}

export function createBuildingFacadeTexture(
  renderer: THREE.WebGLRenderer,
  style: 'coastal' | 'cyber'
): THREE.CanvasTexture {
  const w = 512;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  if (style === 'coastal') {
    // Sunlit Miami / Vice City architectural concrete & tinted glass curtain wall
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, w, h);

    for (let y = 18; y < h - 20; y += 46) {
      // Concrete balcony slab shadow band
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, y - 6, w, 8);
      for (let x = 18; x < w - 18; x += 56) {
        const warmLit = Math.random() > 0.72;
        ctx.fillStyle = warmLit ? '#fde68a' : Math.random() > 0.4 ? '#0c4a6e' : '#1e3a5f';
        ctx.fillRect(x, y + 2, 42, 30);
        // Window reflection sheen
        ctx.fillStyle = 'rgba(186, 230, 253, 0.28)';
        ctx.fillRect(x + 2, y + 4, 14, 26);
      }
    }
  } else {
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, w, h);
    for (let y = 24; y < h - 20; y += 42) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, y - 5, w, 5);
      for (let x = 22; x < w - 22; x += 48) {
        if (Math.random() > 0.26) {
          const pick = Math.random();
          ctx.fillStyle = pick > 0.62 ? '#22d3ee' : pick > 0.3 ? '#f472b6' : '#fef08a';
          ctx.fillRect(x, y, 30, 24);
          ctx.fillStyle = 'rgba(255,255,255,0.32)';
          ctx.fillRect(x, y, 30, 4);
        } else {
          ctx.fillStyle = '#131c2e';
          ctx.fillRect(x, y, 30, 24);
        }
      }
    }
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 2);
}

