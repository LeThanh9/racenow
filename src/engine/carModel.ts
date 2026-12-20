import * as THREE from 'three';
import type { CarPalette } from '../types/game';
import { createCarbonWeaveTexture } from './proceduralTextures';

export interface F1CarRig {
  group: THREE.Group;
  bodyTiltGroup: THREE.Group;
  frontWheelPivots: [THREE.Group, THREE.Group];
  wheelSpinMeshes: THREE.Object3D[];
  nitroFlames: [THREE.Mesh, THREE.Mesh];
  nitroCoreFlames: [THREE.Mesh, THREE.Mesh];
  brakeLightMat: THREE.MeshStandardMaterial;
  brakeDiscMat: THREE.MeshStandardMaterial;
  headlightBeam: THREE.Mesh;
  shadowPlane: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  setPalette: (palette: CarPalette) => void;
  setNightHeadlights: (enabled: boolean) => void;
  dispose: () => void;
}

export function createF1CarRig(
  palette: CarPalette,
  contactShadowTex: THREE.Texture,
  castShadow: boolean
): F1CarRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const group = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  group.add(bodyTiltGroup);

  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.primary),
      roughness: 0.14,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.22,
      iridescenceIOR: 1.45,
      envMapIntensity: 1.45,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.accent),
      roughness: 0.22,
      metalness: 0.52,
      clearcoat: 0.8,
      envMapIntensity: 1.2,
    })
  );
  const darkPaintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.dark),
      roughness: 0.3,
      metalness: 0.38,
      clearcoat: 0.75,
      envMapIntensity: 1.15,
    })
  );
  const carbonTex = createCarbonWeaveTexture(castShadow ? 16 : 4);
  disposables.push(carbonTex);
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: carbonTex,
      roughness: 0.42,
      metalness: 0.32,
      envMapIntensity: 1.1,
    })
  );
  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.4,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x11141c,
      roughness: 0.84,
      metalness: 0.05,
    })
  );
  const brakeDiscMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0xf97316,
      emissiveIntensity: 0,
      roughness: 0.35,
      metalness: 0.85,
    })
  );
  const helmetMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.helmet),
      roughness: 0.12,
      metalness: 0.32,
      clearcoat: 1.0,
      envMapIntensity: 1.35,
    })
  );
  const visorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.06,
      metalness: 0.92,
      clearcoat: 1.0,
      iridescence: 0.6,
      emissive: 0x0369a1,
      emissiveIntensity: 0.4,
    })
  );
  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    })
  );

  // 1. Soft radial contact shadow flush with ground
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(3.4, 5.8));
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    })
  );
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  group.add(shadowPlane);

  // 2. Sculpted Carbon Ground-Effect Venturi Floor
  const floorShape = new THREE.Shape();
  floorShape.moveTo(-0.78, -2.08);
  floorShape.lineTo(0.78, -2.08);
  floorShape.lineTo(0.92, 0.35);
  floorShape.lineTo(0.68, 0.95);
  floorShape.lineTo(-0.68, 0.95);
  floorShape.lineTo(-0.92, 0.35);
  floorShape.closePath();
  const floorGeo = trackGeo(
    new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.02,
      bevelSegments: 2,
    })
  );
  floorGeo.rotateX(Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, carbonMat);
  floorMesh.position.set(0, 0.19, 0);
  floorMesh.castShadow = castShadow;
  bodyTiltGroup.add(floorMesh);

  // 3. Sculpted beveled monocoque chassis + tapered F1 nose cone
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.34, -1.92);
  hullShape.lineTo(0.34, -1.92);
  hullShape.lineTo(0.44, 0.18);
  hullShape.lineTo(0.24, 1.56);
  hullShape.lineTo(0.11, 2.42);
  hullShape.lineTo(-0.11, 2.42);
  hullShape.lineTo(-0.24, 1.56);
  hullShape.lineTo(-0.44, 0.18);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.38,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.07,
      bevelSegments: 4,
    })
  );
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.set(0, 0.65, 0);
  hullMesh.castShadow = castShadow;
  bodyTiltGroup.add(hullMesh);

  // 4. Racing center accent stripe + pitot mast on nose
  const stripeMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.04, 1.65)), accentMat);
  stripeMesh.position.set(0, 0.73, 1.35);
  stripeMesh.rotation.x = 0.09;
  bodyTiltGroup.add(stripeMesh);

  const pitot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.015, 0.14, 6)), metalMat);
  pitot.position.set(0, 0.74, 1.48);
  bodyTiltGroup.add(pitot);

  // Nose LED headlight lenses + night headlight beam cone
  const headLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0xbae6fd,
      emissiveIntensity: 1.5,
    })
  );
  const headLedGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.05, 0.08));
  [-0.14, 0.14].forEach((hx) => {
    const led = new THREE.Mesh(headLedGeo, headLedMat);
    led.position.set(hx, 0.44, 2.15);
    bodyTiltGroup.add(led);
  });

  const beamGeo = trackGeo(new THREE.ConeGeometry(4.2, 18, 18, 1, true));
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0, 9);
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  const headlightBeam = new THREE.Mesh(beamGeo, beamMat);
  headlightBeam.position.set(0, 0.42, 2.3);
  headlightBeam.scale.set(1.2, 0.25, 1);
  headlightBeam.visible = false;
  bodyTiltGroup.add(headlightBeam);

  // 5. Sculpted Teardrop Undercut Sidepods + Aero Wing Mirrors
  const podShape = new THREE.Shape();
  podShape.moveTo(0.24, -1.42);
  podShape.lineTo(0.45, -1.15);
  podShape.lineTo(0.84, -0.35);
  podShape.lineTo(0.84, 0.48);
  podShape.lineTo(0.56, 0.68);
  podShape.lineTo(0.28, 0.62);
  podShape.closePath();
  const podExtrude = trackGeo(
    new THREE.ExtrudeGeometry(podShape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 3,
    })
  );
  podExtrude.rotateX(Math.PI / 2);

  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(podExtrude, darkPaintMat);
    pod.scale.x = side;
    pod.position.set(0, 0.56, 0);
    pod.castShadow = castShadow;
    bodyTiltGroup.add(pod);

    const scoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.24, 0.12)), carbonMat);
    scoop.position.set(side * 0.56, 0.43, 0.62);
    bodyTiltGroup.add(scoop);

    const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.06, 1.55)), accentMat);
    trim.position.set(side * 0.78, 0.52, -0.32);
    trim.rotation.y = side * -0.11;
    bodyTiltGroup.add(trim);

    // Aerodynamic wing mirror stalk + housing + reflective lens
    const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.028, 0.05)), carbonMat);
    stalk.position.set(side * 0.48, 0.74, 0.34);
    stalk.rotation.z = side * 0.18;
    const mirrorPod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.075, 0.1)), paintMat);
    mirrorPod.position.set(side * 0.62, 0.78, 0.34);
    const mirrorGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.13, 0.055)), metalMat);
    mirrorGlass.position.set(side * 0.62, 0.78, 0.289);
    mirrorGlass.rotation.y = Math.PI;
    bodyTiltGroup.add(stalk, mirrorPod, mirrorGlass);
  });

  // 6. Engine airbox & dorsal shark fin
  const airbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 1.25, 16)), paintMat);
  airbox.rotation.x = Math.PI / 2.25;
  airbox.position.set(0, 0.84, -0.78);
  airbox.castShadow = castShadow;
  bodyTiltGroup.add(airbox);

  const fin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.38, 1.22)), accentMat);
  fin.position.set(0, 0.9, -1.25);
  bodyTiltGroup.add(fin);

  // 7. Cockpit Halo safety bar + T-Cam Broadcast Pod
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.28, 0.74, -0.35),
    new THREE.Vector3(-0.24, 0.88, 0.16),
    new THREE.Vector3(0, 0.92, 0.46),
    new THREE.Vector3(0.24, 0.88, 0.16),
    new THREE.Vector3(0.28, 0.74, -0.35),
  ]);
  const haloMesh = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(haloCurve, 24, 0.036, 10, false)), carbonMat);
  bodyTiltGroup.add(haloMesh);

  const haloCenterPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.25, 10)), carbonMat);
  haloCenterPost.position.set(0, 0.81, 0.46);
  haloCenterPost.rotation.x = 0.35;
  bodyTiltGroup.add(haloCenterPost);

  const tCamStem = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.16, 0.08)), carbonMat);
  tCamStem.position.set(0, 1.07, -0.45);
  const tCamBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.045, 0.09)), accentMat);
  tCamBar.position.set(0, 1.15, -0.45);
  bodyTiltGroup.add(tCamStem, tCamBar);

  // 8. Driver Helmet + Iridescent Visor
  const helmet = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.2, 18, 16)), helmetMat);
  helmet.position.set(0, 0.8, -0.04);
  helmet.castShadow = castShadow;
  bodyTiltGroup.add(helmet);

  const visor = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.205, 0.205, 0.09, 18, 1, false, -0.85, 1.7)),
    visorMat
  );
  visor.position.set(0, 0.81, -0.02);
  bodyTiltGroup.add(visor);

  // 9. Multi-Element Swept Front Wing Assembly
  const frontWingMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.055, 0.38)), carbonMat);
  frontWingMain.position.set(0, 0.18, 2.34);
  frontWingMain.castShadow = castShadow;
  bodyTiltGroup.add(frontWingMain);

  const frontWingMid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.14, 0.045, 0.22)), paintMat);
  frontWingMid.position.set(0, 0.24, 2.2);
  frontWingMid.rotation.x = -0.18;
  bodyTiltGroup.add(frontWingMid);

  const frontWingFlap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.04, 0.18)), accentMat);
  frontWingFlap.position.set(0, 0.3, 2.08);
  frontWingFlap.rotation.x = -0.32;
  bodyTiltGroup.add(frontWingFlap);

  const frontEndplateGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.26, 0.56));
  [-1.1, 1.1].forEach((x) => {
    const ep = new THREE.Mesh(frontEndplateGeo, paintMat);
    ep.position.set(x, 0.28, 2.24);
    ep.rotation.z = x > 0 ? -0.1 : 0.1;
    bodyTiltGroup.add(ep);
  });

  // 10. Rear Wing Assembly + Swan-Neck Pylons & DRS Pod
  const rearWingMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.82, 0.065, 0.36)), carbonMat);
  rearWingMain.position.set(0, 1.04, -2.02);
  rearWingMain.rotation.x = -0.14;
  rearWingMain.castShadow = castShadow;
  bodyTiltGroup.add(rearWingMain);

  const rearWingDrs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.78, 0.055, 0.2)), paintMat);
  rearWingDrs.position.set(0, 1.15, -2.12);
  rearWingDrs.rotation.x = -0.35;
  bodyTiltGroup.add(rearWingDrs);

  const drsPod = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.12, 0.24)), carbonMat);
  drsPod.position.set(0, 1.13, -2.04);
  bodyTiltGroup.add(drsPod);

  const rearEndplateGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.58, 0.56));
  const rearSupportGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.48, 0.16));
  [-0.91, 0.91].forEach((x) => {
    const ep = new THREE.Mesh(rearEndplateGeo, paintMat);
    ep.position.set(x, 0.96, -2.02);
    ep.castShadow = castShadow;
    bodyTiltGroup.add(ep);
  });
  [-0.24, 0.24].forEach((x) => {
    const sup = new THREE.Mesh(rearSupportGeo, carbonMat);
    sup.position.set(x, 0.78, -1.96);
    bodyTiltGroup.add(sup);
  });

  // 11. Rear Diffuser Strakes + Brake LED + Twin Exhausts + Dual-Layer Nitro Flames
  const diffuserBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.08, 0.34)), carbonMat);
  diffuserBase.position.set(0, 0.2, -2.14);
  diffuserBase.rotation.x = 0.22;
  bodyTiltGroup.add(diffuserBase);

  const strakeGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.16, 0.34));
  [-0.44, -0.22, 0.22, 0.44].forEach((dx) => {
    const strake = new THREE.Mesh(strakeGeo, carbonMat);
    strake.position.set(dx, 0.22, -2.14);
    bodyTiltGroup.add(strake);
  });

  const bargeGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.26, 0.56));
  [-0.84, 0.84].forEach((bx) => {
    const barge = new THREE.Mesh(bargeGeo, carbonMat);
    barge.position.set(bx, 0.32, 0.62);
    barge.rotation.y = bx > 0 ? 0.18 : -0.18;
    bodyTiltGroup.add(barge);
  });

  const brakeLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.08)), brakeLightMat);
  brakeLight.position.set(0, 0.42, -2.14);
  bodyTiltGroup.add(brakeLight);

  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.26, 12));
  exhaustGeo.rotateX(Math.PI / 2);

  const flameGeo = trackGeo(new THREE.ConeGeometry(0.13, 1.1, 10));
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.55);
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const coreGeo = trackGeo(new THREE.ConeGeometry(0.07, 0.65, 10));
  coreGeo.rotateX(-Math.PI / 2);
  coreGeo.translate(0, 0, -0.32);
  const coreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  const nitroFlames: THREE.Mesh[] = [];
  const nitroCoreFlames: THREE.Mesh[] = [];
  [-0.18, 0.18].forEach((x) => {
    const pipe = new THREE.Mesh(exhaustGeo, metalMat);
    pipe.position.set(x, 0.42, -2.06);
    bodyTiltGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(x, 0.42, -2.18);
    flame.visible = false;
    bodyTiltGroup.add(flame);
    nitroFlames.push(flame);

    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.set(x, 0.42, -2.18);
    core.visible = false;
    bodyTiltGroup.add(core);
    nitroCoreFlames.push(core);
  });

  // 12. 4 Wheels + Glowing Brake Discs + Tubular Double-Wishbone Suspension
  const wheelSpinMeshes: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];

  const tireFrontGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 26));
  tireFrontGeo.rotateZ(Math.PI / 2);
  const tireRearGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.44, 26));
  tireRearGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const discGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.39, 16));
  discGeo.rotateZ(Math.PI / 2);
  const hubGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 12));
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.39, 0.036, 0.38));

  const tireSideRingFrontGeo = trackGeo(new THREE.TorusGeometry(0.305, 0.014, 8, 30));
  tireSideRingFrontGeo.rotateY(Math.PI / 2);
  const tireSideRingRearGeo = trackGeo(new THREE.TorusGeometry(0.335, 0.015, 8, 30));
  tireSideRingRearGeo.rotateY(Math.PI / 2);

  const buildWheel = (isRear: boolean): THREE.Group => {
    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(isRear ? tireRearGeo : tireFrontGeo, tireMat);
    tire.castShadow = castShadow;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, metalMat);
    spinGroup.add(rim);

    const disc = new THREE.Mesh(discGeo, brakeDiscMat);
    spinGroup.add(disc);

    const hub = new THREE.Mesh(hubGeo, accentMat);
    spinGroup.add(hub);

    const spoke1 = new THREE.Mesh(spokeGeo, carbonMat);
    const spoke2 = new THREE.Mesh(spokeGeo, carbonMat);
    const spoke3 = new THREE.Mesh(spokeGeo, carbonMat);
    spoke2.rotation.x = Math.PI / 3;
    spoke3.rotation.x = (2 * Math.PI) / 3;
    spinGroup.add(spoke1, spoke2, spoke3);

    const sideOffset = isRear ? 0.222 : 0.172;
    const ringGeo = isRear ? tireSideRingRearGeo : tireSideRingFrontGeo;
    [-sideOffset, sideOffset].forEach((sx) => {
      const ring = new THREE.Mesh(ringGeo, accentMat);
      ring.position.x = sx;
      spinGroup.add(ring);
    });

    wheelSpinMeshes.push(spinGroup);
    return spinGroup;
  };

  const wishboneGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8));
  wishboneGeo.rotateZ(Math.PI / 2);

  [
    { x: -0.98, z: 1.38 },
    { x: 0.98, z: 1.38 },
  ].forEach(({ x, z }) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.38, z);
    pivot.add(buildWheel(false));
    group.add(pivot);
    frontWheelPivots.push(pivot);

    // Upper & lower angled V-wishbones
    const armFwd = new THREE.Mesh(wishboneGeo, carbonMat);
    armFwd.position.set(x * 0.56, 0.42, z + 0.11);
    armFwd.rotation.y = x > 0 ? -0.24 : 0.24;
    const armAft = new THREE.Mesh(wishboneGeo, carbonMat);
    armAft.position.set(x * 0.56, 0.33, z - 0.11);
    armAft.rotation.y = x > 0 ? 0.24 : -0.24;
    bodyTiltGroup.add(armFwd, armAft);
  });

  [
    { x: -1.0, z: -1.42 },
    { x: 1.0, z: -1.42 },
  ].forEach(({ x, z }) => {
    const w = buildWheel(true);
    w.position.set(x, 0.42, z);
    group.add(w);

    const armFwd = new THREE.Mesh(wishboneGeo, carbonMat);
    armFwd.position.set(x * 0.56, 0.45, z + 0.12);
    armFwd.rotation.y = x > 0 ? -0.2 : 0.2;
    const armAft = new THREE.Mesh(wishboneGeo, carbonMat);
    armAft.position.set(x * 0.56, 0.36, z - 0.12);
    armAft.rotation.y = x > 0 ? 0.2 : -0.2;
    bodyTiltGroup.add(armFwd, armAft);
  });

  return {
    group,
    bodyTiltGroup,
    frontWheelPivots: [frontWheelPivots[0], frontWheelPivots[1]],
    wheelSpinMeshes,
    nitroFlames: [nitroFlames[0], nitroFlames[1]],
    nitroCoreFlames: [nitroCoreFlames[0], nitroCoreFlames[1]],
    brakeLightMat,
    brakeDiscMat,
    headlightBeam,
    shadowPlane,
    shadowMat,
    setPalette: (next: CarPalette) => {
      paintMat.color.set(next.primary);
      accentMat.color.set(next.accent);
      darkPaintMat.color.set(next.dark);
      helmetMat.color.set(next.helmet);
    },
    setNightHeadlights: (enabled: boolean) => {
      headlightBeam.visible = enabled;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
