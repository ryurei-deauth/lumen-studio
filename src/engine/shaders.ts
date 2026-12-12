export const PASS_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const QUAD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const BLUR_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uInputTex;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;
  uniform float uRadius;
  uniform float uEdgeSharpness;

  varying vec2 vUv;

  void main() {
    float centerAlpha = texture2D(uColorMap, vUv).a;
    vec3 centerRgb = texture2D(uColorMap, vUv).rgb;
    float centerDepth = texture2D(uInputTex, vUv).r;

    if (uRadius < 0.05 || centerAlpha < 0.01) {
      gl_FragColor = vec4(vec3(centerDepth), 1.0);
      return;
    }

    float stepScale = uRadius / 3.0;
    float colorSigma = mix(0.55, 0.035, clamp(uEdgeSharpness, 0.0, 1.0));
    float invTwoColorSigma2 = 1.0 / max(2.0 * colorSigma * colorSigma, 0.0001);
    float sum = 0.0;
    float weightSum = 0.0;

    // 13-tap separable RGB-guided Joint Bilateral Filter
    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      float gauss = exp(-0.5 * (fi * fi) / 4.5);
      vec2 offset = uDirection * uTexelSize * (fi * stepScale);
      vec2 sampleUv = clamp(vUv + offset, vec2(0.0), vec2(1.0));

      vec4 sampleCol = texture2D(uColorMap, sampleUv);
      float sampleDepth = texture2D(uInputTex, sampleUv).r;
      float alphaMask = smoothstep(0.02, 0.20, sampleCol.a);
      float depthCompat = exp(-abs(sampleDepth - centerDepth) * 14.0);

      vec3 dc = sampleCol.rgb - centerRgb;
      vec3 weightedDc = dc * vec3(0.55, 0.77, 0.34);
      float colorWeight = exp(-dot(weightedDc, weightedDc) * invTwoColorSigma2);

      float w = gauss * alphaMask * depthCompat * colorWeight;

      sum += sampleDepth * w;
      weightSum += w;
    }

    float finalDepth = weightSum > 0.001 ? (sum / weightSum) : centerDepth;
    gl_FragColor = vec4(vec3(finalDepth), 1.0);
  }
`;

export const NORMAL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uSmoothDepth;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uNormalStrength;
  uniform float uDepthGamma;

  varying vec2 vUv;

  float applyDepthContrast(float d, float contrast) {
    float clamped = clamp(d, 0.0, 1.0);
    if (abs(contrast - 1.0) < 0.005) return clamped;
    if (clamped < 0.5) {
      return 0.5 * pow(clamped * 2.0, contrast);
    }
    return 1.0 - 0.5 * pow((1.0 - clamped) * 2.0, contrast);
  }

  float sampleDepthSafe(vec2 uv, float rawCenter) {
    vec2 clampedUv = clamp(uv, vec2(0.0), vec2(1.0));
    float a = texture2D(uColorMap, clampedUv).a;
    if (a < 0.05) {
      return applyDepthContrast(rawCenter, uDepthGamma);
    }
    float d = texture2D(uSmoothDepth, clampedUv).r;
    if (abs(d - rawCenter) > 0.12) {
      return applyDepthContrast(rawCenter, uDepthGamma);
    }
    return applyDepthContrast(d, uDepthGamma);
  }

  void main() {
    float rawC = texture2D(uSmoothDepth, vUv).r;
    float c = applyDepthContrast(rawC, uDepthGamma);

    float tl = sampleDepthSafe(vUv + vec2(-uTexelSize.x,  uTexelSize.y), rawC);
    float t  = sampleDepthSafe(vUv + vec2( 0.0,           uTexelSize.y), rawC);
    float tr = sampleDepthSafe(vUv + vec2( uTexelSize.x,  uTexelSize.y), rawC);
    float l  = sampleDepthSafe(vUv + vec2(-uTexelSize.x,  0.0         ), rawC);
    float r  = sampleDepthSafe(vUv + vec2( uTexelSize.x,  0.0         ), rawC);
    float bl = sampleDepthSafe(vUv + vec2(-uTexelSize.x, -uTexelSize.y), rawC);
    float b  = sampleDepthSafe(vUv + vec2( 0.0,          -uTexelSize.y), rawC);
    float br = sampleDepthSafe(vUv + vec2( uTexelSize.x, -uTexelSize.y), rawC);

    // Sobel gradients
    float dX = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
    float dY = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);

    float strength = uNormalStrength * 5.5;
    vec3 N = normalize(vec3(-dX * strength, -dY * strength, 1.0));

    gl_FragColor = vec4(N * 0.5 + 0.5, c);
  }
`;

