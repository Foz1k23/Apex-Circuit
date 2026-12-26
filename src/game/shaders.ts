import * as THREE from 'three';

export interface FlakeShaderUniforms {
  uFlakeTime: { value: number };
  uFlakeScale: { value: number };
  uFlakeIntensity: { value: number };
  uFlipColor: { value: THREE.Color };
}

/**
 * 2. Clearcoat Flake Shader:
 * Extends MeshPhysicalMaterial via onBeforeCompile with metallic micro-flake normal
 * sparkle and view-dependent pearlescent colour flip beneath the automotive clearcoat.
 */
export function applyClearcoatFlakeShader(
  material: THREE.MeshPhysicalMaterial,
  flipColorHex: string
): FlakeShaderUniforms {
  const uniforms: FlakeShaderUniforms = {
    uFlakeTime: { value: 0 },
    uFlakeScale: { value: 185.0 },
    uFlakeIntensity: { value: 0.24 },
    uFlipColor: { value: new THREE.Color(flipColorHex) },
  };

  material.customProgramCacheKey = () => 'clearcoat-flake-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlakeTime = uniforms.uFlakeTime;
    shader.uniforms.uFlakeScale = uniforms.uFlakeScale;
    shader.uniforms.uFlakeIntensity = uniforms.uFlakeIntensity;
    shader.uniforms.uFlipColor = uniforms.uFlipColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vFlakeObjPos;
        varying vec3 vFlakeWorldNorm;
        varying vec3 vFlakeWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFlakeObjPos = position;
        vFlakeWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vFlakeWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFlakeTime;
        uniform float uFlakeScale;
        uniform float uFlakeIntensity;
        uniform vec3 uFlipColor;
        varying vec3 vFlakeObjPos;
        varying vec3 vFlakeWorldNorm;
        varying vec3 vFlakeWorldPos;

        float flakeHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        vec3 flakeNoiseVec(vec3 p) {
          float h1 = flakeHash(p);
          float h2 = flakeHash(p + vec3(19.1, 7.3, 41.7));
          float h3 = flakeHash(p + vec3(53.2, 13.7, 11.4));
          return normalize(vec3(h1, h2, h3) * 2.0 - 1.0);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 fvDir = normalize(cameraPosition - vFlakeWorldPos);
        float fFresnel = pow(1.0 - clamp(abs(dot(normalize(vFlakeWorldNorm), fvDir)), 0.0, 1.0), 2.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, uFlipColor * 1.15, fFresnel * 0.38);`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 cellId = floor(vFlakeObjPos * uFlakeScale);
        vec3 flakeN = flakeNoiseVec(cellId);
        vec3 halfV = normalize(normalize(cameraPosition - vFlakeWorldPos) + normalize(vec3(0.55, 0.72, 0.42)));
        float sparkle = pow(max(dot(flakeN, halfV), 0.0), 48.0);
        float microGate = smoothstep(0.72, 0.94, flakeHash(cellId + vec3(3.1)));
        vec3 flakeTint = mix(diffuseColor.rgb * 1.45, uFlipColor, 0.52);
        reflectedLight.directSpecular += flakeTint * sparkle * microGate * uFlakeIntensity;`
      );
  };

  return uniforms;
}

/**
 * 4. Parallax Occlusion Mapping (POM):
 * Extends road asphalt MeshStandardMaterial via onBeforeCompile with ray-marched
 * steep parallax height displacement using the procedural mineral heightmap so the
 * road aggregate & micro-cracks show realistic grazing-angle depth.
 */
