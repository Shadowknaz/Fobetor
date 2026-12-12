import * as THREE from 'three';
import {
  CRT_PALETTES,
  CrtPaletteId,
  GHOST_ARCHETYPES,
  GhostArchetypeId,
  SURVIVOR_CONFIG,
} from '../core/config';
import {
  computeDoomBillboardYaw,
  GhostAttackPhase,
  SurvivorCombatState,
} from '../game/ghosts';

const PIXEL_W = 48;
const PIXEL_H = 60;
const UPSCALE = 4; // 192 x 240 crisp pixel canvas per frame
const FRAMES_PER_ARCHETYPE = 4; // 0: Glide A, 1: Glide B, 2: Telegraph/Attack, 3: Hit Flash

const MAX_PROJECTILE_SPRITES = 28;
const MAX_SOUL_SPRITES = 56;

interface PixelGrid {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8ClampedArray; // RGBA
}

function createGrid(w: number, h: number): PixelGrid {
  return {w, h, buf: new Uint8ClampedArray(w * h * 4)};
}

function setPx(
  g: PixelGrid,
  x: number,
  y: number,
  r: number,
  gr: number,
  b: number,
  a = 255,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= g.w || iy < 0 || iy >= g.h) return;
  const idx = (iy * g.w + ix) * 4;
  g.buf[idx] = r;
  g.buf[idx + 1] = gr;
  g.buf[idx + 2] = b;
  g.buf[idx + 3] = a;
}

/** Draws symmetric pixel pair at (cx - dx, y) and (cx + dx, y) */
function setSymPx(
  g: PixelGrid,
  cx: number,
  dx: number,
  y: number,
  r: number,
  gr: number,
  b: number,
  a = 255,
): void {
  setPx(g, cx - dx, y, r, gr, b, a);
  if (dx !== 0) {
    setPx(g, cx + dx, y, r, gr, b, a);
  }
}

function fillEllipse(
  g: PixelGrid,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  lum: number,
  ditherEdge = false,
): void {
  const minX = Math.floor(cx - rx - 1);
  const maxX = Math.ceil(cx + rx + 1);
  const minY = Math.floor(cy - ry - 1);
  const maxY = Math.ceil(cy + ry + 1);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d <= 1.0) {
        if (ditherEdge && d > 0.78 && ((x + y) & 1) === 1) continue;
        // Subtle Doom-style vertical cylindrical shading across sprite width
        const rimFactor = 1.0 - Math.min(0.45, Math.abs(nx) * 0.42);
        const v = Math.max(0, Math.min(255, Math.round(lum * rimFactor)));
        setPx(g, x, y, v, v, v, 255);
      }
    }
  }
}

/** Adds a crisp 1px dark brutalist ink outline around all opaque pixels for clear Doom figure-ground contrast */
function applyPixelOutline(g: PixelGrid, outlineLum = 12): void {
  const copy = new Uint8ClampedArray(g.buf);
  const {w, h} = g;
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      if (copy[idx + 3] > 128) continue;
      let touchesSolid = false;
      for (let d = 0; d < 4; d++) {
        const nIdx = ((y + dirs[d][1]) * w + (x + dirs[d][0])) * 4;
        if (copy[nIdx + 3] > 180) {
          touchesSolid = true;
          break;
        }
      }
      if (touchesSolid) {
        g.buf[idx] = outlineLum;
        g.buf[idx + 1] = outlineLum;
        g.buf[idx + 2] = outlineLum;
        g.buf[idx + 3] = 255;
      }
    }
  }
}

