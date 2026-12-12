import {useEffect, useRef} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {audioEngine} from '../audio/drone';
import {
  CUTTER_MODES,
  CutterModeId,
  GamePhase,
  GRAPPLE_CONFIG,
  PLAYER_CONFIG,
  WORLD_CONFIG,
} from '../core/config';
import {
  makeChunkKey,
  megastructureStore,
  parseChunkKey,
  voxelToChunk,
  voxelToWorldCenter,
  voxelToWorldMin,
  worldToVoxel,
} from '../core/ssot';
import {
  createInitialPlayerState,
  fireGrappleHook,
  getAimDirection,
  getPlayerEyePosition,
  releaseGrappleHook,
  stepPlayerKinematics,
} from '../physics/kinematics';
import {MouseLookController, requestRawPointerLock} from '../physics/mouseLook';
import {executeVoxelCut, raycastVoxels} from '../physics/voxelOps';
import {createMonochromeCrtPass, updateCrtPassPalette} from '../render/crtPass';
import {
  applyPaletteToMaterialUniforms,
  createMegastructureVoxelMaterial,
} from '../render/materials';
import {
  applyCutterShotToGhosts,
  createInitialSurvivorState,
  rayHitsGhostBeforeWall,
  seedOpeningEncounter,
  stepSurvivorSimulation,
} from '../game/ghosts';
import {
  createGrappleAnchorClaw,
  createSurveyBeaconMonolith,
  createViewmodelEmitter,
  SurveyBeaconVisual,
} from '../render/models';
import {createDoomGhostSpriteSystem} from '../render/ghostSprites';
import {getBeaconInMacroCell, isVoxelSolid} from '../world/generator';
import {buildChunkMeshData, createThreeGeometryFromBuffers} from '../world/mesher';

// Module-scoped scratch math objects (Zero GC inside render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecMid = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _dummy = new THREE.Object3D();

const DEBRIS_POOL_CAPACITY = 160;
const DUST_COUNT = 320;