export function applyParallaxOcclusionShader(
  material: THREE.MeshStandardMaterial,
  heightMap: THREE.Texture,
  depthScale = 0.032
) {
  material.customProgramCacheKey = () => 'asphalt-pom-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHeightMap = { value: heightMap };
    shader.uniforms.uPomScale = { value: depthScale };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vPomUv;
        varying vec3 vPomWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPomUv = uv;
        vPomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uHeightMap;
        uniform float uPomScale;
        varying vec2 vPomUv;
        varying vec3 vPomWorldPos;

        vec2 computePomUv(vec2 baseUv, vec3 viewDirWorld) {
          float dist = length(cameraPosition - vPomWorldPos);
          // Fade parallax smoothly at far distances to prevent aliasing
          float fade = clamp(1.0 - (dist - 12.0) / 55.0, 0.0, 1.0);
          if (fade < 0.01) return baseUv;

          // Approximate horizontal road tangent frame in world XZ
          vec2 viewTS = viewDirWorld.xz / max(abs(viewDirWorld.y), 0.32);
          vec2 maxOffset = viewTS * uPomScale * fade;
          const float numLayers = 6.0;
          float layerDepth = 1.0 / numLayers;
          vec2 deltaUv = maxOffset / numLayers;

          vec2 curUv = baseUv;
          float curDepth = 0.0;
          float sampleH = 1.0 - texture2D(uHeightMap, curUv).r;

          for (int i = 0; i < 6; i++) {
            if (curDepth >= sampleH) break;
            curUv -= deltaUv;
            sampleH = 1.0 - texture2D(uHeightMap, curUv).r;
            curDepth += layerDepth;
          }
          // One-step linear refinement
          vec2 prevUv = curUv + deltaUv;
          float afterD = sampleH - curDepth;
          float beforeD = (1.0 - texture2D(uHeightMap, prevUv).r) - curDepth + layerDepth;
          float w = clamp(afterD / (afterD - beforeD + 0.0001), 0.0, 1.0);
          return mix(curUv, prevUv, w);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec3 pomViewDir = normalize(cameraPosition - vPomWorldPos);
          vec2 pomCoord = computePomUv(vMapUv, pomViewDir);
          vec4 sampledDiffuseColor = texture2D(map, pomCoord);
          // Subtle self-shadow micro-occlusion in deep pores
          float poreAO = mix(0.84, 1.0, texture2D(uHeightMap, pomCoord).r);
          sampledDiffuseColor.rgb *= poreAO;
          diffuseColor *= sampledDiffuseColor;
        #endif`
      );
  };
}

export interface LeafShaderUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
}

/**
 * 5. Leaf Translucency + Wind Sway:
 * Extends instanced tree foliage with backlit subsurface scattering transmission
 * (warm golden-emerald glow when sunlit from behind) and soft vertex breeze sway.
 */
