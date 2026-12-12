import * as THREE from 'three';
import {CRT_PALETTES, CrtPaletteId} from '../core/config';

export interface BrutalistShaderUniforms {
  uTime: {value: number};
  uTint: {value: THREE.Vector3};
  uContrast: {value: number};
}

function hash2dInt(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Generates a high-definition 512x512 procedural tileable brutalist cast-concrete
 * micro-relief CanvasTexture for bumpMap and roughnessMap (linear NoColorSpace, max anisotropy).
 * Combines 8-plank board-formed shuttering wood grain, multi-scale crushed mineral aggregate,
 * cast-concrete air-void pores (bug-holes), and fine shrinkage micro-fissures.
 */
export function createProceduralConcreteBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const plankHeight = 64; // 8 horizontal shuttering boards per 2.0m voxel face (25cm planks)

  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / plankHeight);
    const plankLocalY = y % plankHeight;
    const plankBias = (hash2dInt(plankIdx, 19, 4049) - 0.5) * 16;

    for (let x = 0; x < size; x++) {
      // Multi-octave mineral aggregate grit (1px fine, 2px medium, 4px coarse)
      const fine = (hash2dInt(x, y, 918273) - 0.5) * 22;
      const med = (hash2dInt(x >> 1, y >> 1, 514229) - 0.5) * 20;
      const coarse = (hash2dInt(x >> 2, y >> 2, 177311) - 0.5) * 14;

      // Board-formwork horizontal wood fiber striations wrapped seamlessly across 512px
      const fiberCellX = (x >> 4) & 31;
      const fiberNextX = (fiberCellX + 1) & 31;
      const fx = (x & 15) / 16;
      const fA = hash2dInt(fiberCellX, y, 73189);
      const fB = hash2dInt(fiberNextX, y, 73189);
      const woodFiber = (fA + (fB - fA) * fx - 0.5) * 20;

      // Subtle long-wave board crown across plank height
      const plankCrown = Math.sin((plankLocalY / plankHeight) * Math.PI) * 6;

      // Cast-concrete air-pocket bug-holes (2x2 & 3x3 circular micro-pits)
      const pitCellX = x >> 2;
      const pitCellY = y >> 2;
      const pitSeed = hash2dInt(pitCellX, pitCellY, 88231);
      let pitDelta = 0;
      if (pitSeed < 0.055) {
        const lx = (x & 3) - 1.5;
        const ly = (y & 3) - 1.5;
        const d2 = lx * lx + ly * ly;
        if (d2 < 2.3) {
          pitDelta = -52;
        } else if (d2 < 3.8) {
          pitDelta = 10;
        }
      }

      // Shuttering plank horizontal joint groove
      let plankSeam = 0;
      if (plankLocalY === 0 || plankLocalY === plankHeight - 1) {
        plankSeam = -34;
      } else if (plankLocalY === 1) {
        plankSeam = 11;
      }

      // Fine wandering hairline shrinkage crack
      const crackWave = Math.floor(
        Math.sin((x / size) * Math.PI * 4.0) * 14 + Math.cos((x / size) * Math.PI * 10.0) * 5,
      );
      const onHairline =
        ((y + crackWave + 512) & 255) === 96 && hash2dInt(x >> 2, plankIdx, 6619) > 0.35 ? -24 : 0;

      let val = Math.round(
        130 +
          plankBias +
          plankCrown +
          fine +
          med +
          coarse +
          woodFiber +
          pitDelta +
          plankSeam +
          onHairline,
      );
      val = Math.max(10, Math.min(246, val));

      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  // Data map stays in linear NoColorSpace per Three.js PBR specification
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates the shared Megabrutalist Voxel PBR Material.
 * Extends MeshStandardMaterial via `onBeforeCompile` with per-VoxelType & per-SubPart
 * architectural detailing:
 * - True 90-degree outer convex corner chamfers & chipped concrete wear (via `aBlockMeta.z`)
 * - Per-part PBR roughness/metalness contrast (matte raw concrete vs brushed steel louvers,
 *   diamond-tread deck plates, knurled stair bullnoses, conduit pipes, and deformed steel rebar)
 * - View-space procedural normal perturbation (`perturbNormalArb`) for grooves, tie-bolt cones,
 *   flutes, louvers, diamond studs, and blast spalling
 * - Monochrome retro-futurist CRT luminance grading
 */
export function createMegastructureVoxelMaterial(maxAnisotropy: number): {
  material: THREE.MeshStandardMaterial;
  uniforms: BrutalistShaderUniforms;
  bumpTexture: THREE.CanvasTexture;
} {
  const palette = CRT_PALETTES[CrtPaletteId.PHOSPHOR_WHITE];
  const bumpTexture = createProceduralConcreteBumpTexture(maxAnisotropy);

  const uniforms: BrutalistShaderUniforms = {
    uTime: {value: 0},
    uTint: {value: new THREE.Vector3(...palette.tintRgb)},
    uContrast: {value: palette.contrast},
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.14,
    bumpMap: bumpTexture,
    bumpScale: 0.052,
    roughnessMap: bumpTexture,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uTint = uniforms.uTint;
    shader.uniforms.uContrast = uniforms.uContrast;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
        #include <common>
        attribute vec4 aBlockMeta;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying vec3 vPackedAttr;
        varying vec4 vBlockMeta;
        varying vec2 vFaceUv;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 wsPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = wsPos.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
        vBlockMeta = aBlockMeta;
        vFaceUv = uv;
        #ifdef USE_COLOR
          vPackedAttr = color.rgb;
        #else
          vPackedAttr = vec3(0.75, 1.0, 0.0);
        #endif
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
        #include <common>
        uniform float uTime;
        uniform vec3 uTint;
        uniform float uContrast;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying vec3 vPackedAttr;
        varying vec4 vBlockMeta;
        varying vec2 vFaceUv;

        float voxHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float voxNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = voxHash(i);
          float b = voxHash(i + vec2(1.0, 0.0));
          float c = voxHash(i + vec2(0.0, 1.0));
          float d = voxHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float decodeMaskBit(float maskVal, float divisor) {
          return step(0.5, mod(floor((maskVal + 0.25) / divisor), 2.0));
        }
        `,
      )
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Triplanar world-space projection aligned to 2.0m voxel architecture
        vec3 an = abs(vWorldNorm);
        vec2 triUv = an.y > 0.5 ? vWorldPos.xz : (an.x > 0.5 ? vWorldPos.zy : vWorldPos.xy);

        float bType = floor(vBlockMeta.x + 0.5);
        float bRole = floor(vBlockMeta.y + 0.5);
        float edgeMask = floor(vBlockMeta.z + 0.5);
        float bSeed = vBlockMeta.w;

        float baseLum = vPackedAttr.r;
        float cornerAo = vPackedAttr.g;
        float scorch = vPackedAttr.b;

        // Per-fragment procedural PBR targets & micro-relief height field
        float blockProcHeight = 0.0;
        float blockRoughTarget = 0.87;
        float blockMetalTarget = 0.12;

        // Multi-scale quantized mineral aggregate & weathering
        vec2 microCell = floor(triUv * 12.0);
        vec2 fineCell = floor(triUv * 32.0);
        float aggregateNoise = (voxHash(microCell) - 0.5) * 0.09 + (voxHash(fineCell) - 0.5) * 0.045;
        blockProcHeight += aggregateNoise * 0.055;

        // 1. Convex 90-Degree Outer Architectural Edge Chamfer & Chipped Concrete Arris Wear
        float convU0 = decodeMaskBit(edgeMask, 1.0);
        float convU1 = decodeMaskBit(edgeMask, 2.0);
        float convV0 = decodeMaskBit(edgeMask, 4.0);
        float convV1 = decodeMaskBit(edgeMask, 8.0);

        float chipJitter = (voxNoise(triUv * 18.0 + bSeed * 13.7) - 0.5) * 0.014;
        float chamferWidth = 0.036 + chipJitter;

        float outerDist = 1.0;
        if (convU0 > 0.5) outerDist = min(outerDist, vFaceUv.x);
        if (convU1 > 0.5) outerDist = min(outerDist, 1.0 - vFaceUv.x);
        if (convV0 > 0.5) outerDist = min(outerDist, vFaceUv.y);
        if (convV1 > 0.5) outerDist = min(outerDist, 1.0 - vFaceUv.y);

        float outerChamfer = 1.0 - smoothstep(0.0, max(0.014, chamferWidth), outerDist);

        // Interior coplanar block expansion mortar joints (only where NOT a convex corner)
        float jointDist = 1.0;
        if (convU0 < 0.5) jointDist = min(jointDist, vFaceUv.x);
        if (convU1 < 0.5) jointDist = min(jointDist, 1.0 - vFaceUv.x);
        if (convV0 < 0.5) jointDist = min(jointDist, vFaceUv.y);
        if (convV1 < 0.5) jointDist = min(jointDist, 1.0 - vFaceUv.y);
        float mortarGroove = smoothstep(0.0, 0.016, jointDist);

        // 6m macro-structural expansion joint
        vec2 mod6 = abs(fract(triUv / 6.0 + 0.007) - 0.007);
        float seam6 = smoothstep(0.0, 0.011, min(mod6.x, mod6.y));

        // Vertical rain & mineral efflorescence streaks on vertical masonry
        float wallMask = 1.0 - step(0.5, an.y);
        float streakSeed = voxHash(vec2(floor(triUv.x * 6.0), 3.0));
        float verticalWeather = wallMask * (streakSeed - 0.5) * 0.08 * sin(vWorldPos.y * 0.42 + streakSeed * 6.28);

        float shade = baseLum + aggregateNoise + verticalWeather;

        // Apply outer chamfer bevel normal ramp + subtle worn concrete arris catchlight
        if (bRole < 1.5) {
          blockProcHeight -= outerChamfer * 0.032;
          shade += outerChamfer * 0.065 * cornerAo;
          blockProcHeight -= (1.0 - mortarGroove) * 0.018;
          shade *= mix(0.72, 1.0, mortarGroove);
          shade *= mix(0.54, 1.0, seam6);
        }

        // =====================================================================
        // 2. SUB-PART & PER-BLOCK-TYPE ARCHITECTURAL MICRO-DETAILING
        // =====================================================================
        if (abs(bRole - 2.0) < 0.4) {
          // ROLE 2: Brushed Structural Steel (Vent Louvers, Deck Grating, Stair Bullnose, Pillar Spine)
          blockRoughTarget = 0.33;
          blockMetalTarget = 0.78;
          shade *= 1.08;

          if (abs(bType - 1.0) < 0.4) {
            // Wall Armored Ventilation Louvers + 4 Corner Hex Fasteners
            float louverPhase = fract(vFaceUv.y * 11.0);
            float blade = smoothstep(0.15, 0.55, louverPhase) * (1.0 - smoothstep(0.78, 0.96, louverPhase));
            float intakeSlot = step(0.80, louverPhase);
            blockProcHeight += blade * 0.026 - intakeSlot * 0.03;
            shade *= mix(1.06, 0.22, intakeSlot);

            vec2 boltPos = abs(vFaceUv - vec2(0.5)) - vec2(0.21, 0.20);
            float bolt = 1.0 - smoothstep(0.014, 0.024, length(boltPos));
            blockProcHeight += bolt * 0.02;
            shade = mix(shade, shade * 1.28, bolt);
          } else if (abs(bType - 2.0) < 0.4) {
            // Viaduct Deck Diamond-Tread / Perforated Industrial Inspection Plate
            vec2 treadUv = fract(triUv * 7.0) - 0.5;
            float dA = max(abs(treadUv.x * 1.8 + treadUv.y * 0.6), abs(treadUv.y * 1.8 - treadUv.x * 0.6));
            float stud = 1.0 - smoothstep(0.18, 0.30, dA);
            vec2 slotCell = abs(fract(triUv * 3.5) - 0.5);
            float drainHole = (1.0 - smoothstep(0.16, 0.21, slotCell.x)) * (1.0 - smoothstep(0.05, 0.08, slotCell.y));
            blockProcHeight += stud * 0.018 - drainHole * 0.028;
            shade = shade * (0.94 + stud * 0.22) * (1.0 - drainHole * 0.68);
          } else if (abs(bType - 4.0) < 0.4) {
            // Knurled Anti-Slip Stair Bullnose Safety Tread
            float knurl = sin(triUv.x * 75.0) * sin(triUv.y * 75.0);
            blockProcHeight += knurl * 0.014;
            shade *= 1.06 + knurl * 0.12;
          } else {
            // Bolted Column Tension Tendon Spine
            float collarBand = 1.0 - smoothstep(0.04, 0.07, abs(fract(vWorldPos.y * 0.75) - 0.5));
            blockProcHeight += collarBand * 0.022;
            shade *= 1.0 + collarBand * 0.22;
          }
        } else if (abs(bRole - 3.0) < 0.4) {
          // ROLE 3: High-Spec Armored Conduit Pipes & Severed Deformed Steel Rebar
          blockRoughTarget = 0.24;
          blockMetalTarget = 0.86;

          if (abs(bType - 6.0) < 0.4 || scorch > 0.25) {
            // Deformed Structural Steel Rebar inside Shattered Blast Craters
            float rebarRibs = sin((vFaceUv.x + vFaceUv.y) * 96.0) * 0.5 + 0.5;
            blockProcHeight += rebarRibs * 0.022;
            float emberTip = smoothstep(0.27, 0.37, max(abs(vFaceUv.x - 0.5), abs(vFaceUv.y - 0.5)));
            float pulse = 0.88 + 0.12 * sin(uTime * 3.2 + vWorldPos.x * 1.7 + vWorldPos.y);
            shade = shade * (0.95 + rebarRibs * 0.38) + emberTip * 0.52 * pulse;
            totalEmissiveRadiance += vec3(emberTip * 0.42 * pulse);
          } else {
            // Segmented High-Voltage Megastructure Conduit Trunk Pipes (orthogonal machined collars)
            float ringU = 1.0 - smoothstep(0.022, 0.045, abs(fract(vFaceUv.x * 3.0) - 0.5));
            float ringV = 1.0 - smoothstep(0.022, 0.045, abs(fract(vFaceUv.y * 3.0) - 0.5));
            float coupling = max(ringU * step(0.18, abs(vFaceUv.x - 0.5)), ringV * step(0.18, abs(vFaceUv.y - 0.5)));
            float brushedGrain = (voxNoise(vec2(triUv.x * 26.0, triUv.y * 26.0)) - 0.5) * 0.09;
            blockProcHeight += coupling * 0.024 + brushedGrain * 0.12;
            shade = shade * (1.06 + brushedGrain) * (1.0 - coupling * 0.28) + coupling * 0.14;

            // Austere diegetic telemetry pulse slit on periodic pipe couplings
            float pulseTick = coupling * step(0.84, fract(bSeed * 19.3 + floor(vFaceUv.x * 3.0) * 0.37));
            float blink = 0.72 + 0.28 * sin(uTime * 2.4 + bSeed * 12.0);
            totalEmissiveRadiance += vec3(pulseTick * 0.24 * blink);
          }
        } else {
          // ROLES 0 & 1: Architectural Cast Concrete & Basalt Formwork differentiated by VoxelType
          if (abs(bType - 1.0) < 0.4) {
            // CONCRETE_WALL: 8-Plank Board-Formwork Seams, Conical Tie-Bolt Sockets & Datum Stencils
            blockRoughTarget = bRole > 0.5 ? 0.91 : 0.85;
            float plankWave = abs(fract(triUv.y * 4.0) - 0.5);
            float plankGroove = smoothstep(0.46, 0.50, plankWave);
            blockProcHeight -= plankGroove * 0.016;
            shade *= 1.0 - plankGroove * 0.16;

            if (bRole < 0.5) {
              // 4 Conical Formwork Tie-Rod Sockets with metallic plug center
              vec2 tieLocal = abs(vFaceUv - vec2(0.5)) - vec2(0.31, 0.31);
              float tieRad = length(tieLocal);
              float tieCone = 1.0 - smoothstep(0.016, 0.038, tieRad);
              float tiePlug = 1.0 - smoothstep(0.006, 0.012, tieRad);
              blockProcHeight -= tieCone * 0.028 - tiePlug * 0.015;
              shade = mix(shade, shade * 0.42, tieCone);
              shade = mix(shade, shade * 1.65, tiePlug);
              blockMetalTarget = mix(blockMetalTarget, 0.65, tiePlug);
            }

            // Incised brutalist architectural datum ticks on select blocks
            if (bSeed > 0.78 && wallMask > 0.5) {
              float tickBand = (1.0 - smoothstep(0.008, 0.014, abs(vFaceUv.y - 0.5))) *
                               step(0.35, vFaceUv.x) * step(vFaceUv.x, 0.65);
              float tickMarks = step(0.62, fract(vFaceUv.x * 24.0)) * tickBand;
              blockProcHeight -= tickMarks * 0.015;
              shade *= 1.0 - tickMarks * 0.32;
            }
          } else if (abs(bType - 2.0) < 0.4) {
            // FLOOR_SLAB: Precast 1m Saw-Cut Control Grid, Traction Grooves & Waffle Ceiling Pinholes
            blockRoughTarget = 0.85;
            if (an.y > 0.5 && vWorldNorm.y > 0.0) {
              vec2 subCut = abs(fract(triUv) - 0.5);
              float sawJoint = smoothstep(0.0, 0.018, min(subCut.x, subCut.y));
              float traction = sin(triUv.x * 36.0) * 0.032;
              blockProcHeight -= (1.0 - sawJoint) * 0.02 - traction * 0.25;
              shade = shade * mix(0.54, 0.96, sawJoint) + traction;
            } else if (an.y > 0.5) {
              // Waffle-slab ceiling coffer acoustic/anchor pinholes
              vec2 pinUv = fract(vFaceUv * 4.0) - 0.5;
              float pin = 1.0 - smoothstep(0.05, 0.09, length(pinUv));
              blockProcHeight -= pin * 0.02;
              shade *= 1.0 - pin * 0.38;
            } else {
              // Bridge box-girder fascia horizontal post-tension ribs
              float girderRib = smoothstep(0.38, 0.48, abs(fract(vFaceUv.y * 3.0) - 0.5));
              blockProcHeight -= girderRib * 0.018;
              shade *= 1.0 - girderRib * 0.2;
            }
          } else if (abs(bType - 3.0) < 0.4) {
            // MONOLITH_PILLAR: 16-Flute Bush-Hammered Vertical Reeds & Seismic Clamping Collars
            blockRoughTarget = 0.88;
            float flutes = sin(vFaceUv.x * 3.14159265 * 16.0);
            float seismicCollar = 1.0 - smoothstep(0.025, 0.045, abs(fract(vWorldPos.y * 0.25) - 0.5));
            blockProcHeight += flutes * 0.014 + seismicCollar * 0.022;
            shade = shade * (1.0 + flutes * 0.08) * (1.0 - seismicCollar * 0.24);
          } else if (abs(bType - 4.0) < 0.4) {
            // STAIR_STEP: Machined Parallel Tread Drainage Channels & Riser Ribs
            blockRoughTarget = 0.80;
            float treadGroove = sin((triUv.x + triUv.y) * 28.0);
            blockProcHeight += treadGroove * 0.012;
            shade *= 1.0 + treadGroove * 0.065;
          } else if (abs(bType - 5.0) < 0.4) {
            // CONDUIT_RIB: Dark Basalt-Iron Armored Housing with Corrugated Cooling Fins
            blockRoughTarget = 0.74;
            blockMetalTarget = 0.30;
            float fins = sin(vFaceUv.y * 62.8318);
            blockProcHeight += fins * 0.015;
            shade *= 1.0 + fins * 0.09;
          }
        }

        // =====================================================================
        // 3. SCORCHED G.B.E. CUT FACES: Dark Charred Slag & Thin Molten Fissures
        // =====================================================================
        if (scorch > 0.25 && abs(bRole - 3.0) >= 0.4) {
          blockRoughTarget = 0.95;
          float spallCrag = voxNoise(triUv * 15.0 + bSeed * 7.1) - 0.5;
          blockProcHeight += spallCrag * 0.06;

          float fissureField = abs(voxNoise(triUv * 7.5 + vec2(bSeed * 5.3, bSeed * 2.1)) - 0.5);
          float fissureLine = 1.0 - smoothstep(0.0, 0.015, fissureField);
          float emberSpark = step(0.965, voxHash(microCell + bSeed * 11.0));
          float emberMask = clamp(fissureLine * 0.9 + emberSpark * 0.75, 0.0, 1.0) * scorch;

          float pulse = 0.86 + 0.14 * sin(uTime * 3.1 + vWorldPos.x + vWorldPos.y);
          float charredBase = shade * (bRole > 0.5 ? 0.52 : 0.68) + spallCrag * 0.12;
          shade = mix(max(0.04, charredBase), 1.28 * pulse, emberMask);
          totalEmissiveRadiance += vec3(emberMask * 0.36 * pulse);
        }

        diffuseColor.rgb = vec3(max(0.025, shade));
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * (blockRoughTarget / 0.86), 0.14, 0.98);
        `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
        #include <metalnessmap_fragment>
        metalnessFactor = clamp(blockMetalTarget, 0.04, 0.92);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        #ifdef USE_BUMPMAP
          vec2 procGrad = clamp(
            vec2(dFdx(blockProcHeight), dFdy(blockProcHeight)),
            vec2(-0.075),
            vec2(0.075)
          );
          normal = perturbNormalArb(-vViewPosition, normal, procGrad, faceDirection);
        #endif
        `,
      )
      .replace(
        '#include <dithering_fragment>',
        `
        #include <dithering_fragment>
        // Monochrome CRT luminance grading directly in material pass so both GPU and Software-WebGL match
        float lum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
        lum = clamp((lum - 0.42) * uContrast + 0.42, 0.0, 1.25);
        gl_FragColor.rgb = uTint * lum;
        `,
      );
  };

  return {material, uniforms, bumpTexture};
}

export function applyPaletteToMaterialUniforms(
  uniforms: BrutalistShaderUniforms,
  paletteId: CrtPaletteId,
): void {
  const spec = CRT_PALETTES[paletteId];
  uniforms.uTint.value.set(spec.tintRgb[0], spec.tintRgb[1], spec.tintRgb[2]);
  uniforms.uContrast.value = spec.contrast;
}
