import * as THREE from 'three';
import {VOXEL_MATERIAL_TONE, VoxelType, WORLD_CONFIG} from '../core/config';
import {MegastructureStore, megastructureStore} from '../core/ssot';
import {getVoxelAt, hash3i} from './generator';

/**
 * Sub-voxel material/part classification passed via `aBlockMeta.y` to the PBR shader
 * so adjacent parts vary roughness (>= 0.35 delta), metalness, and micro-relief.
 */
export enum BlockSubPartRole {
  PRIMARY_CONCRETE = 0,
  BEVEL_OR_RECESS = 1,
  STEEL_TRIM_OR_PLATE = 2,
  CONDUIT_PIPE_OR_REBAR = 3,
}

/**
 * 6 Axis-Aligned Voxel Face Definitions (CCW winding when viewed from outside).
 * Each face defines an exact right-handed local basis (uAxis x vAxis = dir):
 *   origin = verts[0].pos (at u=0, v=0)
 *   uAxis  = verts[1].pos - verts[0].pos
 *   vAxis  = verts[3].pos - verts[0].pos
 */
interface FaceVertexDef {
  readonly pos: readonly [number, number, number];
  readonly uv: readonly [number, number];
  readonly side1: readonly [number, number, number];
  readonly side2: readonly [number, number, number];
  readonly corner: readonly [number, number, number];
}

interface FaceDef {
  readonly dir: readonly [number, number, number];
  readonly origin: readonly [number, number, number];
  readonly uAxis: readonly [number, number, number];
  readonly vAxis: readonly [number, number, number];
  readonly verts: readonly [FaceVertexDef, FaceVertexDef, FaceVertexDef, FaceVertexDef];
}

const FACES: readonly FaceDef[] = [
  // +X (East)
  {
    dir: [1, 0, 0],
    origin: [1, 0, 1],
    uAxis: [0, 0, -1],
    vAxis: [0, 1, 0],
    verts: [
      {pos: [1, 0, 1], uv: [0, 0], side1: [1, -1, 0], side2: [1, 0, 1], corner: [1, -1, 1]},
      {pos: [1, 0, 0], uv: [1, 0], side1: [1, -1, 0], side2: [1, 0, -1], corner: [1, -1, -1]},
      {pos: [1, 1, 0], uv: [1, 1], side1: [1, 1, 0], side2: [1, 0, -1], corner: [1, 1, -1]},
      {pos: [1, 1, 1], uv: [0, 1], side1: [1, 1, 0], side2: [1, 0, 1], corner: [1, 1, 1]},
    ],
  },
  // -X (West)
  {
    dir: [-1, 0, 0],
    origin: [0, 0, 0],
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
    verts: [
      {pos: [0, 0, 0], uv: [0, 0], side1: [-1, -1, 0], side2: [-1, 0, -1], corner: [-1, -1, -1]},
      {pos: [0, 0, 1], uv: [1, 0], side1: [-1, -1, 0], side2: [-1, 0, 1], corner: [-1, -1, 1]},
      {pos: [0, 1, 1], uv: [1, 1], side1: [-1, 1, 0], side2: [-1, 0, 1], corner: [-1, 1, 1]},
      {pos: [0, 1, 0], uv: [0, 1], side1: [-1, 1, 0], side2: [-1, 0, -1], corner: [-1, 1, -1]},
    ],
  },
  // +Y (Top / Floor Surface)
  {
    dir: [0, 1, 0],
    origin: [0, 1, 1],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, -1],
    verts: [
      {pos: [0, 1, 1], uv: [0, 0], side1: [-1, 1, 0], side2: [0, 1, 1], corner: [-1, 1, 1]},
      {pos: [1, 1, 1], uv: [1, 0], side1: [1, 1, 0], side2: [0, 1, 1], corner: [1, 1, 1]},
      {pos: [1, 1, 0], uv: [1, 1], side1: [1, 1, 0], side2: [0, 1, -1], corner: [1, 1, -1]},
      {pos: [0, 1, 0], uv: [0, 1], side1: [-1, 1, 0], side2: [0, 1, -1], corner: [-1, 1, -1]},
    ],
  },
  // -Y (Bottom / Ceiling Soffit)
  {
    dir: [0, -1, 0],
    origin: [0, 0, 0],
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
    verts: [
      {pos: [0, 0, 0], uv: [0, 0], side1: [-1, -1, 0], side2: [0, -1, -1], corner: [-1, -1, -1]},
      {pos: [1, 0, 0], uv: [1, 0], side1: [1, -1, 0], side2: [0, -1, -1], corner: [1, -1, -1]},
      {pos: [1, 0, 1], uv: [1, 1], side1: [1, -1, 0], side2: [0, -1, 1], corner: [1, -1, 1]},
      {pos: [0, 0, 1], uv: [0, 1], side1: [-1, -1, 0], side2: [0, -1, 1], corner: [-1, -1, 1]},
    ],
  },
  // +Z (South)
  {
    dir: [0, 0, 1],
    origin: [0, 0, 1],
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
    verts: [
      {pos: [0, 0, 1], uv: [0, 0], side1: [-1, 0, 1], side2: [0, -1, 1], corner: [-1, -1, 1]},
      {pos: [1, 0, 1], uv: [1, 0], side1: [1, 0, 1], side2: [0, -1, 1], corner: [1, -1, 1]},
      {pos: [1, 1, 1], uv: [1, 1], side1: [1, 0, 1], side2: [0, 1, 1], corner: [1, 1, 1]},
      {pos: [0, 1, 1], uv: [0, 1], side1: [-1, 0, 1], side2: [0, 1, 1], corner: [-1, 1, 1]},
    ],
  },
  // -Z (North)
  {
    dir: [0, 0, -1],
    origin: [1, 0, 0],
    uAxis: [-1, 0, 0],
    vAxis: [0, 1, 0],
    verts: [
      {pos: [1, 0, 0], uv: [0, 0], side1: [1, 0, -1], side2: [0, -1, -1], corner: [1, -1, -1]},
      {pos: [0, 0, 0], uv: [1, 0], side1: [-1, 0, -1], side2: [0, -1, -1], corner: [-1, -1, -1]},
      {pos: [0, 1, 0], uv: [1, 1], side1: [-1, 0, -1], side2: [0, 1, -1], corner: [-1, 1, -1]},
      {pos: [1, 1, 0], uv: [0, 1], side1: [1, 0, -1], side2: [0, 1, -1], corner: [1, 1, -1]},
    ],
  },
];

