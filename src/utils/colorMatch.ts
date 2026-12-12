import type { LightConfig, MaterialSettings } from '../types/studio';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function boostSaturation({ r, g, b }: Rgb, boost = 1.28, minBrightness = 95): Rgb {
  const avg = (r + g + b) / 3;
  let nr = avg + (r - avg) * boost;
  let ng = avg + (g - avg) * boost;
  let nb = avg + (b - avg) * boost;

  const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
  if (lum < minBrightness && lum > 1) {
    const scale = minBrightness / lum;
    nr *= scale;
    ng *= scale;
    nb *= scale;
  } else if (lum <= 1) {
    nr = minBrightness;
    ng = minBrightness;
    nb = minBrightness;
  }

  return {
    r: clamp(nr, 0, 255),
    g: clamp(ng, 0, 255),
    b: clamp(nb, 0, 255),
  };
}

function sampleRegion(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): { color: Rgb; luminance: number; centroidX: number } {
  const startX = Math.max(0, Math.floor(x0 * w));
  const endX = Math.min(w - 1, Math.floor(x1 * w));
  const startY = Math.max(0, Math.floor(y0 * h));
  const endY = Math.min(h - 1, Math.floor(y1 * h));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let wSum = 0;
  let xWeighted = 0;
  let lumTotal = 0;
  let count = 0;

  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3] / 255;
      if (a < 0.05) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const weight = 0.35 + lum * 0.65;

      rSum += r * weight;
      gSum += g * weight;
      bSum += b * weight;
      wSum += weight;
      xWeighted += (x / Math.max(1, w - 1)) * (0.2 + lum * lum);
      lumTotal += lum;
      count++;
    }
  }

  if (count === 0 || wSum <= 0) {
    return { color: { r: 180, g: 195, b: 220 }, luminance: 0.4, centroidX: 0.5 };
  }

  return {
    color: { r: rSum / wSum, g: gSum / wSum, b: bSum / wSum },
    luminance: lumTotal / count,
    centroidX: clamp(xWeighted / Math.max(0.001, count * 0.45), 0.12, 0.88),
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load background image for color sampling'));
    img.src = url;
  });
}

export async function sampleBackgroundLighting(imageUrl: string): Promise<{
  lightsPatch: Array<{ id: string; patch: Partial<LightConfig> }>;
  materialPatch: Partial<MaterialSettings>;
  swatches: string[];
}> {
  const img = await loadImage(imageUrl);
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const sky = sampleRegion(data, size, size, 0.05, 0.95, 0.0, 0.35);
  const leftEdge = sampleRegion(data, size, size, 0.0, 0.22, 0.15, 0.8);
  const rightEdge = sampleRegion(data, size, size, 0.78, 1.0, 0.15, 0.8);
  const overall = sampleRegion(data, size, size, 0.0, 1.0, 0.0, 1.0);

  const keyColor = boostSaturation(sky.color, 1.25, 135);
  const fillColor = boostSaturation(leftEdge.color, 1.32, 110);
  const rimColor = boostSaturation(rightEdge.color, 1.35, 115);
  const ambientColor = boostSaturation(overall.color, 1.12, 90);

  const keyHex = rgbToHex(keyColor);
  const fillHex = rgbToHex(fillColor);
  const rimHex = rgbToHex(rimColor);
  const ambientHex = rgbToHex(ambientColor);

  const keyIntensity = Number(clamp(1.35 + sky.luminance * 1.1, 1.35, 2.4).toFixed(2));
  const ambientIntensity = Number(clamp(0.16 + overall.luminance * 0.35, 0.16, 0.44).toFixed(2));
  const fresnelIntensity = Number(clamp(0.22 + (1 - overall.luminance) * 0.28, 0.22, 0.5).toFixed(2));

  return {
    lightsPatch: [
      {
        id: 'L1',
        patch: {
          enabled: true,
          x: Number(sky.centroidX.toFixed(2)),
          y: 0.16,
          z: 0.65,
          color: keyHex,
          intensity: keyIntensity,
        },
      },
      {
        id: 'L2',
        patch: {
          enabled: true,
          x: 0.14,
          y: 0.38,
          z: 0.72,
          color: fillHex,
          intensity: 1.15,
        },
      },
      {
        id: 'L3',
        patch: {
          enabled: true,
          x: 0.86,
          y: 0.38,
          z: 0.56,
          color: rimHex,
          intensity: 1.2,
        },
      },
    ],
    materialPatch: {
      ambientColor: ambientHex,
      ambientIntensity,
      fresnelIntensity,
    },
    swatches: [keyHex, fillHex, rimHex, ambientHex],
  };
}