export const SUBJECT_BLUR_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uInputTex;
  uniform sampler2D uSubjectMask;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;
  uniform float uRadius;
  uniform float uEdgeSharpness;

  varying vec2 vUv;

  void main() {
    float centerDepth = texture2D(uInputTex, vUv).r;
    vec4 centerCol = texture2D(uColorMap, vUv);
    float centerMask = texture2D(uSubjectMask, vUv).r * centerCol.a;

    if (uRadius < 0.05 || centerMask < 0.05) {
      gl_FragColor = vec4(vec3(centerDepth), 1.0);
      return;
    }

    float stepScale = uRadius / 3.0;
    float colorSigma = mix(0.55, 0.035, clamp(uEdgeSharpness, 0.0, 1.0));
    float invTwoColorSigma2 = 1.0 / max(2.0 * colorSigma * colorSigma, 0.0001);
    float sum = 0.0;
    float weightSum = 0.0;

    // Mask-gated 13-tap separable RGB-guided Joint Bilateral Filter
    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      float gauss = exp(-0.5 * (fi * fi) / 4.5);
      vec2 offset = uDirection * uTexelSize * (fi * stepScale);
      vec2 sampleUv = clamp(vUv + offset, vec2(0.0), vec2(1.0));

      vec4 sampleCol = texture2D(uColorMap, sampleUv);
      float sampleMask = texture2D(uSubjectMask, sampleUv).r * sampleCol.a;
      float sampleDepth = texture2D(uInputTex, sampleUv).r;
      float maskGate = smoothstep(0.10, 0.55, sampleMask);
      float depthCompat = exp(-abs(sampleDepth - centerDepth) * 14.0);

      vec3 dc = sampleCol.rgb - centerCol.rgb;
      vec3 weightedDc = dc * vec3(0.55, 0.77, 0.34);
      float colorWeight = exp(-dot(weightedDc, weightedDc) * invTwoColorSigma2);

      float w = gauss * maskGate * depthCompat * colorWeight;

      sum += sampleDepth * w;
      weightSum += w;
    }

    float finalDepth = weightSum > 0.001 ? (sum / weightSum) : centerDepth;
    gl_FragColor = vec4(vec3(finalDepth), 1.0);
  }