const AO_CURVE = [0.22, 0.48, 0.74, 1.0] as const;

function computeVertexAO(s1: number, s2: number, c: number): number {
  if (s1 && s2) return AO_CURVE[0];
  return AO_CURVE[3 - (s1 + s2 + c)];
}

export interface ChunkMeshBuffers {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly colors: Float32Array;
  readonly blockMeta: Float32Array;
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly exposedFaceCount: number;
  readonly detailedFaceCount: number;
}

/**
 * Reusable 18x18x18 padded chunk cache & pre-allocated typed geometry scratch buffers
 * so chunk builds execute in < 2ms with zero JS boxed-array GC churn.
 */
const PADDED = WORLD_CONFIG.CHUNK_SIZE + 2; // 18
const paddedGrid = new Uint8Array(PADDED * PADDED * PADDED);

let scratchCapVerts = 32768;
let scratchCapIndices = 65536;
let scratchPos = new Float32Array(scratchCapVerts * 3);
let scratchNorm = new Float32Array(scratchCapVerts * 3);
let scratchUv = new Float32Array(scratchCapVerts * 2);
let scratchCol = new Float32Array(scratchCapVerts * 3);
let scratchMeta = new Float32Array(scratchCapVerts * 4);
let scratchIdx = new Uint32Array(scratchCapIndices);

function ensureScratchCapacity(neededVerts: number, neededIndices: number): void {
  if (neededVerts > scratchCapVerts) {
    while (scratchCapVerts < neededVerts) scratchCapVerts *= 2;
    const nextPos = new Float32Array(scratchCapVerts * 3);
    nextPos.set(scratchPos);
    scratchPos = nextPos;

    const nextNorm = new Float32Array(scratchCapVerts * 3);
    nextNorm.set(scratchNorm);
    scratchNorm = nextNorm;

    const nextUv = new Float32Array(scratchCapVerts * 2);
    nextUv.set(scratchUv);
    scratchUv = nextUv;

    const nextCol = new Float32Array(scratchCapVerts * 3);
    nextCol.set(scratchCol);
    scratchCol = nextCol;

    const nextMeta = new Float32Array(scratchCapVerts * 4);
    nextMeta.set(scratchMeta);
    scratchMeta = nextMeta;
  }
  if (neededIndices > scratchCapIndices) {
    while (scratchCapIndices < neededIndices) scratchCapIndices *= 2;
    const nextIdx = new Uint32Array(scratchCapIndices);
    nextIdx.set(scratchIdx);
    scratchIdx = nextIdx;
  }
}

function pIdx(px: number, py: number, pz: number): number {
  return px + py * PADDED + pz * PADDED * PADDED;
}

interface FaceEmitContext {
  vertOffset: number;
  idxOffset: number;
  vx: number;
  vy: number;
  vz: number;
  vSize: number;
  face: FaceDef;
  ao00: number;
  ao10: number;
  ao11: number;
  ao01: number;
  effectiveTone: number;
  isScorched: number;
  voxelTypeNum: number;
  convexMask: number;
  blockSeed: number;
}

function sampleFaceAO(ctx: FaceEmitContext, u: number, v: number): number {
  const cu = u < 0 ? 0 : u > 1 ? 1 : u;
  const cv = v < 0 ? 0 : v > 1 ? 1 : v;
  const bot = ctx.ao00 + (ctx.ao10 - ctx.ao00) * cu;
  const top = ctx.ao01 + (ctx.ao11 - ctx.ao01) * cu;
  return bot + (top - bot) * cv;
}

