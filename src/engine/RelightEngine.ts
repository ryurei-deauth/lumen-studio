import * as THREE from 'three';
import {
  BLUR_FRAGMENT_SHADER,
  MASK_EXPAND_FRAGMENT_SHADER,
  MASK_FEATHER_FRAGMENT_SHADER,
  MICRO_DOG_H_FRAGMENT_SHADER,
  MICRO_DOG_V_FRAGMENT_SHADER,
  MICRO_NORMAL_FRAGMENT_SHADER,
  NORMAL_FRAGMENT_SHADER,
  PASS_VERTEX_SHADER,
  QUAD_VERTEX_SHADER,
  RELIGHT_FRAGMENT_SHADER,
  SUBJECT_BLUR_FRAGMENT_SHADER,
  SUBJECT_NORMAL_FRAGMENT_SHADER,
} from './shaders';
import type {
  LightConfig,
  LightTargetOverride,
  MaskSettings,
  MaterialSettings,
  TargetMode,
  ViewMode,
} from '../types/studio';

export interface ImageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function computeImageRect(
  vpW: number,
  vpH: number,
  imgW: number,
  imgH: number,
  panX: number,
  panY: number,
  zoom: number,
): ImageRect {
  if (vpW <= 0 || vpH <= 0 || imgW <= 0 || imgH <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const padFactor = 0.82;
  const baseScale = Math.min((vpW * padFactor) / imgW, (vpH * padFactor) / imgH);
  const width = imgW * baseScale * zoom;
  const height = imgH * baseScale * zoom;
  const left = (vpW - width) * 0.5 + panX;
  const top = (vpH - height) * 0.5 + panY;
  return { left, top, width, height };
}

function viewModeToInt(mode: ViewMode): number {
  switch (mode) {
    case 'relit':
      return 0;
    case 'original':
      return 1;
    case 'scene-depth':
      return 2;
    case 'subject-depth':
      return 3;
    case 'normal':
      return 4;
    case 'mask':
      return 5;
  }
}

function targetModeToInt(mode: TargetMode): number {
  switch (mode) {
    case 'full':
      return 0;
    case 'subject':
      return 1;
    case 'background':
      return 2;
  }
}

function lightTargetToFloat(target: LightTargetOverride): number {
  switch (target) {
    case 'auto':
      return -1.0;
    case 'full':
      return 0.0;
    case 'subject':
      return 1.0;
    case 'background':
      return 2.0;
  }
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function createLinearTexture(source: HTMLImageElement | HTMLCanvasElement): THREE.Texture {
  const tex = new THREE.Texture(source);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createFallbackDepthTexture(img: HTMLImageElement): THREE.Texture {
  const maxDim = 512;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Blend subtle radial dome + luminance so imported photos without AI depth yet still relight nicely
  for (let y = 0; y < h; y++) {
    const ny = (y / h - 0.5) * 2;
    for (let x = 0; x < w; x++) {
      const nx = (x / w - 0.5) * 2;
      const idx = (y * w + x) * 4;
      const alpha = data[idx + 3] / 255;
      if (alpha < 0.02) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
        continue;
      }
      const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
      const dome = Math.max(0, 1 - (nx * nx * 0.45 + ny * ny * 0.45));
      const d = Math.round(Math.min(1, Math.max(0.08, dome * 0.58 + lum * 0.34)) * 255);
      data[idx] = d;
      data[idx + 1] = d;
      data[idx + 2] = d;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Soften luminance noise with canvas blur
  const blurred = document.createElement('canvas');
  blurred.width = w;
  blurred.height = h;
  const bCtx = blurred.getContext('2d')!;
  bCtx.filter = 'blur(6px)';
  bCtx.drawImage(canvas, 0, 0);

  return createLinearTexture(blurred);
}

function createFallbackMaskTexture(img: HTMLImageElement): {
  texture: THREE.Texture;
  fromAlpha: boolean;
} {
  const maxDim = 512;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let transparentCount = 0;
  const total = w * h;
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] < 245) {
      transparentCount++;
    }
  }

  const fromAlpha = transparentCount > total * 0.015;

  if (fromAlpha) {
    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const a = data[idx + 3];
      data[idx] = a;
      data[idx + 1] = a;
      data[idx + 2] = a;
      data[idx + 3] = 255;
    }
  } else {
    // Soft centered studio-subject elliptical preview mask for opaque photos
    for (let y = 0; y < h; y++) {
      const ny = (y / h - 0.52) / 0.36;
      for (let x = 0; x < w; x++) {
        const nx = (x / w - 0.5) / 0.38;
        const r = Math.hypot(nx, ny);
        const t = Math.max(0, Math.min(1, (1.12 - r) / 0.32));
        const smooth = t * t * (3 - 2 * t);
        const val = Math.round(smooth * 255);
        const idx = (y * w + x) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return {
    texture: createLinearTexture(canvas),
    fromAlpha,
  };
}

export class RelightEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private rtType: THREE.TextureDataType;

  private passScene: THREE.Scene;
  private passCamera: THREE.OrthographicCamera;
  private passQuadGeo: THREE.PlaneGeometry;

  private blurMaterial: THREE.ShaderMaterial;
  private normalMaterial: THREE.ShaderMaterial;
  private subjectBlurMaterial: THREE.ShaderMaterial;
  private subjectNormalMaterial: THREE.ShaderMaterial;
  private microDogHMaterial: THREE.ShaderMaterial;
  private microDogVMaterial: THREE.ShaderMaterial;
  private microNormalMaterial: THREE.ShaderMaterial;
  private maskExpandMaterial: THREE.ShaderMaterial;
  private maskFeatherMaterial: THREE.ShaderMaterial;
  private passQuadMesh: THREE.Mesh;

  private displayScene: THREE.Scene;
  private displayCamera: THREE.OrthographicCamera;
  private displayQuadGeo: THREE.PlaneGeometry;
  private relightMaterial: THREE.ShaderMaterial;
  private displayMesh: THREE.Mesh;

  private defaultMaskTexture: THREE.DataTexture;
  private defaultBgPlateTexture: THREE.DataTexture;
  private colorTexture: THREE.Texture | null = null;
  private depthTexture: THREE.Texture | null = null;
  private subjectDepthTexture: THREE.Texture | null = null;
  private maskTexture: THREE.Texture | null = null;
  private bgPlateTexture: THREE.Texture | null = null;

  private rtBlurH: THREE.WebGLRenderTarget | null = null;
  private rtSmoothDepth: THREE.WebGLRenderTarget | null = null;
  private rtNormal: THREE.WebGLRenderTarget | null = null;

  private rtSubjectBlurH: THREE.WebGLRenderTarget | null = null;
  private rtSmoothSubjectDepth: THREE.WebGLRenderTarget | null = null;
  private rtSubjectNormal: THREE.WebGLRenderTarget | null = null;

  private rtMicroBlurH: THREE.WebGLRenderTarget | null = null;
  private rtMicroHeight: THREE.WebGLRenderTarget | null = null;
  private rtMicroNormal: THREE.WebGLRenderTarget | null = null;

  private rtMaskExpanded: THREE.WebGLRenderTarget | null = null;
  private rtMaskBlurH: THREE.WebGLRenderTarget | null = null;
  private rtRefinedMask: THREE.WebGLRenderTarget | null = null;

  private imgW = 1200;
  private imgH = 720;
  private vpW = 1;
  private vpH = 1;
  private sceneDepthDirty = true;
  private subjectDepthDirty = true;
  private microHeightDirty = true;
  private microNormalDirty = true;
  private maskDirty = true;
  private rafId: number | null = null;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    container.appendChild(canvas);

    const hasHalfFloat =
      this.renderer.capabilities.isWebGL2 &&
      Boolean(
        this.renderer.extensions.get('EXT_color_buffer_float') ||
          this.renderer.extensions.get('EXT_color_buffer_half_float'),
      );
    this.rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.defaultMaskTexture = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.defaultMaskTexture.needsUpdate = true;

    this.defaultBgPlateTexture = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.defaultBgPlateTexture.needsUpdate = true;

    // Pass 1 & Mask Pass setup
    this.passScene = new THREE.Scene();
    this.passCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.passQuadGeo = new THREE.PlaneGeometry(2, 2);

    this.blurMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: BLUR_FRAGMENT_SHADER,
      uniforms: {
        uInputTex: { value: null },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uRadius: { value: 7.0 },
        uEdgeSharpness: { value: 0.65 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.normalMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: NORMAL_FRAGMENT_SHADER,
      uniforms: {
        uSmoothDepth: { value: null },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uNormalStrength: { value: 2.2 },
        uDepthGamma: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.subjectBlurMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: SUBJECT_BLUR_FRAGMENT_SHADER,
      uniforms: {
        uInputTex: { value: null },
        uSubjectMask: { value: this.defaultMaskTexture },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uRadius: { value: 7.0 },
        uEdgeSharpness: { value: 0.65 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.subjectNormalMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: SUBJECT_NORMAL_FRAGMENT_SHADER,
      uniforms: {
        uSmoothSubjectDepth: { value: null },
        uSubjectMask: { value: this.defaultMaskTexture },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uNormalStrength: { value: 2.2 },
        uDepthGamma: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.microDogHMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: MICRO_DOG_H_FRAGMENT_SHADER,
      uniforms: {
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uDetailScale: { value: 2.8 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.microDogVMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: MICRO_DOG_V_FRAGMENT_SHADER,
      uniforms: {
        uInputTex: { value: null },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uDetailScale: { value: 2.8 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.microNormalMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: MICRO_NORMAL_FRAGMENT_SHADER,
      uniforms: {
        uMicroHeight: { value: null },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uMicroDetailStrength: { value: 0.3 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.maskExpandMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: MASK_EXPAND_FRAGMENT_SHADER,
      uniforms: {
        uMaskTex: { value: this.defaultMaskTexture },
        uColorMap: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uEdgeExpand: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.maskFeatherMaterial = new THREE.ShaderMaterial({
      vertexShader: PASS_VERTEX_SHADER,
      fragmentShader: MASK_FEATHER_FRAGMENT_SHADER,
      uniforms: {
        uInputTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1200, 1 / 720) },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uFeather: { value: 1.5 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.passQuadMesh = new THREE.Mesh(this.passQuadGeo, this.blurMaterial);
    this.passScene.add(this.passQuadMesh);

    // Pass 2 setup (display viewport)
    this.displayScene = new THREE.Scene();
    this.displayCamera = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);
    this.displayQuadGeo = new THREE.PlaneGeometry(1, 1);

    this.relightMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: RELIGHT_FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uColorMap: { value: null },
        uSceneDepthMap: { value: null },
        uSubjectDepthMap: { value: null },
        uSceneNormalMap: { value: null },
        uSubjectNormalMap: { value: null },
        uMicroHeightMap: { value: null },
        uMicroNormalMap: { value: null },
        uRefinedMask: { value: this.defaultMaskTexture },
        uBgPlate: { value: this.defaultBgPlateTexture },
        uViewMode: { value: 0 },
        uAspect: { value: 1200 / 720 },
        uHasBgPlate: { value: 0 },
        uBgPlateAspect: { value: 16 / 9 },
        uMicroDetailStrength: { value: 0.3 },
        uDepthGamma: { value: 1.0 },
        uSubjectSeparated: { value: 1 },
        uGlobalTargetMode: { value: 1 },
        uRemoveBackground: { value: 0 },
        uLightTarget: { value: [-1, -1, -1] },
        uLightEnabled: { value: [1, 1, 1] },
        uLightType: { value: [0, 0, 0] },
        uLightPos: {
          value: [
            new THREE.Vector3(0, 0, 0.5),
            new THREE.Vector3(0, 0, 0.5),
            new THREE.Vector3(0, 0, 0.5),
          ],
        },
        uLightColor: {
          value: [
            new THREE.Color('#ffd29d'),
            new THREE.Color('#5ee7ff'),
            new THREE.Color('#ff6b9d'),
          ],
        },
        uLightIntensity: { value: [1.9, 1.35, 0.95] },
        uLightFalloff: { value: [0.85, 0.95, 1.15] },
        uAmbientIntensity: { value: 0.42 },
        uAmbientColor: { value: new THREE.Color('#b8c4d9') },
        uSpecularIntensity: { value: 0.18 },
        uGlossiness: { value: 0.32 },
        uFresnelIntensity: { value: 0.22 },
        uOriginalMix: { value: 0.3 },
      },
    });

    this.displayMesh = new THREE.Mesh(this.displayQuadGeo, this.relightMaterial);
    this.displayMesh.visible = false;
    this.displayScene.add(this.displayMesh);

    this.resize(container.clientWidth || 1, container.clientHeight || 1);
  }

  private allocateRenderTargets(w: number, h: number): void {
    const maxDim = 2048;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const rtW = Math.max(1, Math.round(w * scale));
    const rtH = Math.max(1, Math.round(h * scale));

    this.rtBlurH?.dispose();
    this.rtSmoothDepth?.dispose();
    this.rtNormal?.dispose();
    this.rtSubjectBlurH?.dispose();
    this.rtSmoothSubjectDepth?.dispose();
    this.rtSubjectNormal?.dispose();
    this.rtMicroBlurH?.dispose();
    this.rtMicroHeight?.dispose();
    this.rtMicroNormal?.dispose();
    this.rtMaskExpanded?.dispose();
    this.rtMaskBlurH?.dispose();
    this.rtRefinedMask?.dispose();

    const depthOpts: THREE.RenderTargetOptions = {
      type: this.rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };

    const maskOpts: THREE.RenderTargetOptions = {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.rtBlurH = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtSmoothDepth = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtNormal = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);

    this.rtSubjectBlurH = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtSmoothSubjectDepth = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtSubjectNormal = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);

    this.rtMicroBlurH = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtMicroHeight = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);
    this.rtMicroNormal = new THREE.WebGLRenderTarget(rtW, rtH, depthOpts);

    this.rtMaskExpanded = new THREE.WebGLRenderTarget(rtW, rtH, maskOpts);
    this.rtMaskBlurH = new THREE.WebGLRenderTarget(rtW, rtH, maskOpts);
    this.rtRefinedMask = new THREE.WebGLRenderTarget(rtW, rtH, maskOpts);

    const resScale = Math.max(1, Math.min(rtW, rtH) / 720);
    this.blurMaterial.uniforms.uTexelSize.value.set(resScale / rtW, resScale / rtH);
    this.normalMaterial.uniforms.uTexelSize.value.set(
      (resScale * 1.4) / rtW,
      (resScale * 1.4) / rtH,
    );
    this.subjectBlurMaterial.uniforms.uTexelSize.value.set(resScale / rtW, resScale / rtH);
    this.subjectNormalMaterial.uniforms.uTexelSize.value.set(
      (resScale * 1.4) / rtW,
      (resScale * 1.4) / rtH,
    );
    this.microDogHMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    this.microDogVMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    this.microNormalMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    this.maskExpandMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    this.maskFeatherMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);

    this.relightMaterial.uniforms.uSceneDepthMap.value = this.rtSmoothDepth.texture;
    this.relightMaterial.uniforms.uSubjectDepthMap.value = this.rtSmoothSubjectDepth.texture;
    this.relightMaterial.uniforms.uSceneNormalMap.value = this.rtNormal.texture;
    this.relightMaterial.uniforms.uSubjectNormalMap.value = this.rtSubjectNormal.texture;
    this.relightMaterial.uniforms.uMicroHeightMap.value = this.rtMicroHeight.texture;
    this.relightMaterial.uniforms.uMicroNormalMap.value = this.rtMicroNormal.texture;
    this.relightMaterial.uniforms.uRefinedMask.value = this.rtRefinedMask.texture;
  }

  public async setColorTexture(
    url: string,
    options: { generateFallbackDepth?: boolean; generateFallbackMask?: boolean } = {},
  ): Promise<{ width: number; height: number; detectedTransparent: boolean }> {
    const img = await loadImageElement(url);
    if (this.disposed) {
      return { width: img.naturalWidth, height: img.naturalHeight, detectedTransparent: false };
    }

    const tex = createLinearTexture(img);
    this.colorTexture?.dispose();
    this.colorTexture = tex;

    this.imgW = img.naturalWidth;
    this.imgH = img.naturalHeight;

    this.allocateRenderTargets(this.imgW, this.imgH);

    this.blurMaterial.uniforms.uColorMap.value = tex;
    this.normalMaterial.uniforms.uColorMap.value = tex;
    this.subjectBlurMaterial.uniforms.uColorMap.value = tex;
    this.subjectNormalMaterial.uniforms.uColorMap.value = tex;
    this.microDogHMaterial.uniforms.uColorMap.value = tex;
    this.microDogVMaterial.uniforms.uColorMap.value = tex;
    this.microNormalMaterial.uniforms.uColorMap.value = tex;
    this.maskExpandMaterial.uniforms.uColorMap.value = tex;
    this.relightMaterial.uniforms.uColorMap.value = tex;
    this.relightMaterial.uniforms.uAspect.value = this.imgW / Math.max(1, this.imgH);

    if (options.generateFallbackDepth) {
      const fallbackDepth = createFallbackDepthTexture(img);
      this.depthTexture?.dispose();
      this.depthTexture = fallbackDepth;
    }

    let detectedTransparent = false;
    if (options.generateFallbackMask) {
      const { texture: fallbackMask, fromAlpha } = createFallbackMaskTexture(img);
      detectedTransparent = fromAlpha;
      this.maskTexture?.dispose();
      this.maskTexture = fallbackMask;
      this.maskExpandMaterial.uniforms.uMaskTex.value = fallbackMask;
    }

    this.displayMesh.visible = Boolean(this.colorTexture && this.depthTexture);
    this.sceneDepthDirty = true;
    this.subjectDepthDirty = true;
    this.microHeightDirty = true;
    this.microNormalDirty = true;
    this.maskDirty = true;
    this.scheduleRender();

    return { width: this.imgW, height: this.imgH, detectedTransparent };
  }

  public async setDepthTexture(url: string): Promise<void> {
    const img = await loadImageElement(url);
    if (this.disposed) return;

    const tex = createLinearTexture(img);
    this.depthTexture?.dispose();
    this.depthTexture = tex;

    this.displayMesh.visible = Boolean(this.colorTexture && this.depthTexture);
    this.sceneDepthDirty = true;
    if (!this.subjectDepthTexture) {
      this.subjectDepthDirty = true;
    }
    this.scheduleRender();
  }

  public async setSubjectDepthTexture(url: string | null): Promise<void> {
    if (!url) {
      this.subjectDepthTexture?.dispose();
      this.subjectDepthTexture = null;
      this.subjectDepthDirty = true;
      this.scheduleRender();
      return;
    }

    const img = await loadImageElement(url);
    if (this.disposed) return;

    const tex = createLinearTexture(img);
    this.subjectDepthTexture?.dispose();
    this.subjectDepthTexture = tex;

    this.subjectDepthDirty = true;
    this.scheduleRender();
  }

  public async setMaskTexture(url: string): Promise<void> {
    const img = await loadImageElement(url);
    if (this.disposed) return;

    const tex = createLinearTexture(img);
    this.maskTexture?.dispose();
    this.maskTexture = tex;
    this.maskExpandMaterial.uniforms.uMaskTex.value = tex;

    this.maskDirty = true;
    this.subjectDepthDirty = true;
    this.scheduleRender();
  }

  public async setBackgroundPlate(
    url: string | null,
  ): Promise<{ width: number; height: number } | null> {
    if (!url) {
      this.bgPlateTexture?.dispose();
      this.bgPlateTexture = null;
      this.relightMaterial.uniforms.uBgPlate.value = this.defaultBgPlateTexture;
      this.relightMaterial.uniforms.uHasBgPlate.value = 0;
      this.scheduleRender();
      return null;
    }

    const img = await loadImageElement(url);
    if (this.disposed) return null;

    const tex = createLinearTexture(img);
    this.bgPlateTexture?.dispose();
    this.bgPlateTexture = tex;
    this.relightMaterial.uniforms.uBgPlate.value = tex;
    this.relightMaterial.uniforms.uHasBgPlate.value = 1;
    this.relightMaterial.uniforms.uBgPlateAspect.value =
      img.naturalWidth / Math.max(1, img.naturalHeight);
    this.scheduleRender();

    return { width: img.naturalWidth, height: img.naturalHeight };
  }

  public renderExportPixels(mode: 'composite' | 'subject-transparent'): {
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
  } {
    if (!this.colorTexture || !this.depthTexture) {
      throw new Error('No image loaded to export');
    }

    // Ensure Pass 1 and Pass M are up to date
    this.ensureIntermediatePasses();

    const maxTex = this.renderer.capabilities.maxTextureSize || 4096;
    const scale = Math.min(1, maxTex / Math.max(this.imgW, this.imgH));
    const w = Math.max(1, Math.round(this.imgW * scale));
    const h = Math.max(1, Math.round(this.imgH * scale));

    const exportRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const u = this.relightMaterial.uniforms;
    const prevViewMode = u.uViewMode.value;
    const prevSeparated = u.uSubjectSeparated.value;
    const prevRemoveBg = u.uRemoveBackground.value;

    const prevLeft = this.displayCamera.left;
    const prevRight = this.displayCamera.right;
    const prevTop = this.displayCamera.top;
    const prevBottom = this.displayCamera.bottom;
    const prevPos = this.displayMesh.position.clone();
    const prevScale = this.displayMesh.scale.clone();

    const pixels = new Uint8Array(w * h * 4);

    try {
      u.uViewMode.value = 0;
      if (mode === 'subject-transparent') {
        u.uSubjectSeparated.value = 1.0;
        u.uRemoveBackground.value = 1.0;
      }

      this.displayCamera.left = 0;
      this.displayCamera.right = w;
      this.displayCamera.top = h;
      this.displayCamera.bottom = 0;
      this.displayCamera.updateProjectionMatrix();

      this.displayMesh.position.set(w * 0.5, h * 0.5, 0);
      this.displayMesh.scale.set(w, h, 1);

      this.renderer.setRenderTarget(exportRT);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear();
      this.renderer.render(this.displayScene, this.displayCamera);
      this.renderer.readRenderTargetPixels(exportRT, 0, 0, w, h, pixels);
    } finally {
      u.uViewMode.value = prevViewMode;
      u.uSubjectSeparated.value = prevSeparated;
      u.uRemoveBackground.value = prevRemoveBg;

      this.displayCamera.left = prevLeft;
      this.displayCamera.right = prevRight;
      this.displayCamera.top = prevTop;
      this.displayCamera.bottom = prevBottom;
      this.displayCamera.updateProjectionMatrix();

      this.displayMesh.position.copy(prevPos);
      this.displayMesh.scale.copy(prevScale);

      exportRT.dispose();
      this.renderNow();
    }

    // Flip vertically from WebGL bottom-up origin to top-down Canvas ImageData
    const flipped = new Uint8ClampedArray(w * h * 4);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      flipped.set(pixels.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }

    return { width: w, height: h, rgba: flipped };
  }

  public updateState(params: {
    lights: LightConfig[];
    material: MaterialSettings;
    mask: MaskSettings;
    viewMode: ViewMode;
    panX: number;
    panY: number;
    zoom: number;
  }): void {
    const { lights, material, mask, viewMode, panX, panY, zoom } = params;

    if (
      this.blurMaterial.uniforms.uRadius.value !== material.smoothness ||
      this.blurMaterial.uniforms.uEdgeSharpness.value !== material.edgeSharpness
    ) {
      this.blurMaterial.uniforms.uRadius.value = material.smoothness;
      this.subjectBlurMaterial.uniforms.uRadius.value = material.smoothness;
      this.blurMaterial.uniforms.uEdgeSharpness.value = material.edgeSharpness;
      this.subjectBlurMaterial.uniforms.uEdgeSharpness.value = material.edgeSharpness;
      this.sceneDepthDirty = true;
      this.subjectDepthDirty = true;
    }

    if (this.normalMaterial.uniforms.uDepthGamma.value !== material.depthGamma) {
      this.normalMaterial.uniforms.uDepthGamma.value = material.depthGamma;
      this.subjectNormalMaterial.uniforms.uDepthGamma.value = material.depthGamma;
      this.relightMaterial.uniforms.uDepthGamma.value = material.depthGamma;
      this.sceneDepthDirty = true;
      this.subjectDepthDirty = true;
    }

    if (this.normalMaterial.uniforms.uNormalStrength.value !== material.sceneNormalStrength) {
      this.normalMaterial.uniforms.uNormalStrength.value = material.sceneNormalStrength;
      this.sceneDepthDirty = true;
    }

    if (
      this.subjectNormalMaterial.uniforms.uNormalStrength.value !== material.subjectNormalStrength
    ) {
      this.subjectNormalMaterial.uniforms.uNormalStrength.value = material.subjectNormalStrength;
      this.subjectDepthDirty = true;
    }

    if (this.microDogHMaterial.uniforms.uDetailScale.value !== material.detailScale) {
      this.microDogHMaterial.uniforms.uDetailScale.value = material.detailScale;
      this.microDogVMaterial.uniforms.uDetailScale.value = material.detailScale;
      this.microHeightDirty = true;
      this.microNormalDirty = true;
    }

    if (
      this.microNormalMaterial.uniforms.uMicroDetailStrength.value !== material.microDetailStrength
    ) {
      this.microNormalMaterial.uniforms.uMicroDetailStrength.value = material.microDetailStrength;
      this.relightMaterial.uniforms.uMicroDetailStrength.value = material.microDetailStrength;
      this.microNormalDirty = true;
    }

    if (
      this.maskExpandMaterial.uniforms.uEdgeExpand.value !== mask.edgeExpand ||
      this.maskFeatherMaterial.uniforms.uFeather.value !== mask.feather
    ) {
      this.maskExpandMaterial.uniforms.uEdgeExpand.value = mask.edgeExpand;
      this.maskFeatherMaterial.uniforms.uFeather.value = mask.feather;
      this.maskDirty = true;
    }

    const u = this.relightMaterial.uniforms;
    u.uViewMode.value = viewModeToInt(viewMode);
    u.uSubjectSeparated.value = mask.separated ? 1.0 : 0.0;
    u.uGlobalTargetMode.value = targetModeToInt(mask.targetMode);
    u.uRemoveBackground.value = mask.removeBackground ? 1.0 : 0.0;

    u.uAmbientIntensity.value = material.ambientIntensity;
    (u.uAmbientColor.value as THREE.Color).set(material.ambientColor);
    u.uSpecularIntensity.value = material.specularIntensity;
    u.uGlossiness.value = material.glossiness;
    u.uFresnelIntensity.value = material.fresnelIntensity;
    u.uOriginalMix.value = material.originalMix;

    const aspect = this.imgW / Math.max(1, this.imgH);
    const enabled = u.uLightEnabled.value as number[];
    const types = u.uLightType.value as number[];
    const targets = u.uLightTarget.value as number[];
    const positions = u.uLightPos.value as THREE.Vector3[];
    const colors = u.uLightColor.value as THREE.Color[];
    const intensities = u.uLightIntensity.value as number[];
    const falloffs = u.uLightFalloff.value as number[];

    for (let i = 0; i < 3; i++) {
      const l = lights[i];
      if (!l) {
        enabled[i] = 0;
        continue;
      }
      enabled[i] = l.enabled ? 1 : 0;
      types[i] = l.type === 'point' ? 0 : 1;
      targets[i] = lightTargetToFloat(l.target);
      // Convert screen normalized [0..1] (y=0 top) to UV/plane space (y=+0.5 top)
      positions[i].set((l.x - 0.5) * aspect, 0.5 - l.y, l.z);
      colors[i].set(l.color);
      intensities[i] = l.intensity;
      falloffs[i] = l.falloff;
    }

    const rect = computeImageRect(this.vpW, this.vpH, this.imgW, this.imgH, panX, panY, zoom);
    this.displayMesh.position.set(
      rect.left + rect.width * 0.5,
      this.vpH - (rect.top + rect.height * 0.5),
      0,
    );
    this.displayMesh.scale.set(rect.width, rect.height, 1);

    this.scheduleRender();
  }

  public resize(width: number, height: number): void {
    this.vpW = Math.max(1, width);
    this.vpH = Math.max(1, height);
    this.renderer.setSize(this.vpW, this.vpH, false);

    this.displayCamera.left = 0;
    this.displayCamera.right = this.vpW;
    this.displayCamera.top = this.vpH;
    this.displayCamera.bottom = 0;
    this.displayCamera.updateProjectionMatrix();

    this.scheduleRender();
  }

  private scheduleRender(): void {
    if (this.disposed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderNow();
    });
  }

  private ensureIntermediatePasses(): void {
    if (
      !this.colorTexture ||
      !this.depthTexture ||
      !this.rtBlurH ||
      !this.rtSmoothDepth ||
      !this.rtNormal ||
      !this.rtSubjectBlurH ||
      !this.rtSmoothSubjectDepth ||
      !this.rtSubjectNormal ||
      !this.rtMicroBlurH ||
      !this.rtMicroHeight ||
      !this.rtMicroNormal ||
      !this.rtMaskExpanded ||
      !this.rtMaskBlurH ||
      !this.rtRefinedMask
    ) {
      return;
    }

    if (this.microHeightDirty) {
      // Pass H1 & H2: Full-res Difference-of-Gaussians micro-height extraction
      this.passQuadMesh.material = this.microDogHMaterial;
      this.renderer.setRenderTarget(this.rtMicroBlurH);
      this.renderer.render(this.passScene, this.passCamera);

      this.passQuadMesh.material = this.microDogVMaterial;
      this.microDogVMaterial.uniforms.uInputTex.value = this.rtMicroBlurH.texture;
      this.renderer.setRenderTarget(this.rtMicroHeight);
      this.renderer.render(this.passScene, this.passCamera);

      this.microHeightDirty = false;
      this.microNormalDirty = true;
    }

    if (this.microNormalDirty) {
      // Pass H3: Full-res micro-normal Sobel generation
      this.passQuadMesh.material = this.microNormalMaterial;
      this.microNormalMaterial.uniforms.uMicroHeight.value = this.rtMicroHeight.texture;
      this.renderer.setRenderTarget(this.rtMicroNormal);
      this.renderer.render(this.passScene, this.passCamera);

      this.microNormalDirty = false;
    }

    if (this.maskDirty) {
      // Pass M1: Edge Expand / Choke
      this.passQuadMesh.material = this.maskExpandMaterial;
      this.maskExpandMaterial.uniforms.uMaskTex.value = this.maskTexture ?? this.defaultMaskTexture;
      this.renderer.setRenderTarget(this.rtMaskExpanded);
      this.renderer.render(this.passScene, this.passCamera);

      // Pass M2: Horizontal Gaussian Feather
      this.passQuadMesh.material = this.maskFeatherMaterial;
      this.maskFeatherMaterial.uniforms.uInputTex.value = this.rtMaskExpanded.texture;
      this.maskFeatherMaterial.uniforms.uDirection.value.set(1, 0);
      this.renderer.setRenderTarget(this.rtMaskBlurH);
      this.renderer.render(this.passScene, this.passCamera);

      // Pass M3: Vertical Gaussian Feather
      this.maskFeatherMaterial.uniforms.uInputTex.value = this.rtMaskBlurH.texture;
      this.maskFeatherMaterial.uniforms.uDirection.value.set(0, 1);
      this.renderer.setRenderTarget(this.rtRefinedMask);
      this.renderer.render(this.passScene, this.passCamera);

      this.maskDirty = false;
      this.subjectDepthDirty = true;
    }

    if (this.sceneDepthDirty) {
      // Scene Depth Pass 1A & 1B: 2-iteration separable bilateral depth blur
      this.passQuadMesh.material = this.blurMaterial;
      this.blurMaterial.uniforms.uInputTex.value = this.depthTexture;
      this.blurMaterial.uniforms.uDirection.value.set(1, 0);
      this.renderer.setRenderTarget(this.rtBlurH);
      this.renderer.render(this.passScene, this.passCamera);

      this.blurMaterial.uniforms.uInputTex.value = this.rtBlurH.texture;
      this.blurMaterial.uniforms.uDirection.value.set(0, 1);
      this.renderer.setRenderTarget(this.rtSmoothDepth);
      this.renderer.render(this.passScene, this.passCamera);

      if ((this.blurMaterial.uniforms.uRadius.value as number) >= 0.1) {
        this.blurMaterial.uniforms.uInputTex.value = this.rtSmoothDepth.texture;
        this.blurMaterial.uniforms.uDirection.value.set(1, 0);
        this.renderer.setRenderTarget(this.rtBlurH);
        this.renderer.render(this.passScene, this.passCamera);

        this.blurMaterial.uniforms.uInputTex.value = this.rtBlurH.texture;
        this.blurMaterial.uniforms.uDirection.value.set(0, 1);
        this.renderer.setRenderTarget(this.rtSmoothDepth);
        this.renderer.render(this.passScene, this.passCamera);
      }

      // Scene Pass 1C: Sobel normal generation
      this.passQuadMesh.material = this.normalMaterial;
      this.normalMaterial.uniforms.uSmoothDepth.value = this.rtSmoothDepth.texture;
      this.renderer.setRenderTarget(this.rtNormal);
      this.renderer.render(this.passScene, this.passCamera);

      this.sceneDepthDirty = false;
    }

    if (this.subjectDepthDirty) {
      const srcSubjectDepth = this.subjectDepthTexture ?? this.depthTexture;
      const subjectMaskTex = this.rtRefinedMask.texture;

      // Subject Depth Pass: Mask-gated 2-iteration separable bilateral blur
      this.passQuadMesh.material = this.subjectBlurMaterial;
      this.subjectBlurMaterial.uniforms.uSubjectMask.value = subjectMaskTex;
      this.subjectBlurMaterial.uniforms.uInputTex.value = srcSubjectDepth;
      this.subjectBlurMaterial.uniforms.uDirection.value.set(1, 0);
      this.renderer.setRenderTarget(this.rtSubjectBlurH);
      this.renderer.render(this.passScene, this.passCamera);

      this.subjectBlurMaterial.uniforms.uInputTex.value = this.rtSubjectBlurH.texture;
      this.subjectBlurMaterial.uniforms.uDirection.value.set(0, 1);
      this.renderer.setRenderTarget(this.rtSmoothSubjectDepth);
      this.renderer.render(this.passScene, this.passCamera);

      if ((this.subjectBlurMaterial.uniforms.uRadius.value as number) >= 0.1) {
        this.subjectBlurMaterial.uniforms.uInputTex.value = this.rtSmoothSubjectDepth.texture;
        this.subjectBlurMaterial.uniforms.uDirection.value.set(1, 0);
        this.renderer.setRenderTarget(this.rtSubjectBlurH);
        this.renderer.render(this.passScene, this.passCamera);

        this.subjectBlurMaterial.uniforms.uInputTex.value = this.rtSubjectBlurH.texture;
        this.subjectBlurMaterial.uniforms.uDirection.value.set(0, 1);
        this.renderer.setRenderTarget(this.rtSmoothSubjectDepth);
        this.renderer.render(this.passScene, this.passCamera);
      }

      // Subject Normal Pass: Boundary-clamped/extrapolated Sobel normals
      this.passQuadMesh.material = this.subjectNormalMaterial;
      this.subjectNormalMaterial.uniforms.uSubjectMask.value = subjectMaskTex;
      this.subjectNormalMaterial.uniforms.uSmoothSubjectDepth.value =
        this.rtSmoothSubjectDepth.texture;
      this.renderer.setRenderTarget(this.rtSubjectNormal);
      this.renderer.render(this.passScene, this.passCamera);

      this.subjectDepthDirty = false;
    }
  }

  private renderNow(): void {
    if (this.disposed) return;

    if (
      !this.colorTexture ||
      !this.depthTexture ||
      !this.rtBlurH ||
      !this.rtSmoothDepth ||
      !this.rtNormal ||
      !this.rtMaskExpanded ||
      !this.rtMaskBlurH ||
      !this.rtRefinedMask
    ) {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      return;
    }

    this.ensureIntermediatePasses();

    // Pass 2: Display relit quad to viewport
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.displayScene, this.displayCamera);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.passQuadGeo.dispose();
    this.displayQuadGeo.dispose();
    this.blurMaterial.dispose();
    this.normalMaterial.dispose();
    this.subjectBlurMaterial.dispose();
    this.subjectNormalMaterial.dispose();
    this.microDogHMaterial.dispose();
    this.microDogVMaterial.dispose();
    this.microNormalMaterial.dispose();
    this.maskExpandMaterial.dispose();
    this.maskFeatherMaterial.dispose();
    this.relightMaterial.dispose();
    this.rtBlurH?.dispose();
    this.rtSmoothDepth?.dispose();
    this.rtNormal?.dispose();
    this.rtSubjectBlurH?.dispose();
    this.rtSmoothSubjectDepth?.dispose();
    this.rtSubjectNormal?.dispose();
    this.rtMicroBlurH?.dispose();
    this.rtMicroHeight?.dispose();
    this.rtMicroNormal?.dispose();
    this.rtMaskExpanded?.dispose();
    this.rtMaskBlurH?.dispose();
    this.rtRefinedMask?.dispose();
    this.defaultMaskTexture.dispose();
    this.defaultBgPlateTexture.dispose();
    this.colorTexture?.dispose();
    this.depthTexture?.dispose();
    this.subjectDepthTexture?.dispose();
    this.maskTexture?.dispose();
    this.bgPlateTexture?.dispose();
    this.renderer.dispose();

    const canvas = this.renderer.domElement;
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
