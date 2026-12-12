import * as THREE from 'three';

/**
 * Builds composite 3-12 part procedural 3D models (`THREE.Group`) across
 * primary silhouette, secondary mechanical read, and accent details
 * with varied PBR roughness/metalness (>= 0.25 delta) and zero external assets.
 */

export interface ViewmodelRig {
  readonly root: THREE.Group;
  readonly rotaryDrum: THREE.Mesh;
  readonly winchSpool: THREE.Mesh;
  readonly muzzleCore: THREE.Mesh;
}

/**
 * 8-Part Brutalist First-Person G.B.E. Voxel Cutter & Kinetic Grapple Winch Rig.
 */
export function createViewmodelEmitter(): ViewmodelRig {
  const root = new THREE.Group();

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x26292e,
    roughness: 0.78,
    metalness: 0.28,
  });
  const brushedSteelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa2ad,
    roughness: 0.28,
    metalness: 0.84,
  });
  const darkPolymerMat = new THREE.MeshStandardMaterial({
    color: 0x131518,
    roughness: 0.92,
    metalness: 0.08,
  });
  const phosphorEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    emissive: 0xdbe4f0,
    emissiveIntensity: 1.4,
    roughness: 0.18,
    metalness: 0.1,
  });

  // 1. Primary Silhouette: Extruded beveled brutalist receiver block
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.055, -0.065);
  hullShape.lineTo(0.055, -0.065);
  hullShape.lineTo(0.055, 0.045);
  hullShape.lineTo(0.032, 0.068);
  hullShape.lineTo(-0.032, 0.068);
  hullShape.lineTo(-0.055, 0.045);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  hullGeo.translate(0, 0, -0.44);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  root.add(hullMesh);

  // 2. Secondary Read: Twin Parallel Magnetic Accelerator Rails
  const railGeo = new THREE.BoxGeometry(0.018, 0.024, 0.34);
  const leftRail = new THREE.Mesh(railGeo, brushedSteelMat);
  leftRail.position.set(-0.036, 0.016, -0.58);
  root.add(leftRail);

  const rightRail = new THREE.Mesh(railGeo, brushedSteelMat);
  rightRail.position.set(0.036, 0.016, -0.58);
  root.add(rightRail);

  // 3. Secondary Read: Ribbed Thermal Shroud Collar
  const shroudGeo = new THREE.BoxGeometry(0.096, 0.094, 0.12);
  const shroud = new THREE.Mesh(shroudGeo, darkPolymerMat);
  shroud.position.set(0, 0.004, -0.47);
  root.add(shroud);

  // 4. Secondary Read: Rotary Aperture Bore Drum (spins when switching 1x1 / 3x3 / BEAM)
  const drumGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.085, 6);
  drumGeo.rotateX(Math.PI / 2);
  const rotaryDrum = new THREE.Mesh(drumGeo, brushedSteelMat);
  rotaryDrum.position.set(0, 0.014, -0.32);
  root.add(rotaryDrum);

  // 5. Secondary Read: Underslung Kinetic Grapple Winch Spool
  const spoolGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.072, 14);
  spoolGeo.rotateZ(Math.PI / 2);
  const winchSpool = new THREE.Mesh(spoolGeo, brushedSteelMat);
  winchSpool.position.set(0, -0.068, -0.38);
  root.add(winchSpool);

  // 6. Accent Detail: Lower Grapple Fairlead Hook Guard
  const guardGeo = new THREE.BoxGeometry(0.056, 0.032, 0.16);
  const guard = new THREE.Mesh(guardGeo, darkPolymerMat);
  guard.position.set(0, -0.072, -0.48);
  root.add(guard);

  // 7. Accent Detail: Rear Iron Sight Frame
  const sightGeo = new THREE.BoxGeometry(0.046, 0.022, 0.016);
  const sight = new THREE.Mesh(sightGeo, brushedSteelMat);
  sight.position.set(0, 0.082, -0.18);
  root.add(sight);

  // 8. Accent Detail: Glowing Gravitational Core Strip inside rails
  const coreGeo = new THREE.BoxGeometry(0.022, 0.014, 0.36);
  const muzzleCore = new THREE.Mesh(coreGeo, phosphorEmissiveMat);
  muzzleCore.position.set(0, 0.016, -0.56);
  root.add(muzzleCore);

  // Position cleanly in lower-right peripheral gaze without obstructing center viewport
  root.position.set(0.28, -0.25, -0.12);
  return {root, rotaryDrum, winchSpool, muzzleCore};
}

/**
 * 5-Part Mechanical Grapple Anchor Piton Assembly embedded at active grapple target.
 */