function pushFaceVertex(
  ctx: FaceEmitContext,
  u: number,
  v: number,
  w: number,
  lnU: number,
  lnV: number,
  lnW: number,
  role: BlockSubPartRole,
  cavityAo: number,
  toneBoost = 1.0,
): number {
  const idx = ctx.vertOffset;
  if (idx + 1 >= scratchCapVerts) {
    ensureScratchCapacity(idx + 256, ctx.idxOffset);
  }

  const f = ctx.face;
  const lx = f.origin[0] + u * f.uAxis[0] + v * f.vAxis[0] + w * f.dir[0];
  const ly = f.origin[1] + u * f.uAxis[1] + v * f.vAxis[1] + w * f.dir[1];
  const lz = f.origin[2] + u * f.uAxis[2] + v * f.vAxis[2] + w * f.dir[2];

  const i3 = idx * 3;
  scratchPos[i3] = (ctx.vx + lx) * ctx.vSize;
  scratchPos[i3 + 1] = (ctx.vy + ly) * ctx.vSize;
  scratchPos[i3 + 2] = (ctx.vz + lz) * ctx.vSize;

  scratchNorm[i3] = lnU * f.uAxis[0] + lnV * f.vAxis[0] + lnW * f.dir[0];
  scratchNorm[i3 + 1] = lnU * f.uAxis[1] + lnV * f.vAxis[1] + lnW * f.dir[1];
  scratchNorm[i3 + 2] = lnU * f.uAxis[2] + lnV * f.vAxis[2] + lnW * f.dir[2];

  const i2 = idx * 2;
  scratchUv[i2] = u;
  scratchUv[i2 + 1] = v;

  const ao = sampleFaceAO(ctx, u, v) * cavityAo;
  const lum = Math.max(0.05, Math.min(1.22, ctx.effectiveTone * toneBoost * ao));
  scratchCol[i3] = lum;
  scratchCol[i3 + 1] = ao;
  scratchCol[i3 + 2] = ctx.isScorched;

  const i4 = idx * 4;
  scratchMeta[i4] = ctx.voxelTypeNum;
  scratchMeta[i4 + 1] = role;
  scratchMeta[i4 + 2] = ctx.convexMask;
  scratchMeta[i4 + 3] = ctx.blockSeed;

  ctx.vertOffset = idx + 1;
  return idx;
}

function emitQuadIndices(
  ctx: FaceEmitContext,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  flipDiag = false,
): void {
  const o = ctx.idxOffset;
  if (o + 6 >= scratchCapIndices) {
    ensureScratchCapacity(ctx.vertOffset, o + 512);
  }
  if (!flipDiag) {
    scratchIdx[o] = i0;
    scratchIdx[o + 1] = i1;
    scratchIdx[o + 2] = i2;
    scratchIdx[o + 3] = i0;
    scratchIdx[o + 4] = i2;
    scratchIdx[o + 5] = i3;
  } else {
    scratchIdx[o] = i1;
    scratchIdx[o + 1] = i2;
    scratchIdx[o + 2] = i3;
    scratchIdx[o + 3] = i1;
    scratchIdx[o + 4] = i3;
    scratchIdx[o + 5] = i0;
  }
  ctx.idxOffset = o + 6;
}

function emitFlatFace(ctx: FaceEmitContext, role = BlockSubPartRole.PRIMARY_CONCRETE): void {
  const i0 = pushFaceVertex(ctx, 0, 0, 0, 0, 0, 1, role, 1.0);
  const i1 = pushFaceVertex(ctx, 1, 0, 0, 0, 0, 1, role, 1.0);
  const i2 = pushFaceVertex(ctx, 1, 1, 0, 0, 0, 1, role, 1.0);
  const i3 = pushFaceVertex(ctx, 0, 1, 0, 0, 0, 1, role, 1.0);
  const flip = ctx.ao00 + ctx.ao11 <= ctx.ao10 + ctx.ao01;
  emitQuadIndices(ctx, i0, i1, i2, i3, flip);
}

/**
 * Emits a 100% watertight 3D Coffered / Recessed Brutalist Panel:
 * - Shared 8-vertex outer structural frame from [0..1]x[0..1] to [rU0..rU1]x[rV0..rV1] at w = 0
 * - 4 flat-shaded splayed bevel walls dropping to [iU0..iU1]x[iV0..iV1] at w = wDepth
 * - 1 inner panel quad at w = wDepth with cavity self-occlusion
 */