export function applyLeafTranslucencyShader(
  material: THREE.MeshStandardMaterial,
  sunDir: THREE.Vector3
): LeafShaderUniforms {
  const uniforms: LeafShaderUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
  };

  material.customProgramCacheKey = () => 'leaf-translucency-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLeafTime = uniforms.uTime;
    shader.uniforms.uLeafSunDir = uniforms.uSunDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLeafTime;
        varying vec3 vLeafWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float swayFactor = clamp((position.y - 2.0) / 6.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          float phase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
        #else
          float phase = 0.0;
        #endif
        transformed.x += sin(uLeafTime * 1.45 + phase) * 0.18 * swayFactor;
        transformed.z += cos(uLeafTime * 1.15 + phase * 1.3) * 0.14 * swayFactor;
        #ifdef USE_INSTANCING
          vLeafWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vLeafWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLeafSunDir;
        varying vec3 vLeafWorldPos;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec3 leafViewDir = normalize(cameraPosition - vLeafWorldPos);
        float backLight = pow(clamp(dot(leafViewDir, -normalize(uLeafSunDir)), 0.0, 1.0), 3.6);
        vec3 transTint = diffuseColor.rgb * vec3(0.82, 1.12, 0.32);
        reflectedLight.directDiffuse += transTint * (0.04 + backLight * 0.55);`
      );
  };

  return uniforms;
}

/**
 * 7. Ripple Simulation Water Shader:
 * Multi-wave directional swells + expanding concentric ripple rings, analytic normal
 * perturbation, Fresnel sky reflection, sun glint specular, and shore foam edges.
 */
export function createRippleWaterMaterial(
  sunDir: THREE.Vector3,
  skyHorizonHex: string,
  shallowHex = '#1e8fb5',
  deepHex = '#0a3d66'
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uSkyColor: { value: new THREE.Color(skyHorizonHex) },
      uShallowColor: { value: new THREE.Color(shallowHex) },
      uDeepColor: { value: new THREE.Color(deepHex) },
      uSunColor: { value: new THREE.Color('#fff2cc') },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float waveHeight(vec2 p, float t) {
        float w = 0.0;
        w += sin(p.x * 0.14 + t * 1.35) * 0.18;
        w += cos(p.y * 0.11 - t * 1.05) * 0.14;
        // Expanding concentric ripples
        vec2 c1 = p - vec2(-40.0, 120.0);
        vec2 c2 = p - vec2(-12.0, 42.0);
        float r1 = length(c1);
        float r2 = length(c2);
        w += sin(r1 * 0.45 - t * 3.2) * exp(-r1 * 0.008) * 0.18;
        w += sin(r2 * 0.65 - t * 3.8) * exp(-r2 * 0.015) * 0.14;
        return w;
      }

      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += waveHeight(wp.xz, uTime);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float rippleEval(vec2 p, float t) {
        float h = sin(p.x * 0.35 + t * 1.8) * 0.4 + cos(p.y * 0.42 - t * 1.5) * 0.35;
        h += sin((p.x + p.y) * 0.85 + t * 2.6) * 0.18;
        // Concentric interactive-feeling pond/bay ripple trains
        vec2 g1 = p - vec2(-40.0, 120.0);
        vec2 g2 = p - vec2(15.0, -55.0);
        vec2 g3 = p - vec2(-8.0, 20.0);
        h += sin(length(g1) * 1.35 - t * 4.4) * exp(-length(g1) * 0.018) * 0.65;
        h += sin(length(g2) * 1.65 - t * 4.9) * exp(-length(g2) * 0.025) * 0.55;
        h += sin(length(g3) * 2.1 - t * 5.2) * exp(-length(g3) * 0.03) * 0.5;
        return h;
      }

      void main() {
        float eps = 0.35;
        float hC = rippleEval(vWorldPos.xz, uTime);
        float hX = rippleEval(vWorldPos.xz + vec2(eps, 0.0), uTime);
        float hZ = rippleEval(vWorldPos.xz + vec2(0.0, eps), uTime);
        vec3 N = normalize(vec3((hC - hX) * 0.42, 1.0, (hC - hZ) * 0.42));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);

        float crest = smoothstep(0.65, 1.35, hC);
        vec3 waterCol = mix(uDeepColor, uShallowColor, clamp(0.45 + hC * 0.28, 0.0, 1.0));
        waterCol = mix(waterCol, uSkyColor, clamp(fresnel * 0.72 + 0.12, 0.0, 0.88));

        // Warm golden sun specular glitter across ripples
        vec3 H = normalize(V + uSunDir);
        float spec = pow(max(dot(N, H), 0.0), 96.0);
        waterCol += uSunColor * spec * 1.35;

        // Subtle crest foam
        waterCol = mix(waterCol, vec3(0.92, 0.96, 1.0), crest * 0.32);

        // Distance horizon fog blend
        float fogDist = length(cameraPosition - vWorldPos);
        float fogFactor = smoothstep(110.0, 380.0, fogDist);
        waterCol = mix(waterCol, uSkyColor, fogFactor);

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
  });
}

/**
 * 9. Heat Haze Distortion Plume Shader:
 * Subtle rippling thermal shimmer cone behind dual titanium car exhausts.
 */
export function createHeatHazeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.3 },
    },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uIntensity;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float wave = sin(uv.y * 18.0 - uTime * 22.0) * 0.055 * uv.y * uIntensity;
        pos.x += wave;
        pos.y += cos(uv.y * 14.0 - uTime * 17.0) * 0.04 * uv.y * uIntensity;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uIntensity;
      void main() {
        float bands = sin(vUv.y * 28.0 - uTime * 26.0 + sin(vUv.x * 12.0)) * 0.5 + 0.5;
        float edge = sin(vUv.x * 3.14159) * (1.0 - vUv.y);
        float alpha = bands * edge * 0.14 * uIntensity;
        vec3 tint = mix(vec3(1.0, 0.72, 0.42), vec3(0.82, 0.9, 1.0), vUv.y);
        gl_FragColor = vec4(tint, alpha);
      }
    `,
  });
}

/**
 * 10. Volumetric God Rays (In-World Crepuscular Sun Shafts):
 * Soft golden light beams angled from the sun direction across the start gantry & hills.
 * Renders cleanly on both hardware GPUs and software WebGL!
 */
export function createGodRaysGroup(
  origin: THREE.Vector3,
  sunDir: THREE.Vector3
): { group: THREE.Group; material: THREE.ShaderMaterial } {
  const group = new THREE.Group();
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffe8b3') },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float verticalFade = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
        float edgeSoft = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
        float shimmer = 0.88 + 0.12 * sin(vUv.x * 16.0 + uTime * 0.45);
        float alpha = verticalFade * edgeSoft * shimmer * 0.065;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const shaftGeo = new THREE.CylinderGeometry(2.2, 10.5, 96, 16, 1, true);
  const offsets = [
    new THREE.Vector3(-42, 34, 48),
    new THREE.Vector3(36, 36, 62),
    new THREE.Vector3(-56, 38, 108),
    new THREE.Vector3(52, 32, 18),
  ];

  const upVec = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(upVec, sunDir.clone().normalize());

  for (const off of offsets) {
    const mesh = new THREE.Mesh(shaftGeo, mat);
    mesh.position.copy(origin).add(off);
    mesh.quaternion.copy(quat);
    group.add(mesh);
  }

  return { group, material: mat };
}

