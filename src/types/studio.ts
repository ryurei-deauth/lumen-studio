export type ViewMode =
  | 'relit'
  | 'original'
  | 'scene-depth'
  | 'subject-depth'
  | 'normal'
  | 'mask';

export type LightType = 'point' | 'directional';

export type TargetMode = 'full' | 'subject' | 'background';

export type LightTargetOverride = 'auto' | TargetMode;

export interface LightConfig {
  id: string;
  name: string;
  enabled: boolean;
  type: LightType;
  target: LightTargetOverride;
  /** Normalized horizontal position [0..1] inside image bounds (allows [-0.6..1.6]) */
  x: number;
  /** Normalized vertical position [0..1] inside image bounds, y=0 top, y=1 bottom */
  y: number;
  /** Distance / Z-height above image plane [0.05..2.50] */
  z: number;
  color: string;
  intensity: number;
  falloff: number;
}

export interface MaterialSettings {
  smoothness: number;
  subjectNormalStrength: number;
  sceneNormalStrength: number;
  microDetailStrength: number;
  detailScale: number;
  edgeSharpness: number;
  depthGamma: number;
  ambientIntensity: number;
  ambientColor: string;
  specularIntensity: number;
  glossiness: number;
  fresnelIntensity: number;
  originalMix: number;
}

export interface MaskSettings {
  separated: boolean;
  targetMode: TargetMode;
  removeBackground: boolean;
  /** Feather blur radius in pixels [0..20] */
  feather: number;
  /** Edge choke/expand in pixels [-12..+12] */
  edgeExpand: number;
}

export interface StudioPreset {
  id: string;
  name: string;
  description: string;
  lights: LightConfig[];
  material: Partial<MaterialSettings>;
}

export const DEFAULT_LIGHTS: LightConfig[] = [
  {
    id: 'L1',
    name: 'Key Light',
    enabled: true,
    type: 'point',
    target: 'auto',
    x: 0.28,
    y: 0.18,
    z: 0.55,
    color: '#ffd29d',
    intensity: 1.9,
    falloff: 0.85,
  },
  {
    id: 'L2',
    name: 'Fill / Cool',
    enabled: true,
    type: 'point',
    target: 'auto',
    x: 0.82,
    y: 0.26,
    z: 0.72,
    color: '#5ee7ff',
    intensity: 1.35,
    falloff: 0.95,
  },
  {
    id: 'L3',
    name: 'Rim Accent',
    enabled: true,
    type: 'point',
    target: 'auto',
    x: 0.55,
    y: 0.84,
    z: 0.45,
    color: '#ff6b9d',
    intensity: 0.95,
    falloff: 1.15,
  },
];

export const DEFAULT_MATERIAL: MaterialSettings = {
  smoothness: 7.0,
  subjectNormalStrength: 2.2,
  sceneNormalStrength: 2.2,
  microDetailStrength: 0.3,
  detailScale: 2.8,
  edgeSharpness: 0.65,
  depthGamma: 1.0,
  ambientIntensity: 0.42,
  ambientColor: '#b8c4d9',
  specularIntensity: 0.18,
  glossiness: 0.32,
  fresnelIntensity: 0.22,
  originalMix: 0.3,
};

export const DEFAULT_MASK: MaskSettings = {
  separated: true,
  targetMode: 'subject',
  removeBackground: false,
  feather: 1.5,
  edgeExpand: 0,
};

export const GEL_SWATCHES: string[] = [
  '#ffffff',
  '#ffd29d',
  '#ff9a52',
  '#5ee7ff',
  '#7c8cff',
  '#ff5ea8',
];

