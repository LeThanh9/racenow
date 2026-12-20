import * as THREE from 'three';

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
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltTexture(
  renderer: THREE.WebGLRenderer,
  roadHex: string,
  laneColor: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = roadHex;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle dual racing rubber grooves for depth
  const groove = ctx.createLinearGradient(0, 0, 512, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0.3)');
  groove.addColorStop(0.14, 'rgba(0,0,0,0.0)');
  groove.addColorStop(0.32, 'rgba(0,0,0,0.16)');
  groove.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  groove.addColorStop(0.68, 'rgba(0,0,0,0.16)');
  groove.addColorStop(0.86, 'rgba(0,0,0,0.0)');
  groove.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, 512, 512);

  // Procedural asphalt aggregate speckles
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const light = Math.random() > 0.48;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp outer white boundary lines + inner subtle shoulder tint
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(14, 0, 16, 512);
  ctx.fillRect(482, 0, 16, 512);

  // Bold dashed center racing line
  ctx.fillStyle = laneColor;
  for (let y = 18; y < 512; y += 128) {
    ctx.fillRect(249, y, 14, 72);
  }

  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 90);
}

export function createAsphaltRoughnessTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2600; i++) {
    const v = 135 + Math.floor(Math.random() * 95);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, false, 1, 90);
}

export function createCurbTexture(
  renderer: THREE.WebGLRenderer,
  colorA: string,
  colorB: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = colorB;
  ctx.fillRect(0, 128, 128, 128);
  // Subtle ribbed grip shading on curbs
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 0; y < 256; y += 16) {
    ctx.fillRect(0, y, 128, 4);
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 145);
}

export function createTerrainTexture(
  renderer: THREE.WebGLRenderer,
  baseHex: string,
  accentHex: string,
  isNight: boolean
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  if (isNight) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(244, 114, 182, 0.22)';
    for (let i = 0; i < 512; i += 128) {
      for (let j = 0; j < 512; j += 128) {
        ctx.fillRect(i + 26, j + 26, 10, 10);
      }
    }
  } else {
    ctx.fillStyle = accentHex;
    for (let i = 0; i < 800; i++) {
      ctx.globalAlpha = 0.14 + Math.random() * 0.2;
      const r = 4 + Math.random() * 16;
      ctx.beginPath();
      ctx.arc(Math.random() * 512, Math.random() * 512, r, 0, Math.PI * 2);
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
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.52, horizonHex);
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  if (isNight) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 95; i++) {
      ctx.globalAlpha = 0.35 + Math.random() * 0.65;
      ctx.fillRect(Math.random() * 64, Math.random() * 230, 1.5, 1.5);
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
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  if (isNight) {
    grad.addColorStop(0, 'rgba(244, 114, 182, 0.92)');
    grad.addColorStop(0.32, 'rgba(168, 85, 247, 0.45)');
    grad.addColorStop(0.65, 'rgba(34, 211, 238, 0.16)');
    grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
    grad.addColorStop(0.28, 'rgba(253, 224, 71, 0.42)');
    grad.addColorStop(0.62, 'rgba(251, 146, 60, 0.14)');
    grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSynthSunTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createLinearGradient(0, 8, 0, 248);
  grad.addColorStop(0, '#fef08a');
  grad.addColorStop(0.42, '#fb7185');
  grad.addColorStop(1, '#a855f7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Retro horizontal horizon scan slices on lower half
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) {
    const y = 136 + i * 19;
    const h = 3 + i * 2.2;
    ctx.fillRect(0, y, 256, h);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createOceanTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(125, 211, 252, 0.25)' : 'rgba(14, 116, 144, 0.28)';
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.beginPath();
    ctx.ellipse(x, y, 22 + Math.random() * 28, 4 + Math.random() * 5, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 24, 24);
}

export function createCyberWindowTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 14; y < 500; y += 26) {
    for (let x = 14; x < 242; x += 28) {
      if (Math.random() > 0.26) {
        const pick = Math.random();
        ctx.fillStyle = pick > 0.65 ? '#22d3ee' : pick > 0.3 ? '#f472b6' : '#fde047';
        ctx.fillRect(x, y, 16, 14);
      } else {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x, y, 16, 14);
      }
    }
  }
  return applyTextureDefaults(new THREE.CanvasTexture(canvas), renderer, true, 1, 2);
}

export function createChevronSignTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = '#facc15';
  for (let i = 0; i < 3; i++) {
    const ox = 42 + i * 68;
    ctx.beginPath();
    ctx.moveTo(ox, 24);
    ctx.lineTo(ox + 34, 64);
    ctx.lineTo(ox, 104);
    ctx.lineTo(ox - 18, 104);
    ctx.lineTo(ox + 16, 64);
    ctx.lineTo(ox - 18, 24);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = fgHex;
  ctx.font = 'italic 900 62px "Chakra Petch", Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createCheckerTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const size = 32;
  for (let y = 0; y < 128; y += size) {
    for (let x = 0; x < 256; x += size) {
      const dark = (x / size + y / size) % 2 === 0;
      ctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createBoostPadTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0c4a6e';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 14;
  ctx.strokeRect(8, 8, 240, 240);

  for (let i = 0; i < 3; i++) {
    const cy = 58 + i * 68;
    ctx.fillStyle = i === 1 ? '#fde047' : '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(48, cy + 28);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(208, cy + 28);
    ctx.lineTo(186, cy + 44);
    ctx.lineTo(128, cy + 8);
    ctx.lineTo(70, cy + 44);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createGantryBannerTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#090d16');
  grad.addColorStop(0.5, '#e10600');
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);

  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 0, 1024, 16);
  ctx.fillRect(0, 240, 1024, 16);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 108px "Chakra Petch", Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RACE NOW 3D', 512, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 20, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
