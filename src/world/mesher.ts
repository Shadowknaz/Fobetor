import * as THREE from 'three';
import {VOXEL_MATERIAL_TONE, VoxelType, WORLD_CONFIG} from '../core/config';
import {MegastructureStore, megastructureStore} from '../core/ssot';
import {getVoxelAt} from './generator';

/**
 * 6 Axis-Aligned Voxel Face Definitions (CCW winding when viewed from outside).
 * Each vertex specifies [dx, dy, dz] in [0..1] voxel-local coordinates and
 * its two orthogonal tangent neighbor offsets + diagonal corner offset for
 * exact 4-level Voxel Corner Ambient Occlusion!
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
  readonly verts: readonly [FaceVertexDef, FaceVertexDef, FaceVertexDef, FaceVertexDef];
}

const FACES: readonly FaceDef[] = [
  // +X (East)
  {
    dir: [1, 0, 0],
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
  readonly indices: Uint32Array;
  readonly vertexCount: number;
}

/**
 * Reusable 18x18x18 padded chunk cache so neighbor lookups during face culling
 * & 27-tap AO never re-query the procedural hash function redundantly!
 */
const PADDED = WORLD_CONFIG.CHUNK_SIZE + 2; // 18
const paddedGrid = new Uint8Array(PADDED * PADDED * PADDED);

function pIdx(px: number, py: number, pz: number): number {
  return px + py * PADDED + pz * PADDED * PADDED;
}

/**
 * Builds packed typed geometry arrays for chunk (cx, cy, cz).
 * Vertex `color` packs:
 *   r = baked corner Ambient Occlusion * material tone
 *   g = architectural seam / variation weight
 *   b = scorch mark flag (1.0 on freshly laser-cut voxel faces, 0.0 on cast concrete)
 */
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

  // Populate 18x18x18 padded neighborhood in one fast pass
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

  // Fast exit for completely empty void chunks or completely buried solid chunks
  if (!hasAnySolid) return null;
  if (!hasAnyAir) {
    // Check if outer shell still has any air neighbor
    let borderAir = false;
    for (let i = 0; i < paddedGrid.length; i++) {
      if (paddedGrid[i] === VoxelType.AIR) {
        borderAir = true;
        break;
      }
    }
    if (!borderAir) return null;
  }

  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const colArr: number[] = [];
  const idxArr: number[] = [];
  let vertOffset = 0;

  const aoVals = [1, 1, 1, 1];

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
        // Subtle deterministic block-to-block concrete pour variation
        const blockVar = (((vx * 73 ^ vy * 179 ^ vz * 283) & 15) / 15) * 0.08 - 0.04;
        const directionalShade = 1.0;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = face.dir[0];
          const ny = face.dir[1];
          const nz = face.dir[2];

          // Cull hidden interior faces
          if (paddedGrid[pIdx(px + nx, py + ny, pz + nz)] !== VoxelType.AIR) {
            continue;
          }

          // Subtle architectural directional face weight so flat monochrome slabs separate cleanly
          let faceDirectional = directionalShade;
          if (ny === 1) faceDirectional = 1.06;
          else if (ny === -1) faceDirectional = 0.62;
          else if (nx !== 0) faceDirectional = 0.86;
          else faceDirectional = 0.78;

          for (let v = 0; v < 4; v++) {
            const vd = face.verts[v];
            const s1 = paddedGrid[pIdx(px + vd.side1[0], py + vd.side1[1], pz + vd.side1[2])] !== 0 ? 1 : 0;
            const s2 = paddedGrid[pIdx(px + vd.side2[0], py + vd.side2[1], pz + vd.side2[2])] !== 0 ? 1 : 0;
            const c = paddedGrid[pIdx(px + vd.corner[0], py + vd.corner[1], pz + vd.corner[2])] !== 0 ? 1 : 0;
            const ao = computeVertexAO(s1, s2, c);
            aoVals[v] = ao;

            posArr.push(
              (vx + vd.pos[0]) * vSize,
              (vy + vd.pos[1]) * vSize,
              (vz + vd.pos[2]) * vSize,
            );
            normArr.push(nx, ny, nz);
            uvArr.push(vd.uv[0], vd.uv[1]);

            const luminance = Math.max(0.06, Math.min(1.15, (baseTone + blockVar) * faceDirectional * ao));
            colArr.push(luminance, ao, isScorched);
          }

          // Flip quad diagonal based on AO interpolation to eliminate diagonal shading artifacts
          if (aoVals[0] + aoVals[2] > aoVals[1] + aoVals[3]) {
            idxArr.push(
              vertOffset,
              vertOffset + 1,
              vertOffset + 2,
              vertOffset,
              vertOffset + 2,
              vertOffset + 3,
            );
          } else {
            idxArr.push(
              vertOffset + 1,
              vertOffset + 2,
              vertOffset + 3,
              vertOffset + 1,
              vertOffset + 3,
              vertOffset,
            );
          }

          vertOffset += 4;
        }
      }
    }
  }

  if (vertOffset === 0) return null;

  return {
    positions: new Float32Array(posArr),
    normals: new Float32Array(normArr),
    uvs: new Float32Array(uvArr),
    colors: new Float32Array(colArr),
    indices: new Uint32Array(idxArr),
    vertexCount: vertOffset,
  };
}

export function createThreeGeometryFromBuffers(buffers: ChunkMeshBuffers): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
