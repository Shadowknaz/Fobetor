import {CUTTER_MODES, CutterModeId, VoxelType, WORLD_CONFIG} from '../core/config';
import {
  MegastructureStore,
  megastructureStore,
  voxelToWorldCenter,
  worldToVoxel,
} from '../core/ssot';
import {isVoxelSolid} from '../world/generator';

export interface VoxelRaycastHit {
  readonly hit: boolean;
  readonly distance: number;
  readonly point: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly voxel: readonly [number, number, number];
}

const NO_HIT: VoxelRaycastHit = {
  hit: false,
  distance: 0,
  point: [0, 0, 0],
  normal: [0, 1, 0],
  voxel: [0, 0, 0],
};

/**
 * Exact 3D Amanatides-Woo DDA Voxel Raycaster.
 * Runs in microseconds over arbitrary 100m distances without triangle-mesh overhead.
 */
export function raycastVoxels(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDistanceMeters: number,
  store: MegastructureStore = megastructureStore,
): VoxelRaycastHit {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return NO_HIT;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  const vSize = WORLD_CONFIG.VOXEL_SIZE;
  let vx = worldToVoxel(ox);
  let vy = worldToVoxel(oy);
  let vz = worldToVoxel(oz);

  const stepX = ndx > 0 ? 1 : ndx < 0 ? -1 : 0;
  const stepY = ndy > 0 ? 1 : ndy < 0 ? -1 : 0;
  const stepZ = ndz > 0 ? 1 : ndz < 0 ? -1 : 0;

  const nextBoundaryX = (vx + (stepX > 0 ? 1 : 0)) * vSize;
  const nextBoundaryY = (vy + (stepY > 0 ? 1 : 0)) * vSize;
  const nextBoundaryZ = (vz + (stepZ > 0 ? 1 : 0)) * vSize;

  let tMaxX = stepX !== 0 ? (nextBoundaryX - ox) / ndx : Infinity;
  let tMaxY = stepY !== 0 ? (nextBoundaryY - oy) / ndy : Infinity;
  let tMaxZ = stepZ !== 0 ? (nextBoundaryZ - oz) / ndz : Infinity;

  const tDeltaX = stepX !== 0 ? Math.abs(vSize / ndx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(vSize / ndy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(vSize / ndz) : Infinity;

  let dist = 0;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  const maxSteps = Math.ceil((maxDistanceMeters / vSize) * 3) + 4;

  for (let i = 0; i < maxSteps; i++) {
    if (dist > maxDistanceMeters) break;

    if (i > 0 && isVoxelSolid(vx, vy, vz, store)) {
      return {
        hit: true,
        distance: dist,
        point: [ox + ndx * dist, oy + ndy * dist, oz + ndz * dist],
        normal: [nx, ny, nz],
        voxel: [vx, vy, vz],
      };
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        dist = tMaxX;
        tMaxX += tDeltaX;
        vx += stepX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else {
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        vz += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        dist = tMaxY;
        tMaxY += tDeltaY;
        vy += stepY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        vz += stepZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
  }

  return NO_HIT;
}

export interface VoxelCutResult {
  readonly hit: boolean;
  readonly carvedCount: number;
  readonly impactPoint: readonly [number, number, number];
  readonly beamEndPoint: readonly [number, number, number];
  readonly debrisCenters: ReadonlyArray<readonly [number, number, number]>;
}

/**
 * Executes real-time Voxel Cutting along the player's aim ray:
 * - Destroys walls, pillars, stairs, and thick floor/ceiling slabs (пробивание перекрытий)
 * - Carves deep tunnels in Gravitational Lance mode
 * - Marks adjacent surviving voxels with VoxelType.SCORCHED_CUT for glowing/charred cut seams
 */
export function executeVoxelCut(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  modeId: CutterModeId,
  store: MegastructureStore = megastructureStore,
): VoxelCutResult {
  const spec = CUTTER_MODES[modeId];
  const len = Math.hypot(dx, dy, dz) || 1;
  const ndx = dx / len;
  const ndy = dy / len;
  const ndz = dz / len;

  const firstHit = raycastVoxels(ox, oy, oz, ndx, ndy, ndz, spec.maxRangeMeters, store);
  const farEnd: [number, number, number] = [
    ox + ndx * spec.maxRangeMeters,
    oy + ndy * spec.maxRangeMeters,
    oz + ndz * spec.maxRangeMeters,
  ];

  if (!firstHit.hit) {
    return {
      hit: false,
      carvedCount: 0,
      impactPoint: farEnd,
      beamEndPoint: farEnd,
      debrisCenters: [],
    };
  }

  const vSize = WORLD_CONFIG.VOXEL_SIZE;
  const r = spec.radiusVoxels;
  const rCeil = Math.ceil(r);
  const rSq = r * r;
  const scorchOuterSq = (r + 0.95) * (r + 0.95);

  const carvedSet = new Set<string>();
  const scorchCandidates: Array<[number, number, number]> = [];
  const debrisCenters: Array<[number, number, number]> = [];

  // Step inward from first impact along ray direction for beamDepthVoxels
  const depthSteps = Math.max(1, spec.beamDepthVoxels);
  let lastCenter: [number, number, number] = [...firstHit.point];

  for (let s = 0; s < depthSteps; s++) {
    const sampleDist = firstHit.distance + (s * 0.85 + 0.35) * vSize;
    if (sampleDist > spec.maxRangeMeters + vSize * 2) break;

    const sx = ox + ndx * sampleDist;
    const sy = oy + ndy * sampleDist;
    const sz = oz + ndz * sampleDist;
    lastCenter = [sx, sy, sz];

    const cvx = worldToVoxel(sx);
    const cvy = worldToVoxel(sy);
    const cvz = worldToVoxel(sz);

    for (let ozIdx = -rCeil - 1; ozIdx <= rCeil + 1; ozIdx++) {
      for (let oyIdx = -rCeil - 1; oyIdx <= rCeil + 1; oyIdx++) {
        for (let oxIdx = -rCeil - 1; oxIdx <= rCeil + 1; oxIdx++) {
          const tvx = cvx + oxIdx;
          const tvy = cvy + oyIdx;
          const tvz = cvz + ozIdx;

          // Measure distance in voxel units from ray sample center to voxel center
          const wcx = voxelToWorldCenter(tvx);
          const wcy = voxelToWorldCenter(tvy);
          const wcz = voxelToWorldCenter(tvz);
          const distVoxSq =
            ((wcx - sx) * (wcx - sx) + (wcy - sy) * (wcy - sy) + (wcz - sz) * (wcz - sz)) /
            (vSize * vSize);

          if (distVoxSq <= rSq) {
            const vKey = `${tvx},${tvy},${tvz}`;
            if (!carvedSet.has(vKey) && isVoxelSolid(tvx, tvy, tvz, store)) {
              carvedSet.add(vKey);
              store.setEditedVoxel(tvx, tvy, tvz, VoxelType.AIR);
              if (debrisCenters.length < 28) {
                debrisCenters.push([wcx, wcy, wcz]);
              }
            }
          } else if (distVoxSq <= scorchOuterSq) {
            scorchCandidates.push([tvx, tvy, tvz]);
          }
        }
      }
    }
  }

  // Brand surviving border voxels with SCORCHED_CUT texture accent
  for (let i = 0; i < scorchCandidates.length; i++) {
    const [svx, svy, svz] = scorchCandidates[i];
    if (isVoxelSolid(svx, svy, svz, store)) {
      store.setEditedVoxel(svx, svy, svz, VoxelType.SCORCHED_CUT);
    }
  }

  const carvedCount = carvedSet.size;
  store.incrementCarvedVoxels(carvedCount);

  return {
    hit: true,
    carvedCount,
    impactPoint: firstHit.point,
    beamEndPoint: lastCenter,
    debrisCenters,
  };
}