function emitCofferedFace(
  ctx: FaceEmitContext,
  rU0: number,
  rU1: number,
  rV0: number,
  rV1: number,
  bevelWidth: number,
  wDepth: number,
  rimRole: BlockSubPartRole,
  bevelRole: BlockSubPartRole,
  innerRole: BlockSubPartRole,
  cavityAo: number,
  innerToneBoost = 1.0,
): void {
  const iU0 = rU0 + bevelWidth;
  const iU1 = rU1 - bevelWidth;
  const iV0 = rV0 + bevelWidth;
  const iV1 = rV1 - bevelWidth;

  const o0 = pushFaceVertex(ctx, 0, 0, 0, 0, 0, 1, rimRole, 1.0, 1.03);
  const o1 = pushFaceVertex(ctx, 1, 0, 0, 0, 0, 1, rimRole, 1.0, 1.03);
  const o2 = pushFaceVertex(ctx, 1, 1, 0, 0, 0, 1, rimRole, 1.0, 1.03);
  const o3 = pushFaceVertex(ctx, 0, 1, 0, 0, 0, 1, rimRole, 1.0, 1.03);

  const r0 = pushFaceVertex(ctx, rU0, rV0, 0, 0, 0, 1, rimRole, 0.96, 1.0);
  const r1 = pushFaceVertex(ctx, rU1, rV0, 0, 0, 0, 1, rimRole, 0.96, 1.0);
  const r2 = pushFaceVertex(ctx, rU1, rV1, 0, 0, 0, 1, rimRole, 0.96, 1.0);
  const r3 = pushFaceVertex(ctx, rU0, rV1, 0, 0, 0, 1, rimRole, 0.96, 1.0);

  emitQuadIndices(ctx, o0, o1, r1, r0);
  emitQuadIndices(ctx, r1, o1, o2, r2);
  emitQuadIndices(ctx, r3, r2, o2, o3);
  emitQuadIndices(ctx, o0, r0, r3, o3);

  const hyp = Math.hypot(wDepth, bevelWidth) || 1;
  const nLat = -wDepth / hyp;
  const nOut = bevelWidth / hyp;
  const midAo = (1.0 + cavityAo) * 0.5;

  // Bottom bevel
  {
    const b0 = pushFaceVertex(ctx, rU0, rV0, 0, 0, nLat, nOut, bevelRole, 0.95);
    const b1 = pushFaceVertex(ctx, rU1, rV0, 0, 0, nLat, nOut, bevelRole, 0.95);
    const b2 = pushFaceVertex(ctx, iU1, iV0, wDepth, 0, nLat, nOut, bevelRole, midAo);
    const b3 = pushFaceVertex(ctx, iU0, iV0, wDepth, 0, nLat, nOut, bevelRole, midAo);
    emitQuadIndices(ctx, b0, b1, b2, b3);
  }
  // Top bevel
  {
    const t0 = pushFaceVertex(ctx, iU0, iV1, wDepth, 0, -nLat, nOut, bevelRole, midAo);
    const t1 = pushFaceVertex(ctx, iU1, iV1, wDepth, 0, -nLat, nOut, bevelRole, midAo);
    const t2 = pushFaceVertex(ctx, rU1, rV1, 0, 0, -nLat, nOut, bevelRole, 0.95);
    const t3 = pushFaceVertex(ctx, rU0, rV1, 0, 0, -nLat, nOut, bevelRole, 0.95);
    emitQuadIndices(ctx, t0, t1, t2, t3);
  }
  // Left bevel
  {
    const l0 = pushFaceVertex(ctx, rU0, rV0, 0, nLat, 0, nOut, bevelRole, 0.95);
    const l1 = pushFaceVertex(ctx, iU0, iV0, wDepth, nLat, 0, nOut, bevelRole, midAo);
    const l2 = pushFaceVertex(ctx, iU0, iV1, wDepth, nLat, 0, nOut, bevelRole, midAo);
    const l3 = pushFaceVertex(ctx, rU0, rV1, 0, nLat, 0, nOut, bevelRole, 0.95);
    emitQuadIndices(ctx, l0, l1, l2, l3);
  }
  // Right bevel
  {
    const g0 = pushFaceVertex(ctx, iU1, iV0, wDepth, -nLat, 0, nOut, bevelRole, midAo);
    const g1 = pushFaceVertex(ctx, rU1, rV0, 0, -nLat, 0, nOut, bevelRole, 0.95);
    const g2 = pushFaceVertex(ctx, rU1, rV1, 0, -nLat, 0, nOut, bevelRole, 0.95);
    const g3 = pushFaceVertex(ctx, iU1, iV1, wDepth, -nLat, 0, nOut, bevelRole, midAo);
    emitQuadIndices(ctx, g0, g1, g2, g3);
  }

  // Inner panel
  const p0 = pushFaceVertex(ctx, iU0, iV0, wDepth, 0, 0, 1, innerRole, cavityAo, innerToneBoost);
  const p1 = pushFaceVertex(ctx, iU1, iV0, wDepth, 0, 0, 1, innerRole, cavityAo, innerToneBoost);
  const p2 = pushFaceVertex(ctx, iU1, iV1, wDepth, 0, 0, 1, innerRole, cavityAo, innerToneBoost);
  const p3 = pushFaceVertex(ctx, iU0, iV1, wDepth, 0, 0, 1, innerRole, cavityAo, innerToneBoost);
  emitQuadIndices(ctx, p0, p1, p2, p3);
}

/**
 * Emits a lean 8-vertex, 6-triangle 3D architectural bar / cylindrical pipe / steel bullnose / rebar rod!
 * Automatically detects whether the bar runs along U (`u1 - u0 >= v1 - v0`) or along V, and shares
 * smooth-beveled profile normals across 3 longitudinal strips so pipes & rebar catch continuous
 * cylindrical specular highlights at 60% lower vertex cost than 20-vertex box prisms.
 */