/** Converts a frame into an overdriven white/phosphor Shock Hit-Flash silhouette */
function makeHitFlashGrid(source: PixelGrid): PixelGrid {
  const out = createGrid(source.w, source.h);
  for (let i = 0; i < source.buf.length; i += 4) {
    const a = source.buf[i + 3];
    if (a > 60) {
      const orig = source.buf[i];
      const v = orig < 25 ? 185 : 255;
      out.buf[i] = v;
      out.buf[i + 1] = v;
      out.buf[i + 2] = v;
      out.buf[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Paints a 2D pixel-art sprite frame for each of the 4 flying ghost species:
 * - WRAITH: Cowled death-shroud phantom with tattered cloak, hollow hood, glowing eyes, & chains
 * - PHANTOM: Horned cyber-skull flanker with swept crescent wings, diamond halo, & tri-eyes
 * - BANSHEE: Shrieking skeletal banshee with splayed claws, wild tendrils, & screaming jaw
 * - ARCHON: Towering iron-crowned Void Lich with glowing ribcage core & floating obelisk plates
 */
function paintGhostSpeciesFrame(
  archetype: GhostArchetypeId,
  frame: 0 | 1 | 2, // 0: Glide A, 1: Glide B, 2: Telegraph/Attack
): PixelGrid {
  const g = createGrid(PIXEL_W, PIXEL_H);
  const cx = 24;
  const waveShift = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const isAttack = frame === 2;

  if (archetype === GhostArchetypeId.WRAITH) {
    // 1. Tattered billowing burial shroud body
    for (let y = 12; y <= 53; y++) {
      const t = (y - 12) / 41;
      const halfW = Math.round(6 + Math.sin(t * Math.PI * 0.85) * 9 + (t > 0.6 ? (t - 0.6) * 6 : 0));
      for (let dx = 0; dx <= halfW; dx++) {
        // Jagged tattered hem at bottom
        const tatterCut =
          49 + Math.round(Math.sin((dx + waveShift * 2) * 1.45) * 3.5 + ((dx & 1) ? 1 : -1));
        if (y > tatterCut) continue;

        // Checkerboard dither near bottom mist tail
        if (y > tatterCut - 4 && ((dx + y + frame) & 1) === 1) continue;

        const fold = Math.sin(dx * 0.9) * 24;
        const baseLum = isAttack ? 195 : 148;
        const lum = Math.max(38, Math.min(240, Math.round(baseLum - dx * 4.2 + fold - t * 28)));
        setSymPx(g, cx, dx, y, lum, lum, lum);
      }
    }

    // Hollow abyssal hood cavity
    fillEllipse(g, cx, 19, 5.2, 6.0, 22);

    // Piercing glowing spectral eyes (flare brighter & wider on attack!)
    const eyeLum = isAttack ? 255 : 238;
    setSymPx(g, cx, 2, 18, eyeLum, eyeLum, eyeLum);
    setSymPx(g, cx, 3, 18, eyeLum, eyeLum, eyeLum);
    if (isAttack) {
      setSymPx(g, cx, 2, 17, 255, 255, 255);
      setSymPx(g, cx, 2, 19, 255, 255, 255);
      // Spectral mouth slash
      for (let dx = 0; dx <= 2; dx++) setSymPx(g, cx, dx, 22, 245, 245, 245);
    }

    // Reaching skeletal claws & hanging pixel chains
    const armY = isAttack ? 24 : 27 + waveShift;
    for (let s = 0; s < 6; s++) {
      setSymPx(g, cx, 9 + s, armY - (isAttack ? Math.floor(s * 0.5) : 0), 215, 215, 215);
      // Hanging ectoplasm chain below wrist
      if ((s & 1) === 0) {
        for (let cy = 2; cy <= 11; cy += 2) {
          setSymPx(g, cx, 12 + (s >> 1), armY + cy + ((cy + frame) & 1), 175, 175, 175);
        }
      }
    }
  } else if (archetype === GhostArchetypeId.PHANTOM) {
    // 2. PHANTOM: Horned Cyber-Skull Flanker with Swept Spectral Cape-Wings & Tail
    // Swept bat/mantle wings
    const wingLift = frame === 1 ? -3 : isAttack ? -5 : 0;
    for (let dx = 6; dx <= 20; dx++) {
      const topY = 17 + Math.floor((dx - 6) * 0.45) + Math.floor((wingLift * (dx - 6)) / 14);
      const botY = topY + 11 - Math.floor((dx - 6) * 0.42);
      for (let y = topY; y <= botY; y++) {
        if (y === botY && (dx & 1) === 1) continue;
        const lum = isAttack ? 210 : 165 - (dx - 6) * 4;
        setSymPx(g, cx, dx, y, lum, lum, lum);
      }
    }

    // Cranium skull & cheekbones
    fillEllipse(g, cx, 18, 6.5, 6.2, isAttack ? 242 : 214);
    fillEllipse(g, cx, 24, 4.0, 3.5, 185);

    // Swept twin crescent horns
    for (let h = 0; h < 9; h++) {
      const hx = 5 + Math.floor(h * 0.75);
      const hy = 13 - h;
      setSymPx(g, cx, hx, hy, 235, 235, 235);
      setSymPx(g, cx, hx - 1, hy + 1, 170, 170, 170);
    }

    // Floating diamond halo rune above skull
    const haloY = 5 + waveShift;
    setPx(g, cx, haloY - 2, 255, 255, 255);
    setSymPx(g, cx, 1, haloY - 1, 255, 255, 255);
    setSymPx(g, cx, 2, haloY, 255, 255, 255);
    setSymPx(g, cx, 1, haloY + 1, 255, 255, 255);
    setPx(g, cx, haloY + 2, 255, 255, 255);

    // Dark eye sockets + bright tri-optic cores
    setSymPx(g, cx, 2, 18, 18, 18, 18);
    setSymPx(g, cx, 3, 18, 18, 18, 18);
    setSymPx(g, cx, 3, 19, 18, 18, 18);
    setSymPx(g, cx, 2, 18, 255, 255, 255);
    setPx(g, cx, 15, 255, 255, 255); // Third forehead optic

    // Segmented serpentine spine tail swaying below
    for (let seg = 0; seg < 8; seg++) {
      const sy = 28 + seg * 3;
      const sway = Math.round(Math.sin(seg * 0.8 + frame * 1.7) * 2.5);
      const rad = Math.max(1, 4 - Math.floor(seg * 0.45));
      for (let dx = -rad; dx <= rad; dx++) {
        setPx(g, cx + sway + dx, sy, 195 - seg * 12, 195 - seg * 12, 195 - seg * 12);
        setPx(g, cx + sway + dx, sy + 1, 130 - seg * 10, 130 - seg * 10, 130 - seg * 10);
      }
    }
  } else if (archetype === GhostArchetypeId.BANSHEE) {
    // 3. BANSHEE: Screaming Telegraph Charger with Wild Hair Tendrils & Razor Claws
    // Wild upward-streaming spectral hair tendrils
    for (let strand = -4; strand <= 4; strand++) {
      for (let h = 0; h < 11; h++) {
        const sx =
          cx +
          strand * 2 +
          Math.round(Math.sin(h * 0.6 + strand + frame * 1.8) * 1.6);
        const sy = 14 - h;
        const lum = isAttack ? 245 : 185 - h * 6;
        setPx(g, sx, sy, lum, lum, lum);
      }
    }

    // Elongated gaunt face & torso
    fillEllipse(g, cx, 19, 5.8, 7.5, isAttack ? 248 : 212);
    for (let y = 26; y <= 52; y++) {
      const t = (y - 26) / 26;
      const w = Math.max(1, Math.round((1 - t * 0.72) * 7));
      const sway = Math.round(Math.sin(t * 4.5 + frame * 2.0) * 2.0);
      for (let dx = -w; dx <= w; dx++) {
        if (t > 0.72 && ((dx + y) & 1) === 1) continue;
        const lum = Math.round((isAttack ? 230 : 175) * (1 - t * 0.45));
        setPx(g, cx + sway + dx, y, lum, lum, lum);
      }
    }

    // Blazing eyes & distended screaming maw!
    setSymPx(g, cx, 2, 16, 20, 20, 20);
    setSymPx(g, cx, 3, 16, 255, 255, 255);
    const jawHeight = isAttack ? 5.2 : 2.6;
    fillEllipse(g, cx, isAttack ? 23 : 22, 2.8, jawHeight, 14);

    // Wide raised predator claws!
    for (let s = 0; s < 10; s++) {
      const ax = 6 + s;
      const ay = isAttack ? 22 - Math.floor(s * 0.8) : 25 + Math.floor(s * 0.35) + waveShift;
      setSymPx(g, cx, ax, ay, 225, 225, 225);
      setSymPx(g, cx, ax, ay + 1, 165, 165, 165);
      if (s === 9) {
        // 3 long razor talons
        for (let c = 1; c <= 4; c++) {
          setSymPx(g, cx, ax + c, ay - 2 + c, 255, 255, 255);
          setSymPx(g, cx, ax + c, ay + c, 240, 240, 240);
        }
      }
    }

    // Telegraph Sonic Scream Aura Rings on Attack Frame!
    if (isAttack) {
      for (let ang = 0; ang < 24; ang++) {
        const a = (ang / 24) * Math.PI * 2;
        const rx = cx + Math.round(Math.cos(a) * 20);
        const ry = 23 + Math.round(Math.sin(a) * 18);
        setPx(g, rx, ry, 255, 255, 255);
      }
    }
  } else {
    // 4. ARCHON: Towering Brutalist Crowned Void Lich with Glowing Ribcage Furnace & Obelisks
    // Tattered high-collar imperial mantle
    for (let y = 16; y <= 55; y++) {
      const t = (y - 16) / 39;
      const halfW = Math.round(10 + Math.sin(t * 2.4) * 4 - t * 5);
      for (let dx = 0; dx <= Math.max(2, halfW); dx++) {
        if (y > 50 && ((dx + y + frame) & 1) === 1) continue;
        const lum = Math.max(42, Math.round((isAttack ? 185 : 132) - dx * 3.5));
        setSymPx(g, cx, dx, y, lum, lum, lum);
      }
    }

    // Exposed Ribcage & Blazing Core Furnace
    fillEllipse(g, cx, 29, 5.5, 7.0, 24);
    // Glowing core heart
    fillEllipse(g, cx, 29, isAttack ? 3.8 : 2.5, isAttack ? 4.2 : 3.0, 255);
    // Brutalist horizontal skeletal ribs
    for (let ribY = 24; ribY <= 34; ribY += 3) {
      for (let dx = 2; dx <= 6; dx++) {
        setSymPx(g, cx, dx, ribY, 228, 228, 228);
      }
    }

    // Monolithic Skull & Tall Brutalist 5-Spike Iron Crown
    fillEllipse(g, cx, 15, 5.2, 5.6, 225);
    const spikes = [0, 3, 6];
    for (let k = 0; k < spikes.length; k++) {
      const sx = spikes[k];
      const topH = k === 0 ? 3 : k === 1 ? 5 : 7;
      for (let y = topH; y <= 11; y++) {
        setSymPx(g, cx, sx, y, 245, 245, 245);
      }
    }
    // Crown brow band
    for (let dx = 0; dx <= 6; dx++) setSymPx(g, cx, dx, 11, 210, 210, 210);

    // Lich Eyes
    setSymPx(g, cx, 2, 15, 255, 255, 255);
    setSymPx(g, cx, 3, 15, 255, 255, 255);

    // Levitating Twin Brutalist Shoulder Obelisk Plates
    const obY = 16 + waveShift + (isAttack ? -3 : 0);
    for (let y = obY; y <= obY + 13; y++) {
      for (let dx = 14; dx <= 18; dx++) {
        const border = dx === 14 || dx === 18 || y === obY || y === obY + 13;
        const lum = border ? 245 : isAttack ? 210 : 95;
        setSymPx(g, cx, dx, y, lum, lum, lum);
      }
    }
  }

  applyPixelOutline(g, 10);
  return g;
}

function gridToCrispTexture(grid: PixelGrid): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = grid.w * UPSCALE;
  canvas.height = grid.h * UPSCALE;
  const ctx = canvas.getContext('2d')!;

  const tmp = document.createElement('canvas');
  tmp.width = grid.w;
  tmp.height = grid.h;
  const tCtx = tmp.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(grid.buf), grid.w, grid.h);
  tCtx.putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createOrbProjectileTexture(): THREE.CanvasTexture {
  const g = createGrid(24, 24);
  fillEllipse(g, 12, 12, 8.5, 8.5, 165, true);
  fillEllipse(g, 12, 12, 5.5, 5.5, 235, false);
  fillEllipse(g, 12, 12, 2.8, 2.8, 255, false);
  // Dark skull eye pits inside spectral orb
  setSymPx(g, 12, 2, 11, 20, 20, 20);
  setPx(g, 12, 14, 20, 20, 20);
  applyPixelOutline(g, 12);
  return gridToCrispTexture(g);
}

function createSoulShardTexture(): THREE.CanvasTexture {
  const g = createGrid(20, 24);
  const cx = 10;
  // Crisp pixel-art diamond soul crystal
  for (let y = 3; y <= 20; y++) {
    const distMid = Math.abs(y - 11.5);
    const halfW = Math.max(0, Math.round(6.2 - distMid * 0.72));
    for (let dx = 0; dx <= halfW; dx++) {
      const lum = dx <= 1 && distMid < 4 ? 255 : dx === halfW ? 190 : 232;
      setSymPx(g, cx, dx, y, lum, lum, lum);
    }
  }
  applyPixelOutline(g, 12);
  return gridToCrispTexture(g);
}

export interface DoomGhostSpriteSystem {
  readonly root: THREE.Group;
  syncFromState: (
    state: SurvivorCombatState,
    camera: THREE.Camera,
    elapsedSec: number,
  ) => void;
  applyPalette: (paletteId: CrtPaletteId) => void;
  dispose: () => void;
}

/**
 * Manages pre-allocated zero-GC pools of DOOM-style 2D Billboarding Ghost Sprites,
 * diegetic overhead mini-HP bars on damaged ghosts, Archon spectral orbs,
 * magnetized Soul Essence Shards, and the player's 360° Resonance Ward ring flash.
 */
export function createDoomGhostSpriteSystem(): DoomGhostSpriteSystem {
  const root = new THREE.Group();

  // 1. Build 4x4 Procedural Pixel-Art Sprite Material Table (4 Archetypes x 4 Frames)
  const spriteTextures: THREE.CanvasTexture[] = [];
  const spriteMaterials: THREE.MeshBasicMaterial[][] = [];

  const archetypes: GhostArchetypeId[] = [
    GhostArchetypeId.WRAITH,
    GhostArchetypeId.PHANTOM,
    GhostArchetypeId.BANSHEE,
    GhostArchetypeId.ARCHON,
  ];

  for (const arch of archetypes) {
    const f0 = paintGhostSpeciesFrame(arch, 0);
    const f1 = paintGhostSpeciesFrame(arch, 1);
    const f2 = paintGhostSpeciesFrame(arch, 2);
    const f3 = makeHitFlashGrid(f2);

    const mats: THREE.MeshBasicMaterial[] = [];
    for (const grid of [f0, f1, f2, f3]) {
      const tex = gridToCrispTexture(grid);
      spriteTextures.push(tex);
      mats.push(
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.15,
          side: THREE.DoubleSide,
          fog: true,
        }),
      );
    }
    spriteMaterials[arch] = mats;
  }

  const orbTex = createOrbProjectileTexture();
  const orbMat = new THREE.MeshBasicMaterial({
    map: orbTex,
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
    fog: true,
  });

  const soulTex = createSoulShardTexture();
  const soulMat = new THREE.MeshBasicMaterial({
    map: soulTex,
    transparent: true,
    alphaTest: 0.15,
    side: THREE.DoubleSide,
    fog: true,
  });

  const sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
  const hpBarBgMat = new THREE.MeshBasicMaterial({
    color: 0x0b0d11,
    side: THREE.DoubleSide,
  });
  const hpBarFillMat = new THREE.MeshBasicMaterial({
    color: 0xf0f4fa,
    side: THREE.DoubleSide,
  });

  const hpBarGhostMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
  });

  // 2. Pre-allocate Zero-GC Ghost Billboard Pool (with attached world-space mini HP + trailing damage bar!)
  interface GhostSlotVisual {
    group: THREE.Group;
    spriteMesh: THREE.Mesh;
    hpBg: THREE.Mesh;
    hpGhost: THREE.Mesh;
    hpFill: THREE.Mesh;
  }

  const ghostPool: GhostSlotVisual[] = [];
  for (let i = 0; i < SURVIVOR_CONFIG.MAX_GHOSTS_CAP; i++) {
    const group = new THREE.Group();
    group.visible = false;
    group.frustumCulled = false;

    const spriteMesh = new THREE.Mesh(sharedQuadGeo, spriteMaterials[0][0]);
    spriteMesh.frustumCulled = false;
    group.add(spriteMesh);

    const hpBg = new THREE.Mesh(sharedQuadGeo, hpBarBgMat);
    hpBg.visible = false;
    hpBg.frustumCulled = false;
    group.add(hpBg);

    const hpGhost = new THREE.Mesh(sharedQuadGeo, hpBarGhostMat);
    hpGhost.visible = false;
    hpGhost.frustumCulled = false;
    group.add(hpGhost);

    const hpFill = new THREE.Mesh(sharedQuadGeo, hpBarFillMat);
    hpFill.visible = false;
    hpFill.frustumCulled = false;
    group.add(hpFill);

    root.add(group);
    ghostPool.push({group, spriteMesh, hpBg, hpGhost, hpFill});
  }

  // 3. Pre-allocate Zero-GC Spectral Orb Projectile Pool
  const orbPool: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_PROJECTILE_SPRITES; i++) {
    const m = new THREE.Mesh(sharedQuadGeo, orbMat);
    m.visible = false;
    m.frustumCulled = false;
    root.add(m);
    orbPool.push(m);
  }

  // 4. Pre-allocate Zero-GC Magnetized Soul Shard Pool
  const soulPool: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_SOUL_SPRITES; i++) {
    const m = new THREE.Mesh(sharedQuadGeo, soulMat);
    m.visible = false;
    m.frustumCulled = false;
    root.add(m);
    soulPool.push(m);
  }

  // 5. 360° Vampire-Survivors Auto-Resonance Ward Pulse Ring
  const wardRingGeo = new THREE.RingGeometry(0.86, 1.0, 32);
  wardRingGeo.rotateX(-Math.PI / 2);
  const wardRingMat = new THREE.MeshBasicMaterial({
    color: 0xeef3fa,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wardRingMesh = new THREE.Mesh(wardRingGeo, wardRingMat);
  wardRingMesh.visible = false;
  wardRingMesh.frustumCulled = false;
  root.add(wardRingMesh);

  function applyPalette(paletteId: CrtPaletteId): void {
    const spec = CRT_PALETTES[paletteId];
    const tint = new THREE.Color(spec.tintRgb[0], spec.tintRgb[1], spec.tintRgb[2]);
    const brightTint = tint.clone().multiplyScalar(1.12);

    for (const arch of archetypes) {
      const mats = spriteMaterials[arch];
      if (!mats) continue;
      mats[0].color.copy(tint);
      mats[1].color.copy(tint);
      mats[2].color.copy(brightTint);
      mats[3].color.setRGB(1, 1, 1);
    }
    orbMat.color.copy(brightTint);
    soulMat.color.copy(brightTint);
    hpBarFillMat.color.copy(brightTint);
    wardRingMat.color.copy(brightTint);
  }

  applyPalette(CrtPaletteId.PHOSPHOR_WHITE);

  function syncFromState(
    state: SurvivorCombatState,
    camera: THREE.Camera,
    elapsedSec: number,
  ): void {
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;

    // 1. Sync Flying Ghosts (2D Doom Cylindrical Billboards!)
    const ghostCount = Math.min(state.ghosts.length, ghostPool.length);
    for (let i = 0; i < ghostPool.length; i++) {
      const slot = ghostPool[i];
      if (i >= ghostCount) {
        slot.group.visible = false;
        continue;
      }

      const g = state.ghosts[i];
      const spec = GHOST_ARCHETYPES[g.archetype];
      slot.group.visible = true;
      slot.group.position.set(g.x, g.y, g.z);

      // DOOM Y-axis cylindrical billboard rotation toward player camera!
      const yawToPlayer = computeDoomBillboardYaw(g.x, g.z, camX, camZ);
      const horizDist = Math.hypot(camX - g.x, camZ - g.z) || 0.01;
      // Subtle clamped pitch assist ONLY at steep vertical chasm angles so sprites stay readable from 30m below
      const steepPitch = THREE.MathUtils.clamp(
        Math.atan2(g.y - camY, horizDist) * 0.35,
        -0.48,
        0.48,
      );
      slot.group.rotation.set(steepPitch, yawToPlayer, 0, 'YXZ');

      // Choose 2D Sprite Animation Frame
      let frameIdx = 0;
      if (g.hitFlashTimer > 0 || g.dying) {
        frameIdx = 3; // Stark bright shock flash
      } else if (
        g.attackPhase === GhostAttackPhase.WINDUP ||
        g.attackPhase === GhostAttackPhase.ACTIVE
      ) {
        // Rapid ominous flicker during windup telegraph!
        const flicker =
          g.attackPhase === GhostAttackPhase.WINDUP &&
          Math.floor(elapsedSec * 18) % 2 === 0;
        frameIdx = flicker ? 3 : 2;
      } else {
        frameIdx = Math.floor(elapsedSec * 4.5 + g.id * 0.7) % 2;
      }

      slot.spriteMesh.material = spriteMaterials[g.archetype][frameIdx];

      // Scale, Directional Hit Squash-and-Stretch Flinch & Dramatic KO Rift Collapse!
      let scaleW = spec.spriteScale[0];
      let scaleH = spec.spriteScale[1];
      let spriteRoll = g.staggerRoll;

      if (g.dying) {
        const t = 1 - Math.max(0, g.deathTimer / 0.34);
        if (t < 0.22) {
          // Initial violent shock expansion pop on lethal blow!
          const pop = t / 0.22;
          scaleW *= 1 + pop * 0.36;
          scaleH *= 1 + pop * 0.24;
        } else {
          // Rapid horizontal rift collapse & vertical ectoplasmic elongation
          const collapse = (t - 0.22) / 0.78;
          scaleW *= Math.max(0.05, 1.36 * (1 - collapse * 0.94));
          scaleH *= 1.24 + collapse * 0.75;
        }
        spriteRoll += t * 0.38 * g.strafeSign;
      } else {
        if (g.hitRecoilPunch > 0.005) {
          // Tactile impact squash-and-stretch deformation on hit
          const p = g.hitRecoilPunch;
          scaleW *= 1 + p * 0.28;
          scaleH *= 1 - p * 0.17;
        }
        if (g.attackPhase === GhostAttackPhase.WINDUP) {
          const pulse = 1 + Math.sin(elapsedSec * 28) * 0.07;
          scaleW *= pulse;
          scaleH *= pulse;
        }
      }
      slot.spriteMesh.scale.set(scaleW, scaleH, 1);
      slot.spriteMesh.rotation.z = spriteRoll;

      // Diegetic Overhead Mini-HP Bar + Trailing Damage Chunk when ghost is damaged (and alive)
      if (!g.dying && g.hp < g.maxHp && g.hp > 0) {
        const ratio = Math.max(0.04, Math.min(1, g.hp / g.maxHp));
        const ghostRatio = Math.max(ratio, Math.min(1, g.ghostHp / g.maxHp));
        const barW = spec.spriteScale[0] * 0.64;
        const barH = 0.14;
        const barY = spec.spriteScale[1] * 0.55 + 0.2;

        slot.hpBg.visible = true;
        slot.hpBg.position.set(0, barY, 0.01);
        slot.hpBg.scale.set(barW + 0.07, barH + 0.06, 1);

        slot.hpGhost.visible = ghostRatio > ratio + 0.01;
        slot.hpGhost.position.set(-barW * 0.5 * (1 - ghostRatio), barY, 0.015);
        slot.hpGhost.scale.set(barW * ghostRatio, barH, 1);

        slot.hpFill.visible = true;
        slot.hpFill.position.set(-barW * 0.5 * (1 - ratio), barY, 0.02);
        slot.hpFill.scale.set(barW * ratio, barH, 1);
      } else {
        slot.hpBg.visible = false;
        slot.hpGhost.visible = false;
        slot.hpFill.visible = false;
      }
    }

    // 2. Sync 2D Billboarding Spectral Orbs
    const projCount = Math.min(state.projectiles.length, orbPool.length);
    for (let i = 0; i < orbPool.length; i++) {
      const m = orbPool[i];
      if (i >= projCount) {
        m.visible = false;
        continue;
      }
      const orb = state.projectiles[i];
      m.visible = true;
      m.position.set(orb.x, orb.y, orb.z);
      m.rotation.set(0, computeDoomBillboardYaw(orb.x, orb.z, camX, camZ), elapsedSec * 6.0, 'YXZ');
      const pulse = 1.05 + Math.sin(elapsedSec * 16 + orb.id) * 0.14;
      m.scale.set(pulse, pulse, 1);
    }

    // 3. Sync 2D Billboarding Soul Essence Shards
    const soulCount = Math.min(state.soulShards.length, soulPool.length);
    for (let i = 0; i < soulPool.length; i++) {
      const m = soulPool[i];
      if (i >= soulCount) {
        m.visible = false;
        continue;
      }
      const shard = state.soulShards[i];
      m.visible = true;
      m.position.set(shard.x, shard.y, shard.z);
      m.rotation.set(0, computeDoomBillboardYaw(shard.x, shard.z, camX, camZ), 0, 'YXZ');
      const s = shard.magnetized ? 0.92 : 0.78 + Math.sin(elapsedSec * 7 + shard.id) * 0.08;
      m.scale.set(s * 0.78, s, 1);
    }

    // 4. Sync 360° Auto-Resonance Ward Expanding Shockwave Ring
    if (state.autoWardFlashTimer > 0) {
      const t = 1 - state.autoWardFlashTimer / 0.25;
      const maxR = SURVIVOR_CONFIG.AUTO_WARD_RADIUS + (state.survivorLevel - 1) * 0.5;
      const curR = Math.max(0.8, t * maxR);
      wardRingMesh.visible = true;
      wardRingMesh.position.set(camX, camY - 0.55, camZ);
      wardRingMesh.scale.set(curR, 1, curR);
      wardRingMat.opacity = (1 - t) * 0.75;
    } else {
      wardRingMesh.visible = false;
    }
  }

  function dispose(): void {
    sharedQuadGeo.dispose();
    wardRingGeo.dispose();
    wardRingMat.dispose();
    hpBarBgMat.dispose();
    hpBarGhostMat.dispose();
    hpBarFillMat.dispose();
    orbTex.dispose();
    orbMat.dispose();
    soulTex.dispose();
    soulMat.dispose();
    for (const tex of spriteTextures) tex.dispose();
    for (const mats of spriteMaterials) {
      if (mats) {
        for (const m of mats) m.dispose();
      }
    }
  }

  return {
    root,
    syncFromState,
    applyPalette,
    dispose,
  };
}