/**
 * 8. Volumetric Smoke Billow Soft Texture:
 * Multi-layered soft fBM cloud puff for tire drift smoke & off-track dust plumes.
 */
export function createVolumetricSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Overlapping soft translucent lobes for organic billowing smoke
  const lobes = [
    { x: 128, y: 128, r: 96, a: 0.42 },
    { x: 96, y: 112, r: 64, a: 0.36 },
    { x: 162, y: 116, r: 62, a: 0.35 },
    { x: 128, y: 92, r: 58, a: 0.38 },
    { x: 114, y: 152, r: 56, a: 0.25 },
    { x: 152, y: 148, r: 52, a: 0.24 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x, l.y, 4, l.x, l.y, l.r);
    g.addColorStop(0, `rgba(255, 255, 255, ${l.a})`);
    g.addColorStop(0.55, `rgba(232, 236, 242, ${l.a * 0.55})`);
    g.addColorStop(1, 'rgba(210, 218, 228, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 9 + 10 + 11. Single-Pass Screen-Space Cinematic Post-Processing Shader:
 * Combines:
 *  - Screen-space radial God Rays crepuscular scattering from projected sun position
 *  - Asphalt horizon & exhaust Heat Haze shimmer distortion
 *  - Radial/directional high-speed & per-car Motion Blur
 * Executed in EffectComposer on hardware WebGL (skipped on software WebGL for speed).
 */
export const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSunScreenPos: { value: new THREE.Vector2(0.58, 0.85) },
    uGodRayStrength: { value: 0.22 },
    uHeatHazeStrength: { value: 0.0022 },
    uMotionBlurStrength: { value: 0.0 },
    uBlurDir: { value: new THREE.Vector2(0.0, 0.0) },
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
    uniform float uTime;
    uniform vec2 uSunScreenPos;
    uniform float uGodRayStrength;
    uniform float uHeatHazeStrength;
    uniform float uMotionBlurStrength;
    uniform vec2 uBlurDir;
    varying vec2 vUv;

    void main() {
      // 9. Heat haze shimmer strongest over lower-mid horizon asphalt band & behind central exhausts
      float horizonBand = exp(-pow((vUv.y - 0.36) * 5.2, 2.0));
      float exhaustZone = exp(-pow(length((vUv - vec2(0.5, 0.28)) * vec2(2.8, 4.2)), 2.0));
      float hazeMask = clamp(horizonBand * 0.75 + exhaustZone * 0.9, 0.0, 1.0);
      float waveX = sin(vUv.y * 92.0 - uTime * 11.5) * cos(vUv.x * 42.0 + uTime * 4.2);
      vec2 sampleUv = vUv + vec2(waveX * uHeatHazeStrength * hazeMask, 0.0);
      sampleUv = clamp(sampleUv, 0.001, 0.999);

      // 11. Directional + radial velocity motion blur weighted toward periphery & racing edges
      vec2 toCenter = sampleUv - vec2(0.5, 0.44);
      float edgeMask = smoothstep(0.14, 0.62, length(toCenter));
      vec2 vel = toCenter * uMotionBlurStrength * edgeMask + uBlurDir * uMotionBlurStrength * 0.35;

      vec3 col = texture2D(tDiffuse, sampleUv).rgb;
      if (uMotionBlurStrength > 0.0015) {
        vec3 accum = col;
        for (int i = 1; i <= 4; i++) {
          float fi = float(i) / 4.0;
          vec2 bUv = clamp(sampleUv - vel * fi, 0.001, 0.999);
          accum += texture2D(tDiffuse, bUv).rgb;
        }
        col = accum / 5.0;
      }

      // 10. Screen-space radial crepuscular God Rays toward projected sun coordinate
      if (uGodRayStrength > 0.01) {
        vec2 rayDelta = (sampleUv - uSunScreenPos) * (1.0 / 8.0) * 0.65;
        vec2 rUv = sampleUv;
        float decay = 1.0;
        vec3 rays = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          rUv = clamp(rUv - rayDelta, 0.001, 0.999);
          vec3 sCol = texture2D(tDiffuse, rUv).rgb;
          float lum = dot(sCol, vec3(0.299, 0.587, 0.114));
          rays += sCol * smoothstep(0.72, 1.0, lum) * decay;
          decay *= 0.84;
        }
        col += rays * (uGodRayStrength / 8.0) * vec3(1.0, 0.92, 0.74);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