function emitArchitecturalBar(
  ctx: FaceEmitContext,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  wBase: number,
  wTop: number,
  inset: number,
  role: BlockSubPartRole,
  baseAo: number,
  topAo: number,
  toneBoost = 1.12,
): void {
  const dw = wTop - wBase;
  if (dw <= 1e-4) return;

  const spanU = u1 - u0;
  const spanV = v1 - v0;

  if (spanU >= spanV) {
    // Bar runs horizontally along U; cross-section spans [v0 .. v1]
    const ti = Math.min(inset, spanV * 0.36);
    const tv0 = v0 + ti;
    const tv1 = v1 - ti;
    const hyp = Math.hypot(dw, ti) || 1;
    const nLat = dw / hyp;
    const nOut = ti / hyp;

    // 8 shared profile vertices: bottom base, bottom crown, top crown, top base (at u0 & u1)
    const b0 = pushFaceVertex(ctx, u0, v0, wBase, 0, -nLat, nOut, role, baseAo, toneBoost * 0.88);
    const b1 = pushFaceVertex(ctx, u1, v0, wBase, 0, -nLat, nOut, role, baseAo, toneBoost * 0.88);
    const c0 = pushFaceVertex(ctx, u0, tv0, wTop, 0, -0.22, 0.9755, role, topAo, toneBoost * 1.04);
    const c1 = pushFaceVertex(ctx, u1, tv0, wTop, 0, -0.22, 0.9755, role, topAo, toneBoost * 1.04);
    const d0 = pushFaceVertex(ctx, u0, tv1, wTop, 0, 0.22, 0.9755, role, topAo, toneBoost * 1.04);
    const d1 = pushFaceVertex(ctx, u1, tv1, wTop, 0, 0.22, 0.9755, role, topAo, toneBoost * 1.04);
    const t0 = pushFaceVertex(ctx, u0, v1, wBase, 0, nLat, nOut, role, baseAo, toneBoost * 0.88);
    const t1 = pushFaceVertex(ctx, u1, v1, wBase, 0, nLat, nOut, role, baseAo, toneBoost * 0.88);

    emitQuadIndices(ctx, b0, b1, c1, c0); // Lower flank
    emitQuadIndices(ctx, c0, c1, d1, d0); // Crown
    emitQuadIndices(ctx, d0, d1, t1, t0); // Upper flank
  } else {
    // Bar runs vertically along V; cross-section spans [u0 .. u1]
    const ti = Math.min(inset, spanU * 0.36);
    const tu0 = u0 + ti;
    const tu1 = u1 - ti;
    const hyp = Math.hypot(dw, ti) || 1;
    const nLat = dw / hyp;
    const nOut = ti / hyp;

    const l0 = pushFaceVertex(ctx, u0, v0, wBase, -nLat, 0, nOut, role, baseAo, toneBoost * 0.88);
    const l1 = pushFaceVertex(ctx, u0, v1, wBase, -nLat, 0, nOut, role, baseAo, toneBoost * 0.88);
    const c0 = pushFaceVertex(ctx, tu0, v0, wTop, -0.22, 0, 0.9755, role, topAo, toneBoost * 1.04);
    const c1 = pushFaceVertex(ctx, tu0, v1, wTop, -0.22, 0, 0.9755, role, topAo, toneBoost * 1.04);
    const d0 = pushFaceVertex(ctx, tu1, v0, wTop, 0.22, 0, 0.9755, role, topAo, toneBoost * 1.04);
    const d1 = pushFaceVertex(ctx, tu1, v1, wTop, 0.22, 0, 0.9755, role, topAo, toneBoost * 1.04);
    const r0 = pushFaceVertex(ctx, u1, v0, wBase, nLat, 0, nOut, role, baseAo, toneBoost * 0.88);
    const r1 = pushFaceVertex(ctx, u1, v1, wBase, nLat, 0, nOut, role, baseAo, toneBoost * 0.88);

    emitQuadIndices(ctx, l0, c0, c1, l1); // Left flank
    emitQuadIndices(ctx, c0, d0, d1, c1); // Crown
    emitQuadIndices(ctx, d0, r0, r1, d1); // Right flank
  }
}