`;

export const SUBJECT_NORMAL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uSmoothSubjectDepth;
  uniform sampler2D uSubjectMask;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uNormalStrength;
  uniform float uDepthGamma;

  varying vec2 vUv;

  float applyDepthContrast(float d, float contrast) {
    float clamped = clamp(d, 0.0, 1.0);
    if (abs(contrast - 1.0) < 0.005) return clamped;
    if (clamped < 0.5) {
      return 0.5 * pow(clamped * 2.0, contrast);
    }
    return 1.0 - 0.5 * pow((1.0 - clamped) * 2.0, contrast);
  }

  void sampleMaskDepth(vec2 uv, float rawCenter, float contrastCenter, out float d, out bool valid) {
    vec2 clampedUv = clamp(uv, vec2(0.0), vec2(1.0));
    float m = texture2D(uSubjectMask, clampedUv).r * texture2D(uColorMap, clampedUv).a;
    float s = texture2D(uSmoothSubjectDepth, clampedUv).r;
    if (m >= 0.25 && abs(s - rawCenter) <= 0.16) {
      d = applyDepthContrast(s, uDepthGamma);
      valid = true;
    } else {
      d = contrastCenter;
      valid = false;
    }
  }

  void resolveOppositePair(
    float c,
    inout float a,
    bool validA,
    inout float b,
    bool validB
  ) {
    if (!validA && validB) {
      a = clamp(2.0 * c - b, 0.0, 1.0);
    } else if (!validB && validA) {
      b = clamp(2.0 * c - a, 0.0, 1.0);
    } else if (!validA && !validB) {
      a = c;
      b = c;
    }
  }

  void main() {
    float rawC = texture2D(uSmoothSubjectDepth, vUv).r;
    float c = applyDepthContrast(rawC, uDepthGamma);

    float tl, t, tr, l, r, bl, b, br;
    bool vTl, vT, vTr, vL, vR, vBl, vB, vBr;

    sampleMaskDepth(vUv + vec2(-uTexelSize.x,  uTexelSize.y), rawC, c, tl, vTl);
    sampleMaskDepth(vUv + vec2( 0.0,           uTexelSize.y), rawC, c, t,  vT);
    sampleMaskDepth(vUv + vec2( uTexelSize.x,  uTexelSize.y), rawC, c, tr, vTr);
    sampleMaskDepth(vUv + vec2(-uTexelSize.x,  0.0         ), rawC, c, l,  vL);
    sampleMaskDepth(vUv + vec2( uTexelSize.x,  0.0         ), rawC, c, r,  vR);
    sampleMaskDepth(vUv + vec2(-uTexelSize.x, -uTexelSize.y), rawC, c, bl, vBl);
    sampleMaskDepth(vUv + vec2( 0.0,          -uTexelSize.y), rawC, c, b,  vB);
    sampleMaskDepth(vUv + vec2( uTexelSize.x, -uTexelSize.y), rawC, c, br, vBr);

    resolveOppositePair(c, tl, vTl, br, vBr);
    resolveOppositePair(c, t,  vT,  b,  vB);
    resolveOppositePair(c, tr, vTr, bl, vBl);
    resolveOppositePair(c, l,  vL,  r,  vR);

    float dX = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
    float dY = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);

    float strength = uNormalStrength * 5.5;
    vec3 N = normalize(vec3(-dX * strength, -dY * strength, 1.0));

    gl_FragColor = vec4(N * 0.5 + 0.5, c);
  }
`;

export const MICRO_DOG_H_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uDetailScale;

  varying vec2 vUv;

  float sampleLum(vec2 uv) {
    vec3 rgb = texture2D(uColorMap, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
    return dot(rgb, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    float fineSigma = max(0.55, uDetailScale * 0.25);
    float broadSigma = max(1.0, uDetailScale);
    float fineStep = max(0.35, fineSigma / 2.5);
    float broadStep = max(0.5, broadSigma / 2.5);

    float fineSum = 0.0;
    float fineWSum = 0.0;
    float broadSum = 0.0;
    float broadWSum = 0.0;

    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      float gauss = exp(-0.5 * (fi * fi) / 4.5);

      float lFine = sampleLum(vUv + vec2(uTexelSize.x * fi * fineStep, 0.0));
      fineSum += lFine * gauss;
      fineWSum += gauss;

      float lBroad = sampleLum(vUv + vec2(uTexelSize.x * fi * broadStep, 0.0));
      broadSum += lBroad * gauss;
      broadWSum += gauss;
    }

    gl_FragColor = vec4(fineSum / fineWSum, broadSum / broadWSum, 0.0, 1.0);
  }
`;

export const MICRO_DOG_V_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uInputTex;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uDetailScale;

  varying vec2 vUv;

  void main() {
    float a = texture2D(uColorMap, vUv).a;
    if (a < 0.01) {
      gl_FragColor = vec4(0.5, 0.5, 0.5, 1.0);
      return;
    }

    float fineSigma = max(0.55, uDetailScale * 0.25);
    float broadSigma = max(1.0, uDetailScale);
    float fineStep = max(0.35, fineSigma / 2.5);
    float broadStep = max(0.5, broadSigma / 2.5);

    float fineSum = 0.0;
    float fineWSum = 0.0;
    float broadSum = 0.0;
    float broadWSum = 0.0;

    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      float gauss = exp(-0.5 * (fi * fi) / 4.5);

      vec2 uvFine = clamp(vUv + vec2(0.0, uTexelSize.y * fi * fineStep), vec2(0.0), vec2(1.0));
      vec2 uvBroad = clamp(vUv + vec2(0.0, uTexelSize.y * fi * broadStep), vec2(0.0), vec2(1.0));

      fineSum += texture2D(uInputTex, uvFine).r * gauss;
      fineWSum += gauss;

      broadSum += texture2D(uInputTex, uvBroad).g * gauss;
      broadWSum += gauss;
    }

    float fineLum = fineSum / fineWSum;
    float broadLum = broadSum / broadWSum;
    float dog = fineLum - broadLum;
    float packed = clamp(dog * 2.5 + 0.5, 0.0, 1.0);

    gl_FragColor = vec4(vec3(packed), 1.0);
  }
`;

export const MICRO_NORMAL_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uMicroHeight;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uMicroDetailStrength;

  varying vec2 vUv;

  float sampleH(vec2 uv, float centerH) {
    vec2 clampedUv = clamp(uv, vec2(0.0), vec2(1.0));
    if (texture2D(uColorMap, clampedUv).a < 0.05) {
      return centerH;
    }
    return texture2D(uMicroHeight, clampedUv).r;
  }

  void main() {
    float c = texture2D(uMicroHeight, vUv).r;
    if (uMicroDetailStrength < 0.005) {
      gl_FragColor = vec4(0.5, 0.5, 1.0, c);
      return;
    }

    float tl = sampleH(vUv + vec2(-uTexelSize.x,  uTexelSize.y), c);
    float t  = sampleH(vUv + vec2( 0.0,           uTexelSize.y), c);
    float tr = sampleH(vUv + vec2( uTexelSize.x,  uTexelSize.y), c);
    float l  = sampleH(vUv + vec2(-uTexelSize.x,  0.0         ), c);
    float r  = sampleH(vUv + vec2( uTexelSize.x,  0.0         ), c);
    float bl = sampleH(vUv + vec2(-uTexelSize.x, -uTexelSize.y), c);
    float b  = sampleH(vUv + vec2( 0.0,          -uTexelSize.y), c);
    float br = sampleH(vUv + vec2( uTexelSize.x, -uTexelSize.y), c);

    float dX = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
    float dY = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);

    float microStr = uMicroDetailStrength * 4.5;
    vec3 N = normalize(vec3(-dX * microStr, -dY * microStr, 1.0));

    gl_FragColor = vec4(N * 0.5 + 0.5, c);
  }