export const STUDIO_PRESETS: StudioPreset[] = [
  {
    id: 'studio-key-rim',
    name: 'Studio Key + Rim',
    description: 'Warm key light with cool fill and subtle rim accent',
    lights: DEFAULT_LIGHTS.map((l) => ({ ...l })),
    material: {
      smoothness: 7.0,
      subjectNormalStrength: 2.2,
      sceneNormalStrength: 2.2,
      microDetailStrength: 0.3,
      detailScale: 2.8,
      edgeSharpness: 0.65,
      depthGamma: 1.0,
      ambientIntensity: 0.42,
      ambientColor: '#b8c4d9',
      specularIntensity: 0.18,
      glossiness: 0.32,
      fresnelIntensity: 0.22,
      originalMix: 0.3,
    },
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    description: 'Low warm directional sunlight with cool sky bounce',
    lights: [
      {
        id: 'L1',
        name: 'Key Light',
        enabled: true,
        type: 'directional',
        target: 'auto',
        x: 0.14,
        y: 0.24,
        z: 0.58,
        color: '#ff9b4a',
        intensity: 1.95,
        falloff: 0.6,
      },
      {
        id: 'L2',
        name: 'Fill / Cool',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.80,
        y: 0.16,
        z: 0.98,
        color: '#7eb6ff',
        intensity: 0.9,
        falloff: 0.8,
      },
      {
        id: 'L3',
        name: 'Rim Accent',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.52,
        y: 0.78,
        z: 0.6,
        color: '#ffd599',
        intensity: 0.78,
        falloff: 1.05,
      },
    ],
    material: {
      ambientIntensity: 0.4,
      ambientColor: '#c2a896',
      specularIntensity: 0.2,
      glossiness: 0.3,
      fresnelIntensity: 0.28,
      originalMix: 0.3,
    },
  },
  {
    id: 'neon-split',
    name: 'Neon Split',
    description: 'High-contrast cyan & magenta dual-gel studio look',
    lights: [
      {
        id: 'L1',
        name: 'Key Light',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.16,
        y: 0.24,
        z: 0.46,
        color: '#38f2ff',
        intensity: 2.15,
        falloff: 0.88,
      },
      {
        id: 'L2',
        name: 'Fill / Cool',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.86,
        y: 0.28,
        z: 0.48,
        color: '#ff47a3',
        intensity: 2.05,
        falloff: 0.88,
      },
      {
        id: 'L3',
        name: 'Rim Accent',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.50,
        y: 0.12,
        z: 0.42,
        color: '#a77bff',
        intensity: 1.15,
        falloff: 1.0,
      },
    ],
    material: {
      ambientIntensity: 0.22,
      ambientColor: '#566284',
      specularIntensity: 0.55,
      glossiness: 0.52,
      fresnelIntensity: 0.55,
      originalMix: 0.2,
    },
  },
  {
    id: 'moody-backlight',
    name: 'Moody Backlight',
    description: 'Dramatic low-key silhouette with crisp edge rim lighting',
    lights: [
      {
        id: 'L1',
        name: 'Key Light',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.22,
        y: 0.14,
        z: 0.34,
        color: '#ffe2bd',
        intensity: 1.85,
        falloff: 0.95,
      },
      {
        id: 'L2',
        name: 'Fill / Cool',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.82,
        y: 0.16,
        z: 0.36,
        color: '#66c2ff',
        intensity: 1.45,
        falloff: 0.95,
      },
      {
        id: 'L3',
        name: 'Rim Accent',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.50,
        y: 0.45,
        z: 1.25,
        color: '#d4e2ff',
        intensity: 0.48,
        falloff: 0.55,
      },
    ],
    material: {
      ambientIntensity: 0.18,
      ambientColor: '#5d6b82',
      specularIntensity: 0.38,
      glossiness: 0.45,
      fresnelIntensity: 0.65,
      originalMix: 0.22,
    },
  },
  {
    id: 'soft-daylight',
    name: 'Soft Daylight',
    description: 'Clean neutral overhead softbox with natural color balance',
    lights: [
      {
        id: 'L1',
        name: 'Key Light',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.42,
        y: 0.12,
        z: 1.2,
        color: '#ffffff',
        intensity: 1.9,
        falloff: 0.42,
      },
      {
        id: 'L2',
        name: 'Fill / Cool',
        enabled: true,
        type: 'point',
        target: 'auto',
        x: 0.74,
        y: 0.36,
        z: 1.3,
        color: '#dce8ff',
        intensity: 1.15,
        falloff: 0.5,
      },
      {
        id: 'L3',
        name: 'Rim Accent',
        enabled: false,
        type: 'point',
        target: 'auto',
        x: 0.55,
        y: 0.85,
        z: 0.5,
        color: '#ffffff',
        intensity: 0.6,
        falloff: 1.0,
      },
    ],
    material: {
      ambientIntensity: 0.5,
      ambientColor: '#c8d2e2',
      specularIntensity: 0.1,
      glossiness: 0.24,
      fresnelIntensity: 0.12,
      originalMix: 0.38,
    },
  },
];
