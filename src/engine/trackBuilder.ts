import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import type { DifficultyLevel, TrackDefinition, TrackObstacle } from '../types/game';
import {
  createAsphaltNormalTexture,
  createAsphaltRoughnessTexture,
  createAsphaltTexture,
  createBoostPadTexture,
  createBuildingFacadeTexture,
  createCheckerTexture,
  createChevronSignTexture,
  createCurbTexture,
  createGantryBannerTexture,
  createOceanTexture,
  createSkyGradientTexture,
  createSponsorBoardTexture,
  createSunHaloTexture,
  createSynthSunTexture,
  createTerrainNormalTexture,
  createTerrainTexture,
  createWaterNormalsTexture,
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

  // 0. Photoreal Atmospheric Sky + Volumetric Animated Clouds (Day) OR Midnight Skyline Sky (Night)
  let skyShaderObj: Sky | null = null;
  const sunDirection = new THREE.Vector3();

  if (!track.theme.night) {
    skyShaderObj = new Sky();
    skyShaderObj.scale.setScalar(2400);
    const uniforms = skyShaderObj.material.uniforms;
    const isCanyon = track.id === 'desert';
    uniforms['turbidity'].value = isCanyon ? 7.6 : 3.2;
    uniforms['rayleigh'].value = isCanyon ? 2.85 : 1.55;
    uniforms['mieCoefficient'].value = isCanyon ? 0.0075 : 0.0038;
    uniforms['mieDirectionalG'].value = isCanyon ? 0.86 : 0.82;
    uniforms['cloudScale'].value = isCanyon ? 0.00022 : 0.00024;
    uniforms['cloudSpeed'].value = 0.000018;
    uniforms['cloudCoverage'].value = isCanyon ? 0.5 : 0.44;
    uniforms['cloudDensity'].value = isCanyon ? 0.48 : 0.42;
    uniforms['cloudElevation'].value = 0.46;

    const phi = THREE.MathUtils.degToRad(90 - (isCanyon ? 6.5 : 16.5));
    const theta = THREE.MathUtils.degToRad(isCanyon ? 152 : 148);
    sunDirection.setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sunDirection);
    disposables.push(skyShaderObj.geometry, skyShaderObj.material);
    root.add(skyShaderObj);
  } else {
    sunDirection.set(0.35, 0.25, -0.88).normalize();
    const skyTex = createSkyGradientTexture(track.theme.skyTop, track.theme.skyHorizon, true);
    const skyGeo = new THREE.SphereGeometry(850, 32, 20);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
    disposables.push(skyTex, skyGeo, skyMat);
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.position.set(45, 0, 95);
    root.add(skyDome);

    const sunHaloTex = createSunHaloTexture(true);
    const sunGeo = new THREE.CircleGeometry(42, 32);
    const sunMat = new THREE.MeshBasicMaterial({
      map: createSynthSunTexture(),
      transparent: true,
      fog: false,
      depthWrite: false,
    });
    if (sunMat.map) disposables.push(sunMat.map);
    const haloGeo = new THREE.PlaneGeometry(185, 185);
    const haloMat = new THREE.MeshBasicMaterial({
      map: sunHaloTex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    disposables.push(sunHaloTex, sunGeo, sunMat, haloGeo, haloMat);

    const sunGroup = new THREE.Group();
    sunGroup.position.set(240, 88, -290);
    sunGroup.lookAt(45, 0, 95);
    const sunHaloMesh = new THREE.Mesh(haloGeo, haloMat);
    sunHaloMesh.position.z = -1.5;
    const sunDisc = new THREE.Mesh(sunGeo, sunMat);
    sunGroup.add(sunHaloMesh, sunDisc);
    root.add(sunGroup);
  }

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
  const roadRoughTex = createAsphaltRoughnessTexture(renderer, track.theme.night || track.id === 'city');
  const roadNormalTex = createAsphaltNormalTexture(renderer);
  disposables.push(roadTex, roadRoughTex, roadNormalTex);

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughnessMap: roadRoughTex,
    normalMap: roadNormalTex,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: track.theme.night ? 0.48 : 0.76,
    metalness: track.theme.night ? 0.14 : 0.04,
    envMapIntensity: track.theme.night ? 0.52 : 0.28,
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
  const terrainNormalTex = createTerrainNormalTexture(renderer);
  disposables.push(terrainTex, terrainNormalTex);
  const terrainGeo = new THREE.PlaneGeometry(1400, 1400, 84, 84);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    const dist = Math.hypot(vx - 45, vz - 95);
    if (track.id === 'city') {
      const shoreDrop = dist > 230 ? -Math.min(6.0, (dist - 230) * 0.14) : -0.85;
      tPos.setY(i, shoreDrop + Math.sin(vx * 0.025) * 0.45 + Math.cos(vz * 0.03) * 0.3);
    } else {
      const outerRim = Math.max(0, (dist - 220) * 0.13);
      const gentleHill = Math.sin(vx * 0.022) * Math.cos(vz * 0.022) * 4.4;
      tPos.setY(i, -1.7 + outerRim + (dist > 205 ? gentleHill : -0.7));
    }
  }
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    normalMap: terrainNormalTex,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: track.theme.night ? 0.58 : 0.92,
    metalness: track.theme.night ? 0.16 : 0.02,
  });
  disposables.push(terrainMat);
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = enableShadows;
  root.add(terrainMesh);

  let oceanTex: THREE.CanvasTexture | null = null;
  let mirrorWater: Water | null = null;

  if (track.id === 'city') {
    // Golden Sand Shoreline Ring + Real-Time Reflective Vice City Ocean
    const beachGeo = new THREE.RingGeometry(215, 255, 64);
    beachGeo.rotateX(-Math.PI / 2);
    const beachMat = new THREE.MeshStandardMaterial({
      color: 0xe6cfa3,
      normalMap: terrainNormalTex,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.94,
    });
    disposables.push(beachGeo, beachMat);
    const beach = new THREE.Mesh(beachGeo, beachMat);
    beach.position.set(45, -1.6, 95);
    root.add(beach);

    const oceanGeo = new THREE.PlaneGeometry(2100, 2100);
    if (enableShadows) {
      const waterNormals = createWaterNormalsTexture(renderer);
      disposables.push(waterNormals, oceanGeo);
      mirrorWater = new Water(oceanGeo, {
        textureWidth: 512,
        textureHeight: 512,
        waterNormals,
        sunDirection: sunDirection.clone(),
        sunColor: 0xffdfb8,
        waterColor: 0x054a66,
        distortionScale: 2.6,
        fog: true,
      });
      mirrorWater.rotation.x = -Math.PI / 2;
      mirrorWater.position.y = -2.35;
      const mirrorTex = mirrorWater.material.uniforms['mirrorSampler']?.value as THREE.Texture | undefined;
      if (mirrorTex) disposables.push(mirrorTex);
      disposables.push(mirrorWater.material);
      root.add(mirrorWater);
    } else {
      oceanTex = createOceanTexture(renderer);
      const waterNormals = createWaterNormalsTexture(renderer);
      oceanGeo.rotateX(-Math.PI / 2);
      const oceanMat = new THREE.MeshPhysicalMaterial({
        map: oceanTex,
        normalMap: waterNormals,
        color: 0x0284c7,
        roughness: 0.14,
        metalness: 0.2,
        clearcoat: 0.9,
      });
      disposables.push(oceanTex, waterNormals, oceanGeo, oceanMat);
      const ocean = new THREE.Mesh(oceanGeo, oceanMat);
      ocean.position.y = -2.35;
      root.add(ocean);
    }

    // Vice City Waterfront High-Rise Skyline & Coastal Resort Condos (multi-tier architectural setbacks + rooftop spires)
    const coastalTex = createBuildingFacadeTexture(renderer, 'coastal');
    const towerBaseGeo = new THREE.BoxGeometry(22, 1, 22);
    towerBaseGeo.translate(0, 0.5, 0);
    const towerMidGeo = new THREE.BoxGeometry(17.5, 1, 17.5);
    towerMidGeo.translate(0, 0.5, 0);
    const towerCrownGeo = new THREE.BoxGeometry(12, 1, 12);
    towerCrownGeo.translate(0, 0.5, 0);
    const spireGeo = new THREE.CylinderGeometry(0.18, 0.45, 12, 8);
    spireGeo.translate(0, 6, 0);

    const coastalMat = new THREE.MeshStandardMaterial({
      map: coastalTex,
      roughness: 0.24,
      metalness: 0.48,
      envMapIntensity: 1.25,
    });
    const coastalTrimMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.32,
      metalness: 0.35,
      envMapIntensity: 1.1,
    });
    const coastalBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf43f5e,
      emissiveIntensity: 1.6,
    });
    disposables.push(coastalTex, towerBaseGeo, towerMidGeo, towerCrownGeo, spireGeo, coastalMat, coastalTrimMat, coastalBeaconMat);

    const BUILDING_COUNT = 34;
    const towerBases = new THREE.InstancedMesh(towerBaseGeo, coastalMat, BUILDING_COUNT);
    const towerMids = new THREE.InstancedMesh(towerMidGeo, coastalMat, BUILDING_COUNT);
    const towerCrowns = new THREE.InstancedMesh(towerCrownGeo, coastalTrimMat, BUILDING_COUNT);
    const towerSpires = new THREE.InstancedMesh(spireGeo, coastalBeaconMat, BUILDING_COUNT);

    for (let i = 0; i < BUILDING_COUNT; i++) {
      const ang = (i / BUILDING_COUNT) * Math.PI * 2;
      const rad = 248 + (i % 4) * 32;
      const h = 36 + ((i * 23) % 74);
      const bx = 45 + Math.cos(ang) * rad;
      const bz = 95 + Math.sin(ang) * rad;
      const sx = 0.95 + (i % 2) * 0.3;
      const sz = 0.95 + ((i + 1) % 2) * 0.26;

      _dummy.position.set(bx, -2.5, bz);
      _dummy.rotation.set(0, ang + 0.2, 0);
      _dummy.scale.set(sx, h * 0.68, sz);
      _dummy.updateMatrix();
      towerBases.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(bx, -2.5 + h * 0.68, bz);
      _dummy.scale.set(sx, h * 0.32, sz);
      _dummy.updateMatrix();
      towerMids.setMatrixAt(i, _dummy.matrix);

      const crownH = 5.5 + (i % 3) * 3.2;
      _dummy.position.set(bx, -2.5 + h, bz);
      _dummy.scale.set(sx * 0.92, crownH, sz * 0.92);
      _dummy.updateMatrix();
      towerCrowns.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(bx, -2.5 + h + crownH, bz);
      _dummy.scale.set(1, i % 2 === 0 ? 1 : 0.01, 1);
      _dummy.updateMatrix();
      towerSpires.setMatrixAt(i, _dummy.matrix);
    }
    towerBases.computeBoundingSphere();
    towerMids.computeBoundingSphere();
    towerCrowns.computeBoundingSphere();
    towerSpires.computeBoundingSphere();
    root.add(towerBases, towerMids, towerCrowns, towerSpires);

    // Sculpted Luxury Motor Yachts with Tapered V-Hull, Teak Decks, Glass Bridge & Wake Trails
    const yHullShape = new THREE.Shape();
    yHullShape.moveTo(-1.8, -6.2);
    yHullShape.lineTo(1.8, -6.2);
    yHullShape.lineTo(2.05, 1.5);
    yHullShape.lineTo(1.2, 4.8);
    yHullShape.lineTo(0, 7.2);
    yHullShape.lineTo(-1.2, 4.8);
    yHullShape.lineTo(-2.05, 1.5);
    yHullShape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(yHullShape, {
      depth: 1.55,
      bevelEnabled: true,
      bevelThickness: 0.28,
      bevelSize: 0.22,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI / 2);

    const teakGeo = new THREE.ExtrudeGeometry(yHullShape, { depth: 0.12, bevelEnabled: false });
    teakGeo.rotateX(Math.PI / 2);
    teakGeo.scale(0.88, 1, 0.9);

    const cabinLowerGeo = new THREE.BoxGeometry(2.7, 1.35, 6.8);
    const cabinBridgeGeo = new THREE.BoxGeometry(2.1, 1.05, 3.8);
    const radarMastGeo = new THREE.CylinderGeometry(0.08, 0.14, 1.9, 8);
    const wakeGeo = new THREE.PlaneGeometry(5.2, 18);
    wakeGeo.rotateX(-Math.PI / 2);

    const yachtWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.16,
      clearcoat: 1.0,
      envMapIntensity: 1.3,
    });
    const yachtTeakMat = new THREE.MeshStandardMaterial({ color: 0x9a6b3e, roughness: 0.72 });
    const yachtGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x091322,
      roughness: 0.08,
      metalness: 0.88,
      clearcoat: 1.0,
    });
    const wakeMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    disposables.push(hullGeo, teakGeo, cabinLowerGeo, cabinBridgeGeo, radarMastGeo, wakeGeo, yachtWhiteMat, yachtTeakMat, yachtGlassMat, wakeMat);

    const yachts: Array<{ obj: THREE.Group; baseY: number; phase: number; baseRotZ: number }> = [];
    for (let i = 0; i < 7; i++) {
      const yg = new THREE.Group();
      const hull = new THREE.Mesh(hullGeo, yachtWhiteMat);
      hull.position.y = 0.65;
      const teak = new THREE.Mesh(teakGeo, yachtTeakMat);
      teak.position.y = 0.94;
      const cab1 = new THREE.Mesh(cabinLowerGeo, yachtGlassMat);
      cab1.position.set(0, 1.62, -0.9);
      const cab2 = new THREE.Mesh(cabinBridgeGeo, yachtWhiteMat);
      cab2.position.set(0, 2.75, -1.2);
      const mast = new THREE.Mesh(radarMastGeo, yachtWhiteMat);
      mast.position.set(0, 3.85, -1.4);
      const wake = new THREE.Mesh(wakeGeo, wakeMat);
      wake.position.set(0, -0.18, -11.5);
      yg.add(hull, teak, cab1, cab2, mast, wake);

      const yang = 0.35 + i * 0.88;
      const yrad = 285 + (i % 3) * 42;
      yg.position.set(45 + Math.cos(yang) * yrad, -2.05, 95 + Math.sin(yang) * yrad);
      yg.rotation.y = yang + 0.72;
      root.add(yg);
      yachts.push({ obj: yg, baseY: -2.05, phase: i * 1.15, baseRotZ: 0 });
    }
    root.userData.yachts = yachts;

    // Coastal Lighthouse overlooking final turn
    const lhGroup = new THREE.Group();
    const lhBase = new THREE.Mesh(
      new THREE.CylinderGeometry(3.4, 4.8, 22, 20),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 })
    );
    lhBase.position.y = 11;
    const lhStripe = new THREE.Mesh(
      new THREE.CylinderGeometry(3.75, 4.1, 6.2, 20),
      new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.45 })
    );
    lhStripe.position.y = 11;
    const lhBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.6, 3.8, 20),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 1.8 })
    );
    lhBeacon.position.y = 23.8;
    const lhRoof = new THREE.Mesh(
      new THREE.ConeGeometry(3.6, 3.8, 20),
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
    const lhBeamPivot = new THREE.Group();
    lhBeamPivot.position.y = 23.8;
    const lhBeamGeo = new THREE.ConeGeometry(8.5, 68, 16, 1, true);
    lhBeamGeo.rotateX(Math.PI / 2);
    lhBeamGeo.translate(0, 0, 34);
    const lhBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.14,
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
    // Rugged Jagged Stratified Canyon Mesas (vertex-displaced sandstone cliffs)
    const jitterRock = (geo: THREE.BufferGeometry, amp: number) => {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const n = Math.sin(vx * 0.41 + vy * 0.7) * Math.cos(vz * 0.37 - vy * 0.5);
        pos.setX(i, vx + n * amp);
        pos.setZ(i, vz - n * amp);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const mesaBaseGeo = jitterRock(new THREE.CylinderGeometry(18, 28, 15, 11, 2), 2.1);
    const mesaMidGeo = jitterRock(new THREE.CylinderGeometry(12, 18, 15, 10, 2), 1.5);
    const mesaTopGeo = jitterRock(new THREE.CylinderGeometry(7.5, 12, 11, 9, 1), 1.1);
    const mesaMat = new THREE.MeshStandardMaterial({
      color: 0x9a3412,
      normalMap: terrainNormalTex,
      roughness: 0.92,
      flatShading: true,
    });
    const mesaBandMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      normalMap: terrainNormalTex,
      roughness: 0.9,
      flatShading: true,
    });
    disposables.push(mesaBaseGeo, mesaMidGeo, mesaTopGeo, mesaMat, mesaBandMat);

    const mesaBaseInst = new THREE.InstancedMesh(mesaBaseGeo, mesaMat, 22);
    const mesaMidInst = new THREE.InstancedMesh(mesaMidGeo, mesaBandMat, 22);
    const mesaTopInst = new THREE.InstancedMesh(mesaTopGeo, mesaMat, 22);

    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2;
      const rad = 258 + (i % 3) * 52;
      const scaleH = 0.85 + (i % 4) * 0.46;
      const cx = 45 + Math.cos(ang) * rad;
      const cz = 95 + Math.sin(ang) * rad;

      _dummy.position.set(cx, 5.5 * scaleH, cz);
      _dummy.rotation.set(0, ang, 0);
      _dummy.scale.set(1.15, scaleH, 1.0);
      _dummy.updateMatrix();
      mesaBaseInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(cx, 18 * scaleH, cz);
      _dummy.updateMatrix();
      mesaMidInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(cx, 29 * scaleH, cz);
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
    const archMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d12,
      normalMap: terrainNormalTex,
      roughness: 0.94,
      flatShading: true,
    });
    const archGeo = jitterRock(new THREE.TorusGeometry(halfW + 3.8, 3.0, 10, 22, Math.PI), 0.55);
    disposables.push(archMat, archGeo);
    const archMesh = new THREE.Mesh(archGeo, archMat);
    const mArch = makeRightHandedFrameMatrix(fArch);
    archGroup.position.copy(fArch.pos);
    archGroup.quaternion.setFromRotationMatrix(mArch);
    archMesh.position.y = -0.5;
    archGroup.add(archMesh);
    root.add(archGroup);
  } else {
    // Stepped Cyber Tokyo Skyscrapers + Rooftop Neon Trim + Light Tunnel Arches
    const winTex = createBuildingFacadeTexture(renderer, 'cyber');
    const towerGeo = new THREE.BoxGeometry(20, 1, 20);
    towerGeo.translate(0, 0.5, 0);
    const crownGeo = new THREE.BoxGeometry(13, 1, 13);
    crownGeo.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshStandardMaterial({
      map: winTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: winTex,
      emissiveIntensity: 0.85,
      roughness: 0.28,
      metalness: 0.45,
    });
    const spireMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.7,
    });
    disposables.push(winTex, towerGeo, crownGeo, towerMat, spireMat);
    const towerInst = new THREE.InstancedMesh(towerGeo, towerMat, 38);
    const crownInst = new THREE.InstancedMesh(crownGeo, spireMat, 38);
    for (let i = 0; i < 38; i++) {
      const ang = (i / 38) * Math.PI * 2;
      const rad = 246 + (i % 4) * 40;
      const h = 50 + ((i * 31) % 96);
      const bx = 45 + Math.cos(ang) * rad;
      const bz = 95 + Math.sin(ang) * rad;
      _dummy.position.set(bx, -2, bz);
      _dummy.rotation.set(0, ang, 0);
      _dummy.scale.set(1 + (i % 2) * 0.3, h, 1 + ((i + 1) % 2) * 0.3);
      _dummy.updateMatrix();
      towerInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(bx, -2 + h, bz);
      _dummy.scale.set(1, 7 + (i % 4) * 4, 1);
      _dummy.updateMatrix();
      crownInst.setMatrixAt(i, _dummy.matrix);
    }
    towerInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    root.add(towerInst, crownInst);

    // Rooftop Sky-Searchlight Beams on Cyber Tokyo skyline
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
      emissiveIntensity: 2.1,
    });
    const neonPinkMat = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      emissive: 0xec4899,
      emissiveIntensity: 2.1,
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

  // 5b. Sleek Curved Highway Overhead Streetlight Standards along the entire circuit
  const lampFrames: TrackFrame[] = [];
  for (let i = 12; i < SAMPLES - 12; i += 16) {
    lampFrames.push(frames[i]);
  }
  if (lampFrames.length > 0) {
    const poleSteelGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 8);
    poleSteelGeo.translate(0, 3.6, 0);
    const armBeamGeo = new THREE.BoxGeometry(2.8, 0.14, 0.16);
    armBeamGeo.translate(-1.3, 7.15, 0);
    const bulbGeo = new THREE.BoxGeometry(0.9, 0.1, 0.28);
    bulbGeo.translate(-2.3, 7.05, 0);

    const poleSteelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.28 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: track.theme.night ? 0xbae6fd : track.id === 'desert' ? 0xfbbf24 : 0xfff3c4,
      emissiveIntensity: track.theme.night ? 2.2 : 0.75,
      roughness: 0.2,
    });
    disposables.push(poleSteelGeo, armBeamGeo, bulbGeo, poleSteelMat, bulbMat);

    const poles = new THREE.InstancedMesh(poleSteelGeo, poleSteelMat, lampFrames.length);
    const arms = new THREE.InstancedMesh(armBeamGeo, poleSteelMat, lampFrames.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampFrames.length);

    const qFlip = new THREE.Quaternion().setFromAxisAngle(_worldUp, Math.PI);
    lampFrames.forEach((f, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const basePos = f.pos.clone().addScaledVector(f.right, side * (halfW + 1.9));
      const m = makeRightHandedFrameMatrix(f);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      if (side < 0) q.multiply(qFlip);
      _dummy.position.copy(basePos);
      _dummy.quaternion.copy(q);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      poles.setMatrixAt(idx, _dummy.matrix);
      arms.setMatrixAt(idx, _dummy.matrix);
      bulbs.setMatrixAt(idx, _dummy.matrix);
    });
    poles.computeBoundingSphere();
    arms.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    root.add(poles, arms, bulbs);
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
      // Botanical Curved Multi-Frond Tropical Palm Trees (replaces low-poly dodecahedrons)
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 7.6, 10, 4);
      const tkPos = trunkGeo.attributes.position;
      for (let i = 0; i < tkPos.count; i++) {
        const py = tkPos.getY(i) + 3.8;
        tkPos.setY(i, py);
        tkPos.setX(i, tkPos.getX(i) + Math.pow(py / 7.6, 1.8) * 0.75);
      }
      trunkGeo.computeVertexNormals();

      // Single curved drooping palm frond leaf blade
      const frondGeo = new THREE.PlaneGeometry(0.95, 3.6, 2, 6);
      const fPos = frondGeo.attributes.position;
      for (let i = 0; i < fPos.count; i++) {
        const fy = fPos.getY(i) + 1.8; // 0..3.6 along length
        const t = fy / 3.6;
        const taper = Math.sin(t * Math.PI);
        fPos.setX(i, fPos.getX(i) * (0.28 + 0.85 * taper));
        fPos.setZ(i, fy);
        // Arch upward then droop gracefully
        fPos.setY(i, Math.sin(t * Math.PI * 0.85) * 0.65 - t * t * 1.15);
      }
      frondGeo.computeVertexNormals();

      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.92 });
      const frondMat = new THREE.MeshStandardMaterial({
        color: 0x2f6e27,
        roughness: 0.65,
        side: THREE.DoubleSide,
      });
      disposables.push(trunkGeo, frondGeo, trunkMat, frondMat);

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sceneryItems.length);
      const FRONDS_PER_TREE = 7;
      const fronds = new THREE.InstancedMesh(frondGeo, frondMat, sceneryItems.length * FRONDS_PER_TREE);
      trunks.castShadow = enableShadows;
      fronds.castShadow = enableShadows;

      const crownEuler = new THREE.Euler();
      const qTree = new THREE.Quaternion();
      const qLeaf = new THREE.Quaternion();

      sceneryItems.forEach((item, idx) => {
        _dummy.position.copy(item.pos);
        _dummy.rotation.set(0, item.rotY + idx * 0.4, 0);
        _dummy.scale.setScalar(item.scale);
        _dummy.updateMatrix();
        trunks.setMatrixAt(idx, _dummy.matrix);

        qTree.setFromEuler(_dummy.rotation);
        const crownWorld = new THREE.Vector3(0.75 * item.scale, 7.45 * item.scale, 0).applyQuaternion(qTree).add(item.pos);

        for (let f = 0; f < FRONDS_PER_TREE; f++) {
          const az = (f / FRONDS_PER_TREE) * Math.PI * 2 + (idx % 3) * 0.35;
          const droop = f % 2 === 0 ? -0.14 : 0.08;
          crownEuler.set(droop, az, 0, 'YXZ');
          qLeaf.copy(qTree).multiply(new THREE.Quaternion().setFromEuler(crownEuler));
          _dummy.position.copy(crownWorld);
          _dummy.quaternion.copy(qLeaf);
          _dummy.scale.setScalar(item.scale * (0.9 + (f % 2) * 0.14));
          _dummy.updateMatrix();
          const instIdx = idx * FRONDS_PER_TREE + f;
          fronds.setMatrixAt(instIdx, _dummy.matrix);
          _col.setHSL(0.3 + (f % 3) * 0.02, 0.56, 0.31 + (f % 2) * 0.05);
          fronds.setColorAt(instIdx, _col);
        }
      });
      if (fronds.instanceColor) fronds.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      fronds.computeBoundingSphere();
      root.add(trunks, fronds);
    } else if (track.theme.propType === 'cactus') {
      const bodyGeo = new THREE.CapsuleGeometry(0.36, 4.6, 6, 12);
      bodyGeo.translate(0, 2.7, 0);
      const armGeoR = new THREE.CapsuleGeometry(0.24, 1.8, 5, 10);
      armGeoR.translate(0.72, 3.1, 0);
      const armGeoL = new THREE.CapsuleGeometry(0.22, 1.5, 5, 10);
      armGeoL.translate(-0.68, 2.5, 0);
      const cactusMat = new THREE.MeshStandardMaterial({
        color: 0x2c5e2c,
        normalMap: terrainNormalTex,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.84,
      });
      disposables.push(bodyGeo, armGeoR, armGeoL, cactusMat);

      const bodies = new THREE.InstancedMesh(bodyGeo, cactusMat, sceneryItems.length);
      const armsR = new THREE.InstancedMesh(armGeoR, cactusMat, sceneryItems.length);
      const armsL = new THREE.InstancedMesh(armGeoL, cactusMat, sceneryItems.length);
      bodies.castShadow = enableShadows;
      sceneryItems.forEach((item, idx) => {
        _dummy.position.copy(item.pos);
        _dummy.rotation.set(0, item.rotY + idx * 0.9, 0);
        _dummy.scale.setScalar(item.scale);
        _dummy.updateMatrix();
        bodies.setMatrixAt(idx, _dummy.matrix);
        armsR.setMatrixAt(idx, _dummy.matrix);
        armsL.setMatrixAt(idx, _dummy.matrix);
      });
      bodies.computeBoundingSphere();
      armsR.computeBoundingSphere();
      armsL.computeBoundingSphere();
      root.add(bodies, armsR, armsL);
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

  // 10b. Patrolling Broadcast/Police Helicopters with Spinning Rotors & Night Strobe + 3D Rain Streaks (Tokyo Night)
  const choppers: Array<{
    obj: THREE.Group;
    mainRotor: THREE.Group;
    tailRotor: THREE.Mesh;
    baseY: number;
    phase: number;
    orbitAng: number;
    orbitRad: number;
    speed: number;
  }> = [];

  const cabinGeo = new THREE.CapsuleGeometry(1.35, 3.2, 6, 12);
  cabinGeo.rotateX(Math.PI / 2);
  const canopyGeo = new THREE.SphereGeometry(1.22, 12, 10);
  canopyGeo.scale(0.95, 0.78, 1.35);
  const tailBoomGeo = new THREE.CylinderGeometry(0.24, 0.42, 6.4, 8);
  tailBoomGeo.rotateX(Math.PI / 2);
  const skidGeo = new THREE.CylinderGeometry(0.08, 0.08, 4.4, 6);
  skidGeo.rotateX(Math.PI / 2);
  const bladeGeo = new THREE.BoxGeometry(8.8, 0.06, 0.36);
  const tailBladeGeo = new THREE.BoxGeometry(0.08, 1.65, 0.2);
  const beaconStrobeGeo = new THREE.SphereGeometry(0.22, 8, 8);

  const chopperBodyMat = new THREE.MeshPhysicalMaterial({
    color: track.theme.night ? 0x0f172a : 0xf8fafc,
    roughness: 0.25,
    metalness: 0.55,
    clearcoat: 0.9,
  });
  const chopperAccentMat = new THREE.MeshStandardMaterial({
    color: track.theme.night ? 0x22d3ee : 0xe10600,
    emissive: track.theme.night ? 0x06b6d4 : 0x000000,
    emissiveIntensity: track.theme.night ? 1.4 : 0,
    roughness: 0.3,
  });
  const chopperGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c4a6e,
    roughness: 0.08,
    metalness: 0.9,
    clearcoat: 1.0,
  });
  const rotorMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 });
  const strobeMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xf43f5e,
    emissiveIntensity: 2.2,
  });
  disposables.push(
    cabinGeo,
    canopyGeo,
    tailBoomGeo,
    skidGeo,
    bladeGeo,
    tailBladeGeo,
    beaconStrobeGeo,
    chopperBodyMat,
    chopperAccentMat,
    chopperGlassMat,
    rotorMat,
    strobeMat
  );

  const CHOPPER_COUNT = 5;
  for (let i = 0; i < CHOPPER_COUNT; i++) {
    const cg = new THREE.Group();
    const cabin = new THREE.Mesh(cabinGeo, chopperBodyMat);
    const canopy = new THREE.Mesh(canopyGeo, chopperGlassMat);
    canopy.position.set(0, 0.2, 1.35);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.32, 3.0), chopperAccentMat);
    stripe.position.set(0, -0.1, -0.2);
    disposables.push(stripe.geometry);
    const tail = new THREE.Mesh(tailBoomGeo, chopperAccentMat);
    tail.position.set(0, 0.25, -4.4);
    const skidL = new THREE.Mesh(skidGeo, rotorMat);
    skidL.position.set(-1.1, -1.55, 0.2);
    const skidR = new THREE.Mesh(skidGeo, rotorMat);
    skidR.position.set(1.1, -1.55, 0.2);
    const strobe = new THREE.Mesh(beaconStrobeGeo, strobeMat);
    strobe.position.set(0, 0.75, -7.2);

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 1.55, 0);
    const b1 = new THREE.Mesh(bladeGeo, rotorMat);
    const b2 = new THREE.Mesh(bladeGeo, rotorMat);
    b2.rotation.y = Math.PI / 2;
    mainRotor.add(b1, b2);

    const tailRotor = new THREE.Mesh(tailBladeGeo, rotorMat);
    tailRotor.position.set(0.32, 0.35, -7.3);

    cg.add(cabin, canopy, stripe, tail, skidL, skidR, strobe, mainRotor, tailRotor);
    cg.scale.setScalar(1.28);

    const orbitAng = (i / CHOPPER_COUNT) * Math.PI * 2;
    const orbitRad = 138 + (i % 3) * 44;
    const baseY = 38 + (i % 3) * 11;
    cg.position.set(45 + Math.cos(orbitAng) * orbitRad, baseY, 95 + Math.sin(orbitAng) * orbitRad);
    root.add(cg);
    choppers.push({
      obj: cg,
      mainRotor,
      tailRotor,
      baseY,
      phase: i * 1.1,
      orbitAng,
      orbitRad,
      speed: 0.14 + (i % 2) * 0.06,
    });
  }

  // Real 3D Falling Neon Rain Streaks on Cyber Tokyo Night
  let rainInst: THREE.InstancedMesh | null = null;
  let rainDrops: Array<{ x: number; y: number; z: number; vy: number }> = [];
  if (track.theme.night) {
    const RAIN_COUNT = enableShadows ? 420 : 180;
    const rainGeo = new THREE.BoxGeometry(0.032, 2.6, 0.032);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    disposables.push(rainGeo, rainMat);
    rainInst = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
    rainInst.frustumCulled = false;
    rainDrops = Array.from({ length: RAIN_COUNT }, () => ({
      x: 45 + (Math.random() - 0.5) * 420,
      y: Math.random() * 95,
      z: 95 + (Math.random() - 0.5) * 340,
      vy: 48 + Math.random() * 24,
    }));
    root.add(rainInst);
  }

  let atmTime = 0;
  const updateAtmosphere = (dt: number) => {
    atmTime += dt;
    if (skyShaderObj) {
      skyShaderObj.material.uniforms['time'].value += dt * 0.42;
    }
    if (mirrorWater) {
      mirrorWater.material.uniforms['time'].value += dt * 0.55;
    } else if (oceanTex) {
      oceanTex.offset.x = (oceanTex.offset.x + dt * 0.03) % 1;
      oceanTex.offset.y = (oceanTex.offset.y + dt * 0.015) % 1;
    }
    const lh = root.userData.lighthouse as THREE.Group | undefined;
    const beamPivot = lh?.userData.beamPivot as THREE.Group | undefined;
    if (beamPivot) beamPivot.rotation.y += dt * 0.65;

    const yachts = (root.userData.yachts as Array<{ obj: THREE.Group; baseY: number; phase: number }> | undefined) || [];
    for (let i = 0; i < yachts.length; i++) {
      const y = yachts[i];
      y.obj.position.y = y.baseY + Math.sin(atmTime * 1.45 + y.phase) * 0.24;
      y.obj.rotation.z = Math.sin(atmTime * 1.1 + y.phase) * 0.025;
      y.obj.rotation.x = Math.cos(atmTime * 0.9 + y.phase) * 0.018;
    }

    const rings = (root.userData.aerialRings as THREE.Mesh[] | undefined) || [];
    for (let i = 0; i < rings.length; i++) {
      rings[i].rotation.z += dt * 1.45;
    }

    for (let i = 0; i < choppers.length; i++) {
      const ch = choppers[i];
      ch.orbitAng += dt * ch.speed;
      ch.obj.position.set(
        45 + Math.cos(ch.orbitAng) * ch.orbitRad,
        ch.baseY + Math.sin(atmTime * 1.4 + ch.phase) * 2.2,
        95 + Math.sin(ch.orbitAng) * ch.orbitRad
      );
      ch.obj.rotation.y = -ch.orbitAng;
      ch.obj.rotation.x = 0.16; // Realistic forward pitch while cruising
      ch.mainRotor.rotation.y += dt * 26;
      ch.tailRotor.rotation.x += dt * 34;
    }

    if (rainInst) {
      for (let i = 0; i < rainDrops.length; i++) {
        const d = rainDrops[i];
        d.y -= d.vy * dt;
        d.x -= 4.5 * dt;
        if (d.y < -2) {
          d.y = 92;
          d.x = 45 + (Math.random() - 0.5) * 420;
        }
        _dummy.position.set(d.x, d.y, d.z);
        _dummy.rotation.set(0, 0, -0.09);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        rainInst.setMatrixAt(i, _dummy.matrix);
      }
      rainInst.instanceMatrix.needsUpdate = true;
    }
  };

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