`;

export const MASK_EXPAND_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uMaskTex;
  uniform sampler2D uColorMap;
  uniform vec2 uTexelSize;
  uniform float uEdgeExpand;

  varying vec2 vUv;

  float sampleRawMask(vec2 uv) {
    vec2 clampedUv = clamp(uv, vec2(0.0), vec2(1.0));
    return texture2D(uMaskTex, clampedUv).r * texture2D(uColorMap, clampedUv).a;
  }

  void main() {
    float c = sampleRawMask(vUv);
    float r = abs(uEdgeExpand);

    if (r < 0.05) {
      gl_FragColor = vec4(vec3(c), 1.0);
      return;
    }

    bool isExpand = uEdgeExpand > 0.0;
    float accum = c;

    // Ring 1: 8 isotropic taps at 0.5 * r
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.78539816; // pi / 4
      vec2 dir = vec2(cos(angle), sin(angle));
      float s = sampleRawMask(vUv + dir * uTexelSize * (r * 0.5));
      accum = isExpand ? max(accum, s) : min(accum, s);
    }

    // Ring 2: 12 isotropic taps at 1.0 * r
    for (int i = 0; i < 12; i++) {
      float angle = float(i) * 0.52359878; // pi / 6
      vec2 dir = vec2(cos(angle), sin(angle));
      float s = sampleRawMask(vUv + dir * uTexelSize * r);
      accum = isExpand ? max(accum, s) : min(accum, s);
    }

    float finalMask = mix(c, accum, clamp(r, 0.0, 1.0));
    gl_FragColor = vec4(vec3(finalMask), 1.0);
  }
`;

