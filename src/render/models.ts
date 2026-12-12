import * as THREE from 'three';
import {CRT_PALETTES, CrtPaletteId} from '../core/config';
import {WeaponKinematicsState} from '../physics/weaponKinematics';

/**
 * Builds composite procedural 3D models (`THREE.Group`) across primary silhouette,
 * secondary articulated mechanisms, and fine brutalist micro-details with varied PBR
 * roughness/metalness (>= 0.25 delta), procedural CanvasTexture micro-relief, and zero external assets.
 */

export interface ViewmodelRig {
  readonly root: THREE.Group;
  readonly rotaryDrum: THREE.Group;
  readonly winchSpool: THREE.Group;
  readonly breechGroup: THREE.Group;
  readonly leftRailGroup: THREE.Group;
  readonly rightRailGroup: THREE.Group;
  readonly muzzleCore: THREE.Mesh;
  readonly muzzleAnchor: THREE.Object3D;
  readonly muzzleFlashGroup: THREE.Group;
  readonly chargeBarFill: THREE.Mesh;
  readonly heatBarFill: THREE.Mesh;
  updateArticulation: (kin: WeaponKinematicsState, elapsedSec: number) => void;
  applyPalette: (paletteId: CrtPaletteId) => void;
  dispose: () => void;
}

function weaponHash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates a 256x256 procedural machined gunmetal & brushed steel micro-relief texture
 * (anisotropic longitudinal brushing, CNC panel seams, hex rivets, and knurled grip grooves)
 * in linear NoColorSpace for sharp first-person grazing-angle specular detail.
 */
function createProceduralWeaponBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const rowStreak = (weaponHash(7, y, 9181) - 0.5) * 26;
    const fineStreak = (weaponHash(31, y >> 1, 4421) - 0.5) * 14;
    for (let x = 0; x < size; x++) {
      // Longitudinal brushed metal grain + fine machined grit
      const brush =
        rowStreak * 0.72 +
        fineStreak * 0.5 +
        (weaponHash(x >> 3, y, 7717) - 0.5) * 18 +
        (weaponHash(x, y, 1337) - 0.5) * 10;

      // Precision CNC inspection panel seams every 64px
      const seamX = x % 64 === 0 || x % 64 === 63;
      const seamY = y % 64 === 0 || y % 64 === 63;
      let panelGroove = 0;
      if (seamX || seamY) {
        panelGroove = -42;
      } else if (x % 64 === 1 || y % 64 === 1) {
        panelGroove = 16;
      }

      // Corner recessed hex fasteners inside 64x64 CNC plates
      const lx = x % 64;
      const ly = y % 64;
      const bx = Math.min(Math.abs(lx - 8), Math.abs(lx - 56));
      const by = Math.min(Math.abs(ly - 8), Math.abs(ly - 56));
      const boltDist = Math.hypot(bx, by);
      let rivet = 0;
      if (boltDist < 2.4) {
        rivet = 28;
      } else if (boltDist < 4.0) {
        rivet = -34;
      }

      // Micro-knurling band in lower quarter for polymer/shroud contrast
      let knurl = 0;
      if (ly >= 24 && ly <= 40 && lx >= 18 && lx <= 46) {
        knurl = ((x + y) & 3) < 2 ? 14 : -14;
      }

      const v = Math.max(12, Math.min(246, Math.round(132 + brush + panelGroove + rivet + knurl)));
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-Detail Articulated Brutalist First-Person G.B.E. Gravitational Beam Emitter
 * & Underslung Kinetic Grapple Winch Rig.
 */
export function createViewmodelEmitter(maxAnisotropy = 4): ViewmodelRig {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const weaponBumpTex = createProceduralWeaponBumpTexture(maxAnisotropy);

  // Distinct PBR material finishes (>= 0.25 roughness delta across adjacent assemblies)
  const castReceiverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2e35,
      roughness: 0.76,
      metalness: 0.34,
      bumpMap: weaponBumpTex,
      bumpScale: 0.0045,
      roughnessMap: weaponBumpTex,
    }),
  );

  const brushedTitaniumMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb6beca,
      roughness: 0.22,
      metalness: 0.88,
      bumpMap: weaponBumpTex,
      bumpScale: 0.0028,
    }),
  );

  const darkChromeCoilMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x626a75,
      roughness: 0.34,
      metalness: 0.82,
    }),
  );

  const mattePolymerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14161a,
      roughness: 0.93,
      metalness: 0.08,
      bumpMap: weaponBumpTex,
      bumpScale: 0.005,
    }),
  );

  const phosphorCoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7faff,
      emissive: 0xe2ecfa,
      emissiveIntensity: 1.75,
      roughness: 0.15,
      metalness: 0.1,
    }),
  );

  const heatsinkThermalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4048,
      emissive: 0xdce6f5,
      emissiveIntensity: 0.05,
      roughness: 0.42,
      metalness: 0.74,
    }),
  );

  const hudTrackBgMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x090b0e,
    }),
  );

  const chargeFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf0f5fc,
    }),
  );

  const heatFillMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd0d8e6,
    }),
  );

  const muzzleFlashMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  // ===========================================================================
  // 1. PRIMARY SILHOUETTE: Stepped Brutalist G.B.E. Upper & Lower Receiver Chassis
  // ===========================================================================
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.054, -0.066);
  hullShape.lineTo(0.054, -0.066);
  hullShape.lineTo(0.058, -0.018);
  hullShape.lineTo(0.052, 0.044);
  hullShape.lineTo(0.031, 0.068);
  hullShape.lineTo(-0.031, 0.068);
  hullShape.lineTo(-0.052, 0.044);
  hullShape.lineTo(-0.058, -0.018);
  hullShape.closePath();

  const hullGeo = trackGeo(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.006,
      bevelSegments: 2,
    }),
  );
  hullGeo.translate(0, 0, -0.45);
  root.add(new THREE.Mesh(hullGeo, castReceiverMat));

  // Angled Rear Brutalist Backplate & Cheek/Stock Block (closest to player eye)
  const rearBlockGeo = trackGeo(new THREE.BoxGeometry(0.094, 0.112, 0.105));
  const rearBlock = new THREE.Mesh(rearBlockGeo, mattePolymerMat);
  rearBlock.position.set(0, -0.006, -0.072);
  root.add(rearBlock);

  // Lower Capacitor Magazine Well & Cantilevered Grip Frame
  const magWellGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.068, 0.14));
  const magWell = new THREE.Mesh(magWellGeo, mattePolymerMat);
  magWell.position.set(0, -0.088, -0.22);
  magWell.rotation.x = 0.18;
  root.add(magWell);

  const magBasePlateGeo = trackGeo(new THREE.BoxGeometry(0.078, 0.014, 0.146));
  const magBasePlate = new THREE.Mesh(magBasePlateGeo, brushedTitaniumMat);
  magBasePlate.position.set(0, -0.122, -0.226);
  magBasePlate.rotation.x = 0.18;
  root.add(magBasePlate);

  // Left-Flank Structural Cheek Armor Ribs & Recessed Capacitor Bay (prime first-person view angle!)
  const sideArmorRibGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.022, 0.34));
  const leftUpperRib = new THREE.Mesh(sideArmorRibGeo, brushedTitaniumMat);
  leftUpperRib.position.set(-0.059, 0.034, -0.28);
  root.add(leftUpperRib);

  const leftLowerRib = new THREE.Mesh(sideArmorRibGeo, darkChromeCoilMat);
  leftLowerRib.position.set(-0.061, -0.036, -0.29);
  root.add(leftLowerRib);

  // 3 Exposed High-Voltage Cylindrical Capacitor Cells along Left Receiver Bay
  const capCellGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.058, 10));
  capCellGeo.rotateX(Math.PI / 2);
  const capRingGeo = trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.01, 10));
  capRingGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const cz = -0.17 - i * 0.074;
    const cell = new THREE.Mesh(capCellGeo, phosphorCoreMat);
    cell.position.set(-0.055, -0.002, cz);
    root.add(cell);

    const clampRing = new THREE.Mesh(capRingGeo, brushedTitaniumMat);
    clampRing.position.set(-0.055, -0.002, cz);
    root.add(clampRing);
  }

  // ===========================================================================
  // 2. ARTICULATED RECIPROCATING BREECH BOLT CARRIER & LEFT CHARGING HANDLE
  // ===========================================================================
  const breechGroup = new THREE.Group();
  root.add(breechGroup);

  const boltCarrierGeo = trackGeo(new THREE.BoxGeometry(0.066, 0.034, 0.19));
  const boltCarrier = new THREE.Mesh(boltCarrierGeo, brushedTitaniumMat);
  boltCarrier.position.set(0, 0.066, -0.21);
  breechGroup.add(boltCarrier);

  // Machined Anti-Glare Serrations atop Bolt Carrier
  const serrationGeo = trackGeo(new THREE.BoxGeometry(0.052, 0.008, 0.012));
  for (let s = 0; s < 5; s++) {
    const fin = new THREE.Mesh(serrationGeo, darkChromeCoilMat);
    fin.position.set(0, 0.084, -0.14 - s * 0.032);
    breechGroup.add(fin);
  }

  // Cantilevered Left-Side Knurled Charging Handle (slams back visibly on every shot!)
  const handleStemGeo = trackGeo(new THREE.BoxGeometry(0.038, 0.01, 0.018));
  const handleStem = new THREE.Mesh(handleStemGeo, brushedTitaniumMat);
  handleStem.position.set(-0.048, 0.066, -0.16);
  breechGroup.add(handleStem);

  const handleKnobGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.026, 8));
  handleKnobGeo.rotateZ(Math.PI / 2);
  const handleKnob = new THREE.Mesh(handleKnobGeo, mattePolymerMat);
  handleKnob.position.set(-0.071, 0.066, -0.16);
  breechGroup.add(handleKnob);

  // Glowing Chamber Core exposed beneath Breech Port when bolt blows back
  const chamberGlowGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.018, 0.12));
  const chamberGlow = new THREE.Mesh(chamberGlowGeo, phosphorCoreMat);
  chamberGlow.position.set(0, 0.054, -0.22);
  root.add(chamberGlow);

  // ===========================================================================
  // 3. MULTI-FIN THERMAL RADIATOR HEATSINK BANK & SHROUD COLLAR
  // ===========================================================================
  const shroudCollarGeo = trackGeo(new THREE.BoxGeometry(0.104, 0.098, 0.095));
  const shroudCollar = new THREE.Mesh(shroudCollarGeo, mattePolymerMat);
  shroudCollar.position.set(0, 0.004, -0.47);
  root.add(shroudCollar);

  // 7 Stacked Radiator Cooling Fins that glow with thermal load during sustained fire
  const heatsinkFinGeo = trackGeo(new THREE.BoxGeometry(0.112, 0.084, 0.008));
  for (let f = 0; f < 7; f++) {
    const fin = new THREE.Mesh(heatsinkFinGeo, heatsinkThermalMat);
    fin.position.set(0, 0.008, -0.425 - f * 0.017);
    root.add(fin);
  }

  // ===========================================================================
  // 4. 3-CHAMBER FLUTED ROTARY APERTURE BORE TURRET (1x1 / 3x3 / BEAM)
  // ===========================================================================
  const rotaryDrum = new THREE.Group();
  rotaryDrum.position.set(0, 0.016, -0.345);
  root.add(rotaryDrum);

  const drumHubGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.094, 9));
  drumHubGeo.rotateX(Math.PI / 2);
  rotaryDrum.add(new THREE.Mesh(drumHubGeo, darkChromeCoilMat));

  const chamberSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.104, 10));
  chamberSleeveGeo.rotateX(Math.PI / 2);
  const chamberCoreGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.108, 8));
  chamberCoreGeo.rotateX(Math.PI / 2);

  for (let c = 0; c < 3; c++) {
    const ang = (c * Math.PI * 2) / 3 + Math.PI / 2;
    const cx = Math.cos(ang) * 0.026;
    const cy = Math.sin(ang) * 0.026;
    const sleeve = new THREE.Mesh(chamberSleeveGeo, brushedTitaniumMat);
    sleeve.position.set(cx, cy, 0);
    rotaryDrum.add(sleeve);

    const lens = new THREE.Mesh(chamberCoreGeo, phosphorCoreMat);
    lens.position.set(cx, cy, 0);
    rotaryDrum.add(lens);
  }

  // ===========================================================================
  // 5. ARTICULATED TWIN MAGNETIC ACCELERATOR RAIL ASSEMBLIES & INDUCTION CLAMPS
  // ===========================================================================
  const railBladeShape = new THREE.Shape();
  railBladeShape.moveTo(0, -0.014);
  railBladeShape.lineTo(0.35, -0.014);
  railBladeShape.lineTo(0.39, -0.003); // Sharp brutalist forward fang bevel
  railBladeShape.lineTo(0.365, 0.014);
  railBladeShape.lineTo(0, 0.016);
  railBladeShape.closePath();

  const railBladeGeo = trackGeo(
    new THREE.ExtrudeGeometry(railBladeShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 1,
    }),
  );
  // Rotate so length runs forward along -Z (from z = 0 to z = -0.39)
  railBladeGeo.rotateY(Math.PI / 2);
  railBladeGeo.translate(-0.008, 0, 0);

  const innerChannelGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.01, 0.355));
  const yokeClampGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.056, 0.018));
  const muzzleProngGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.038, 0.042));

  function buildAcceleratorRailSide(sideSign: -1 | 1): THREE.Group {
    const grp = new THREE.Group();
    grp.position.set(sideSign * 0.04, 0.016, -0.49);

    // Upper & Lower Parallel Accelerator Blades per side (4-rail quad-track G.B.E. silhouette!)
    const upperBlade = new THREE.Mesh(railBladeGeo, brushedTitaniumMat);
    upperBlade.position.set(0, 0.018, 0);
    grp.add(upperBlade);

    const lowerBlade = new THREE.Mesh(railBladeGeo, brushedTitaniumMat);
    lowerBlade.position.set(0, -0.018, 0);
    grp.add(lowerBlade);

    // Glowing Inner Plasma Containment Strip facing central bore
    const plasmaStrip = new THREE.Mesh(innerChannelGeo, phosphorCoreMat);
    plasmaStrip.position.set(-sideSign * 0.008, 0, -0.185);
    grp.add(plasmaStrip);

    // 4 Electromagnetic Induction Yoke C-Clamps binding upper & lower blades
    for (let k = 0; k < 4; k++) {
      const clamp = new THREE.Mesh(yokeClampGeo, darkChromeCoilMat);
      clamp.position.set(sideSign * 0.003, 0, -0.055 - k * 0.088);
      grp.add(clamp);
    }

    // Forward Crown Muzzle Stabilizer Prong
    const prong = new THREE.Mesh(muzzleProngGeo, mattePolymerMat);
    prong.position.set(sideSign * 0.002, 0, -0.365);
    grp.add(prong);

    return grp;
  }

  const leftRailGroup = buildAcceleratorRailSide(-1);
  const rightRailGroup = buildAcceleratorRailSide(1);
  root.add(leftRailGroup);
  root.add(rightRailGroup);

  // Central Suspended Gravitational Singularity Core Rod
  const coreGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.013, 0.42, 8));
  coreGeo.rotateX(Math.PI / 2);
  const muzzleCore = new THREE.Mesh(coreGeo, phosphorCoreMat);
  muzzleCore.position.set(0, 0.016, -0.64);
  root.add(muzzleCore);

  // Exact Muzzle Crown Anchor & 3D Volumetric Star Muzzle Flash
  const muzzleAnchor = new THREE.Object3D();
  muzzleAnchor.position.set(0, 0.016, -0.88);
  root.add(muzzleAnchor);

  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.position.copy(muzzleAnchor.position);
  muzzleFlashGroup.visible = false;
  root.add(muzzleFlashGroup);

  const flashSpikeGeo = trackGeo(new THREE.ConeGeometry(0.016, 0.165, 4));
  flashSpikeGeo.translate(0, 0.085, 0);
  for (let f = 0; f < 6; f++) {
    const spike = new THREE.Mesh(flashSpikeGeo, muzzleFlashMat);
    spike.rotation.z = (f * Math.PI) / 3;
    const lenScale = f % 2 === 0 ? 1.15 : 0.72;
    spike.scale.set(1, lenScale, 0.45);
    muzzleFlashGroup.add(spike);
  }
  const axialFlashGeo = trackGeo(new THREE.ConeGeometry(0.032, 0.19, 8, 1, true));
  axialFlashGeo.rotateX(-Math.PI / 2);
  const axialCone = new THREE.Mesh(axialFlashGeo, muzzleFlashMat);
  axialCone.position.z = -0.095;
  muzzleFlashGroup.add(axialCone);

  const muzzleShockRingGeo = trackGeo(new THREE.RingGeometry(0.056, 0.072, 24));
  const muzzleShockRing = new THREE.Mesh(muzzleShockRingGeo, muzzleFlashMat);
  muzzleShockRing.position.z = -0.025;
  muzzleFlashGroup.add(muzzleShockRing);

  // ===========================================================================
  // 6. ARMORED BRAIDED HIGH-VOLTAGE POWER CONDUIT HOSE (TubeGeometry)
  // ===========================================================================
  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.038, -0.078, -0.19),
    new THREE.Vector3(-0.074, -0.056, -0.28),
    new THREE.Vector3(-0.072, -0.022, -0.40),
    new THREE.Vector3(-0.046, 0.002, -0.48),
  ]);
  const conduitGeo = trackGeo(new THREE.TubeGeometry(conduitCurve, 16, 0.0095, 7, false));
  root.add(new THREE.Mesh(conduitGeo, darkChromeCoilMat));

  // Machined Hex Conduit Collar Couplings
  const collarCouplingGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.018, 6));
  const couplingRear = new THREE.Mesh(collarCouplingGeo, brushedTitaniumMat);
  couplingRear.position.set(-0.052, -0.068, -0.21);
  couplingRear.rotation.z = 0.6;
  root.add(couplingRear);

  const couplingFront = new THREE.Mesh(collarCouplingGeo, brushedTitaniumMat);
  couplingFront.position.set(-0.052, -0.004, -0.465);
  couplingFront.rotation.x = Math.PI / 2;
  root.add(couplingFront);

  // ===========================================================================
  // 7. UNDERSLUNG KINETIC GRAPPLE WINCH ASSEMBLY & CABLE FAIRLEAD JAW
  // ===========================================================================
  const winchSpool = new THREE.Group();
  winchSpool.position.set(0, -0.074, -0.40);
  root.add(winchSpool);

  const spoolCoreGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.066, 12));
  spoolCoreGeo.rotateZ(Math.PI / 2);
  winchSpool.add(new THREE.Mesh(spoolCoreGeo, darkChromeCoilMat));

  // Wound High-Tension Cable Coils & Geared End Flanges
  const flangeGeo = trackGeo(new THREE.CylinderGeometry(0.039, 0.039, 0.008, 10));
  flangeGeo.rotateZ(Math.PI / 2);
  const leftFlange = new THREE.Mesh(flangeGeo, brushedTitaniumMat);
  leftFlange.position.x = -0.034;
  winchSpool.add(leftFlange);

  const rightFlange = new THREE.Mesh(flangeGeo, brushedTitaniumMat);
  rightFlange.position.x = 0.034;
  winchSpool.add(rightFlange);

  const cableWrapGeo = trackGeo(new THREE.TorusGeometry(0.029, 0.0045, 6, 14));
  cableWrapGeo.rotateY(Math.PI / 2);
  for (let w = -2; w <= 2; w++) {
    const wrap = new THREE.Mesh(cableWrapGeo, brushedTitaniumMat);
    wrap.position.x = w * 0.011;
    winchSpool.add(wrap);
  }

  // Lower Grapple Fairlead Roller Cage & Hook Guard
  const guardFrameGeo = trackGeo(new THREE.BoxGeometry(0.064, 0.034, 0.175));
  const guardFrame = new THREE.Mesh(guardFrameGeo, mattePolymerMat);
  guardFrame.position.set(0, -0.078, -0.52);
  root.add(guardFrame);

  const rollerGeo = trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.058, 8));
  rollerGeo.rotateZ(Math.PI / 2);
  const rollerTop = new THREE.Mesh(rollerGeo, brushedTitaniumMat);
  rollerTop.position.set(0, -0.066, -0.605);
  root.add(rollerTop);

  const rollerBot = new THREE.Mesh(rollerGeo, brushedTitaniumMat);
  rollerBot.position.set(0, -0.088, -0.605);
  root.add(rollerBot);

  // ===========================================================================
  // 8. DIEGETIC REAR BACKPLATE TELEMETRY SIGHT & LIVE 3D CHARGE / HEAT METERS
  // ===========================================================================
  // Brutalist Hooded Rear Iron-Sight Arch + Tritium/Phosphor Alignment Posts
  const sightHoodGeo = trackGeo(new THREE.BoxGeometry(0.058, 0.028, 0.024));
  const sightHood = new THREE.Mesh(sightHoodGeo, mattePolymerMat);
  sightHood.position.set(0, 0.084, -0.095);
  root.add(sightHood);

  const sightPostGeo = trackGeo(new THREE.BoxGeometry(0.007, 0.016, 0.012));
  const leftSightPost = new THREE.Mesh(sightPostGeo, phosphorCoreMat);
  leftSightPost.position.set(-0.016, 0.083, -0.084);
  root.add(leftSightPost);

  const rightSightPost = new THREE.Mesh(sightPostGeo, phosphorCoreMat);
  rightSightPost.position.set(0.016, 0.083, -0.084);
  root.add(rightSightPost);

  // Front Blade Sight Post near Muzzle Crown
  const frontSightGeo = trackGeo(new THREE.BoxGeometry(0.008, 0.024, 0.018));
  const frontSight = new THREE.Mesh(frontSightGeo, brushedTitaniumMat);
  frontSight.position.set(0, 0.064, -0.485);
  root.add(frontSight);

  const frontSightPipGeo = trackGeo(new THREE.BoxGeometry(0.005, 0.008, 0.006));
  const frontSightPip = new THREE.Mesh(frontSightPipGeo, phosphorCoreMat);
  frontSightPip.position.set(0, 0.074, -0.476);
  root.add(frontSightPip);

  // Diegetic Rear Receiver Backplate Display Panel (directly facing camera at z = -0.018)
  const displayBezelGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.036, 0.008));
  const displayBezel = new THREE.Mesh(displayBezelGeo, brushedTitaniumMat);
  displayBezel.position.set(0, 0.028, -0.02);
  root.add(displayBezel);

  const barTrackGeo = trackGeo(new THREE.PlaneGeometry(0.054, 0.008));
  const chargeTrack = new THREE.Mesh(barTrackGeo, hudTrackBgMat);
  chargeTrack.position.set(0, 0.034, -0.015);
  root.add(chargeTrack);

  // Left-anchored Capacitor Charge Fill Bar
  const barFillGeo = trackGeo(new THREE.PlaneGeometry(0.052, 0.006));
  barFillGeo.translate(0.026, 0, 0); // Pivot at left edge so scale.x = 0..1 grows cleanly left-to-right!
  const chargeBarFill = new THREE.Mesh(barFillGeo, chargeFillMat);
  chargeBarFill.position.set(-0.026, 0.034, -0.0145);
  root.add(chargeBarFill);

  // Thermal Load Bar beneath Charge Bar
  const heatTrack = new THREE.Mesh(barTrackGeo, hudTrackBgMat);
  heatTrack.position.set(0, 0.021, -0.015);
  root.add(heatTrack);

  const heatBarFill = new THREE.Mesh(barFillGeo, heatFillMat);
  heatBarFill.position.set(-0.026, 0.021, -0.0145);
  heatBarFill.scale.x = 0.04;
  root.add(heatBarFill);

  // Base peripheral ergonomic stance (full articulated receiver visible in lower-right, >=85% clear center viewport)
  root.position.set(0.26, -0.20, -0.44);
  root.rotation.set(0.035, 0.085, -0.025, 'YXZ');

  let activeTint = new THREE.Color(0.91, 0.94, 0.98);

  function applyPalette(paletteId: CrtPaletteId): void {
    const spec = CRT_PALETTES[paletteId];
    activeTint.setRGB(spec.tintRgb[0], spec.tintRgb[1], spec.tintRgb[2]);

    castReceiverMat.color.setRGB(
      0.12 * spec.tintRgb[0],
      0.13 * spec.tintRgb[1],
      0.15 * spec.tintRgb[2],
    );
    brushedTitaniumMat.color.setRGB(
      0.70 * spec.tintRgb[0],
      0.73 * spec.tintRgb[1],
      0.78 * spec.tintRgb[2],
    );
    darkChromeCoilMat.color.setRGB(
      0.26 * spec.tintRgb[0],
      0.28 * spec.tintRgb[1],
      0.31 * spec.tintRgb[2],
    );
    mattePolymerMat.color.setRGB(
      0.045 * spec.tintRgb[0],
      0.05 * spec.tintRgb[1],
      0.058 * spec.tintRgb[2],
    );

    phosphorCoreMat.color.copy(activeTint);
    phosphorCoreMat.emissive.copy(activeTint);
    heatsinkThermalMat.color.setRGB(
      0.16 * spec.tintRgb[0],
      0.175 * spec.tintRgb[1],
      0.20 * spec.tintRgb[2],
    );
    heatsinkThermalMat.emissive.copy(activeTint);
    chargeFillMat.color.copy(activeTint);
    heatFillMat.color.copy(activeTint).multiplyScalar(0.85);
    muzzleFlashMat.color.copy(activeTint).lerp(new THREE.Color(1, 1, 1), 0.55);
  }

  applyPalette(CrtPaletteId.PHOSPHOR_WHITE);

  function updateArticulation(kin: WeaponKinematicsState, elapsedSec: number): void {
    // 1. Reciprocating Breech Bolt Carrier blowback
    breechGroup.position.z = kin.breechSlideZ;

    // 2. Twin Magnetic Accelerator Rails: mode posture (1x1 / 3x3 / BEAM) + Lorentz discharge snap!
    const totalHalfWidth = 0.04 + kin.modeRailSpread + kin.railDynamicSpread;
    leftRailGroup.position.x = -totalHalfWidth;
    rightRailGroup.position.x = totalHalfWidth;
    leftRailGroup.position.z = -0.49 + kin.modeRailExtend;
    rightRailGroup.position.z = -0.49 + kin.modeRailExtend;

    // Extend central singularity core & muzzle anchor with Lance mode rail extension
    muzzleCore.position.z = -0.64 + kin.modeRailExtend * 0.85;
    muzzleAnchor.position.z = -0.88 + kin.modeRailExtend;
    muzzleFlashGroup.position.z = muzzleAnchor.position.z;

    // 3. 3-Chamber Rotary Aperture Drum rotation
    rotaryDrum.rotation.z = kin.drumAngle;

    // 4. Diegetic Rear Backplate Capacitor Charge & Thermal Load Bars
    chargeBarFill.scale.x = Math.max(0.03, Math.min(1.0, kin.chargeRatio));
    heatBarFill.scale.x = Math.max(0.04, Math.min(1.0, kin.thermalHeat));

    // 5. Dynamic Core & Heatsink Radiance Pulse
    const flashBoost =
      kin.muzzleFlashTimer > 0
        ? (kin.muzzleFlashTimer / Math.max(0.01, kin.muzzleFlashDuration)) * 2.4
        : 0;
    const idlePulse = 0.12 * Math.sin(elapsedSec * 5.2);
    phosphorCoreMat.emissiveIntensity =
      0.65 + kin.chargeRatio * 1.15 + flashBoost + idlePulse;
    heatsinkThermalMat.emissiveIntensity = 0.03 + kin.thermalHeat * 1.35 + flashBoost * 0.25;

    // 6. 3D Volumetric Muzzle Blast Crown
    if (kin.muzzleFlashTimer > 0) {
      const t = kin.muzzleFlashTimer / Math.max(0.01, kin.muzzleFlashDuration);
      muzzleFlashGroup.visible = true;
      muzzleFlashGroup.rotation.z = kin.muzzleRollAngle;
      const flareScale = (0.58 + (1 - t) * 0.52) * (1 + kin.modeRailSpread * 10);
      muzzleFlashGroup.scale.set(flareScale, flareScale, 0.8 + t * 0.5);
      muzzleFlashMat.opacity = Math.min(1, t * 1.25);
    } else {
      muzzleFlashGroup.visible = false;
    }
  }

  function dispose(): void {
    weaponBumpTex.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }

  return {
    root,
    rotaryDrum,
    winchSpool,
    breechGroup,
    leftRailGroup,
    rightRailGroup,
    muzzleCore,
    muzzleAnchor,
    muzzleFlashGroup,
    chargeBarFill,
    heatBarFill,
    updateArticulation,
    applyPalette,
    dispose,
  };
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