export function createGrappleAnchorClaw(): THREE.Group {
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd0d6df,
    roughness: 0.25,
    metalness: 0.85,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x22252a,
    roughness: 0.82,
    metalness: 0.2,
  });
  const glowMat = new THREE.MeshBasicMaterial({color: 0xf5f8fc});

  // 1. Central piton spike
  const spikeGeo = new THREE.ConeGeometry(0.14, 0.56, 4);
  spikeGeo.rotateX(Math.PI / 2);
  const spike = new THREE.Mesh(spikeGeo, steelMat);
  group.add(spike);

  // 2. Collar ring
  const collarGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8);
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, darkMat);
  collar.position.z = -0.12;
  group.add(collar);

  // 3-4. Crossed locking flukes
  const flukeGeo = new THREE.BoxGeometry(0.68, 0.08, 0.1);
  const flukeA = new THREE.Mesh(flukeGeo, steelMat);
  flukeA.position.z = -0.06;
  group.add(flukeA);

  const flukeB = new THREE.Mesh(flukeGeo, steelMat);
  flukeB.rotation.z = Math.PI / 2;
  flukeB.position.z = -0.06;
  group.add(flukeB);

  // 5. High-contrast beacon ring
  const beaconGeo = new THREE.TorusGeometry(0.26, 0.025, 6, 16);
  const beacon = new THREE.Mesh(beaconGeo, glowMat);
  beacon.position.z = -0.16;
  group.add(beacon);

  group.visible = false;
  return group;
}

export interface SurveyBeaconVisual {
  readonly group: THREE.Group;
  readonly coreRingA: THREE.Mesh;
  readonly coreRingB: THREE.Mesh;
  readonly coreCrystal: THREE.Mesh;
  synced: boolean;
}

/**
 * 8-Part Towering Brutalist Stratum Survey Beacon Monolith (grounded at y = 0 bottom-center).
 * Includes soft radial contact shadow disc at y = 0.02 to prevent floating appearance.
 */
export function createSurveyBeaconMonolith(): SurveyBeaconVisual {
  const group = new THREE.Group();

  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x2c3036,
    roughness: 0.88,
    metalness: 0.15,
  });
  const metalTrimMat = new THREE.MeshStandardMaterial({
    color: 0xa4acb8,
    roughness: 0.3,
    metalness: 0.82,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fc,
    emissive: 0xdce5f2,
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.2,
  });

  // 1. Contact Shadow Disc flush on concrete floor (y = 0.02, depthWrite: false)
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(1, 'rgba(0,0,0,0.0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(1.65, 20), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  group.add(shadowDisc);

  // 2. Primary Silhouette: Stepped Octagonal Plinth Base (pivoted from y = 0)
  const plinthPoints = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.05, 0),
    new THREE.Vector2(0.95, 0.28),
    new THREE.Vector2(0.68, 0.34),
    new THREE.Vector2(0.62, 0.72),
    new THREE.Vector2(0, 0.72),
  ];
  const plinthGeo = new THREE.LatheGeometry(plinthPoints, 8);
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  group.add(plinth);

  // 3-4. Twin Vertical Monolith Stelae flanking the core
  const steleGeo = new THREE.BoxGeometry(0.24, 2.65, 0.44);
  const leftStele = new THREE.Mesh(steleGeo, plinthMat);
  leftStele.position.set(-0.56, 1.75, 0);
  group.add(leftStele);

  const rightStele = new THREE.Mesh(steleGeo, plinthMat);
  rightStele.position.set(0.56, 1.75, 0);
  group.add(rightStele);

  // 5. Overhead Brutalist Lintel Crown + Spire
  const crownGeo = new THREE.BoxGeometry(1.48, 0.22, 0.52);
  const crown = new THREE.Mesh(crownGeo, metalTrimMat);
  crown.position.set(0, 3.16, 0);
  group.add(crown);

  const spireGeo = new THREE.CylinderGeometry(0.02, 0.07, 1.4, 6);
  const spire = new THREE.Mesh(spireGeo, metalTrimMat);
  spire.position.set(0, 3.96, 0);
  group.add(spire);

  // 6-7. Secondary Read: Twin Gimbal Gyroscope Rings
  const ringGeoA = new THREE.TorusGeometry(0.38, 0.028, 6, 20);
  const coreRingA = new THREE.Mesh(ringGeoA, metalTrimMat);
  coreRingA.position.set(0, 1.88, 0);
  group.add(coreRingA);

  const ringGeoB = new THREE.TorusGeometry(0.28, 0.022, 6, 16);
  const coreRingB = new THREE.Mesh(ringGeoB, coreMat);
  coreRingB.position.set(0, 1.88, 0);
  group.add(coreRingB);

  // 8. Accent Detail: Suspended Octahedral Data Core
  const crystalGeo = new THREE.OctahedronGeometry(0.17, 0);
  const coreCrystal = new THREE.Mesh(crystalGeo, coreMat);
  coreCrystal.position.set(0, 1.88, 0);
  group.add(coreCrystal);

  return {
    group,
    coreRingA,
    coreRingB,
    coreCrystal,
    synced: false,
  };
}