export const MASK_FEATHER_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uInputTex;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;
  uniform float uFeather;

  varying vec2 vUv;

  void main() {
    float center = texture2D(uInputTex, vUv).r;
    if (uFeather < 0.05) {
      gl_FragColor = vec4(vec3(center), 1.0);
      return;
    }

    float stepScale = uFeather / 3.0;
    float sum = 0.0;
    float weightSum = 0.0;

    for (int i = -6; i <= 6; i++) {
      float fi = float(i);
      float w = exp(-0.5 * (fi * fi) / 4.5);
      vec2 offset = uDirection * uTexelSize * (fi * stepScale);
      vec2 sampleUv = clamp(vUv + offset, vec2(0.0), vec2(1.0));
      sum += texture2D(uInputTex, sampleUv).r * w;
      weightSum += w;
    }

    float finalVal = weightSum > 0.001 ? (sum / weightSum) : center;
    gl_FragColor = vec4(vec3(finalVal), 1.0);
  }
`;

export const RELIGHT_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColorMap;
  uniform sampler2D uSceneDepthMap;
  uniform sampler2D uSubjectDepthMap;
  uniform sampler2D uSceneNormalMap;
  uniform sampler2D uSubjectNormalMap;
  uniform sampler2D uMicroHeightMap;
  uniform sampler2D uMicroNormalMap;
  uniform sampler2D uRefinedMask;
  uniform sampler2D uBgPlate;

  uniform int uViewMode;
  uniform float uAspect;
  uniform float uHasBgPlate;
  uniform float uBgPlateAspect;
  uniform float uMicroDetailStrength;
  uniform float uDepthGamma;

  uniform float uSubjectSeparated;
  uniform int uGlobalTargetMode; // 0 = full, 1 = subject, 2 = background
  uniform float uRemoveBackground;
  uniform float uLightTarget[3]; // -1 = auto, 0 = full, 1 = subject, 2 = background

  uniform float uLightEnabled[3];
  uniform float uLightType[3];
  uniform vec3 uLightPos[3];
  uniform vec3 uLightColor[3];
  uniform float uLightIntensity[3];
  uniform float uLightFalloff[3];

  uniform float uAmbientIntensity;
  uniform vec3 uAmbientColor;
  uniform float uSpecularIntensity;
  uniform float uGlossiness;
  uniform float uFresnelIntensity;
  uniform float uOriginalMix;

  varying vec2 vUv;

  vec2 computeCoverUv(vec2 uv, float targetAspect, float plateAspect) {
    vec2 centered = uv - 0.5;
    if (targetAspect > plateAspect) {
      centered.y *= plateAspect / max(targetAspect, 0.0001);
    } else {
      centered.x *= targetAspect / max(plateAspect, 0.0001);
    }
    return clamp(centered + 0.5, vec2(0.0), vec2(1.0));
  }

  float applyDepthContrast(float d, float contrast) {
    float clamped = clamp(d, 0.0, 1.0);
    if (abs(contrast - 1.0) < 0.005) return clamped;
    if (clamped < 0.5) {
      return 0.5 * pow(clamped * 2.0, contrast);
    }
    return 1.0 - 0.5 * pow((1.0 - clamped) * 2.0, contrast);
  }

  // Reoriented Normal Mapping (RNM) combines macro AI normals with full-res micro normals
  vec3 blendRNM(vec3 n1, vec3 n2) {
    vec3 t = n1 + vec3(0.0, 0.0, 1.0);
    vec3 u = n2 * vec3(-1.0, -1.0, 1.0);
    return normalize(t * dot(t, u) - u * t.z);
  }

  vec3 computeLightContribution(
    vec3 albedo,
    vec3 N,
    vec3 surfPos,
    vec3 V,
    float shininess,
    float specEnergy,
    float fresnelBase,
    vec3 specTint,
    int idx
  ) {
    vec3 lPos = uLightPos[idx];
    vec3 lCol = pow(max(uLightColor[idx], vec3(0.0)), vec3(2.2));
    float lInt = uLightIntensity[idx];
    float lFall = uLightFalloff[idx];

    vec3 L;
    float atten;

    if (uLightType[idx] < 0.5) {
      vec3 toLight = lPos - surfPos;
      float dist = length(toLight);
      L = toLight / max(dist, 0.0001);
      atten = 1.0 / (1.0 + lFall * dist * dist * 2.5);
    } else {
      L = normalize(vec3(lPos.x, lPos.y, max(lPos.z, 0.05)));
      atten = 1.0;
    }

    // Soft wrapped diffuse for natural photographic falloff
    float rawNdotL = dot(N, L);
    float NdotL = clamp((rawNdotL + 0.22) / 1.22, 0.0, 1.0);
    vec3 diffuse = albedo * lCol * NdotL * lInt * atten;

    // Physically calibrated dielectric specular (F0 = 0.045) with dark-fabric attenuation
    vec3 H = normalize(L + V);
    float specAngle = max(dot(N, H), 0.0);
    float spec = pow(specAngle, shininess) * specEnergy * smoothstep(0.0, 0.25, rawNdotL);
    float albedoLum = dot(albedo, vec3(0.299, 0.587, 0.114));
    float surfaceSpecMask = mix(0.35, 1.0, smoothstep(0.02, 0.30, albedoLum));
    vec3 specular = specTint * lCol * spec * uSpecularIntensity * surfaceSpecMask * lInt * atten;

    // Subtle edge-only Fresnel rim
    float rimMask = smoothstep(0.0, 0.75, rawNdotL) * fresnelBase;
    vec3 rim = lCol * rimMask * uFresnelIntensity * lInt * atten * 0.28;

    return diffuse + specular + rim;
  }

  vec3 shadeRegion(
    vec3 texRgb,
    vec3 albedo,
    vec3 N,
    float depth,
    float shininess,
    float specEnergy,
    vec3 specTint,
    vec3 ambientLin,
    float targetFilter // -1.0 = all, 1.0 = subject, 2.0 = background
  ) {
    vec3 surfPos = vec3((vUv.x - 0.5) * uAspect, vUv.y - 0.5, depth * 0.25);
    vec3 V = normalize(vec3(0.0, 0.0, 1.5) - surfPos);
    float fresnelBase = pow(1.0 - max(dot(N, V), 0.0), 3.6);
    vec3 accum = albedo * ambientLin * uAmbientIntensity;

    for (int i = 0; i < 3; i++) {
      if (uLightEnabled[i] < 0.5) continue;
      if (targetFilter > 0.0 && uSubjectSeparated > 0.5) {
        float effTarget = (uLightTarget[i] < -0.5)
          ? float(uGlobalTargetMode)
          : uLightTarget[i];
        if (targetFilter < 1.5 && effTarget >= 1.5) continue;
        if (targetFilter >= 1.5 && effTarget > 0.5 && effTarget < 1.5) continue;
      }

      accum += computeLightContribution(
        albedo,
        N,
        surfPos,
        V,
        shininess,
        specEnergy,
        fresnelBase,
        specTint,
        i
      );
    }

    vec3 mapped = accum / (vec3(1.0) + 0.28 * accum);
    vec3 litSrgb = pow(clamp(mapped, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
    return mix(litSrgb, texRgb, uOriginalMix);
  }

  void main() {
    vec4 tex = texture2D(uColorMap, vUv);
    float rawSceneDepth = texture2D(uSceneDepthMap, vUv).r;
    float rawSubjectDepth = texture2D(uSubjectDepthMap, vUv).r;
    vec3 macroSceneN = normalize(texture2D(uSceneNormalMap, vUv).rgb * 2.0 - 1.0);
    vec3 macroSubjectN = normalize(texture2D(uSubjectNormalMap, vUv).rgb * 2.0 - 1.0);
    float microH = texture2D(uMicroHeightMap, vUv).r - 0.5;
    vec3 microN = normalize(texture2D(uMicroNormalMap, vUv).rgb * 2.0 - 1.0);
    float maskVal = clamp(texture2D(uRefinedMask, vUv).r, 0.0, 1.0);

    float sceneDepth = clamp(
      applyDepthContrast(rawSceneDepth, uDepthGamma) + microH * uMicroDetailStrength * 0.24,
      0.0,
      1.0
    );
    float subjectDepth = clamp(
      applyDepthContrast(rawSubjectDepth, uDepthGamma) + microH * uMicroDetailStrength * 0.24,
      0.0,
      1.0
    );
    vec3 sceneN = (uMicroDetailStrength > 0.005) ? blendRNM(macroSceneN, microN) : macroSceneN;
    vec3 subjectN = (uMicroDetailStrength > 0.005) ? blendRNM(macroSubjectN, microN) : macroSubjectN;

    if (uViewMode == 5) {
      gl_FragColor = vec4(vec3(maskVal), 1.0);
      return;
    }

    if (tex.a < 0.002) {
      discard;
    }

    if (uViewMode == 1) {
      gl_FragColor = tex;
      return;
    }
    if (uViewMode == 2) {
      gl_FragColor = vec4(vec3(sceneDepth), tex.a);
      return;
    }
    if (uViewMode == 3) {
      gl_FragColor = vec4(vec3(subjectDepth * maskVal), tex.a);
      return;
    }
    if (uViewMode == 4) {
      vec3 dispN = uSubjectSeparated > 0.5
        ? normalize(mix(sceneN, subjectN, maskVal))
        : sceneN;
      gl_FragColor = vec4(dispN * 0.5 + 0.5, tex.a);
      return;
    }

    float outAlpha = (uSubjectSeparated > 0.5 && uRemoveBackground > 0.5)
      ? (tex.a * maskVal)
      : tex.a;

    if (outAlpha < 0.002) {
      discard;
    }

    // Determine active regions from global target mode + any explicit per-light overrides
    float subAct = 1.0;
    float bgAct = 1.0;
    if (uSubjectSeparated > 0.5) {
      subAct = (uGlobalTargetMode == 0 || uGlobalTargetMode == 1) ? 1.0 : 0.0;
      bgAct = (uGlobalTargetMode == 0 || uGlobalTargetMode == 2) ? 1.0 : 0.0;

      for (int i = 0; i < 3; i++) {
        if (uLightEnabled[i] < 0.5) continue;
        float lt = uLightTarget[i];
        if (lt >= 0.0) {
          if (lt < 0.5) {
            subAct = 1.0;
            bgAct = 1.0;
          } else if (lt < 1.5) {
            subAct = 1.0;
          } else {
            bgAct = 1.0;
          }
        }
      }
    }

    vec3 albedo = pow(max(tex.rgb, vec3(0.0)), vec3(2.2));
    vec3 ambientLin = pow(max(uAmbientColor, vec3(0.0)), vec3(2.2));
    float shininess = mix(6.0, 128.0, uGlossiness * uGlossiness);
    float specEnergy = ((shininess + 8.0) / 25.13274) * 0.045;
    vec3 specTint = mix(vec3(1.0), albedo + 0.35, 0.20);

    if (uSubjectSeparated < 0.5) {
      vec3 fullLit = shadeRegion(
        tex.rgb,
        albedo,
        sceneN,
        sceneDepth,
        shininess,
        specEnergy,
        specTint,
        ambientLin,
        -1.0
      );
      gl_FragColor = vec4(fullLit, outAlpha);
      return;
    }

    vec3 subjectColor = (subAct > 0.5)
      ? shadeRegion(
          tex.rgb,
          albedo,
          subjectN,
          subjectDepth,
          shininess,
          specEnergy,
          specTint,
          ambientLin,
          1.0
        )
      : tex.rgb;

    if (uRemoveBackground > 0.5) {
      gl_FragColor = vec4(subjectColor, outAlpha);
      return;
    }

    if (uHasBgPlate > 0.5) {
      vec2 plateUv = computeCoverUv(vUv, uAspect, uBgPlateAspect);
      vec3 plateRgb = texture2D(uBgPlate, plateUv).rgb;
      vec3 plateColor = plateRgb;
      if (bgAct > 0.5) {
        vec3 plateAlbedo = pow(max(plateRgb, vec3(0.0)), vec3(2.2));
        vec3 plateSpecTint = mix(vec3(1.0), plateAlbedo + 0.35, 0.20);
        plateColor = shadeRegion(
          plateRgb,
          plateAlbedo,
          vec3(0.0, 0.0, 1.0),
          0.12,
          shininess,
          specEnergy,
          plateSpecTint,
          ambientLin,
          2.0
        );
      }
      gl_FragColor = vec4(mix(plateColor, subjectColor, maskVal), 1.0);
      return;
    }

    vec3 bgColor = (bgAct > 0.5)
      ? shadeRegion(
          tex.rgb,
          albedo,
          sceneN,
          sceneDepth,
          shininess,
          specEnergy,
          specTint,
          ambientLin,
          2.0
        )
      : tex.rgb;

    gl_FragColor = vec4(mix(bgColor, subjectColor, maskVal), outAlpha);
  }
`;
