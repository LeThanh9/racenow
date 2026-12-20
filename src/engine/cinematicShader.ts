import * as THREE from 'three';

export const GTA7CinematicShader = {
  name: 'GTA7CinematicShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeedRatio: { value: 0 },
    uBoost: { value: 0 },
    uWarmth: { value: 0.08 },
    uNight: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedRatio;
    uniform float uBoost;
    uniform float uWarmth;
    uniform float uNight;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);

      // Edge-weighted radial speed blur (leaves focal car center razor-sharp)
      float edgeMask = smoothstep(0.18, 0.72, dist);
      float blurAmt = (uSpeedRatio * 0.011 + uBoost * 0.016) * edgeMask;

      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (blurAmt > 0.0006) {
        vec3 acc = col * 0.34;
        acc += texture2D(tDiffuse, clamp(vUv - dir * blurAmt * 0.25, 0.001, 0.999)).rgb * 0.24;
        acc += texture2D(tDiffuse, clamp(vUv - dir * blurAmt * 0.55, 0.001, 0.999)).rgb * 0.20;
        acc += texture2D(tDiffuse, clamp(vUv - dir * blurAmt * 0.85, 0.001, 0.999)).rgb * 0.14;
        acc += texture2D(tDiffuse, clamp(vUv - dir * blurAmt * 1.15, 0.001, 0.999)).rgb * 0.08;
        col = acc;
      }

      // Subtle optical chromatic dispersion at outer frame corners during high speed / nitro
      float caAmt = (0.0009 + uBoost * 0.0028) * edgeMask;
      if (caAmt > 0.0002) {
        float r = texture2D(tDiffuse, clamp(vUv + dir * caAmt, 0.001, 0.999)).r;
        float b = texture2D(tDiffuse, clamp(vUv - dir * caAmt, 0.001, 0.999)).b;
        col.r = mix(col.r, r, 0.45);
        col.b = mix(col.b, b, 0.45);
      }

      // Filmic split-tone color grade (in linear space before OutputPass ACES)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = uNight > 0.5 ? vec3(0.86, 0.92, 1.12) : vec3(0.92, 0.98, 1.06);
      vec3 highTint = vec3(1.0 + uWarmth * 0.42, 1.0 + uWarmth * 0.14, 1.0 - uWarmth * 0.25);
      float highWeight = smoothstep(0.18, 0.95, luma);
      col *= mix(shadowTint, highTint, highWeight);

      // Gentle optical cinema contrast & edge vignette
      col = max(col, vec3(0.0));
      float vig = 1.0 - smoothstep(0.46, 0.96, dist) * (uNight > 0.5 ? 0.22 : 0.14);
      col *= vig;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
