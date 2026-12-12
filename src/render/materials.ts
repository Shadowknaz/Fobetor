import * as THREE from 'three';
import {CRT_PALETTES, CrtPaletteId} from '../core/config';

export interface BrutalistShaderUniforms {
  uTime: {value: number};
  uTint: {value: THREE.Vector3};
  uContrast: {value: number};
}

/**
 * Generates a 100% procedural tileable brutalist cast-concrete micro-relief CanvasTexture
 * for bumpMap and roughnessMap (linear color space, max anisotropy).
 */
export function createProceduralConcreteBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;

  // Deterministic voxel-quantized concrete aggregate & pitted pores
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const qx = x >> 1;
      const qy = y >> 1;
      let h = Math.imul(qx, 374761393) ^ Math.imul(qy, 668265263) ^ 918273;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      const r = ((h ^ (h >>> 16)) >>> 0) / 4294967296;

      // Formwork horizontal wood/steel grain streak
      let streakH = Math.imul(qy, 2246822519) ^ Math.imul(qx >> 3, 3266489917);
      streakH = Math.imul(streakH ^ (streakH >>> 15), 668265263);
      const streak = (((streakH >>> 0) / 4294967296) - 0.5) * 26;

      // Occasional deep air-pocket pit in raw concrete
      const pit = r < 0.045 ? -48 : 0;
      const grain = (r - 0.5) * 34;

      let val = Math.round(128 + grain + streak + pit);
      // Brutalist panel seam border + tie-rod holes
      if (x < 3 || y < 3 || x === 128 || y === 128) {
        val -= 45;
      }
      const dxHole = Math.min(Math.abs(x - 32), Math.abs(x - 224), Math.abs(x - 96), Math.abs(x - 160));
      const dyHole = Math.min(Math.abs(y - 32), Math.abs(y - 224), Math.abs(y - 96), Math.abs(y - 160));
      if (dxHole * dxHole + dyHole * dyHole <= 20) {
        val = 42;
      }

      val = Math.max(12, Math.min(245, val));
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
 * Creates the shared Megabrutalist Voxel Concrete PBR Material.
 * Extends MeshStandardMaterial via `onBeforeCompile` with world-space triplanar
 * voxel-quantized formwork shaders, tie-rod recesses, scorched cut-edge glow,
 * and monochrome retro-futurist luminance grading.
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
    bumpScale: 0.045,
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
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying vec3 vPackedAttr;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 wsPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = wsPos.xyz;
        vWorldNorm = normalize(mat3(modelMatrix) * normal);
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

        float voxHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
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

        // Sub-voxel quantized brutalist concrete texture (16 micro-texels per 2m voxel)
        vec2 microCell = floor(triUv * 8.0);
        float aggregateNoise = voxHash(microCell) * 0.14 - 0.07;

        // Architectural 2m & 6m formwork slab joints
        vec2 mod2 = abs(fract(triUv * 0.5 + 0.015) - 0.015);
        float seam2 = smoothstep(0.0, 0.022, min(mod2.x, mod2.y));

        vec2 mod6 = abs(fract(triUv / 6.0 + 0.008) - 0.008);
        float seam6 = smoothstep(0.0, 0.012, min(mod6.x, mod6.y));

        // Formwork tie-bolt dimples inside each 2m concrete block
        vec2 localPanel = fract(triUv * 0.5);
        vec2 tieDist = abs(localPanel - vec2(0.5)) - vec2(0.28);
        float tieHole = smoothstep(0.02, 0.042, length(tieDist));

        // Vertical rain/rust weathering streaks on vertical brutalist walls
        float wallMask = 1.0 - step(0.5, an.y);
        float streakSeed = voxHash(vec2(floor(triUv.x * 4.0), 1.0));
        float verticalWeather = wallMask * (streakSeed - 0.5) * 0.09 * sin(vWorldPos.y * 0.35 + streakSeed * 6.28);

        float baseLum = vPackedAttr.r;
        float cornerAo = vPackedAttr.g;
        float scorch = vPackedAttr.b;

        float concreteShade = baseLum + aggregateNoise + verticalWeather;
        concreteShade *= mix(0.68, 1.0, seam2);
        concreteShade *= mix(0.52, 1.0, seam6);
        concreteShade *= mix(0.58, 1.0, tieHole);

        // Freshly laser-cut voxel faces show stark charred concrete + bright molten micro-grid rim
        if (scorch > 0.25) {
          float cutGrid = step(0.84, fract(microCell.x * 0.37 + microCell.y * 0.53));
          float pulse = 0.88 + 0.12 * sin(uTime * 3.0 + vWorldPos.x + vWorldPos.y);
          concreteShade = mix(concreteShade * 0.48, 1.35 * pulse, cutGrid * scorch * 0.72);
        }

        diffuseColor.rgb = vec3(max(0.03, concreteShade));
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
