import * as THREE from 'three';
import type { DifficultyLevel, TrackDefinition, TrackObstacle } from '../types/game';
import {
  createAsphaltRoughnessTexture,
  createAsphaltTexture,
  createBoostPadTexture,
  createCheckerTexture,
  createChevronSignTexture,
  createCurbTexture,
  createCyberWindowTexture,
  createGantryBannerTexture,
  createOceanTexture,
  createSkyGradientTexture,
  createSponsorBoardTexture,
  createSunHaloTexture,
  createSynthSunTexture,
  createTerrainTexture,
} from './proceduralTextures';

export interface TrackFrame {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  curvature: number;
}

export interface BuiltTrackWorld {
  root: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  totalLength: number;
  roadWidth: number;
  boostPoints: number[];
  skyJumpPoints: number[];
  obstacles: TrackObstacle[];
  gantryOrigin: TrackFrame;
  countdownLamps: THREE.MeshStandardMaterial[];
  minimapPoints: { x: number; y: number }[];
  sampleFrame: (progress: number, out: TrackFrame) => void;
  worldPosAt: (progress: number, lateral: number, out: THREE.Vector3) => void;
  updateAtmosphere: (dt: number) => void;
  dispose: () => void;
}

const _worldUp = new THREE.Vector3(0, 1, 0);
const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

function makeRightHandedFrameMatrix(f: TrackFrame): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(f.right.clone().negate(), f.up, f.tangent);
}

const DIFF_RANK: Record<DifficultyLevel, number> = {
  normal: 0,
  hard: 1,
  pro: 2,
};

