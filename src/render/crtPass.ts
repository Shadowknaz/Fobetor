import * as THREE from 'three';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {CRT_PALETTES, CrtPaletteId} from '../core/config';

/**
 * Single-pass Retro-Futurist Monochrome CRT Post-Processing Shader.
 * Combines subtle tube curvature, horizontal phosphor scanlines,
 * ordered 4x4 Bayer micro-dither, subtle edge phosphor fringe, and bezel vignette.
 */
const MonochromeCrtShader = {
  uniforms: {
    tDiffuse: {value: null},
    uResolution: {value: new THREE.Vector2(1440, 900)},
    uTime: {value: 0},
    uTint: {value: new THREE.Vector3(0.91, 0.94, 0.98)},
    uScanlineStrength: {value: 0.22},
    uImpactPulse: {value: 0.0},
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform vec3 uTint;
    uniform float uScanlineStrength;
    uniform float uImpactPulse;
    varying vec2 vUv;

    // 4x4 Bayer matrix approximation for crisp retro-futurist shadow dithering
    float bayerDither(vec2 fragCoord) {
      vec2 p = floor(mod(fragCoord, 4.0));
      float idx = p.x + p.y * 4.0;
      return fract(sin(idx * 91.7) * 43758.5453) - 0.5;
    }

    void main() {
      // Subtle CRT barrel curvature
      vec2 centered = vUv * 2.0 - 1.0;
      vec2 offset = centered.yx / 6.2;
      vec2 curved = centered + centered * offset * offset;
      vec2 uv = curved * 0.5 + 0.5;

      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        gl_FragColor = vec4(0.015, 0.018, 0.022, 1.0);
        return;
      }

      // Micro phosphor separation near screen edges + dynamic combat shock pulse
      float edgeDist = length(centered);
      float shift = (0.0009 + uImpactPulse * 0.0042) * edgeDist * edgeDist;
      float r = texture2D(tDiffuse, uv + vec2(shift, 0.0)).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv - vec2(shift, 0.0)).b;

      float lum = dot(vec3(r, g, b), vec3(0.299, 0.587, 0.114));
      lum *= 1.0 + uImpactPulse * 0.14;

      // Horizontal CRT scanlines
      vec2 fragCoord = uv * uResolution;
      float scanline = sin(fragCoord.y * 2.094) * 0.5 + 0.5;
      lum *= 1.0 - uScanlineStrength * scanline;

      // Subtle ordered dither grain in deep shadows
      lum += bayerDither(fragCoord) * 0.018;

      // CRT tube corner vignette
      float vig = smoothstep(1.52, 0.52, edgeDist);
      vec3 finalCol = uTint * max(0.0, lum) * vig;

      gl_FragColor = vec4(finalCol, 1.0);
    }
  `,
};

export function createMonochromeCrtPass(width: number, height: number): ShaderPass {
  const pass = new ShaderPass(MonochromeCrtShader);
  pass.uniforms.uResolution.value.set(width, height);
  return pass;
}

export function updateCrtPassPalette(pass: ShaderPass, paletteId: CrtPaletteId): void {
  const spec = CRT_PALETTES[paletteId];
  pass.uniforms.uTint.value.set(spec.tintRgb[0], spec.tintRgb[1], spec.tintRgb[2]);
  pass.uniforms.uScanlineStrength.value = spec.scanlineStrength;
}