function emitDetailedVoxelFace(
  ctx: FaceEmitContext,
  voxel: VoxelType,
  ny: number,
  sameU0: boolean,
  sameU1: boolean,
  sameV0: boolean,
  sameV1: boolean,
): boolean {
  const seed = ctx.blockSeed;

  switch (voxel) {
    case VoxelType.CONCRETE_WALL: {
      if (ny !== 0) {
        if (ctx.convexMask !== 0 && ((ctx.vx + ctx.vz) & 1) === 0) {
          emitCofferedFace(
            ctx,
            0.14,
            0.86,
            0.14,
            0.86,
            0.05,
            -0.035,
            BlockSubPartRole.PRIMARY_CONCRETE,
            BlockSubPartRole.BEVEL_OR_RECESS,
            BlockSubPartRole.BEVEL_OR_RECESS,
            0.84,
          );
          return true;
        }
        emitFlatFace(ctx);
        return false;
      }

      // 1. Armored Mechanical Ventilation / Utility Hatch Alcove on datum bands
      if ((ctx.vy & 1) === 1 && seed < 0.2) {
        emitCofferedFace(
          ctx,
          0.18,
          0.82,
          0.20,
          0.80,
          0.06,
          -0.072,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.STEEL_TRIM_OR_PLATE,
          0.68,
          0.92,
        );
        return true;
      }

      // 2. Connected Vertical Slot Pilasters every 6th column
      if (((ctx.vx + ctx.vz) % 6 + 6) % 6 === 0) {
        const rV0 = sameV0 ? 0.04 : 0.14;
        const rV1 = sameV1 ? 0.96 : 0.86;
        emitCofferedFace(
          ctx,
          0.22,
          0.78,
          rV0,
          rV1,
          0.055,
          -0.062,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.72,
          0.92,
        );
        return true;
      }

      // 3. Monumental Tadao-Ando Coffer Rhythm juxtaposed with clean board-formed slabs
      if (((ctx.vx ^ ctx.vy ^ ctx.vz) & 1) === 0 && seed < 0.44) {
        emitCofferedFace(
          ctx,
          0.13,
          0.87,
          0.15,
          0.85,
          0.055,
          -0.05,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.78,
          0.95,
        );
        return true;
      }

      emitFlatFace(ctx);
      return false;
    }

    case VoxelType.FLOOR_SLAB: {
      // 1. Ceiling Soffits (-Y): Dramatic 3D Brutalist Waffle-Slab Coffers
      if (ny === -1) {
        const hasFixture = seed < 0.22;
        emitCofferedFace(
          ctx,
          0.12,
          0.88,
          0.12,
          0.88,
          0.075,
          -0.105,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          hasFixture ? BlockSubPartRole.STEEL_TRIM_OR_PLATE : BlockSubPartRole.BEVEL_OR_RECESS,
          0.58,
          hasFixture ? 1.05 : 0.88,
        );
        return true;
      }

      // 2. Walking Deck (+Y): Raised Steel Ledge Curbs on chasm edges + Recessed Grating Tiles
      if (ny === 1) {
        const mask = ctx.convexMask;
        if (mask !== 0) {
          emitFlatFace(ctx);
          if ((mask & 1) !== 0) {
            emitArchitecturalBar(
              ctx,
              0.015,
              0.115,
              0.03,
              0.97,
              0.0,
              0.018,
              0.02,
              BlockSubPartRole.STEEL_TRIM_OR_PLATE,
              0.92,
              1.0,
              1.1,
            );
          } else if ((mask & 2) !== 0) {
            emitArchitecturalBar(
              ctx,
              0.885,
              0.985,
              0.03,
              0.97,
              0.0,
              0.018,
              0.02,
              BlockSubPartRole.STEEL_TRIM_OR_PLATE,
              0.92,
              1.0,
              1.1,
            );
          }
          if ((mask & 4) !== 0) {
            emitArchitecturalBar(
              ctx,
              0.03,
              0.97,
              0.015,
              0.115,
              0.0,
              0.018,
              0.02,
              BlockSubPartRole.STEEL_TRIM_OR_PLATE,
              0.92,
              1.0,
              1.1,
            );
          } else if ((mask & 8) !== 0) {
            emitArchitecturalBar(
              ctx,
              0.03,
              0.97,
              0.885,
              0.985,
              0.0,
              0.018,
              0.02,
              BlockSubPartRole.STEEL_TRIM_OR_PLATE,
              0.92,
              1.0,
              1.1,
            );
          }
          return true;
        }

        if ((ctx.vx + ctx.vz) % 3 === 0 && seed < 0.45) {
          emitCofferedFace(
            ctx,
            0.14,
            0.86,
            0.14,
            0.86,
            0.035,
            -0.018,
            BlockSubPartRole.PRIMARY_CONCRETE,
            BlockSubPartRole.BEVEL_OR_RECESS,
            BlockSubPartRole.STEEL_TRIM_OR_PLATE,
            0.86,
            0.96,
          );
          return true;
        }

        emitFlatFace(ctx);
        return false;
      }

      // 3. Exposed Bridge / Slab Side Fascia: Post-Tensioned Box-Girder Channel
      const rU0 = sameU0 ? 0.04 : 0.13;
      const rU1 = sameU1 ? 0.96 : 0.87;
      emitCofferedFace(
        ctx,
        rU0,
        rU1,
        0.21,
        0.79,
        0.05,
        -0.055,
        BlockSubPartRole.PRIMARY_CONCRETE,
        BlockSubPartRole.BEVEL_OR_RECESS,
        BlockSubPartRole.BEVEL_OR_RECESS,
        0.74,
        0.92,
      );
      return true;
    }

    case VoxelType.MONOLITH_PILLAR: {
      if (ny !== 0) {
        emitCofferedFace(
          ctx,
          0.15,
          0.85,
          0.15,
          0.85,
          0.05,
          -0.045,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.STEEL_TRIM_OR_PLATE,
          0.78,
        );
        return true;
      }

      // Continuous Vertical 3D Fluted Megacolumn Channel + Central Brushed-Steel Tension Spine
      const rV0 = sameV0 ? 0.025 : 0.12;
      const rV1 = sameV1 ? 0.975 : 0.88;
      emitCofferedFace(
        ctx,
        0.20,
        0.80,
        rV0,
        rV1,
        0.055,
        -0.075,
        BlockSubPartRole.PRIMARY_CONCRETE,
        BlockSubPartRole.BEVEL_OR_RECESS,
        BlockSubPartRole.BEVEL_OR_RECESS,
        0.64,
        0.9,
      );
      emitArchitecturalBar(
        ctx,
        0.435,
        0.565,
        rV0 + 0.06,
        rV1 - 0.06,
        -0.075,
        -0.008,
        0.025,
        BlockSubPartRole.STEEL_TRIM_OR_PLATE,
        0.68,
        0.98,
        1.22,
      );
      return true;
    }

    case VoxelType.STAIR_STEP: {
      if (ny === 1) {
        emitCofferedFace(
          ctx,
          0.11,
          0.89,
          0.11,
          0.89,
          0.032,
          -0.016,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.88,
          0.96,
        );
        const mask = ctx.convexMask;
        if ((mask & 8) !== 0) {
          emitArchitecturalBar(
            ctx,
            0.03,
            0.97,
            0.87,
            0.99,
            0.0,
            0.026,
            0.02,
            BlockSubPartRole.STEEL_TRIM_OR_PLATE,
            0.94,
            1.0,
            1.16,
          );
        } else if ((mask & 4) !== 0) {
          emitArchitecturalBar(
            ctx,
            0.03,
            0.97,
            0.01,
            0.13,
            0.0,
            0.026,
            0.02,
            BlockSubPartRole.STEEL_TRIM_OR_PLATE,
            0.94,
            1.0,
            1.16,
          );
        } else if ((mask & 2) !== 0) {
          emitArchitecturalBar(
            ctx,
            0.87,
            0.99,
            0.03,
            0.97,
            0.0,
            0.026,
            0.02,
            BlockSubPartRole.STEEL_TRIM_OR_PLATE,
            0.94,
            1.0,
            1.16,
          );
        } else if ((mask & 1) !== 0) {
          emitArchitecturalBar(
            ctx,
            0.01,
            0.13,
            0.03,
            0.97,
            0.0,
            0.026,
            0.02,
            BlockSubPartRole.STEEL_TRIM_OR_PLATE,
            0.94,
            1.0,
            1.16,
          );
        }
        return true;
      }

      if (ny === 0) {
        emitCofferedFace(
          ctx,
          0.11,
          0.89,
          0.10,
          0.78,
          0.045,
          -0.052,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.74,
          0.92,
        );
        return true;
      }

      emitFlatFace(ctx);
      return false;
    }

    case VoxelType.CONDUIT_RIB: {
      const connU = (sameU0 ? 1 : 0) + (sameU1 ? 1 : 0);
      const connV = (sameV0 ? 1 : 0) + (sameV1 ? 1 : 0);
      const alongU = connU >= connV;

      if (alongU) {
        const rU0 = sameU0 ? 0.03 : 0.11;
        const rU1 = sameU1 ? 0.97 : 0.89;
        emitCofferedFace(
          ctx,
          rU0,
          rU1,
          0.17,
          0.83,
          0.055,
          -0.082,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.56,
          0.88,
        );
        const pU0 = rU0 + 0.06;
        const pU1 = rU1 - 0.06;
        // Twin parallel 3D smooth-cylindrical armored metallic conduit pipes
        emitArchitecturalBar(
          ctx,
          pU0,
          pU1,
          0.28,
          0.46,
          -0.082,
          0.012,
          0.038,
          BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
          0.62,
          1.0,
          1.45,
        );
        emitArchitecturalBar(
          ctx,
          pU0,
          pU1,
          0.54,
          0.72,
          -0.082,
          0.012,
          0.038,
          BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
          0.62,
          1.0,
          1.45,
        );
      } else {
        const rV0 = sameV0 ? 0.03 : 0.11;
        const rV1 = sameV1 ? 0.97 : 0.89;
        emitCofferedFace(
          ctx,
          0.17,
          0.83,
          rV0,
          rV1,
          0.055,
          -0.082,
          BlockSubPartRole.PRIMARY_CONCRETE,
          BlockSubPartRole.BEVEL_OR_RECESS,
          BlockSubPartRole.BEVEL_OR_RECESS,
          0.56,
          0.88,
        );
        const pV0 = rV0 + 0.06;
        const pV1 = rV1 - 0.06;
        emitArchitecturalBar(
          ctx,
          0.28,
          0.46,
          pV0,
          pV1,
          -0.082,
          0.012,
          0.038,
          BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
          0.62,
          1.0,
          1.45,
        );
        emitArchitecturalBar(
          ctx,
          0.54,
          0.72,
          pV0,
          pV1,
          -0.082,
          0.012,
          0.038,
          BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
          0.62,
          1.0,
          1.45,
        );
      }
      return true;
    }

    case VoxelType.SCORCHED_CUT: {
      const jA = (seed - 0.5) * 0.06;
      const jB = (((seed * 17.3) % 1) - 0.5) * 0.06;
      const rU0 = 0.11 + Math.max(0, jA);
      const rU1 = 0.89 + Math.min(0, jB);
      const rV0 = 0.11 + Math.max(0, -jB);
      const rV1 = 0.89 + Math.min(0, -jA);

      emitCofferedFace(
        ctx,
        rU0,
        rU1,
        rV0,
        rV1,
        0.065,
        -0.095,
        BlockSubPartRole.PRIMARY_CONCRETE,
        BlockSubPartRole.BEVEL_OR_RECESS,
        BlockSubPartRole.BEVEL_OR_RECESS,
        0.52,
        0.72,
      );

      const barV = 0.46 + jA * 0.9;
      const barU = 0.53 + jB * 0.9;
      emitArchitecturalBar(
        ctx,
        rU0 + 0.07,
        rU1 - 0.07,
        barV - 0.021,
        barV + 0.021,
        -0.095,
        -0.032,
        0.008,
        BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
        0.68,
        1.0,
        1.75,
      );
      emitArchitecturalBar(
        ctx,
        barU - 0.021,
        barU + 0.021,
        rV0 + 0.07,
        rV1 - 0.07,
        -0.095,
        -0.022,
        0.008,
        BlockSubPartRole.CONDUIT_PIPE_OR_REBAR,
        0.68,
        1.0,
        1.82,
      );
      return true;
    }

    default: {
      emitFlatFace(ctx);
      return false;
    }
  }
}