export function buildTrackWorld(
  track: TrackDefinition,
  difficulty: DifficultyLevel,
  renderer: THREE.WebGLRenderer,
  enableShadows: boolean
): BuiltTrackWorld {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();

  const pts = track.waypoints3D.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  const SAMPLES = 720;
  const frames: TrackFrame[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = i / SAMPLES;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, _worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
    frames.push({ pos, tangent, right, up, curvature: 0 });
  }
  for (let i = 0; i < SAMPLES; i++) {
    const prev = frames[(i - 1 + SAMPLES) % SAMPLES];
    const next = frames[(i + 1) % SAMPLES];
    const dTan = next.tangent.clone().sub(prev.tangent);
    frames[i].curvature = dTan.dot(frames[i].right) * 14;
  }

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  frames.forEach((f) => {
    if (f.pos.x < minX) minX = f.pos.x;
    if (f.pos.x > maxX) maxX = f.pos.x;
    if (f.pos.z < minZ) minZ = f.pos.z;
    if (f.pos.z > maxZ) maxZ = f.pos.z;
  });
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const minimapPoints = frames
    .filter((_, idx) => idx % 6 === 0)
    .map((f) => ({
      x: (f.pos.x - minX) / span,
      y: (f.pos.z - minZ) / span,
    }));

  const halfW = track.roadWidth * 0.5;

  // Counter-clockwise (+Y upward normal) continuous 3D ribbon builder
  const buildRibbonGeo = (
    offsetStart: number,
    offsetEnd: number,
    yLiftStart: number,
    yLiftEnd: number = yLiftStart,
    bankFactor = 0.08
  ): THREE.BufferGeometry => {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= SAMPLES; i++) {
      const f = frames[i % SAMPLES];
      const v = i / SAMPLES;
      const bankY = Math.max(-0.55, Math.min(0.55, f.curvature * bankFactor));

      const leftPos = f.pos
        .clone()
        .addScaledVector(f.right, offsetStart)
        .addScaledVector(f.up, yLiftStart - bankY * (offsetStart / halfW));
      const rightPos = f.pos
        .clone()
        .addScaledVector(f.right, offsetEnd)
        .addScaledVector(f.up, yLiftEnd - bankY * (offsetEnd / halfW));

      positions.push(leftPos.x, leftPos.y, leftPos.z);
      positions.push(rightPos.x, rightPos.y, rightPos.z);
      normals.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
      uvs.push(0, v, 1, v);

      if (i < SAMPLES) {
        const base = i * 2;
        // CCW winding from above (+Y): (base -> base+1 -> base+2) and (base+1 -> base+3 -> base+2)
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    disposables.push(geo);
    return geo;
  };

  // 0. 3D Gradient Sky Dome + Glowing Sun / Cyber Moon + Drifting Puffy Clouds
  const skyTex = createSkyGradientTexture(track.theme.skyTop, track.theme.skyHorizon, track.theme.night);
  const skyGeo = new THREE.SphereGeometry(680, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  disposables.push(skyTex, skyGeo, skyMat);
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.position.set(45, 0, 95);
  root.add(skyDome);

  const sunHaloTex = createSunHaloTexture(track.theme.night);
  const sunGeo = new THREE.CircleGeometry(track.theme.night ? 44 : 34, 32);
  const sunMat = track.theme.night
    ? new THREE.MeshBasicMaterial({
        map: createSynthSunTexture(),
        transparent: true,
        fog: false,
        depthWrite: false,
      })
    : new THREE.MeshBasicMaterial({
        color: 0xfffbeb,
        fog: false,
      });
  if (sunMat.map) disposables.push(sunMat.map);
  const haloGeo = new THREE.PlaneGeometry(185, 185);
  const haloMat = new THREE.MeshBasicMaterial({
    map: sunHaloTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  disposables.push(sunHaloTex, sunGeo, sunMat, haloGeo, haloMat);

  const sunGroup = new THREE.Group();
  sunGroup.position.set(240, track.theme.night ? 92 : 124, -280);
  sunGroup.lookAt(45, 0, 95);
  const sunHaloMesh = new THREE.Mesh(haloGeo, haloMat);
  sunHaloMesh.position.z = -1.5;
  const sunDisc = new THREE.Mesh(sunGeo, sunMat);
  sunGroup.add(sunHaloMesh, sunDisc);
  root.add(sunGroup);

  // Drifting 3D stylized cloud puffs
  const cloudGroup = new THREE.Group();
  const cloudPuffGeo = new THREE.DodecahedronGeometry(9, 1);
  cloudPuffGeo.scale(1.6, 0.55, 1.1);
  const cloudMat = new THREE.MeshBasicMaterial({
    color: track.theme.night ? 0x3b0764 : 0xffffff,
    transparent: true,
    opacity: track.theme.night ? 0.35 : 0.85,
    fog: false,
  });
  disposables.push(cloudPuffGeo, cloudMat);
  const cloudInst = new THREE.InstancedMesh(cloudPuffGeo, cloudMat, 28);
  for (let i = 0; i < 28; i++) {
    const ang = (i / 28) * Math.PI * 2;
    const rad = 290 + (i % 4) * 55;
    _dummy.position.set(45 + Math.cos(ang) * rad, 85 + (i % 3) * 18, 95 + Math.sin(ang) * rad);
    _dummy.rotation.set(0, ang, 0);
    _dummy.scale.setScalar(0.85 + (i % 3) * 0.35);
    _dummy.updateMatrix();
    cloudInst.setMatrixAt(i, _dummy.matrix);
  }
  cloudInst.computeBoundingSphere();
  cloudGroup.add(cloudInst);
  cloudGroup.position.set(45, 0, 95);
  root.add(cloudGroup);

  // 1. Solid 3D Viaduct Under-Deck Box Girder & Side Fascia Walls (gives skyways real structural depth)
  const deckMat = new THREE.MeshStandardMaterial({
    color: track.theme.night ? 0x1e293b : 0x475569,
    roughness: 0.78,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const underDeckMat = new THREE.MeshStandardMaterial({
    color: track.theme.night ? 0x0f172a : 0x334155,
    roughness: 0.85,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  disposables.push(deckMat, underDeckMat);

  const underDeckGeo = buildRibbonGeo(-halfW - 1.68, halfW + 1.68, -0.88, -0.88, 0.04);
  const leftFasciaGeo = buildRibbonGeo(-halfW - 1.68, -halfW - 1.52, -0.88, 0.16, 0.06);
  const rightFasciaGeo = buildRibbonGeo(halfW + 1.52, halfW + 1.68, 0.16, -0.88, 0.06);

  const underDeckMesh = new THREE.Mesh(underDeckGeo, underDeckMat);
  const leftFasciaMesh = new THREE.Mesh(leftFasciaGeo, deckMat);
  const rightFasciaMesh = new THREE.Mesh(rightFasciaGeo, deckMat);
  underDeckMesh.receiveShadow = enableShadows;
  root.add(underDeckMesh, leftFasciaMesh, rightFasciaMesh);

  if (track.theme.night) {
    const bellyNeonMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
      side: THREE.DoubleSide,
    });
    disposables.push(bellyNeonMat);
    const bellySpine = new THREE.Mesh(buildRibbonGeo(-0.7, 0.7, -0.94, -0.94, 0.02), bellyNeonMat);
    root.add(bellySpine);
  }

  // 2. Main 3D Asphalt Road Ribbon (CCW normals facing +Y)
  const roadTex = createAsphaltTexture(renderer, track.theme.roadColor, track.accent);
  const roadRoughTex = createAsphaltRoughnessTexture(renderer);
  disposables.push(roadTex, roadRoughTex);

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughnessMap: roadRoughTex,
    roughness: track.theme.night ? 0.42 : 0.56,
    metalness: track.theme.night ? 0.28 : 0.16,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(roadMat);
  const roadMesh = new THREE.Mesh(buildRibbonGeo(-halfW, halfW, 0.04, 0.04), roadMat);
  roadMesh.receiveShadow = enableShadows;
  root.add(roadMesh);

  // 3. Raised 3D Candy-Stripe Kerbs (sloped 0.06 -> 0.16m for crisp 3D edge)
  const curbTex = createCurbTexture(renderer, track.theme.curbA, track.theme.curbB);
  disposables.push(curbTex);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.52,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  disposables.push(curbMat);
  const leftCurb = new THREE.Mesh(buildRibbonGeo(-halfW - 1.55, -halfW + 0.05, 0.16, 0.06), curbMat);
  const rightCurb = new THREE.Mesh(buildRibbonGeo(halfW - 0.05, halfW + 1.55, 0.06, 0.16), curbMat);
  leftCurb.receiveShadow = enableShadows;
  rightCurb.receiveShadow = enableShadows;
  root.add(leftCurb, rightCurb);

  // Continuous Neon Edge Strips on Cyber Tokyo Night
  if (track.theme.night) {
    const cyanEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.0,
      side: THREE.DoubleSide,
    });
    const pinkEdgeMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xec4899,
      emissiveIntensity: 2.0,
      side: THREE.DoubleSide,
    });
    disposables.push(cyanEdgeMat, pinkEdgeMat);
    const leftNeon = new THREE.Mesh(buildRibbonGeo(-halfW - 1.8, -halfW - 1.55, 0.22, 0.22), cyanEdgeMat);
    const rightNeon = new THREE.Mesh(buildRibbonGeo(halfW + 1.55, halfW + 1.8, 0.22, 0.22), pinkEdgeMat);
    root.add(leftNeon, rightNeon);
  }

  // 3b. Skyway Support Viaduct Piers + Elevated Safety Guardrails + Aerial Sky-Gates (y > 4.2m)
  const isClearOfRoad = (pt: THREE.Vector3, minClearance: number): boolean => {
    for (let j = 0; j < SAMPLES; j += 6) {
      const fCheck = frames[j];
      if (Math.abs(fCheck.pos.y - pt.y) > 9) continue;
      if (pt.distanceToSquared(fCheck.pos) < minClearance * minClearance) return false;
    }
    return true;
  };

  const skyPierFrames: TrackFrame[] = [];
  for (let i = 10; i < SAMPLES - 10; i += 18) {
    const f = frames[i];
    if (f.pos.y > 4.2) {
      skyPierFrames.push(f);
    }
  }
  if (skyPierFrames.length > 0) {
    const colGeo = new THREE.CylinderGeometry(0.65, 0.92, 1, 10);
    colGeo.translate(0, 0.5, 0);
    const capGeo = new THREE.BoxGeometry(track.roadWidth + 1.4, 0.95, 1.55);
    const collarGeo = new THREE.BoxGeometry(track.roadWidth + 1.75, 0.26, 1.7);

    const pierMat = new THREE.MeshStandardMaterial({
      color: track.theme.night ? 0x334155 : 0xcbd5e1,
      roughness: 0.72,
      metalness: 0.24,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: track.accent,
      emissive: new THREE.Color(track.accent),
      emissiveIntensity: track.theme.night ? 1.5 : 0.4,
      roughness: 0.3,
    });
    disposables.push(colGeo, capGeo, collarGeo, pierMat, collarMat);

    const pierCols = new THREE.InstancedMesh(colGeo, pierMat, skyPierFrames.length * 2);
    const pierCaps = new THREE.InstancedMesh(capGeo, pierMat, skyPierFrames.length);
    const pierCollars = new THREE.InstancedMesh(collarGeo, collarMat, skyPierFrames.length);
    pierCols.castShadow = enableShadows;

    skyPierFrames.forEach((f, idx) => {
      const groundY = -2.4;
      const topY = f.pos.y - 0.85;
      const pierH = Math.max(1.5, topY - groundY);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);

      [-halfW * 0.62, halfW * 0.62].forEach((sideOffset, sIdx) => {
        const colPos = f.pos.clone().addScaledVector(f.right, sideOffset);
        _dummy.position.set(colPos.x, groundY, colPos.z);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(1, pierH, 1);
        _dummy.updateMatrix();
        pierCols.setMatrixAt(idx * 2 + sIdx, _dummy.matrix);
      });

      _dummy.position.set(f.pos.x, topY - 0.38, f.pos.z);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      pierCaps.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(f.pos.x, topY - 0.92, f.pos.z);
      _dummy.updateMatrix();
      pierCollars.setMatrixAt(idx, _dummy.matrix);
    });
    pierCols.computeBoundingSphere();
    pierCaps.computeBoundingSphere();
    pierCollars.computeBoundingSphere();
    root.add(pierCols, pierCaps, pierCollars);
  }

  // Elevated Skyway Guardrail Posts + Glowing Top Rails (where y > 4.2m)
  const skyRailSegments: { pos: THREE.Vector3; quat: THREE.Quaternion; len: number; side: number }[] = [];
  const tempMat = new THREE.Matrix4();
  for (let i = 0; i < SAMPLES; i += 2) {
    const f = frames[i];
    const fNext = frames[(i + 2) % SAMPLES];
    if (f.pos.y > 4.2 || fNext.pos.y > 4.2) {
      const m = makeRightHandedFrameMatrix(f);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      const segLen = f.pos.distanceTo(fNext.pos) * 1.05;
      [-1, 1].forEach((side) => {
        const mid = f.pos
          .clone()
          .lerp(fNext.pos, 0.5)
          .addScaledVector(f.right, side * (halfW + 1.52))
          .addScaledVector(f.up, 0.72);
        skyRailSegments.push({ pos: mid, quat: q, len: segLen, side });
      });
    }
  }
  if (skyRailSegments.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.16, 1.05, 0.16);
    const barGeo = new THREE.BoxGeometry(0.14, 0.14, 1);
    const skyPostMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.75,
      roughness: 0.25,
    });
    const skyRailMat = new THREE.MeshStandardMaterial({
      color: track.accent,
      emissive: new THREE.Color(track.accent),
      emissiveIntensity: track.theme.night ? 1.85 : 0.75,
      roughness: 0.2,
    });
    disposables.push(postGeo, barGeo, skyPostMat, skyRailMat);

    const railPosts = new THREE.InstancedMesh(postGeo, skyPostMat, skyRailSegments.length);
    const railBars = new THREE.InstancedMesh(barGeo, skyRailMat, skyRailSegments.length);
    skyRailSegments.forEach((seg, idx) => {
      _dummy.position.copy(seg.pos).add(new THREE.Vector3(0, -0.18, 0));
      _dummy.quaternion.copy(seg.quat);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      railPosts.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.copy(seg.pos).add(new THREE.Vector3(0, 0.28, 0));
      _dummy.scale.set(1, 1, seg.len);
      _dummy.updateMatrix();
      railBars.setMatrixAt(idx, _dummy.matrix);
    });
    railPosts.computeBoundingSphere();
    railBars.computeBoundingSphere();
    root.add(railPosts, railBars);
  }
  void tempMat;

  // Aerial Skyway Hologram Gates along high-altitude flyovers (y > 14m)
  const highSkyIndices: number[] = [];
  for (let i = 30; i < SAMPLES - 30; i += 88) {
    if (frames[i].pos.y > 14.0) highSkyIndices.push(i);
  }
  if (highSkyIndices.length > 0) {
    const ringGeo = new THREE.TorusGeometry(halfW + 2.4, 0.34, 8, 28, Math.PI * 1.12);
    const ringMat = new THREE.MeshStandardMaterial({
      color: track.accent,
      emissive: new THREE.Color(track.accent),
      emissiveIntensity: track.theme.night ? 2.2 : 1.15,
      roughness: 0.2,
    });
    const ringInnerMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const pylonGeo = new THREE.BoxGeometry(0.45, 5.2, 0.45);
    disposables.push(ringGeo, ringMat, ringInnerMat, pylonGeo);

    highSkyIndices.forEach((fIdx, gIdx) => {
      const fa = frames[fIdx];
      const gateGroup = new THREE.Group();
      gateGroup.position.copy(fa.pos);
      gateGroup.quaternion.setFromRotationMatrix(makeRightHandedFrameMatrix(fa));

      const arc = new THREE.Mesh(ringGeo, gIdx % 2 === 0 ? ringMat : ringInnerMat);
      arc.rotation.z = -Math.PI * 0.06;
      arc.position.y = 0.6;
      gateGroup.add(arc);

      [-halfW - 2.1, halfW + 2.1].forEach((px) => {
        const py = new THREE.Mesh(pylonGeo, ringMat);
        py.position.set(px, 2.5, 0);
        gateGroup.add(py);
      });
      root.add(gateGroup);
    });
  }

  // 3c. Iconic Cable-Stayed Suspension Sky-Bridge Tower at the track's highest skyway peak
  let peakIdx = 0;
  let peakY = -Infinity;
  for (let i = 30; i < SAMPLES - 30; i++) {
    if (frames[i].pos.y > peakY) {
      peakY = frames[i].pos.y;
      peakIdx = i;
    }
  }
  const fPeak = frames[peakIdx];
  if (fPeak && fPeak.pos.y > 16) {
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.copy(fPeak.pos);
    bridgeGroup.quaternion.setFromRotationMatrix(makeRightHandedFrameMatrix(fPeak));

    const towerMat = new THREE.MeshStandardMaterial({
      color: track.theme.night ? 0x1e293b : 0xf1f5f9,
      metalness: 0.55,
      roughness: 0.28,
    });
    const accentGlowMat = new THREE.MeshStandardMaterial({
      color: track.accent,
      emissive: new THREE.Color(track.accent),
      emissiveIntensity: track.theme.night ? 2.4 : 1.0,
      roughness: 0.2,
    });
    const cableMat = new THREE.MeshStandardMaterial({
      color: track.theme.night ? 0x7dd3fc : 0xe2e8f0,
      emissive: new THREE.Color(track.theme.night ? 0x0ea5e9 : 0x000000),
      emissiveIntensity: track.theme.night ? 0.85 : 0,
      metalness: 0.85,
      roughness: 0.25,
    });
    const pylonH = 38;
    const pylonShaftGeo = new THREE.BoxGeometry(1.45, pylonH, 1.85);
    const pylonCapGeo = new THREE.BoxGeometry(track.roadWidth + 5.6, 1.4, 1.5);
    const pylonBeaconGeo = new THREE.SphereGeometry(0.75, 12, 10);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xfacc15,
      emissiveIntensity: 2.5,
    });
    disposables.push(towerMat, accentGlowMat, cableMat, pylonShaftGeo, pylonCapGeo, pylonBeaconGeo, beaconMat);

    [-halfW - 2.35, halfW + 2.35].forEach((px) => {
      const shaft = new THREE.Mesh(pylonShaftGeo, towerMat);
      shaft.position.set(px, pylonH * 0.5 - 1.2, 0);
      bridgeGroup.add(shaft);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, pylonH - 2, 0.3), accentGlowMat);
      stripe.position.set(px + (px > 0 ? -0.78 : 0.78), pylonH * 0.5 - 1.0, 0);
      disposables.push(stripe.geometry);
      bridgeGroup.add(stripe);

      const beacon = new THREE.Mesh(pylonBeaconGeo, beaconMat);
      beacon.position.set(px, pylonH - 0.5, 0);
      bridgeGroup.add(beacon);

      // Fanned steel stay cables connecting pylon top down to deck edges forward & back
      [-26, -18, -11, 11, 18, 26].forEach((cz) => {
        const start = new THREE.Vector3(px, pylonH - 5.2, 0);
        const end = new THREE.Vector3(px > 0 ? halfW + 1.5 : -halfW - 1.5, 0.4, cz);
        const delta = end.clone().sub(start);
        const len = delta.length();
        const cableGeo = new THREE.CylinderGeometry(0.09, 0.09, len, 6);
        disposables.push(cableGeo);
        const cable = new THREE.Mesh(cableGeo, cableMat);
        cable.position.copy(start).addScaledVector(delta, 0.5);
        cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
        bridgeGroup.add(cable);
      });
    });

    const upperBeam = new THREE.Mesh(pylonCapGeo, accentGlowMat);
    upperBeam.position.set(0, pylonH - 6.5, 0);
    const midBeam = new THREE.Mesh(pylonCapGeo, towerMat);
    midBeam.position.set(0, 18, 0);
    bridgeGroup.add(upperBeam, midBeam);
    root.add(bridgeGroup);
  }

  // 4. Outer Track Safety Barriers along sharp corners (InstancedMesh)
  const barrierPositions: { pos: THREE.Vector3; rotY: number }[] = [];
  for (let i = 0; i < SAMPLES; i += 3) {
    const f = frames[i];
    if (Math.abs(f.curvature) > 0.3) {
      const outerSide = f.curvature > 0 ? -1 : 1;
      const p = f.pos.clone().addScaledVector(f.right, outerSide * (halfW + 2.35));
      p.y += 0.52;
      barrierPositions.push({
        pos: p,
        rotY: Math.atan2(f.tangent.x, f.tangent.z),
      });
    }
  }
  if (barrierPositions.length > 0) {
    const railGeo = new THREE.BoxGeometry(0.48, 1.05, 2.35);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: track.theme.night ? 0x164e63 : 0x000000,
      emissiveIntensity: track.theme.night ? 0.5 : 0,
      roughness: 0.4,
      metalness: 0.35,
    });
    disposables.push(railGeo, railMat);
    const barrierInst = new THREE.InstancedMesh(railGeo, railMat, barrierPositions.length);
    barrierPositions.forEach((b, idx) => {
      _dummy.position.copy(b.pos);
      _dummy.rotation.set(0, b.rotY, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      barrierInst.setMatrixAt(idx, _dummy.matrix);
      _col.set(idx % 2 === 0 ? track.theme.curbA : track.theme.curbB);
      barrierInst.setColorAt(idx, _col);
    });
    if (barrierInst.instanceColor) barrierInst.instanceColor.needsUpdate = true;
    barrierInst.computeBoundingSphere();
    root.add(barrierInst);
  }

  // 5. Natural Terrain + Track-Specific Landmarks
  const terrainTex = createTerrainTexture(
    renderer,
    track.theme.groundColor,
    track.theme.groundAccent,
    track.theme.night
  );
  disposables.push(terrainTex);
  const terrainGeo = new THREE.PlaneGeometry(1400, 1400, 72, 72);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    const dist = Math.hypot(vx - 45, vz - 95);
    if (track.id === 'city') {
      const shoreDrop = dist > 230 ? -Math.min(6.0, (dist - 230) * 0.14) : -0.8;
      tPos.setY(i, shoreDrop + Math.sin(vx * 0.025) * 0.55);
    } else {
      const outerRim = Math.max(0, (dist - 220) * 0.11);
      const gentleHill = Math.sin(vx * 0.02) * Math.cos(vz * 0.02) * 3.8;
      tPos.setY(i, -1.7 + outerRim + (dist > 210 ? gentleHill : -0.7));
    }
  }
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  disposables.push(terrainMat);
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = enableShadows;
  root.add(terrainMesh);

  let oceanTex: THREE.CanvasTexture | null = null;

  if (track.id === 'city') {
    // Golden Sand Shoreline Ring + Animated Shimmering Ocean
    const beachGeo = new THREE.RingGeometry(215, 255, 48);
    beachGeo.rotateX(-Math.PI / 2);
    const beachMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.95 });
    disposables.push(beachGeo, beachMat);
    const beach = new THREE.Mesh(beachGeo, beachMat);
    beach.position.set(45, -1.6, 95);
    root.add(beach);

    oceanTex = createOceanTexture(renderer);
    disposables.push(oceanTex);
    const oceanGeo = new THREE.PlaneGeometry(1650, 1650);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshPhysicalMaterial({
      map: oceanTex,
      color: 0x0ea5e9,
      roughness: 0.16,
      metalness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.14,
    });
    disposables.push(oceanGeo, oceanMat);
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = -2.35;
    root.add(ocean);

    // Coastal Lighthouse overlooking final turn
    const lhGroup = new THREE.Group();
    const lhBase = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 4.8, 22, 16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 })
    );
    lhBase.position.y = 11;
    const lhStripe = new THREE.Mesh(
      new THREE.CylinderGeometry(3.75, 4.1, 6.2, 16),
      new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.45 })
    );
    lhStripe.position.y = 11;
    const lhBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.6, 3.8, 16),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 2.3 })
    );
    lhBeacon.position.y = 23.8;
    const lhRoof = new THREE.Mesh(
      new THREE.ConeGeometry(3.6, 3.8, 16),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
    );
    lhRoof.position.y = 27.5;
    disposables.push(
      lhBase.geometry,
      lhBase.material,
      lhStripe.geometry,
      lhStripe.material,
      lhBeacon.geometry,
      lhBeacon.material,
      lhRoof.geometry,
      lhRoof.material
    );
    lhGroup.add(lhBase, lhStripe, lhBeacon, lhRoof);
    // Rotating volumetric lighthouse light beam
    const lhBeamPivot = new THREE.Group();
    lhBeamPivot.position.y = 23.8;
    const lhBeamGeo = new THREE.ConeGeometry(8.5, 68, 16, 1, true);
    lhBeamGeo.rotateX(Math.PI / 2);
    lhBeamGeo.translate(0, 0, 34);
    const lhBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(lhBeamGeo, lhBeamMat);
    const lhBeam1 = new THREE.Mesh(lhBeamGeo, lhBeamMat);
    const lhBeam2 = new THREE.Mesh(lhBeamGeo, lhBeamMat);
    lhBeam2.rotation.y = Math.PI;
    lhBeamPivot.add(lhBeam1, lhBeam2);
    lhGroup.add(lhBeamPivot);
    lhGroup.userData.beamPivot = lhBeamPivot;
    lhGroup.position.set(170, -1, 210);
    root.add(lhGroup);
    root.userData.lighthouse = lhGroup;
  } else if (track.id === 'desert') {
    // 3-Tier Stratified Monument Valley Mesas
    const mesaBaseGeo = new THREE.CylinderGeometry(18, 26, 14, 7);
    const mesaMidGeo = new THREE.CylinderGeometry(12, 17, 14, 7);
    const mesaTopGeo = new THREE.CylinderGeometry(8, 11, 10, 7);
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.9, flatShading: true });
    const mesaBandMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.9, flatShading: true });
    disposables.push(mesaBaseGeo, mesaMidGeo, mesaTopGeo, mesaMat, mesaBandMat);

    const mesaBaseInst = new THREE.InstancedMesh(mesaBaseGeo, mesaMat, 20);
    const mesaMidInst = new THREE.InstancedMesh(mesaMidGeo, mesaBandMat, 20);
    const mesaTopInst = new THREE.InstancedMesh(mesaTopGeo, mesaMat, 20);

    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const rad = 260 + (i % 3) * 52;
      const scaleH = 0.8 + (i % 4) * 0.45;
      const cx = 45 + Math.cos(ang) * rad;
      const cz = 95 + Math.sin(ang) * rad;

      _dummy.position.set(cx, 5 * scaleH, cz);
      _dummy.rotation.set(0, ang, 0);
      _dummy.scale.set(1.1, scaleH, 1.0);
      _dummy.updateMatrix();
      mesaBaseInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(cx, 17 * scaleH, cz);
      _dummy.updateMatrix();
      mesaMidInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(cx, 28 * scaleH, cz);
      _dummy.updateMatrix();
      mesaTopInst.setMatrixAt(i, _dummy.matrix);
    }
    mesaBaseInst.computeBoundingSphere();
    mesaMidInst.computeBoundingSphere();
    mesaTopInst.computeBoundingSphere();
    root.add(mesaBaseInst, mesaMidInst, mesaTopInst);

    // Natural Canyon Rock Archway spanning the road
    const fArch = frames[Math.floor(0.46 * SAMPLES)];
    const archGroup = new THREE.Group();
    const archMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.94, flatShading: true });
    const archGeo = new THREE.TorusGeometry(halfW + 3.8, 3.0, 8, 20, Math.PI);
    disposables.push(archMat, archGeo);
    const archMesh = new THREE.Mesh(archGeo, archMat);
    const mArch = makeRightHandedFrameMatrix(fArch);
    archGroup.position.copy(fArch.pos);
    archGroup.quaternion.setFromRotationMatrix(mArch);
    archMesh.position.y = -0.5;
    archGroup.add(archMesh);
    root.add(archGroup);
  } else {
    // Cyber Tokyo Skyscrapers + 4 Neon Light Tunnel Arches
    const winTex = createCyberWindowTexture(renderer);
    const towerGeo = new THREE.BoxGeometry(19, 1, 19);
    towerGeo.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshStandardMaterial({
      map: winTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: winTex,
      emissiveIntensity: 1.0,
      roughness: 0.35,
      metalness: 0.4,
    });
    disposables.push(winTex, towerGeo, towerMat);
    const towerInst = new THREE.InstancedMesh(towerGeo, towerMat, 36);
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const rad = 248 + (i % 4) * 42;
      const h = 48 + ((i * 31) % 94);
      _dummy.position.set(45 + Math.cos(ang) * rad, -2, 95 + Math.sin(ang) * rad);
      _dummy.rotation.set(0, ang, 0);
      _dummy.scale.set(1 + (i % 2) * 0.3, h, 1 + ((i + 1) % 2) * 0.3);
      _dummy.updateMatrix();
      towerInst.setMatrixAt(i, _dummy.matrix);
    }
    towerInst.computeBoundingSphere();
    root.add(towerInst);

    // Rooftop Neon Beacon Spires & Sky-Searchlight Beams on Cyber Tokyo skyline
    const beamColGeo = new THREE.CylinderGeometry(0.45, 3.8, 165, 10, 1, true);
    beamColGeo.translate(0, 82.5, 0);
    const beamCyanMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamPinkMat = new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(beamColGeo, beamCyanMat, beamPinkMat);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      const rad = 255;
      const beam = new THREE.Mesh(beamColGeo, i % 2 === 0 ? beamCyanMat : beamPinkMat);
      beam.position.set(45 + Math.cos(ang) * rad, 30, 95 + Math.sin(ang) * rad);
      beam.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.12;
      root.add(beam);
    }

    const neonArchGeo = new THREE.TorusGeometry(halfW + 2.0, 0.38, 8, 24, Math.PI);
    const neonCyanMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.3,
    });
    const neonPinkMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xec4899,
      emissiveIntensity: 2.3,
    });
    disposables.push(neonArchGeo, neonCyanMat, neonPinkMat);
    [0.18, 0.21, 0.66, 0.69].forEach((p, idx) => {
      const fa = frames[Math.floor(p * SAMPLES)];
      const arch = new THREE.Mesh(neonArchGeo, idx % 2 === 0 ? neonCyanMat : neonPinkMat);
      const m = makeRightHandedFrameMatrix(fa);
      arch.position.copy(fa.pos);
      arch.quaternion.setFromRotationMatrix(m);
      root.add(arch);
    });
  }

  // 6. Trackside Spectator Grandstand + Sponsor Billboards
  const fStart = frames[28];
  const standGroup = new THREE.Group();
  const standM = makeRightHandedFrameMatrix(fStart);
  standGroup.position.copy(fStart.pos).addScaledVector(fStart.right, -(halfW + 10.5));
  standGroup.quaternion.setFromRotationMatrix(standM);

  const standBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const standTierMat = new THREE.MeshStandardMaterial({ color: track.accent, roughness: 0.45 });
  const standRoofMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.35 });
  disposables.push(standBaseMat, standTierMat, standRoofMat);

  for (let tier = 0; tier < 3; tier++) {
    const tierGeo = new THREE.BoxGeometry(2.5, 1.5, 32);
    disposables.push(tierGeo);
    const step = new THREE.Mesh(tierGeo, tier === 1 ? standTierMat : standBaseMat);
    step.position.set(-tier * 2.2, 0.75 + tier * 1.3, 0);
    step.castShadow = enableShadows;
    standGroup.add(step);
  }
  const roofGeo = new THREE.BoxGeometry(8.8, 0.45, 33);
  disposables.push(roofGeo);
  const roof = new THREE.Mesh(roofGeo, standRoofMat);
  roof.position.set(-2.5, 7.2, 0);
  roof.rotation.z = -0.15;
  standGroup.add(roof);
  root.add(standGroup);

  // Trackside Sponsor Billboards
  const sponsorConfigs = [
    { prog: 0.08, side: 1, label: 'APEX GP', bg: '#0f172a', fg: '#38bdf8' },
    { prog: 0.34, side: -1, label: 'RACE NOW', bg: '#b91c1c', fg: '#fde047' },
    { prog: 0.58, side: 1, label: 'TURBO F1', bg: '#0c4a6e', fg: '#f8fafc' },
    { prog: 0.82, side: -1, label: 'NITRO 3D', bg: '#3b0764', fg: '#f472b6' },
  ];
  const boardPostGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.8, 8);
  const boardPostMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 });
  const boardPanelGeo = new THREE.BoxGeometry(7.2, 1.8, 0.22);
  disposables.push(boardPostGeo, boardPostMat, boardPanelGeo);

  sponsorConfigs.forEach((sp) => {
    const fs = frames[Math.floor(sp.prog * SAMPLES)];
    const tex = createSponsorBoardTexture(renderer, sp.label, sp.bg, sp.fg);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
    disposables.push(tex, mat);

    const g = new THREE.Group();
    const m = makeRightHandedFrameMatrix(fs);
    g.position.copy(fs.pos).addScaledVector(fs.right, sp.side * (halfW + 4.5));
    g.quaternion.setFromRotationMatrix(m);
    g.rotateY(sp.side * Math.PI * 0.44);

    const panel = new THREE.Mesh(boardPanelGeo, mat);
    panel.position.y = 2.0;
    const p1 = new THREE.Mesh(boardPostGeo, boardPostMat);
    p1.position.set(-2.6, 1.4, 0);
    const p2 = new THREE.Mesh(boardPostGeo, boardPostMat);
    p2.position.set(2.6, 1.4, 0);
    g.add(panel, p1, p2);
    root.add(g);
  });

  // 7. Start/Finish Line + Starting Grid Markings + 3D Overhead Gantry Arch
  const f0 = frames[0];
  const checkerTex = createCheckerTexture(renderer);
  disposables.push(checkerTex);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: checkerTex,
    roughness: 0.42,
    metalness: 0.08,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposables.push(checkerMat);
  const checkerGeo = new THREE.PlaneGeometry(track.roadWidth - 0.4, 5.0);
  checkerGeo.rotateX(-Math.PI / 2);
  disposables.push(checkerGeo);
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);

  // High-visibility red/gold finish border strips framing the checkered line
  const borderStripGeo = new THREE.PlaneGeometry(track.roadWidth - 0.2, 0.52);
  borderStripGeo.rotateX(-Math.PI / 2);
  const borderStripMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xeab308,
    emissiveIntensity: 0.65,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposables.push(borderStripGeo, borderStripMat);

  const gantryGroup = new THREE.Group();
  const basisMat = makeRightHandedFrameMatrix(f0);
  gantryGroup.position.copy(f0.pos);
  gantryGroup.quaternion.setFromRotationMatrix(basisMat);

  checkerMesh.position.set(0, 0.11, 0);
  gantryGroup.add(checkerMesh);

  [-2.7, 2.7].forEach((bz) => {
    const strip = new THREE.Mesh(borderStripGeo, borderStripMat);
    strip.position.set(0, 0.115, bz);
    gantryGroup.add(strip);
  });

  // Starting Grid White Painted Boxes behind the start line (-Z local)
  const gridLineMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const gridFrontGeo = new THREE.PlaneGeometry(2.4, 0.28);
  gridFrontGeo.rotateX(-Math.PI / 2);
  const gridSideGeo = new THREE.PlaneGeometry(0.24, 2.3);
  gridSideGeo.rotateX(-Math.PI / 2);
  disposables.push(gridLineMat, gridFrontGeo, gridSideGeo);

  [
    { x: 0, z: -6.8 },
    { x: -2.8, z: -11.5 },
    { x: 2.8, z: -16.5 },
    { x: -2.8, z: -21.5 },
  ].forEach((slot) => {
    const front = new THREE.Mesh(gridFrontGeo, gridLineMat);
    front.position.set(slot.x, 0.11, slot.z);
    const leftS = new THREE.Mesh(gridSideGeo, gridLineMat);
    leftS.position.set(slot.x - 1.1, 0.11, slot.z - 1.05);
    const rightS = new THREE.Mesh(gridSideGeo, gridLineMat);
    rightS.position.set(slot.x + 1.1, 0.11, slot.z - 1.05);
    gantryGroup.add(front, leftS, rightS);
  });

  const pillarGeo = new THREE.CylinderGeometry(0.5, 0.62, 8.8, 12);
  const gantrySteelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.22 });
  const pillarLightGeo = new THREE.BoxGeometry(0.32, 6.2, 0.32);
  const pillarLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const bannerTex = createGantryBannerTexture(renderer);
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.38 });
  const bannerGeo = new THREE.BoxGeometry(track.roadWidth + 3.2, 2.5, 0.85);
  const podGeo = new THREE.BoxGeometry(5.6, 1.3, 0.72);
  const podMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.4 });
  disposables.push(
    pillarGeo,
    gantrySteelMat,
    pillarLightGeo,
    pillarLightMat,
    bannerTex,
    bannerMat,
    bannerGeo,
    podGeo,
    podMat
  );

  [-halfW - 1.35, halfW + 1.35].forEach((px) => {
    const pillar = new THREE.Mesh(pillarGeo, gantrySteelMat);
    pillar.position.set(px, 4.4, 0);
    pillar.castShadow = enableShadows;
    gantryGroup.add(pillar);

    const pLight = new THREE.Mesh(pillarLightGeo, pillarLightMat);
    pLight.position.set(px + (px > 0 ? -0.45 : 0.45), 3.6, 0);
    gantryGroup.add(pLight);
  });

  const gantryTop = new THREE.Mesh(bannerGeo, bannerMat);
  gantryTop.position.set(0, 8.0, 0);
  gantryTop.castShadow = enableShadows;
  gantryGroup.add(gantryTop);

  const signalPod = new THREE.Mesh(podGeo, podMat);
  signalPod.position.set(0, 6.0, 0);
  gantryGroup.add(signalPod);

  const countdownLamps: THREE.MeshStandardMaterial[] = [];
  const lampGeo = new THREE.SphereGeometry(0.42, 14, 12);
  disposables.push(lampGeo);
  [-1.7, 0, 1.7].forEach((lx) => {
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0x111827,
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });
    disposables.push(lMat);
    // Place lamps on both faces (-Z toward grid/approaching racers and +Z forward)
    [-0.42, 0.42].forEach((lz) => {
      const lamp = new THREE.Mesh(lampGeo, lMat);
      lamp.position.set(lx, 6.0, lz);
      gantryGroup.add(lamp);
    });
    countdownLamps.push(lMat);
  });
  root.add(gantryGroup);

  // 8. Glowing 3D Boost Pads (rotateY(PI) so canvas V=1 arrow tips point forward along +Z tangent)
  const boostTex = createBoostPadTexture(renderer);
  const boostGeo = new THREE.PlaneGeometry(track.roadWidth * 0.42, 11);
  boostGeo.rotateX(-Math.PI / 2);
  boostGeo.rotateY(Math.PI);
  const boostMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: new THREE.Color(0x22d3ee),
    emissiveMap: boostTex,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(boostTex, boostGeo, boostMat);

  track.boostProgressPoints.forEach((bp) => {
    const idx = Math.floor(bp * SAMPLES) % SAMPLES;
    const f = frames[idx];
    const pad = new THREE.Mesh(boostGeo, boostMat);
    const m = makeRightHandedFrameMatrix(f);
    pad.position.copy(f.pos).addScaledVector(f.up, 0.09);
    pad.quaternion.setFromRotationMatrix(m);
    root.add(pad);
  });

  // 8a. 3D Aerial Sky-Jump Launch Ramps (elevates & launches cars into mid-air flight!)
  const rampDeckGeo = new THREE.BoxGeometry(track.roadWidth * 0.48, 0.36, 10.5);
  const rampTopMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: new THREE.Color(0xfacc15),
    emissiveMap: boostTex,
    emissiveIntensity: 1.4,
    roughness: 0.24,
  });
  const rampSideMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.55,
  });
  const rampRailGeo = new THREE.BoxGeometry(0.28, 0.55, 10.6);
  const rampRailMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.65,
    roughness: 0.2,
  });
  const rampArrowMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: new THREE.Color(0x38bdf8),
    emissiveMap: boostTex,
    emissiveIntensity: 1.7,
    roughness: 0.2,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(rampDeckGeo, rampTopMat, rampSideMat, rampRailGeo, rampRailMat, rampArrowMat);

  track.skyJumpPoints.forEach((jp) => {
    const idx = Math.floor(jp * SAMPLES) % SAMPLES;
    const f = frames[idx];
    const rampGroup = new THREE.Group();
    rampGroup.position.copy(f.pos).addScaledVector(f.up, 0.08);
    rampGroup.quaternion.setFromRotationMatrix(makeRightHandedFrameMatrix(f));

    // Pitch upwards toward +Z driving direction (-0.16 rad raises the +Z lip ~1.6m)
    const pitched = new THREE.Group();
    pitched.rotation.x = -0.15;
    pitched.position.set(0, 0.72, 0);

    const deck = new THREE.Mesh(rampDeckGeo, rampSideMat);
    pitched.add(deck);

    const arrowStrip = new THREE.Mesh(boostGeo, rampArrowMat);
    arrowStrip.position.set(0, 0.2, 0);
    pitched.add(arrowStrip);

    const rw = track.roadWidth * 0.24 + 0.16;
    [-rw, rw].forEach((rx) => {
      const sideRail = new THREE.Mesh(rampRailGeo, rampRailMat);
      sideRail.position.set(rx, 0.26, 0);
      pitched.add(sideRail);
    });
    rampGroup.add(pitched);

    // Overhead glowing "SKY JUMP" gate ring at the launch lip (+Z = +5.2)
    const lipArch = new THREE.Mesh(
      new THREE.TorusGeometry(track.roadWidth * 0.28, 0.18, 6, 20, Math.PI),
      rampRailMat
    );
    lipArch.position.set(0, 1.5, 5.1);
    disposables.push(lipArch.geometry);
    rampGroup.add(lipArch);

    root.add(rampGroup);

    // Floating spinning aerial ring portal directly downrange along the jump flight arc!
    const targetIdx = (idx + Math.floor(0.028 * SAMPLES)) % SAMPLES;
    const fTarget = frames[targetIdx];
    const aerialRingGroup = new THREE.Group();
    aerialRingGroup.position.copy(fTarget.pos).addScaledVector(fTarget.up, 6.2);
    aerialRingGroup.quaternion.setFromRotationMatrix(makeRightHandedFrameMatrix(fTarget));

    const outerPortalGeo = new THREE.TorusGeometry(5.2, 0.28, 10, 28);
    const innerPortalGeo = new THREE.TorusGeometry(4.45, 0.12, 8, 28);
    const outerPortalMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const innerPortalMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.4,
      roughness: 0.15,
    });
    disposables.push(outerPortalGeo, innerPortalGeo, outerPortalMat, innerPortalMat);
    const outerPortal = new THREE.Mesh(outerPortalGeo, outerPortalMat);
    const innerPortal = new THREE.Mesh(innerPortalGeo, innerPortalMat);
    aerialRingGroup.add(outerPortal, innerPortal);
    root.add(aerialRingGroup);
    if (!root.userData.aerialRings) root.userData.aerialRings = [];
    (root.userData.aerialRings as THREE.Mesh[]).push(outerPortal);
  });

  // 8b. 3D Chicane Traffic Cones (Difficulty-filtered Obstacles)
  const activeObstacles = track.obstacles.filter(
    (obs) => DIFF_RANK[obs.minDifficulty] <= DIFF_RANK[difficulty]
  );
  if (activeObstacles.length > 0) {
    const coneBaseGeo = new THREE.BoxGeometry(0.88, 0.14, 0.88);
    coneBaseGeo.translate(0, 0.07, 0);
    const coneBodyGeo = new THREE.ConeGeometry(0.36, 1.05, 12);
    coneBodyGeo.translate(0, 0.62, 0);
    const coneStripeGeo = new THREE.CylinderGeometry(0.18, 0.25, 0.26, 12);
    coneStripeGeo.translate(0, 0.62, 0);

    const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    const coneBodyMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: track.theme.night ? 0.55 : 0.15,
      roughness: 0.42,
    });
    const coneStripeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xffffff,
      emissiveIntensity: track.theme.night ? 0.4 : 0.1,
      roughness: 0.3,
    });
    disposables.push(coneBaseGeo, coneBodyGeo, coneStripeGeo, coneBaseMat, coneBodyMat, coneStripeMat);

    const coneBases = new THREE.InstancedMesh(coneBaseGeo, coneBaseMat, activeObstacles.length);
    const coneBodies = new THREE.InstancedMesh(coneBodyGeo, coneBodyMat, activeObstacles.length);
    const coneStripes = new THREE.InstancedMesh(coneStripeGeo, coneStripeMat, activeObstacles.length);
    coneBodies.castShadow = enableShadows;

    activeObstacles.forEach((obs, idx) => {
      const f = frames[Math.floor(obs.progress * SAMPLES) % SAMPLES];
      const worldP = f.pos.clone().addScaledVector(f.right, obs.lateral * halfW).addScaledVector(f.up, 0.05);
      _dummy.position.copy(worldP);
      _dummy.rotation.set(0, Math.atan2(f.tangent.x, f.tangent.z), 0);
      _dummy.scale.setScalar(1.05);
      _dummy.updateMatrix();
      coneBases.setMatrixAt(idx, _dummy.matrix);
      coneBodies.setMatrixAt(idx, _dummy.matrix);
      coneStripes.setMatrixAt(idx, _dummy.matrix);
    });
    coneBases.computeBoundingSphere();
    coneBodies.computeBoundingSphere();
    coneStripes.computeBoundingSphere();
    root.add(coneBases, coneBodies, coneStripes);
  }

  // 9. Roadside Props & Textured Corner Chevron Signs via InstancedMesh
  const propPlacements: { pos: THREE.Vector3; rotY: number; scale: number; isSharp: boolean; dir: number }[] = [];
  for (let i = 10; i < SAMPLES; i += 9) {
    const f = frames[i];
    if (f.pos.y > 4.8) continue;
    const isSharp = Math.abs(f.curvature) > 0.38;
    const side = isSharp ? (f.curvature > 0 ? -1 : 1) : (i / 9) % 2 === 0 ? -1 : 1;
    const distFromCenter = halfW + (isSharp ? 3.8 : 5.2 + ((i * 7) % 6) * 0.48);
    const p = f.pos.clone().addScaledVector(f.right, side * distFromCenter);
    if (!isClearOfRoad(p, halfW + 2.8)) continue;
    p.y -= 0.15;
    propPlacements.push({
      pos: p,
      rotY: Math.atan2(f.tangent.x, f.tangent.z),
      scale: 0.9 + ((i * 13) % 10) * 0.035,
      isSharp,
      dir: f.curvature >= 0 ? 1 : -1,
    });
  }

  const sceneryItems = propPlacements.filter((p) => !p.isSharp);
  const signItems = propPlacements.filter((p) => p.isSharp);

  if (sceneryItems.length > 0) {
    if (track.theme.propType === 'palm') {
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 6.4, 8);
      trunkGeo.translate(0, 3.2, 0);
      const canopyGeo = new THREE.DodecahedronGeometry(2.5, 1);
      canopyGeo.scale(1.18, 0.62, 1.18);
      canopyGeo.translate(0, 6.6, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.72 });
      disposables.push(trunkGeo, canopyGeo, trunkMat, canopyMat);

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sceneryItems.length);
      const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, sceneryItems.length);
      trunks.castShadow = enableShadows;
      canopies.castShadow = enableShadows;

      sceneryItems.forEach((item, idx) => {
        _dummy.position.copy(item.pos);
        _dummy.rotation.set(0, item.rotY + idx * 0.4, 0);
        _dummy.scale.setScalar(item.scale);
        _dummy.updateMatrix();
        trunks.setMatrixAt(idx, _dummy.matrix);
        canopies.setMatrixAt(idx, _dummy.matrix);
        _col.setHSL(0.35 + (idx % 4) * 0.015, 0.72, 0.44);
        canopies.setColorAt(idx, _col);
      });
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      canopies.computeBoundingSphere();
      root.add(trunks, canopies);
    } else if (track.theme.propType === 'cactus') {
      const bodyGeo = new THREE.CylinderGeometry(0.36, 0.42, 5.2, 10);
      bodyGeo.translate(0, 2.6, 0);
      const armGeo = new THREE.CylinderGeometry(0.24, 0.26, 2.1, 8);
      armGeo.translate(0.65, 3.0, 0);
      const cactusMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.8 });
      disposables.push(bodyGeo, armGeo, cactusMat);

      const bodies = new THREE.InstancedMesh(bodyGeo, cactusMat, sceneryItems.length);
      const arms = new THREE.InstancedMesh(armGeo, cactusMat, sceneryItems.length);
      bodies.castShadow = enableShadows;
      sceneryItems.forEach((item, idx) => {
        _dummy.position.copy(item.pos);
        _dummy.rotation.set(0, item.rotY + idx * 0.9, 0);
        _dummy.scale.setScalar(item.scale);
        _dummy.updateMatrix();
        bodies.setMatrixAt(idx, _dummy.matrix);
        arms.setMatrixAt(idx, _dummy.matrix);
      });
      bodies.computeBoundingSphere();
      arms.computeBoundingSphere();
      root.add(bodies, arms);
    } else {
      const poleGeo = new THREE.CylinderGeometry(0.16, 0.2, 7.2, 8);
      poleGeo.translate(0, 3.6, 0);
      const neonHeadGeo = new THREE.BoxGeometry(0.55, 2.5, 0.45);
      neonHeadGeo.translate(0, 6.2, 0);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });
      const neonMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xec4899,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      });
      disposables.push(poleGeo, neonHeadGeo, poleMat, neonMat);

      const poles = new THREE.InstancedMesh(poleGeo, poleMat, sceneryItems.length);
      const heads = new THREE.InstancedMesh(neonHeadGeo, neonMat, sceneryItems.length);
      sceneryItems.forEach((item, idx) => {
        _dummy.position.copy(item.pos);
        _dummy.rotation.set(0, item.rotY, 0);
        _dummy.scale.setScalar(item.scale);
        _dummy.updateMatrix();
        poles.setMatrixAt(idx, _dummy.matrix);
        heads.setMatrixAt(idx, _dummy.matrix);
        _col.set(idx % 2 === 0 ? '#22d3ee' : '#f472b6');
        heads.setColorAt(idx, _col);
      });
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      poles.computeBoundingSphere();
      heads.computeBoundingSphere();
      root.add(poles, heads);
    }
  }

  if (signItems.length > 0) {
    const chevTex = createChevronSignTexture(renderer);
    const postGeo = new THREE.CylinderGeometry(0.1, 0.1, 2.4, 8);
    postGeo.translate(0, 1.2, 0);
    const boardGeo = new THREE.BoxGeometry(2.6, 1.3, 0.18);
    boardGeo.translate(0, 2.6, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 });
    const boardMat = new THREE.MeshStandardMaterial({
      map: chevTex,
      emissive: new THREE.Color(0xfacc15),
      emissiveMap: chevTex,
      emissiveIntensity: track.theme.night ? 0.9 : 0.22,
      roughness: 0.4,
    });
    disposables.push(chevTex, postGeo, boardGeo, postMat, boardMat);

    const posts = new THREE.InstancedMesh(postGeo, postMat, signItems.length);
    const boards = new THREE.InstancedMesh(boardGeo, boardMat, signItems.length);
    signItems.forEach((item, idx) => {
      _dummy.position.copy(item.pos);
      _dummy.rotation.set(0, item.rotY + (item.dir < 0 ? Math.PI : 0), 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      posts.setMatrixAt(idx, _dummy.matrix);
      boards.setMatrixAt(idx, _dummy.matrix);
    });
    posts.computeBoundingSphere();
    boards.computeBoundingSphere();
    root.add(posts, boards);
  }

  const sampleFrame = (progress: number, out: TrackFrame) => {
    const wrapped = ((progress % 1) + 1) % 1;
    const fIdx = wrapped * SAMPLES;
    const i0 = Math.floor(fIdx) % SAMPLES;
    const i1 = (i0 + 1) % SAMPLES;
    const alpha = fIdx - Math.floor(fIdx);
    const a = frames[i0];
    const b = frames[i1];

    out.pos.lerpVectors(a.pos, b.pos, alpha);
    out.tangent.lerpVectors(a.tangent, b.tangent, alpha).normalize();
    out.right.lerpVectors(a.right, b.right, alpha).normalize();
    out.up.lerpVectors(a.up, b.up, alpha).normalize();
    out.curvature = a.curvature + (b.curvature - a.curvature) * alpha;
  };

  const tempFrame: TrackFrame = {
    pos: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    curvature: 0,
  };

  const worldPosAt = (progress: number, lateral: number, out: THREE.Vector3) => {
    sampleFrame(progress, tempFrame);
    out.copy(tempFrame.pos).addScaledVector(tempFrame.right, lateral * halfW);
  };

  // 10b. Floating Hot Air Balloons (Daytime) OR Orbiting Cyber Drones (Tokyo Night)
  const floaters: Array<{ obj: THREE.Group; baseY: number; phase: number; orbitAng: number; orbitRad: number; speed: number }> = [];
  if (!track.theme.night) {
    const balloonColors = [0xe10600, 0x22d3ee, 0xfacc15, 0xf472b6, 0x34d399, 0xf97316];
    const envGeo = new THREE.SphereGeometry(5.2, 16, 12);
    envGeo.scale(1, 1.24, 1);
    const stripeGeo = new THREE.TorusGeometry(4.95, 0.42, 8, 18);
    stripeGeo.rotateX(Math.PI / 2);
    const basketGeo = new THREE.BoxGeometry(2.1, 1.6, 2.1);
    const basketMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
    disposables.push(envGeo, stripeGeo, basketGeo, basketMat, stripeMat);

    for (let i = 0; i < 7; i++) {
      const bGroup = new THREE.Group();
      const bMat = new THREE.MeshStandardMaterial({
        color: balloonColors[i % balloonColors.length],
        roughness: 0.42,
      });
      disposables.push(bMat);
      const env = new THREE.Mesh(envGeo, bMat);
      env.position.y = 7.4;
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.position.y = 7.4;
      const basket = new THREE.Mesh(basketGeo, basketMat);
      basket.position.y = 0;
      bGroup.add(env, stripe, basket);

      const orbitAng = (i / 7) * Math.PI * 2;
      const orbitRad = 155 + (i % 3) * 48;
      const baseY = 36 + (i % 3) * 14;
      bGroup.position.set(45 + Math.cos(orbitAng) * orbitRad, baseY, 95 + Math.sin(orbitAng) * orbitRad);
      root.add(bGroup);
      floaters.push({ obj: bGroup, baseY, phase: i * 1.1, orbitAng, orbitRad, speed: 0.03 + (i % 2) * 0.015 });
    }
  } else {
    const droneBodyGeo = new THREE.OctahedronGeometry(2.2, 0);
    droneBodyGeo.scale(1.8, 0.45, 0.9);
    const droneMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      metalness: 0.85,
      roughness: 0.2,
    });
    const wingGlowGeo = new THREE.BoxGeometry(5.8, 0.16, 0.45);
    const wingGlowMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xec4899,
      emissiveIntensity: 2.2,
    });
    disposables.push(droneBodyGeo, droneMat, wingGlowGeo, wingGlowMat);

    for (let i = 0; i < 8; i++) {
      const dGroup = new THREE.Group();
      const body = new THREE.Mesh(droneBodyGeo, droneMat);
      const wing = new THREE.Mesh(wingGlowGeo, wingGlowMat);
      dGroup.add(body, wing);

      const orbitAng = (i / 8) * Math.PI * 2;
      const orbitRad = 135 + (i % 3) * 44;
      const baseY = 44 + (i % 3) * 10;
      dGroup.position.set(45 + Math.cos(orbitAng) * orbitRad, baseY, 95 + Math.sin(orbitAng) * orbitRad);
      root.add(dGroup);
      floaters.push({ obj: dGroup, baseY, phase: i * 0.8, orbitAng, orbitRad, speed: 0.24 + (i % 3) * 0.08 });
    }
  }

  let atmTime = 0;
  const updateAtmosphere = (dt: number) => {
    atmTime += dt;
    cloudGroup.rotation.y += dt * 0.015;
    if (oceanTex) {
      oceanTex.offset.x = (oceanTex.offset.x + dt * 0.03) % 1;
      oceanTex.offset.y = (oceanTex.offset.y + dt * 0.015) % 1;
    }
    const lh = root.userData.lighthouse as THREE.Group | undefined;
    const beamPivot = lh?.userData.beamPivot as THREE.Group | undefined;
    if (beamPivot) beamPivot.rotation.y += dt * 0.65;

    const rings = (root.userData.aerialRings as THREE.Mesh[] | undefined) || [];
    for (let i = 0; i < rings.length; i++) {
      rings[i].rotation.z += dt * 1.45;
    }

    for (let i = 0; i < floaters.length; i++) {
      const fl = floaters[i];
      fl.orbitAng += dt * fl.speed;
      fl.obj.position.set(
        45 + Math.cos(fl.orbitAng) * fl.orbitRad,
        fl.baseY + Math.sin(atmTime * 1.2 + fl.phase) * 2.8,
        95 + Math.sin(fl.orbitAng) * fl.orbitRad
      );
      fl.obj.rotation.y = -fl.orbitAng;
    }
  };

  // 10. Low-altitude drifting clouds passing below high skyways (safe clearance from track)
  const lowCloudMat = new THREE.MeshBasicMaterial({
    color: track.theme.night ? 0x4c1d95 : 0xffffff,
    transparent: true,
    opacity: track.theme.night ? 0.25 : 0.65,
    fog: true,
  });
  disposables.push(lowCloudMat);
  const lowCloudSpots: THREE.Vector3[] = [];
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    const rad = 120 + (i % 3) * 58;
    const pt = new THREE.Vector3(45 + Math.cos(ang) * rad, 11 + (i % 3) * 2.5, 95 + Math.sin(ang) * rad);
    if (isClearOfRoad(pt, halfW + 18)) {
      lowCloudSpots.push(pt);
    }
  }
  if (lowCloudSpots.length > 0) {
    const lowCloudInst = new THREE.InstancedMesh(cloudPuffGeo, lowCloudMat, lowCloudSpots.length);
    lowCloudSpots.forEach((pt, idx) => {
      _dummy.position.copy(pt);
      _dummy.rotation.set(0, idx * 0.7, 0);
      _dummy.scale.set(1.1 + (idx % 2) * 0.4, 0.75, 1.0);
      _dummy.updateMatrix();
      lowCloudInst.setMatrixAt(idx, _dummy.matrix);
    });
    lowCloudInst.computeBoundingSphere();
    root.add(lowCloudInst);
  }

  return {
    root,
    curve,
    totalLength,
    roadWidth: track.roadWidth,
    boostPoints: track.boostProgressPoints,
    skyJumpPoints: track.skyJumpPoints,
    obstacles: activeObstacles,
    gantryOrigin: f0,
    countdownLamps,
    minimapPoints,
    sampleFrame,
    worldPosAt,
    updateAtmosphere,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