interface DebrisSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  scale: number;
  aspectX: number;
  aspectY: number;
  aspectZ: number;
  life: number;
  maxLife: number;
}

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export function MegastructureCanvas() {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Handle ?autostart=1 query parameter per Ultra Mode testability spec
    const params = new URLSearchParams(window.location.search);
    const shouldAutostart = params.get('autostart') === '1';
    megastructureStore.setPhase(shouldAutostart ? GamePhase.PLAYING : GamePhase.TITLE);

    const isSoftwareGl = detectSoftwareWebGL();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initRect = container.getBoundingClientRect();
    const initW = Math.max(320, initRect.width || window.innerWidth);
    const initH = Math.max(240, initRect.height || window.innerHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.dataset.testid = 'megastructure-canvas';
    renderer.domElement.className = 'block w-full h-full outline-none touch-none';
    renderer.domElement.tabIndex = 0;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const voidColor = new THREE.Color(0x07080a);
    scene.background = voidColor;
    scene.fog = new THREE.FogExp2(0x07080a, 0.0175);

    const camera = new THREE.PerspectiveCamera(76, initW / initH, 0.1, 195);
    camera.rotation.order = 'YXZ';
    scene.add(camera);

    // Studio RoomEnvironment reflection map on every device (same light intensities)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    // Warm/Cool Megastructure Lighting Rig (<= 1 shadow caster)
    const hemiLight = new THREE.HemisphereLight(0xc8d4e6, 0x1a1e26, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 1.35);
    keyLight.position.set(28, 64, 24);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 160;
      const d = 48;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);
    scene.add(keyLight.target);

    // Subtle cool abyssal rim light from below so bridges/stairs read crisply over chasms
    const abyssRimLight = new THREE.DirectionalLight(0x8ea2bd, 0.42);
    abyssRimLight.position.set(-18, -45, -25);
    scene.add(abyssRimLight);

    // First-person explorer headlamp
    const headlamp = new THREE.PointLight(0xeef3fa, 18.0, 42.0, 1.45);
    camera.add(headlamp);

    // First-person 8-part brutalist Viewmodel Rig attached to camera
    const viewmodel = createViewmodelEmitter();
    camera.add(viewmodel.root);

    // Shared Voxel Concrete Material & Shader Uniforms
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const {
      material: voxelMaterial,
      uniforms: voxelUniforms,
      bumpTexture,
    } = createMegastructureVoxelMaterial(maxAniso);

    // Post-processing Monochrome CRT pipeline (used on GPU; software WebGL uses single-pass shader grading)
    let composer: EffectComposer | null = null;
    let crtPass: ReturnType<typeof createMonochromeCrtPass> | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      crtPass = createMonochromeCrtPass(initW, initH);
      composer.addPass(crtPass);
    }

    // 3D Grapple Anchor Claw & Taut Tether Cable
    const grappleClaw = createGrappleAnchorClaw();
    scene.add(grappleClaw);

    // DOOM-Style 2D Billboarding Ghost Sprites, Projectiles, Soul Shards & Resonance Ward Ring
    const ghostSpriteSystem = createDoomGhostSpriteSystem();
    scene.add(ghostSpriteSystem.root);

    const tetherGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 6, 1, true);
    const tetherMat = new THREE.MeshBasicMaterial({color: 0xf2f6fc});
    const tetherMesh = new THREE.Mesh(tetherGeo, tetherMat);
    tetherMesh.visible = false;
    tetherMesh.frustumCulled = false;
    scene.add(tetherMesh);

    // 3D Voxel Cutter Gravitational Beam Flash Cylinder
    const beamGeo = new THREE.CylinderGeometry(0.09, 0.14, 1.0, 8, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.visible = false;
    beamMesh.frustumCulled = false;
    scene.add(beamMesh);
    let beamTimer = 0;

    // Zero-GC Pooled Faceted Concrete Spall & Rebar Splinter Debris InstancedMesh
    const debrisGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xd8dee8,
      roughness: 0.76,
      metalness: 0.22,
      flatShading: true,
    });
    const debrisInstanced = new THREE.InstancedMesh(debrisGeo, debrisMat, DEBRIS_POOL_CAPACITY);
    debrisInstanced.frustumCulled = false;
    const debrisPool: DebrisSlot[] = [];
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < DEBRIS_POOL_CAPACITY; i++) {
      debrisPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        scale: 0,
        aspectX: 1,
        aspectY: 1,
        aspectZ: 1,
        life: 0,
        maxLife: 1,
      });
      debrisInstanced.setMatrixAt(i, _dummy.matrix);
    }
    debrisInstanced.instanceMatrix.needsUpdate = true;
    scene.add(debrisInstanced);
    let debrisCursor = 0;

    function spawnVoxelDebris(centers: ReadonlyArray<readonly [number, number, number]>): void {
      for (let c = 0; c < centers.length; c++) {
        const [cx, cy, cz] = centers[c];
        const perVoxel = centers.length > 10 ? 2 : 4;
        for (let k = 0; k < perVoxel; k++) {
          const slot = debrisPool[debrisCursor];
          debrisCursor = (debrisCursor + 1) % DEBRIS_POOL_CAPACITY;
          const isRebarSplinter = k === 0 && Math.random() < 0.35;
          slot.active = true;
          slot.x = cx + (Math.random() - 0.5) * 1.1;
          slot.y = cy + (Math.random() - 0.5) * 1.1;
          slot.z = cz + (Math.random() - 0.5) * 1.1;
          slot.vx = (Math.random() - 0.5) * 9.5;
          slot.vy = 2.5 + Math.random() * 6.5;
          slot.vz = (Math.random() - 0.5) * 9.5;
          slot.rx = Math.random() * 6.28;
          slot.ry = Math.random() * 6.28;
          slot.scale = 0.55 + Math.random() * 0.85;
          slot.aspectX = isRebarSplinter ? 0.32 : 0.75 + Math.random() * 0.6;
          slot.aspectY = isRebarSplinter ? 0.32 : 0.55 + Math.random() * 0.55;
          slot.aspectZ = isRebarSplinter ? 2.15 : 0.8 + Math.random() * 0.65;
          slot.maxLife = 0.55 + Math.random() * 0.45;
          slot.life = slot.maxLife;
        }
      }
    }

    // Atmospheric Chasm Void Dust Motes (modularly wrapped around player in 3D)
    const dustPositions = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 56;
      dustPositions[i * 3 + 1] = (Math.random() - 0.5) * 56;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 56;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xd0d8e4,
      size: 0.13,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.frustumCulled = false;
    scene.add(dustPoints);

    // =========================================================================
    // INFINITE 3D VOXEL CHUNK STREAMER & SPATIAL BEACON REGISTRY
    // =========================================================================
    const chunkGroup = new THREE.Group();
    scene.add(chunkGroup);
    const chunkMeshes = new Map<string, THREE.Mesh | null>();
    const pendingChunkQueue: string[] = [];
    const pendingChunkSet = new Set<string>();

    const beaconGroup = new THREE.Group();
    scene.add(beaconGroup);
    const activeBeacons = new Map<
      string,
      {visual: SurveyBeaconVisual; worldPos: [number, number, number]}
    >();

    function buildOrRebuildChunk(key: string): void {
      pendingChunkSet.delete(key);
      const existing = chunkMeshes.get(key);
      if (existing) {
        chunkGroup.remove(existing);
        existing.geometry.dispose();
      }
      const [cx, cy, cz] = parseChunkKey(key);
      const buffers = buildChunkMeshData(cx, cy, cz, megastructureStore);
      if (!buffers) {
        chunkMeshes.set(key, null);
        return;
      }
      const geo = createThreeGeometryFromBuffers(buffers);
      const mesh = new THREE.Mesh(geo, voxelMaterial);
      if (!isSoftwareGl) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      chunkGroup.add(mesh);
      chunkMeshes.set(key, mesh);
    }

    let lastStreamCenterKey = '';

    function updateChunkStreaming(wx: number, wy: number, wz: number, immediateCenter = false): void {
      const pcx = voxelToChunk(worldToVoxel(wx));
      const pcy = voxelToChunk(worldToVoxel(wy));
      const pcz = voxelToChunk(worldToVoxel(wz));
      const centerKey = makeChunkKey(pcx, pcy, pcz);

      if (centerKey !== lastStreamCenterKey || immediateCenter) {
        lastStreamCenterKey = centerKey;
        const rxz = WORLD_CONFIG.ACTIVE_RADIUS_XZ;
        const ry = WORLD_CONFIG.ACTIVE_RADIUS_Y;
        const desiredKeys = new Set<string>();
        const candidates: Array<{key: string; distSq: number}> = [];

        for (let dy = -ry; dy <= ry; dy++) {
          for (let dz = -rxz; dz <= rxz; dz++) {
            for (let dx = -rxz; dx <= rxz; dx++) {
              const k = makeChunkKey(pcx + dx, pcy + dy, pcz + dz);
              desiredKeys.add(k);
              if (!chunkMeshes.has(k) && !pendingChunkSet.has(k)) {
                candidates.push({key: k, distSq: dx * dx + dy * dy + dz * dz});
              }
            }
          }
        }

        // Unload distant chunks & dispose GPU buffers
        for (const [key, mesh] of chunkMeshes.entries()) {
          if (!desiredKeys.has(key)) {
            if (mesh) {
              chunkGroup.remove(mesh);
              mesh.geometry.dispose();
            }
            chunkMeshes.delete(key);
          }
        }

        // Sort nearest chunks first
        candidates.sort((a, b) => a.distSq - b.distSq);
        for (const item of candidates) {
          if (immediateCenter && item.distSq <= 5) {
            buildOrRebuildChunk(item.key);
          } else {
            pendingChunkQueue.push(item.key);
            pendingChunkSet.add(item.key);
          }
        }

        // Stream Spatial Survey Beacons in 3x3x3 macro-cells around player
        const bCell = WORLD_CONFIG.BEACON_CELL_VOXELS;
        const pmx = Math.floor(worldToVoxel(wx) / bCell);
        const pmy = Math.floor(worldToVoxel(wy) / bCell);
        const pmz = Math.floor(worldToVoxel(wz) / bCell);
        const desiredBeacons = new Set<string>();

        for (let bdy = -1; bdy <= 1; bdy++) {
          for (let bdz = -1; bdz <= 1; bdz++) {
            for (let bdx = -1; bdx <= 1; bdx++) {
              const node = getBeaconInMacroCell(pmx + bdx, pmy + bdy, pmz + bdz);
              if (!node) continue;
              desiredBeacons.add(node.key);
              if (!activeBeacons.has(node.key)) {
                const visual = createSurveyBeaconMonolith();
                const bx = voxelToWorldCenter(node.vx);
                // Ground beacon flush on floor surface below node.vy
                let floorVy = node.vy;
                for (let scan = 0; scan < 6; scan++) {
                  if (isVoxelSolid(node.vx, floorVy - 1, node.vz, megastructureStore)) {
                    break;
                  }
                  floorVy--;
                }
                const by = voxelToWorldMin(floorVy);
                const bz = voxelToWorldCenter(node.vz);
                visual.group.position.set(bx, by, bz);
                visual.synced = megastructureStore.isBeaconSynced(node.key);
                beaconGroup.add(visual.group);
                activeBeacons.set(node.key, {visual, worldPos: [bx, by + 1.5, bz]});
              }
            }
          }
        }

        for (const [bKey, entry] of activeBeacons.entries()) {
          if (!desiredBeacons.has(bKey)) {
            beaconGroup.remove(entry.visual.group);
            activeBeacons.delete(bKey);
          }
        }
      }

      // Process dirty chunks modified by Voxel Cutter IMMEDIATELY on the same frame
      const dirty = megastructureStore.consumeDirtyChunks();
      for (let i = 0; i < dirty.length; i++) {
        buildOrRebuildChunk(dirty[i]);
      }

      // Stream queued background chunks within a strict <= 2.5ms frame budget so mouse look never stutters
      let builtCount = 0;
      const buildStartMs = performance.now();
      while (
        pendingChunkQueue.length > 0 &&
        builtCount < WORLD_CONFIG.MAX_CHUNK_BUILDS_PER_FRAME &&
        (builtCount === 0 || performance.now() - buildStartMs < 2.5)
      ) {
        const nextKey = pendingChunkQueue.shift()!;
        if (!pendingChunkSet.has(nextKey)) continue;
        buildOrRebuildChunk(nextKey);
        builtCount++;
      }
    }

    // Pre-build immediate Kilometer Zero spawn chunks before first paint!
    const player = createInitialPlayerState();
    const mouseLook = new MouseLookController(player.yaw, player.pitch);
    const initialSnap = megastructureStore.getSnapshot();
    mouseLook.applySettings({
      sensitivity: initialSnap.mouseSensitivity,
      smoothing: initialSnap.mouseSmoothing,
    });
    let hadPointerLockInSession = false;
    let canvasViewportW = initW;
    let canvasViewportH = initH;

    updateChunkStreaming(player.x, player.y, player.z, true);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Register reset & full run restart handlers in SSOT store
    let survivor = createInitialSurvivorState();
    seedOpeningEncounter(survivor, player.x, player.y, player.z, megastructureStore);
    let minAlt = Math.round(player.y);
    let maxAlt = Math.round(player.y);

    megastructureStore.registerResetHandler(() => {
      const fresh = createInitialPlayerState();
      Object.assign(player, fresh);
      mouseLook.resetAngles(player.yaw, player.pitch);
      updateChunkStreaming(player.x, player.y, player.z, true);
    });

    megastructureStore.registerRestartRunHandler(() => {
      const freshPlayer = createInitialPlayerState();
      Object.assign(player, freshPlayer);
      survivor = createInitialSurvivorState(Math.floor(performance.now()) || 733109);
      seedOpeningEncounter(survivor, player.x, player.y, player.z, megastructureStore);
      minAlt = Math.round(player.y);
      maxAlt = Math.round(player.y);
      mouseLook.resetAngles(player.yaw, player.pitch);
      updateChunkStreaming(player.x, player.y, player.z, true);
      megastructureStore.updateHud({
        playerHp: survivor.playerHp,
        playerMaxHp: survivor.playerMaxHp,
        playerGhostHp: survivor.playerGhostHp,
        hurtFlashAlpha: 0,
        hitMarkerActive: false,
        wave: 1,
        survivalTimeSec: 0,
        ghostsBanished: 0,
        activeGhostsCount: survivor.ghosts.length,
        survivorLevel: 1,
        xpProgressRatio: 0,
        finalRun: null,
      });
    });

    // =========================================================================
    // UNIFIED INPUT HUB (Keyboard + Raw PointerLock + Stabilized Drag Fallback)
    // =========================================================================
    const keysHeld = new Set<string>();
    let primaryMouseHeld = false;
    let jumpJustPressed = false;
    let cutterRecoil = 0;
    let hitstopTimer = 0;
    let cameraShakeTrauma = 0;

    function clearInputs(): void {
      keysHeld.clear();
      primaryMouseHeld = false;
      jumpJustPressed = false;
      mouseLook.endDrag();
    }

    function syncPlayerAimFromController(): void {
      player.yaw = mouseLook.yaw;
      player.pitch = mouseLook.pitch;
    }

    function performVoxelCutAction(): void {
      syncPlayerAimFromController();
      const snap = megastructureStore.getSnapshot();
      if (snap.phase !== GamePhase.PLAYING || survivor.isDefeated) return;
      if (player.cutterCooldown > 0) return;

      const modeSpec = CUTTER_MODES[snap.cutterMode];
      // Survivor levels slightly accelerate fire cadence
      const cadenceBoost = Math.max(0.68, 1 - (survivor.survivorLevel - 1) * 0.04);
      player.cutterCooldown = modeSpec.cooldownSec * cadenceBoost;

      const [ex, ey, ez] = getPlayerEyePosition(player);
      const [dx, dy, dz] = getAimDirection(player.yaw, player.pitch);

      // Check whether a flying ghost intercepts a non-piercing Precision shot before any concrete wall
      const wallProbe = raycastVoxels(ex, ey, ez, dx, dy, dz, modeSpec.maxRangeMeters, megastructureStore);
      const maxWallDist = wallProbe.hit ? wallProbe.distance : modeSpec.maxRangeMeters;
      const ghostInterceptDist =
        snap.cutterMode === CutterModeId.PRECISION
          ? rayHitsGhostBeforeWall(
              survivor,
              ex,
              ey,
              ez,
              dx,
              dy,
              dz,
              maxWallDist,
              modeSpec.combatHitRadius,
            )
          : null;

      // Only carve concrete if Precision didn't stop directly on an airborne ghost in front of the wall
      const res =
        ghostInterceptDist !== null
          ? {
              hit: false,
              carvedCount: 0,
              impactPoint: [
                ex + dx * ghostInterceptDist,
                ey + dy * ghostInterceptDist,
                ez + dz * ghostInterceptDist,
              ] as const,
              beamEndPoint: [
                ex + dx * ghostInterceptDist,
                ey + dy * ghostInterceptDist,
                ez + dz * ghostInterceptDist,
              ] as const,
              debrisCenters: [] as ReadonlyArray<readonly [number, number, number]>,
            }
          : executeVoxelCut(ex, ey, ez, dx, dy, dz, snap.cutterMode, megastructureStore);

      const combatBeamLen =
        snap.cutterMode === CutterModeId.LANCE
          ? modeSpec.maxRangeMeters
          : ghostInterceptDist !== null
            ? ghostInterceptDist + 0.8
            : wallProbe.hit
              ? wallProbe.distance + 0.6
              : modeSpec.maxRangeMeters;

      const combatRes = applyCutterShotToGhosts(
        survivor,
        ex,
        ey,
        ez,
        dx,
        dy,
        dz,
        combatBeamLen,
        snap.cutterMode,
      );

      // Visual & physical feedback (recoil, beam flash, pooled rubble/ectoplasm burst, hitstop)
      cutterRecoil = snap.cutterMode === CutterModeId.PRECISION ? 0.08 : 0.14;
      audioEngine.playCutterPulse(snap.cutterMode !== CutterModeId.PRECISION);

      if (combatRes.hitCount > 0) {
        audioEngine.playGhostHit(combatRes.killCount > 0);
        spawnVoxelDebris(combatRes.hitPositions);
        cameraShakeTrauma = Math.min(
          1.0,
          cameraShakeTrauma + (combatRes.killCount > 0 ? 0.34 : 0.16),
        );
        if (combatRes.killCount > 0) {
          hitstopTimer = Math.max(hitstopTimer, 0.028);
        }
      }

      // Position 3D beam flash from emitter muzzle to impact/end point
      viewmodel.muzzleCore.getWorldPosition(_vecA);
      _vecB.set(res.beamEndPoint[0], res.beamEndPoint[1], res.beamEndPoint[2]);
      const beamLen = _vecA.distanceTo(_vecB);
      if (beamLen > 0.2) {
        _vecMid.addVectors(_vecA, _vecB).multiplyScalar(0.5);
        beamMesh.position.copy(_vecMid);
        const radiusScale =
          snap.cutterMode === CutterModeId.BREACH
            ? 2.1
            : snap.cutterMode === CutterModeId.LANCE
              ? 1.65
              : 1.0;
        beamMesh.scale.set(radiusScale, beamLen, radiusScale);
        _vecB.sub(_vecA).normalize();
        _quat.setFromUnitVectors(_upAxis, _vecB);
        beamMesh.quaternion.copy(_quat);
        beamMesh.visible = true;
        beamTimer = 0.11;
      }

      if (res.hit && res.carvedCount > 0) {
        spawnVoxelDebris(res.debrisCenters);
        cameraShakeTrauma = Math.min(1.0, cameraShakeTrauma + (res.carvedCount > 4 ? 0.42 : 0.22));
        hitstopTimer = Math.max(hitstopTimer, res.carvedCount > 8 ? 0.032 : 0.016);
        // Rebuild dirty chunks immediately so hole opens this frame
        const dirty = megastructureStore.consumeDirtyChunks();
        for (let i = 0; i < dirty.length; i++) {
          buildOrRebuildChunk(dirty[i]);
        }
      }
    }

    function toggleOrFireGrapple(): void {
      const snap = megastructureStore.getSnapshot();
      if (snap.phase !== GamePhase.PLAYING || survivor.isDefeated) return;
      syncPlayerAimFromController();
      if (player.grappleActive) {
        releaseGrappleHook(player, false);
      } else {
        const latched = fireGrappleHook(player, megastructureStore);
        if (latched) {
          audioEngine.playGrappleLatch();
          cameraShakeTrauma = Math.min(1.0, cameraShakeTrauma + 0.18);
        }
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const snap = megastructureStore.getSnapshot();

      // Title screen & Game Over Enter / Space handshake
      if (snap.phase === GamePhase.TITLE) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          clearInputs();
          megastructureStore.setPhase(GamePhase.PLAYING);
          renderer.domElement.focus();
        }
        return;
      }

      if (snap.phase === GamePhase.GAMEOVER) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          clearInputs();
          megastructureStore.triggerRestartRun();
          megastructureStore.setPhase(GamePhase.PLAYING);
          renderer.domElement.focus();
        }
        return;
      }

      // Pause / Resume toggle
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        if (snap.phase === GamePhase.PLAYING) {
          document.exitPointerLock?.();
          clearInputs();
          megastructureStore.setPhase(GamePhase.PAUSED);
        } else if (snap.phase === GamePhase.PAUSED) {
          clearInputs();
          megastructureStore.setPhase(GamePhase.PLAYING);
          renderer.domElement.focus();
        }
        return;
      }

      if (snap.phase !== GamePhase.PLAYING) return;

      if (!keysHeld.has(e.code)) {
        if (e.code === 'Space') jumpJustPressed = true;
        if (e.code === 'KeyF') performVoxelCutAction();
        if (e.code === 'KeyQ' || e.code === 'KeyE') toggleOrFireGrapple();
        if (e.code === 'KeyR') megastructureStore.cycleCutterMode(1);
        if (e.code === 'Digit1') megastructureStore.setCutterMode(CutterModeId.PRECISION);
        if (e.code === 'Digit2') megastructureStore.setCutterMode(CutterModeId.BREACH);
        if (e.code === 'Digit3') megastructureStore.setCutterMode(CutterModeId.LANCE);
        if (e.code === 'KeyC') megastructureStore.cycleCrtPalette();
        if (e.code === 'KeyM') {
          const muted = megastructureStore.toggleAudioMuted();
          audioEngine.setMuted(muted);
        }
        if (e.code === 'KeyH') megastructureStore.toggleHudCollapsed();
      }

      keysHeld.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeld.delete(e.code);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const snap = megastructureStore.getSnapshot();
      if (snap.phase !== GamePhase.PLAYING) return;

      const isLocked = document.pointerLockElement === renderer.domElement;
      if (!isLocked) {
        void requestRawPointerLock(renderer.domElement);
        if (e.button === 0) {
          mouseLook.beginDrag(e.clientX, e.clientY);
          // When re-capturing mouse after Alt-Tab/unlock, avoid misfiring a destructive cut
          if (hadPointerLockInSession) {
            return;
          }
        }
      }

      if (e.button === 0) {
        primaryMouseHeld = true;
        performVoxelCutAction();
      } else if (e.button === 2) {
        e.preventDefault();
        syncPlayerAimFromController();
        if (!player.grappleActive) {
          const latched = fireGrappleHook(player, megastructureStore);
          if (latched) {
            audioEngine.playGrappleLatch();
            cameraShakeTrauma = Math.min(1.0, cameraShakeTrauma + 0.18);
          }
        } else {
          releaseGrappleHook(player, false);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 0) {
        primaryMouseHeld = false;
        mouseLook.endDrag();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const snap = megastructureStore.getSnapshot();
      if (snap.phase !== GamePhase.PLAYING) return;

      const isLocked = document.pointerLockElement === renderer.domElement;
      if (isLocked) {
        if (!mouseLook.isPointerLocked) {
          mouseLook.notifyPointerLockChange(true, performance.now());
        }
        mouseLook.ingestLockedDelta(
          e.movementX,
          e.movementY,
          performance.now(),
          canvasViewportW,
          canvasViewportH,
        );
      } else {
        if (mouseLook.isPointerLocked) {
          mouseLook.notifyPointerLockChange(false, performance.now());
        }
        mouseLook.ingestDragPoint(e.clientX, e.clientY);
      }
    };

    const onWheel = (e: WheelEvent) => {
      const snap = megastructureStore.getSnapshot();
      if (snap.phase !== GamePhase.PLAYING) return;
      if (Math.abs(e.deltaY) > 4) {
        megastructureStore.cycleCutterMode(e.deltaY > 0 ? 1 : -1);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === renderer.domElement;
      if (locked) {
        hadPointerLockInSession = true;
      }
      mouseLook.notifyPointerLockChange(locked, performance.now());
      megastructureStore.updateHud({pointerLocked: locked});
    };

    const onBlurOrVisibility = () => {
      clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrVisibility);
    document.addEventListener('visibilitychange', onBlurOrVisibility);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    const canvasEl = renderer.domElement;
    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointermove', onPointerMove);
    canvasEl.addEventListener('wheel', onWheel, {passive: true});
    canvasEl.addEventListener('contextmenu', onContextMenu);

    // Sync CRT palette & mouse preferences from SSOT store
    let lastAppliedPalette = megastructureStore.getSnapshot().crtPalette;
    let lastSens = initialSnap.mouseSensitivity;
    let lastSmooth = initialSnap.mouseSmoothing;
    applyPaletteToMaterialUniforms(voxelUniforms, lastAppliedPalette);
    ghostSpriteSystem.applyPalette(lastAppliedPalette);
    if (crtPass) updateCrtPassPalette(crtPass, lastAppliedPalette);

    const unsubscribeStore = megastructureStore.subscribe(() => {
      const snap = megastructureStore.getSnapshot();
      if (snap.crtPalette !== lastAppliedPalette) {
        lastAppliedPalette = snap.crtPalette;
        applyPaletteToMaterialUniforms(voxelUniforms, snap.crtPalette);
        ghostSpriteSystem.applyPalette(snap.crtPalette);
        if (crtPass) updateCrtPassPalette(crtPass, snap.crtPalette);
      }
      if (snap.mouseSensitivity !== lastSens || snap.mouseSmoothing !== lastSmooth) {
        lastSens = snap.mouseSensitivity;
        lastSmooth = snap.mouseSmoothing;
        mouseLook.applySettings({
          sensitivity: snap.mouseSensitivity,
          smoothing: snap.mouseSmoothing,
        });
      }
      audioEngine.setMuted(snap.audioMuted);
    });

    // Live ResizeObserver for crisp viewport sizing
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(320, Math.floor(entry.contentRect.width));
      const h = Math.max(240, Math.floor(entry.contentRect.height));
      canvasViewportW = w;
      canvasViewportH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (crtPass) crtPass.uniforms.uResolution.value.set(w, h);
    });
    resizeObserver.observe(container);

    // =========================================================================
    // MAIN SIMULATION & SOFTWARE-WEBGL PACED RENDER LOOP
    // =========================================================================
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsedTotal = 0;
    let hudSyncAccumulator = 0.1;
    let smoothedDrumAngle = 0;

    function afterDraw(cb: () => void): void {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick(): void {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTime) * 0.001;
      lastTime = now;
      // Preserve true 1:1 wall-clock responsiveness during 80ms software-WebGL pacing while clamping each physics step <= 0.05s
      const wallDt = Math.min(Math.max(rawDt, 0.001), 0.16);
      const dt = Math.min(wallDt, 0.05);
      elapsedTotal += wallDt;

      voxelUniforms.uTime.value = elapsedTotal;
      if (crtPass) crtPass.uniforms.uTime.value = elapsedTotal;

      const snap = megastructureStore.getSnapshot();

      if (snap.phase === GamePhase.TITLE) {
        // Live World Camera Tour gliding across the Kilometer Zero megastructure chasm!
        const t = elapsedTotal * 0.22;
        const camX = Math.sin(t) * 6.5;
        const camY = 6.2 + Math.sin(t * 0.7) * 2.4;
        const camZ = 4.0 - Math.cos(t * 0.5) * 4.5;
        camera.position.set(camX, camY, camZ);
        _vecA.set(Math.sin(t * 0.6) * 3.0, 4.5, -24.0);
        camera.lookAt(_vecA);
        viewmodel.root.visible = false;
        ghostSpriteSystem.root.visible = false;
        updateChunkStreaming(0, 2, -6, false);
      } else if (snap.phase === GamePhase.PLAYING) {
        viewmodel.root.visible = true;
        ghostSpriteSystem.root.visible = true;

        // Keyboard look support (Arrow keys) + frame-synced MouseLookController damping
        const keyTurnSpeed = 2.1;
        let keyYawDelta = 0;
        let keyPitchDelta = 0;
        if (keysHeld.has('ArrowLeft')) keyYawDelta += keyTurnSpeed * wallDt;
        if (keysHeld.has('ArrowRight')) keyYawDelta -= keyTurnSpeed * wallDt;
        if (keysHeld.has('ArrowUp')) keyPitchDelta += keyTurnSpeed * 0.85 * wallDt;
        if (keysHeld.has('ArrowDown')) keyPitchDelta -= keyTurnSpeed * 0.85 * wallDt;
        if (keyYawDelta !== 0 || keyPitchDelta !== 0) {
          mouseLook.addKeyboardTurn(keyYawDelta, keyPitchDelta);
        }

        const lookAngles = mouseLook.step(wallDt);
        player.yaw = lookAngles.yaw;
        player.pitch = lookAngles.pitch;

        // Continuous Hold-to-Fire support for LMB / F during Vampire Survivors swarms!
        if ((primaryMouseHeld || keysHeld.has('KeyF')) && player.cutterCooldown <= 0) {
          performVoxelCutAction();
        }

        // Advance simulation physics & flying ghost swarm AI in <= 0.05s clamped steps across wallDt
        let triggeredGameOver = false;
        if (hitstopTimer > 0) {
          hitstopTimer = Math.max(0, hitstopTimer - wallDt);
        } else {
          const moveForward =
            (keysHeld.has('KeyW') ? 1 : 0) - (keysHeld.has('KeyS') ? 1 : 0);
          const moveRight =
            (keysHeld.has('KeyD') ? 1 : 0) - (keysHeld.has('KeyA') ? 1 : 0);

          let remDt = wallDt;
          while (remDt > 1e-5) {
            const stepDt = Math.min(remDt, 0.05);
            if (!survivor.isDefeated) {
              stepPlayerKinematics(
                player,
                {
                  moveForward,
                  moveRight,
                  sprint: keysHeld.has('ShiftLeft') || keysHeld.has('ShiftRight'),
                  jumpJustPressed,
                  jumpHeld: keysHeld.has('Space'),
                },
                stepDt,
                megastructureStore,
              );
            }
            jumpJustPressed = false;

            const combatEvents = stepSurvivorSimulation(
              survivor,
              player.x,
              player.y,
              player.z,
              player.yaw,
              player.pitch,
              stepDt,
              megastructureStore,
            );

            if (combatEvents.playerDamaged) {
              player.vx += combatEvents.knockbackX;
              player.vy = Math.max(player.vy, combatEvents.knockbackY);
              player.vz += combatEvents.knockbackZ;
              cameraShakeTrauma = Math.min(1.0, cameraShakeTrauma + 0.58);
              hitstopTimer = Math.max(hitstopTimer, 0.036);
              audioEngine.playPlayerHurt();
            }
            if (combatEvents.telegraphTriggered) {
              audioEngine.playGhostTelegraph(combatEvents.telegraphIsBanshee);
            }
            if (combatEvents.soulsCollected > 0) {
              audioEngine.playSoulPickup(combatEvents.leveledUp);
            }
            if (combatEvents.autoWardTriggered) {
              audioEngine.playGhostHit(combatEvents.autoWardKills > 0);
            }
            if (combatEvents.triggerGameOver) {
              triggeredGameOver = true;
              break;
            }

            remDt -= stepDt;
          }
        }

        if (triggeredGameOver) {
          document.exitPointerLock?.();
          clearInputs();
          megastructureStore.recordGameOver({
            survivalTimeSec: survivor.survivalTimeSec,
            wave: survivor.wave,
            ghostsBanished: survivor.ghostsBanished,
            survivorLevel: survivor.survivorLevel,
          });
        }

        // Stream infinite horizontal & vertical voxel chunks around player
        updateChunkStreaming(player.x, player.y, player.z, false);

        // Keep directional shadow frustum centered on explorer
        keyLight.position.set(player.x + 28, player.y + 64, player.z + 24);
        keyLight.target.position.set(player.x, player.y, player.z);
        keyLight.target.updateMatrixWorld();

        // Sync camera transform with distance-synced gait bob + smooth harmonic recoil (zero white-noise yaw twitch)
        const [ex, ey, ez] = getPlayerEyePosition(player);
        const horizSpeed = Math.hypot(player.vx, player.vz);
        const totalSpeed = Math.hypot(player.vx, player.vy, player.vz);
        const bobWeight = player.grounded ? Math.min(1, horizSpeed / PLAYER_CONFIG.WALK_SPEED) : 0;
        const bobY = Math.sin(player.walkDistance * 2.3) * 0.045 * bobWeight;
        const bobX = Math.cos(player.walkDistance * 1.15) * 0.025 * bobWeight;

        cameraShakeTrauma = Math.max(0, cameraShakeTrauma - dt * 3.2);
        const shakeEnv = cameraShakeTrauma * cameraShakeTrauma;
        const recoilPitch = Math.sin(elapsedTotal * 36.0) * shakeEnv * 0.008;
        const recoilRoll = Math.cos(elapsedTotal * 29.0) * shakeEnv * 0.005;

        camera.position.set(ex + bobX, ey + bobY, ez);
        camera.rotation.set(player.pitch + recoilPitch, player.yaw, recoilRoll, 'YXZ');

        // Dynamic FOV widening during high-speed grapple flight
        const targetFov = 76 + Math.min(11, Math.max(0, totalSpeed - 9) * 0.55);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 8, dt);
          camera.updateProjectionMatrix();
        }

        // Animate 8-part Viewmodel Emitter (recoil damping, rotary bore drum, grapple winch spin)
        cutterRecoil = THREE.MathUtils.damp(cutterRecoil, 0, 16, dt);
        const targetDrumAngle = (snap.cutterMode * Math.PI * 2) / 3;
        smoothedDrumAngle = THREE.MathUtils.damp(smoothedDrumAngle, targetDrumAngle, 14, dt);
        viewmodel.rotaryDrum.rotation.z = smoothedDrumAngle;
        if (player.grappleActive) {
          viewmodel.winchSpool.rotation.x -= dt * 24;
        }
        viewmodel.root.position.set(
          0.28 + bobX * 0.35,
          -0.25 - Math.abs(bobY) * 0.35 - cutterRecoil * 0.12,
          -0.12 + cutterRecoil,
        );
        viewmodel.root.rotation.x = cutterRecoil * 0.65;

        // Update 3D Grapple Claw & Tether Cable
        if (player.grappleActive) {
          grappleClaw.visible = true;
          grappleClaw.position.set(
            player.grappleAnchor[0],
            player.grappleAnchor[1],
            player.grappleAnchor[2],
          );
          _vecA.set(
            player.grappleAnchor[0] - player.grappleNormal[0],
            player.grappleAnchor[1] - player.grappleNormal[1],
            player.grappleAnchor[2] - player.grappleNormal[2],
          );
          grappleClaw.lookAt(_vecA);

          viewmodel.winchSpool.getWorldPosition(_vecA);
          _vecB.set(player.grappleAnchor[0], player.grappleAnchor[1], player.grappleAnchor[2]);
          const cableLen = _vecA.distanceTo(_vecB);
          if (cableLen > 0.25) {
            _vecMid.addVectors(_vecA, _vecB).multiplyScalar(0.5);
            tetherMesh.position.copy(_vecMid);
            tetherMesh.scale.set(1, cableLen, 1);
            _vecB.sub(_vecA).normalize();
            _quat.setFromUnitVectors(_upAxis, _vecB);
            tetherMesh.quaternion.copy(_quat);
            tetherMesh.visible = true;
          } else {
            tetherMesh.visible = false;
          }
        } else {
          grappleClaw.visible = false;
          tetherMesh.visible = false;
        }

        // Update Spatial Survey Beacons & Proximity Synchronization
        let nearestBeaconDist = Infinity;
        for (const [bKey, entry] of activeBeacons.entries()) {
          const {visual, worldPos} = entry;
          visual.coreRingA.rotation.y = elapsedTotal * 1.1;
          visual.coreRingA.rotation.x = Math.sin(elapsedTotal * 0.7) * 0.4;
          visual.coreRingB.rotation.z = -elapsedTotal * 1.6;
          visual.coreCrystal.rotation.y = -elapsedTotal * 2.0;
          visual.coreCrystal.position.y = 1.88 + Math.sin(elapsedTotal * 2.2) * 0.08;

          const d = Math.hypot(
            player.x - worldPos[0],
            player.y + 1.0 - worldPos[1],
            player.z - worldPos[2],
          );
          if (!visual.synced && d < nearestBeaconDist) {
            nearestBeaconDist = d;
          }
          if (!visual.synced && d <= 3.8) {
            visual.synced = true;
            visual.coreCrystal.scale.setScalar(1.45);
            if (megastructureStore.markBeaconSynced(bKey)) {
              audioEngine.playGrappleLatch();
            }
          }
        }

        // Throttled <= 10Hz SSOT HUD Telemetry Sync (never triggers 60Hz React renders)
        hudSyncAccumulator += wallDt;
        if (hudSyncAccumulator >= 0.1) {
          hudSyncAccumulator = 0;
          const altInt = Math.round(player.y);
          if (altInt < minAlt) minAlt = altInt;
          if (altInt > maxAlt) maxAlt = altInt;

          const [adx, ady, adz] = getAimDirection(player.yaw, player.pitch);
          const aimHit = raycastVoxels(
            ex,
            ey,
            ez,
            adx,
            ady,
            adz,
            GRAPPLE_CONFIG.MAX_RANGE_METERS,
            megastructureStore,
          );

          let livingGhosts = 0;
          for (let i = 0; i < survivor.ghosts.length; i++) {
            if (!survivor.ghosts[i].dying) livingGhosts++;
          }

          const stratumMeters = WORLD_CONFIG.STRATUM_HEIGHT_VOXELS * WORLD_CONFIG.VOXEL_SIZE;
          megastructureStore.updateHud({
            playerHp: Math.round(survivor.playerHp),
            playerMaxHp: Math.round(survivor.playerMaxHp),
            playerGhostHp: Math.round(survivor.playerGhostHp),
            hurtFlashAlpha: Math.round(survivor.hurtFlashAlpha * 100) / 100,
            hitMarkerActive: survivor.hitMarkerTimer > 0,
            wave: survivor.wave,
            survivalTimeSec: Math.floor(survivor.survivalTimeSec),
            ghostsBanished: survivor.ghostsBanished,
            activeGhostsCount: livingGhosts,
            survivorLevel: survivor.survivorLevel,
            xpProgressRatio:
              Math.round((survivor.xp / Math.max(1, survivor.xpToNextLevel)) * 100) / 100,
            stratumY: Math.floor(player.y / stratumMeters),
            altitudeMeters: altInt,
            sectorX: Math.floor(player.x / 32),
            sectorZ: Math.floor(player.z / 32),
            minAltitudeReached: minAlt,
            maxAltitudeReached: maxAlt,
            grappleActive: player.grappleActive,
            grappleTargetValid: aimHit.hit && aimHit.distance >= 1.6,
            grappleDistanceMeters: player.grappleActive
              ? Math.round(
                  Math.hypot(
                    player.grappleAnchor[0] - ex,
                    player.grappleAnchor[1] - ey,
                    player.grappleAnchor[2] - ez,
                  ),
                )
              : aimHit.hit
                ? Math.round(aimHit.distance)
                : 0,
            nearestBeaconMeters: Number.isFinite(nearestBeaconDist)
              ? Math.round(nearestBeaconDist)
              : 0,
          });
        }
      }

      // Sync Doom 2D Billboarding Ghost Sprites to face camera every frame
      if (snap.phase !== GamePhase.TITLE) {
        ghostSpriteSystem.syncFromState(survivor, camera, elapsedTotal);
      }

      // Fade 3D Voxel Cutter Beam Flash
      if (beamTimer > 0) {
        beamTimer = Math.max(0, beamTimer - dt);
        beamMat.opacity = (beamTimer / 0.11) * 0.92;
        if (beamTimer === 0) beamMesh.visible = false;
      }

      // Step Zero-GC Pooled Voxel Debris Particles
      let anyDebrisUpdated = false;
      for (let i = 0; i < DEBRIS_POOL_CAPACITY; i++) {
        const slot = debrisPool[i];
        if (!slot.active) continue;
        anyDebrisUpdated = true;
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.active = false;
          _dummy.scale.set(0, 0, 0);
          _dummy.updateMatrix();
          debrisInstanced.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        slot.vy -= 22.0 * dt;
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        slot.z += slot.vz * dt;
        slot.rx += dt * 7.5;
        slot.ry += dt * 5.2;

        const s = slot.scale * Math.min(1, (slot.life / slot.maxLife) * 1.4);
        _dummy.position.set(slot.x, slot.y, slot.z);
        _dummy.rotation.set(slot.rx, slot.ry, 0);
        _dummy.scale.set(s * slot.aspectX, s * slot.aspectY, s * slot.aspectZ);
        _dummy.updateMatrix();
        debrisInstanced.setMatrixAt(i, _dummy.matrix);
      }
      if (anyDebrisUpdated) {
        debrisInstanced.instanceMatrix.needsUpdate = true;
      }

      // Keep void dust motes wrapped around active camera position
      const dAttr = dustGeo.attributes.position as THREE.BufferAttribute;
      const dArr = dAttr.array as Float32Array;
      const cx = camera.position.x;
      const cy = camera.position.y;
      const cz = camera.position.z;
      for (let i = 0; i < DUST_COUNT; i++) {
        const i3 = i * 3;
        dArr[i3 + 1] -= dt * 0.45;
        if (dArr[i3] - cx > 28) dArr[i3] -= 56;
        else if (dArr[i3] - cx < -28) dArr[i3] += 56;
        if (dArr[i3 + 1] - cy > 28) dArr[i3 + 1] -= 56;
        else if (dArr[i3 + 1] - cy < -28) dArr[i3 + 1] += 56;
        if (dArr[i3 + 2] - cz > 28) dArr[i3 + 2] -= 56;
        else if (dArr[i3 + 2] - cz < -28) dArr[i3 + 2] += 56;
      }
      dAttr.needsUpdate = true;

      // Render Frame
      if (isSoftwareGl || !composer) {
        renderer.render(scene, camera);
      } else {
        composer.render();
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      unsubscribeStore();
      resizeObserver.disconnect();

      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrVisibility);
      document.removeEventListener('visibilitychange', onBlurOrVisibility);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointermove', onPointerMove);
      canvasEl.removeEventListener('wheel', onWheel);
      canvasEl.removeEventListener('contextmenu', onContextMenu);

      for (const mesh of chunkMeshes.values()) {
        mesh?.geometry.dispose();
      }
      chunkMeshes.clear();

      tetherGeo.dispose();
      tetherMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      debrisGeo.dispose();
      debrisMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      ghostSpriteSystem.dispose();
      bumpTexture.dispose();
      voxelMaterial.dispose();
      envRT.dispose();
      composer?.dispose();
      renderer.dispose();
      if (canvasEl.parentElement === container) {
        container.removeChild(canvasEl);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full bg-[#07080a]"
      aria-label="3D Megastructure Viewport"
    />
  );
}
