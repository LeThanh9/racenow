import * as THREE from 'three';
import type { CarPalette } from '../types/game';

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
      roughness: 0.18,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    })
  );
  const accentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.accent),
      roughness: 0.28,
      metalness: 0.45,
    })
  );
  const darkPaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.dark),
      roughness: 0.42,
      metalness: 0.28,
    })
  );
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x161922,
      roughness: 0.72,
      metalness: 0.14,
    })
  );
  const metalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.18,
      metalness: 0.92,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14171f,
      roughness: 0.88,
      metalness: 0.04,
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
      roughness: 0.14,
      metalness: 0.25,
      clearcoat: 1.0,
    })
  );
  const visorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.1,
      metalness: 0.9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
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
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(3.3, 5.7));
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    })
  );
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  group.add(shadowPlane);

  // 2. Undertray / carbon floor plank
  const floorMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.08, 4.2)), carbonMat);
  floorMesh.position.set(0, 0.18, -0.05);
  floorMesh.castShadow = castShadow;
  bodyTiltGroup.add(floorMesh);

  // 3. Sculpted beveled monocoque chassis + nose
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.34, -1.9);
  hullShape.lineTo(0.34, -1.9);
  hullShape.lineTo(0.43, 0.2);
  hullShape.lineTo(0.24, 1.52);
  hullShape.lineTo(0.11, 2.4);
  hullShape.lineTo(-0.11, 2.4);
  hullShape.lineTo(-0.24, 1.52);
  hullShape.lineTo(-0.43, 0.2);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.38,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.07,
      bevelSegments: 3,
    })
  );
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.set(0, 0.64, 0);
  hullMesh.castShadow = castShadow;
  bodyTiltGroup.add(hullMesh);

  // 4. Racing center accent stripe on nose
  const stripeMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.045, 1.65)), accentMat);
  stripeMesh.position.set(0, 0.725, 1.35);
  stripeMesh.rotation.x = 0.09;
  bodyTiltGroup.add(stripeMesh);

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

  // 5. Left & Right aerodynamic sidepods
  const podGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.34, 1.85));
  [-0.58, 0.58].forEach((x) => {
    const pod = new THREE.Mesh(podGeo, darkPaintMat);
    pod.position.set(x, 0.41, -0.42);
    pod.castShadow = castShadow;
    bodyTiltGroup.add(pod);

    const scoop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.26, 0.14)), carbonMat);
    scoop.position.set(x, 0.43, 0.52);
    bodyTiltGroup.add(scoop);

    const trim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.08, 1.75)), accentMat);
    trim.position.set(x + (x > 0 ? 0.21 : -0.21), 0.48, -0.42);
    bodyTiltGroup.add(trim);
  });

  // 6. Engine airbox & dorsal shark fin
  const airbox = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 1.25, 12)), paintMat);
  airbox.rotation.x = Math.PI / 2.25;
  airbox.position.set(0, 0.84, -0.78);
  airbox.castShadow = castShadow;
  bodyTiltGroup.add(airbox);

  const fin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.36, 1.15)), accentMat);
  fin.position.set(0, 0.9, -1.25);
  bodyTiltGroup.add(fin);

  // 7. Cockpit Halo safety bar
  const haloCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.28, 0.74, -0.35),
    new THREE.Vector3(-0.24, 0.88, 0.16),
    new THREE.Vector3(0, 0.92, 0.46),
    new THREE.Vector3(0.24, 0.88, 0.16),
    new THREE.Vector3(0.28, 0.74, -0.35),
  ]);
  const haloMesh = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(haloCurve, 20, 0.036, 8, false)), carbonMat);
  bodyTiltGroup.add(haloMesh);

  const haloCenterPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.25, 8)), carbonMat);
  haloCenterPost.position.set(0, 0.81, 0.46);
  haloCenterPost.rotation.x = 0.35;
  bodyTiltGroup.add(haloCenterPost);

  // 8. Driver Helmet + Visor
  const helmet = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.2, 16, 14)), helmetMat);
  helmet.position.set(0, 0.8, -0.04);
  helmet.castShadow = castShadow;
  bodyTiltGroup.add(helmet);

  const visor = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.205, 0.205, 0.09, 16, 1, false, -0.85, 1.7)),
    visorMat
  );
  visor.position.set(0, 0.81, -0.02);
  bodyTiltGroup.add(visor);

  // 9. Front Wing Assembly
  const frontWingMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.18, 0.06, 0.44)), carbonMat);
  frontWingMain.position.set(0, 0.19, 2.28);
  frontWingMain.castShadow = castShadow;
  bodyTiltGroup.add(frontWingMain);

  const frontWingFlap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.06, 0.05, 0.22)), accentMat);
  frontWingFlap.position.set(0, 0.26, 2.18);
  frontWingFlap.rotation.x = -0.22;
  bodyTiltGroup.add(frontWingFlap);

  const frontEndplateGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.52));
  [-1.09, 1.09].forEach((x) => {
    const ep = new THREE.Mesh(frontEndplateGeo, paintMat);
    ep.position.set(x, 0.27, 2.26);
    bodyTiltGroup.add(ep);
  });

  // 10. Rear Wing Assembly
  const rearWingMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.07, 0.36)), carbonMat);
  rearWingMain.position.set(0, 1.04, -2.02);
  rearWingMain.rotation.x = -0.14;
  rearWingMain.castShadow = castShadow;
  bodyTiltGroup.add(rearWingMain);

  const rearWingDrs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.76, 0.06, 0.2)), paintMat);
  rearWingDrs.position.set(0, 1.15, -2.12);
  rearWingDrs.rotation.x = -0.35;
  bodyTiltGroup.add(rearWingDrs);

  const rearEndplateGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.56, 0.54));
  const rearSupportGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.48, 0.16));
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

  // 11. Rear Brake LED + Twin Exhausts + Dual-Layer Nitro Flames
  const brakeLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.08)), brakeLightMat);
  brakeLight.position.set(0, 0.42, -2.14);
  bodyTiltGroup.add(brakeLight);

  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 0.26, 10));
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

  // 12. 4 Wheels + Glowing Brake Discs + Suspension Wishbones
  const wheelSpinMeshes: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Group[] = [];

  const tireFrontGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.34, 20));
  tireFrontGeo.rotateZ(Math.PI / 2);
  const tireRearGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.44, 20));
  tireRearGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 12));
  rimGeo.rotateZ(Math.PI / 2);
  const discGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.39, 12));
  discGeo.rotateZ(Math.PI / 2);
  const hubGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.46, 10));
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.39, 0.04, 0.36));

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
    spoke2.rotation.x = Math.PI / 2;
    spinGroup.add(spoke1, spoke2);

    wheelSpinMeshes.push(spinGroup);
    return spinGroup;
  };

  [
    { x: -0.98, z: 1.38 },
    { x: 0.98, z: 1.38 },
  ].forEach(({ x, z }) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.38, z);
    pivot.add(buildWheel(false));
    group.add(pivot);
    frontWheelPivots.push(pivot);

    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.04, 0.14)), carbonMat);
    arm.position.set(x * 0.55, 0.38, z);
    bodyTiltGroup.add(arm);
  });

  [
    { x: -1.0, z: -1.42 },
    { x: 1.0, z: -1.42 },
  ].forEach(({ x, z }) => {
    const w = buildWheel(true);
    w.position.set(x, 0.42, z);
    group.add(w);

    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.65, 0.05, 0.16)), carbonMat);
    arm.position.set(x * 0.55, 0.42, z);
    bodyTiltGroup.add(arm);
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