export function buildChunkMeshData(
  cx: number,
  cy: number,
  cz: number,
  store: MegastructureStore = megastructureStore,
): ChunkMeshBuffers | null {
  const size = WORLD_CONFIG.CHUNK_SIZE;
  const vSize = WORLD_CONFIG.VOXEL_SIZE;
  const baseVx = cx * size;
  const baseVy = cy * size;
  const baseVz = cz * size;

  let hasAnySolid = false;
  let hasAnyAir = false;

  for (let pz = 0; pz < PADDED; pz++) {
    const vz = baseVz + pz - 1;
    for (let py = 0; py < PADDED; py++) {
      const vy = baseVy + py - 1;
      for (let px = 0; px < PADDED; px++) {
        const vx = baseVx + px - 1;
        const v = getVoxelAt(vx, vy, vz, store);
        paddedGrid[pIdx(px, py, pz)] = v;
        if (px >= 1 && px <= size && py >= 1 && py <= size && pz >= 1 && pz <= size) {
          if (v !== VoxelType.AIR) hasAnySolid = true;
          else hasAnyAir = true;
        }
      }
    }
  }

  if (!hasAnySolid) return null;
  if (!hasAnyAir) {
    let borderAir = false;
    for (let i = 0; i < paddedGrid.length; i++) {
      if (paddedGrid[i] === VoxelType.AIR) {
        borderAir = true;
        break;
      }
    }
    if (!borderAir) return null;
  }

  const ctx: FaceEmitContext = {
    vertOffset: 0,
    idxOffset: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    vSize,
    face: FACES[0],
    ao00: 1,
    ao10: 1,
    ao11: 1,
    ao01: 1,
    effectiveTone: 1,
    isScorched: 0,
    voxelTypeNum: 1,
    convexMask: 0,
    blockSeed: 0,
  };

  const aoVals = [1, 1, 1, 1];
  let exposedFaceCount = 0;
  let detailedFaceCount = 0;

  for (let lz = 0; lz < size; lz++) {
    const pz = lz + 1;
    const vz = baseVz + lz;
    for (let ly = 0; ly < size; ly++) {
      const py = ly + 1;
      const vy = baseVy + ly;
      for (let lx = 0; lx < size; lx++) {
        const px = lx + 1;
        const voxel = paddedGrid[pIdx(px, py, pz)] as VoxelType;
        if (voxel === VoxelType.AIR) continue;

        const vx = baseVx + lx;
        const baseTone = VOXEL_MATERIAL_TONE[voxel];
        const isScorched = voxel === VoxelType.SCORCHED_CUT ? 1.0 : 0.0;
        const blockSeed = hash3i(vx, vy, vz, WORLD_CONFIG.SEED + 313);
        const blockVar = (blockSeed - 0.5) * 0.08;

        ctx.vx = vx;
        ctx.vy = vy;
        ctx.vz = vz;
        ctx.isScorched = isScorched;
        ctx.voxelTypeNum = voxel;
        ctx.blockSeed = blockSeed;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = face.dir[0];
          const ny = face.dir[1];
          const nz = face.dir[2];

          if (paddedGrid[pIdx(px + nx, py + ny, pz + nz)] !== VoxelType.AIR) {
            continue;
          }

          exposedFaceCount++;

          let faceDirectional = 1.0;
          if (ny === 1) faceDirectional = 1.06;
          else if (ny === -1) faceDirectional = 0.64;
          else if (nx !== 0) faceDirectional = 0.87;
          else faceDirectional = 0.79;

          for (let v = 0; v < 4; v++) {
            const vd = face.verts[v];
            const s1 =
              paddedGrid[pIdx(px + vd.side1[0], py + vd.side1[1], pz + vd.side1[2])] !== 0 ? 1 : 0;
            const s2 =
              paddedGrid[pIdx(px + vd.side2[0], py + vd.side2[1], pz + vd.side2[2])] !== 0 ? 1 : 0;
            const c =
              paddedGrid[pIdx(px + vd.corner[0], py + vd.corner[1], pz + vd.corner[2])] !== 0
                ? 1
                : 0;
            aoVals[v] = computeVertexAO(s1, s2, c);
          }

          const ux = face.uAxis[0];
          const uy = face.uAxis[1];
          const uz = face.uAxis[2];
          const vxA = face.vAxis[0];
          const vyA = face.vAxis[1];
          const vzA = face.vAxis[2];

          const nU0 = paddedGrid[pIdx(px - ux, py - uy, pz - uz)] as VoxelType;
          const nU1 = paddedGrid[pIdx(px + ux, py + uy, pz + uz)] as VoxelType;
          const nV0 = paddedGrid[pIdx(px - vxA, py - vyA, pz - vzA)] as VoxelType;
          const nV1 = paddedGrid[pIdx(px + vxA, py + vyA, pz + vzA)] as VoxelType;

          const convexMask =
            (nU0 === VoxelType.AIR ? 1 : 0) |
            (nU1 === VoxelType.AIR ? 2 : 0) |
            (nV0 === VoxelType.AIR ? 4 : 0) |
            (nV1 === VoxelType.AIR ? 8 : 0);

          ctx.face = face;
          ctx.ao00 = aoVals[0];
          ctx.ao10 = aoVals[1];
          ctx.ao11 = aoVals[2];
          ctx.ao01 = aoVals[3];
          ctx.effectiveTone = (baseTone + blockVar) * faceDirectional;
          ctx.convexMask = convexMask;

          const wasDetailed = emitDetailedVoxelFace(
            ctx,
            voxel,
            ny,
            nU0 === voxel,
            nU1 === voxel,
            nV0 === voxel,
            nV1 === voxel,
          );
          if (wasDetailed) {
            detailedFaceCount++;
          }
        }
      }
    }
  }

  const vCount = ctx.vertOffset;
  if (vCount === 0) return null;

  return {
    positions: scratchPos.slice(0, vCount * 3),
    normals: scratchNorm.slice(0, vCount * 3),
    uvs: scratchUv.slice(0, vCount * 2),
    colors: scratchCol.slice(0, vCount * 3),
    blockMeta: scratchMeta.slice(0, vCount * 4),
    indices: scratchIdx.slice(0, ctx.idxOffset),
    vertexCount: vCount,
    exposedFaceCount,
    detailedFaceCount,
  };
}

export function createThreeGeometryFromBuffers(buffers: ChunkMeshBuffers): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  geometry.setAttribute('aBlockMeta', new THREE.BufferAttribute(buffers.blockMeta, 4));
  geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
