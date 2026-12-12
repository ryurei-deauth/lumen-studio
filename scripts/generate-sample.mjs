import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const WIDTH = 1200;
const HEIGHT = 720;

// CRC32 table for PNG encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRGBA(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// Smooth cubic interpolation along piecewise control points
function evalSpline(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      const s = t * t * (3 - 2 * t);
      return y0 + (y1 - y0) * s;
    }
  }
  return pts[pts.length - 1][1];
}

// Car coordinate space: normalized x in [-1, 1] (left=front, right=rear),
// y in [-0.6, 0.6] (up is negative, down is positive, ground at y = 0.255)
const TOP_PROFILE = [
  [-0.86, 0.14],
  [-0.83, 0.04],
  [-0.75, -0.02],
  [-0.58, -0.055],
  [-0.36, -0.085], // base of windshield
  [-0.14, -0.235], // windshield top
  [0.10, -0.265],  // roof apex
  [0.36, -0.220],  // fastback slope
  [0.64, -0.105],  // rear deck
  [0.81, -0.075],  // ducktail spoiler
  [0.85, 0.02],
  [0.86, 0.13],
];

const BOTTOM_PROFILE = [
  [-0.86, 0.14],
  [-0.84, 0.215],  // front splitter
  [-0.72, 0.228],
  [-0.34, 0.228],
  [0.38, 0.228],
  [0.74, 0.222],
  [0.84, 0.195],   // rear diffuser
  [0.86, 0.13],
];

const FRONT_WHEEL = { cx: -0.515, cy: 0.195, rOuter: 0.142, rRim: 0.098, rWell: 0.166 };
const REAR_WHEEL = { cx: 0.505, cy: 0.195, rOuter: 0.148, rRim: 0.102, rWell: 0.172 };

function sampleCar(px, py) {
  // Map pixel to normalized car coordinates
  const nx = (px - WIDTH * 0.5) / (WIDTH * 0.45);
  const ny = (py - HEIGHT * 0.52) / (WIDTH * 0.45);

  // Check wheels first (they sit inside wheel wells)
  for (const w of [FRONT_WHEEL, REAR_WHEEL]) {
    const dx = nx - w.cx;
    const dy = ny - w.cy;
    const dist = Math.hypot(dx, dy);

    if (dist <= w.rOuter) {
      // Tire & Alloy Rim
      const angle = Math.atan2(dy, dx);
      if (dist >= w.rRim) {
        // Dark sculpted rubber tire sidewall
        const tireCurve = Math.sin(((dist - w.rRim) / (w.rOuter - w.rRim)) * Math.PI);
        const depth = 0.62 + 0.18 * tireCurve;
        const shade = 0.72 + 0.28 * (-dy / w.rOuter);
        const c = Math.round(28 * shade);
        return { r: c, g: c + 2, b: c + 5, a: 1, depth };
      } else {
        // Metallic alloy rim with 7 twin-spokes + brake caliper
        const normR = dist / w.rRim;
        const spokePattern = Math.abs(Math.cos(angle * 7.0));
        const isSpoke = spokePattern > 0.74 || normR < 0.26 || normR > 0.88;
        const depth = isSpoke
          ? 0.72 + 0.16 * (1.0 - Math.abs(normR - 0.5) * 0.6)
          : 0.46 + 0.08 * normR;

        if (isSpoke) {
          const sheen = 0.78 + 0.22 * (-dy / w.rRim);
          const hub = normR < 0.18 ? 0.55 : 1.0;
          return {
            r: Math.round(168 * sheen * hub),
            g: Math.round(174 * sheen * hub),
            b: Math.round(184 * sheen * hub),
            a: 1,
            depth,
          };
        } else {
          // Recessed brake disc & crimson caliper
          const isCaliper = angle > -1.0 && angle < 0.3 && normR > 0.48 && normR < 0.82;
          if (isCaliper) {
            return { r: 175, g: 34, b: 42, a: 1, depth: 0.54 };
          }
          return { r: 42, g: 46, b: 54, a: 1, depth };
        }
      }
    }
  }

  // Body silhouette bounds
  if (nx < -0.86 || nx > 0.86) {
    return { r: 0, g: 0, b: 0, a: 0, depth: 0 };
  }

  const yTop = evalSpline(nx, TOP_PROFILE);
  const yBot = evalSpline(nx, BOTTOM_PROFILE);
  if (ny < yTop || ny > yBot) {
    return { r: 0, g: 0, b: 0, a: 0, depth: 0 };
  }

  // Wheel arch cutouts (expose dark recessed arch around tires)
  for (const w of [FRONT_WHEEL, REAR_WHEEL]) {
    const dx = nx - w.cx;
    const dy = ny - w.cy;
    const dist = Math.hypot(dx, dy);
    if (dist < w.rWell && ny < w.cy + 0.06) {
      // Dark inner wheel well liner
      const wellDepth = 0.24 + 0.12 * smoothstep(w.rOuter, w.rWell, dist);
      return { r: 16, g: 18, b: 22, a: 1, depth: wellDepth };
    }
  }

  // Normalized vertical position within body [0=top, 1=bottom]
  const bodyH = Math.max(0.01, yBot - yTop);
  const v = clamp((ny - yTop) / bodyH, 0, 1);

  // Smooth C1/C2 3D sculptural surface depth across the car body:
  // Front/rear ends taper away; side beltline bulges closest to camera.
  const longTaper = Math.sqrt(clamp(1.0 - Math.pow(nx / 0.90, 4.0), 0.08, 1.0));
  const beltCenter = mix(0.46, 0.56, smoothstep(-0.4, 0.6, nx));
  const vertDome = Math.sin(clamp(v, 0.02, 0.98) * Math.PI);
  const shoulderRidge = Math.exp(-Math.pow((v - beltCenter) / 0.26, 2.0));

  // Front & rear fender muscular flares
  const fFlare = Math.exp(-Math.pow((nx - FRONT_WHEEL.cx) / 0.19, 2.0)) * smoothstep(0.1, 0.65, v);
  const rFlare = Math.exp(-Math.pow((nx - REAR_WHEEL.cx) / 0.21, 2.0)) * smoothstep(0.1, 0.65, v);

  // Side aero intake / door scallop between wheels
  const doorScallop =
    smoothstep(-0.30, -0.15, nx) *
    (1.0 - smoothstep(0.18, 0.34, nx)) *
    Math.exp(-Math.pow((v - 0.66) / 0.13, 2.0));

  // Greenhouse / side window mask
  const cabinLeft = -0.34;
  const cabinRight = 0.46;
  const cabinProgress = clamp((nx - cabinLeft) / (cabinRight - cabinLeft), 0, 1);
  const glassTop = yTop + 0.028;
  const glassBot = mix(-0.042, -0.068, cabinProgress);
  const isCabin =
    nx > cabinLeft &&
    nx < cabinRight &&
    ny > glassTop &&
    ny < glassBot &&
    !(nx > 0.02 && nx < 0.055); // B-pillar

  let depth =
    0.34 +
    0.34 * longTaper * (0.55 * vertDome + 0.45 * shoulderRidge) +
    0.15 * fFlare +
    0.17 * rFlare -
    0.11 * doorScallop;

  if (isCabin) {
    // Tinted glass is slightly recessed relative to roof & door shoulder
    const glassCurve = Math.sin(cabinProgress * Math.PI);
    depth = 0.42 + 0.14 * glassCurve - 0.06 * smoothstep(glassTop, glassBot, ny);
    const skyGrad = mix(46, 20, smoothstep(glassTop, glassBot, ny));
    return {
      r: Math.round(skyGrad * 0.92),
      g: Math.round(skyGrad * 1.02),
      b: Math.round(skyGrad * 1.18),
      a: 1,
      depth: clamp(depth, 0.18, 0.95),
    };
  }

  // Base paint: sleek metallic deep crimson-slate studio finish
  // Moderate contrast so relighting dramatically brings out highlights & colors
  let r = 132;
  let g = 34;
  let b = 46;

  // Subtle ambient studio top-to-bottom paint gradient
  const paintShade = 0.78 + 0.28 * (1.0 - v) + 0.10 * shoulderRidge - 0.14 * doorScallop;
  r *= paintShade;
  g *= paintShade;
  b *= paintShade;

  // Lower splitter / rocker / rear diffuser carbon trim
  if (ny > 0.188 || (nx > 0.72 && ny > 0.14)) {
    r = 32;
    g = 34;
    b = 40;
    depth -= 0.06;
  }

  // LED Headlight blade (front left)
  const inHeadlight =
    nx > -0.82 && nx < -0.66 &&
    Math.abs(ny - mix(0.045, 0.005, (nx + 0.82) / 0.16)) < 0.014;
  if (inHeadlight) {
    r = 228;
    g = 242;
    b = 255;
    depth += 0.02;
  }

  // LED Taillight bar (rear right)
  const inTaillight =
    nx > 0.76 && nx < 0.845 &&
    Math.abs(ny - mix(-0.02, -0.01, (nx - 0.76) / 0.085)) < 0.013;
  if (inTaillight) {
    r = 245;
    g = 48;
    b = 62;
    depth += 0.015;
  }

  // Door shutline seam
  if (Math.abs(nx - 0.24) < 0.003 && ny > glassBot && ny < 0.18) {
    r *= 0.6;
    g *= 0.6;
    b *= 0.6;
  }

  return {
    r: clamp(Math.round(r), 0, 255),
    g: clamp(Math.round(g), 0, 255),
    b: clamp(Math.round(b), 0, 255),
    a: 1,
    depth: clamp(depth, 0.15, 0.96),
  };
}

function sampleBackground(px, py) {
  const nx = (px - WIDTH * 0.5) / (WIDTH * 0.45);
  const ny = (py - HEIGHT * 0.52) / (WIDTH * 0.45);
  const horizonY = 0.225;

  // Grounded contact shadow directly beneath the car's undercarriage and tires
  const shadowCx = 0.0;
  const shadowCy = 0.275;
  const sdx = (nx - shadowCx) / 0.88;
  const sdy = (ny - shadowCy) / 0.075;
  const shadowDist = Math.hypot(sdx, sdy);
  const contactShadow = 1.0 - 0.78 * (1.0 - smoothstep(0.45, 1.15, shadowDist));

  // Extra tire contact darkness
  const frontTireShadow = Math.exp(-Math.pow((nx - FRONT_WHEEL.cx) / 0.14, 2.0) - Math.pow((ny - 0.315) / 0.032, 2.0));
  const rearTireShadow = Math.exp(-Math.pow((nx - REAR_WHEEL.cx) / 0.15, 2.0) - Math.pow((ny - 0.318) / 0.034, 2.0));
  const totalShadow = clamp(contactShadow * (1.0 - 0.55 * Math.max(frontTireShadow, rearTireShadow)), 0.12, 1.0);

  if (ny < horizonY) {
    // Upper architectural studio bay wall with vertical fluted/ribbed panels
    const ribWave = 0.5 + 0.5 * Math.sin(nx * 26.0);
    const ribRelief = 0.5 + 0.5 * Math.sin(nx * 26.0 - 0.4);
    const heightGrad = smoothstep(-0.62, horizonY, ny);
    const vignette = clamp(1.0 - 0.32 * (nx * nx), 0.55, 1.0);

    const base = mix(34, 52, heightGrad) * vignette * (0.86 + 0.22 * ribRelief);
    const horizonGlow = Math.exp(-Math.pow((ny - horizonY) / 0.09, 2.0)) * 14.0 * vignette;

    const r = clamp(Math.round(base * 0.94 + horizonGlow * 0.95), 0, 255);
    const g = clamp(Math.round(base * 0.98 + horizonGlow * 1.0), 0, 255);
    const b = clamp(Math.round(base * 1.10 + horizonGlow * 1.12), 0, 255);
    const depth = 0.14 + 0.04 * ribWave + 0.02 * heightGrad;

    return { r, g, b, depth };
  }

  // Polished dark concrete studio floor
  const floorT = clamp((ny - horizonY) / (0.60 - horizonY), 0, 1);
  const vignette = clamp(1.0 - 0.28 * (nx * nx), 0.55, 1.0);
  const horizonSeam = smoothstep(horizonY, horizonY + 0.012, ny);

  // Subtle floor concrete texture + faint car reflection on polished floor
  const concreteGrain = 0.96 + 0.04 * Math.sin(nx * 95.0 + ny * 140.0);
  const reflMask =
    Math.exp(-Math.pow(nx / 0.65, 2.0)) *
    Math.exp(-Math.pow((ny - 0.36) / 0.13, 2.0));

  const floorBase = mix(36, 22, floorT) * vignette * concreteGrain * (0.65 + 0.35 * horizonSeam);
  const r = clamp(Math.round((floorBase * 0.95 + reflMask * 16.0) * totalShadow), 0, 255);
  const g = clamp(Math.round((floorBase * 0.99 + reflMask * 8.0) * totalShadow), 0, 255);
  const b = clamp(Math.round((floorBase * 1.08 + reflMask * 12.0) * totalShadow), 0, 255);
  const depth = mix(0.18, 0.46, Math.pow(floorT, 0.85));

  return { r, g, b, depth };
}

function main() {
  const colorBuf = Buffer.alloc(WIDTH * HEIGHT * 4);
  const depthBuf = Buffer.alloc(WIDTH * HEIGHT * 4);
  const maskBuf = Buffer.alloc(WIDTH * HEIGHT * 4);
  const subjectDepthBuf = Buffer.alloc(WIDTH * HEIGHT * 4);

  const rawCarDepth = new Float32Array(WIDTH * HEIGHT);
  const carCov = new Uint8Array(WIDTH * HEIGHT);
  let minCarDepth = Infinity;
  let maxCarDepth = -Infinity;

  // 2x2 SSAA for smooth cutout edges, studio background composite, and silky depth anti-aliasing
  const offsets = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];

  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let dSum = 0;
      let mSum = 0;
      let carDSum = 0;
      let carSamples = 0;

      for (let s = 0; s < 4; s++) {
        const sx = x + offsets[s][0];
        const sy = y + offsets[s][1];
        const car = sampleCar(sx, sy);
        if (car.a > 0) {
          rSum += car.r;
          gSum += car.g;
          bSum += car.b;
          // Remap car subject depth into [0.50 .. 0.96] so it sits cleanly in front of wall & floor
          const carDepth = clamp(0.50 + car.depth * 0.46, 0.50, 0.96);
          dSum += carDepth;
          mSum += 1.0;
          carDSum += car.depth;
          carSamples++;
        } else {
          const bg = sampleBackground(sx, sy);
          rSum += bg.r;
          gSum += bg.g;
          bSum += bg.b;
          dSum += bg.depth;
        }
      }

      const pIdx = y * WIDTH + x;
      if (carSamples > 0) {
        const avgCarD = carDSum / carSamples;
        rawCarDepth[pIdx] = avgCarD;
        carCov[pIdx] = 1;
        if (avgCarD < minCarDepth) minCarDepth = avgCarD;
        if (avgCarD > maxCarDepth) maxCarDepth = avgCarD;
      }

      const idx = pIdx * 4;
      colorBuf[idx] = clamp(Math.round(rSum * 0.25), 0, 255);
      colorBuf[idx + 1] = clamp(Math.round(gSum * 0.25), 0, 255);
      colorBuf[idx + 2] = clamp(Math.round(bSum * 0.25), 0, 255);
      colorBuf[idx + 3] = 255;

      const dVal = clamp(Math.round(dSum * 0.25 * 255), 0, 255);
      depthBuf[idx] = dVal;
      depthBuf[idx + 1] = dVal;
      depthBuf[idx + 2] = dVal;
      depthBuf[idx + 3] = 255;

      const mVal = clamp(Math.round(mSum * 0.25 * 255), 0, 255);
      maskBuf[idx] = mVal;
      maskBuf[idx + 1] = mVal;
      maskBuf[idx + 2] = mVal;
      maskBuf[idx + 3] = 255;
    }
  }

  // Normalize subject depth strictly to [0.0 .. 1.0]
  const depthSpan = Math.max(0.0001, maxCarDepth - minCarDepth);
  let normDepth = new Float32Array(WIDTH * HEIGHT);
  let filled = new Uint8Array(carCov);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    if (filled[i]) {
      normDepth[i] = clamp((rawCarDepth[i] - minCarDepth) / depthSpan, 0, 1);
    }
  }

  // 6-iteration 4-neighbor border dilation so Sobel normal sampling near subject edges stays clean
  for (let iter = 0; iter < 6; iter++) {
    const nextDepth = new Float32Array(normDepth);
    const nextFilled = new Uint8Array(filled);
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const i = y * WIDTH + x;
        if (filled[i]) continue;
        let sum = 0;
        let cnt = 0;
        if (x > 0 && filled[i - 1]) { sum += normDepth[i - 1]; cnt++; }
        if (x < WIDTH - 1 && filled[i + 1]) { sum += normDepth[i + 1]; cnt++; }
        if (y > 0 && filled[i - WIDTH]) { sum += normDepth[i - WIDTH]; cnt++; }
        if (y < HEIGHT - 1 && filled[i + WIDTH]) { sum += normDepth[i + WIDTH]; cnt++; }
        if (cnt > 0) {
          nextDepth[i] = sum / cnt;
          nextFilled[i] = 1;
        }
      }
    }
    normDepth = nextDepth;
    filled = nextFilled;
  }

  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const v = filled[i] ? clamp(Math.round(normDepth[i] * 255), 0, 255) : 0;
    const idx = i * 4;
    subjectDepthBuf[idx] = v;
    subjectDepthBuf[idx + 1] = v;
    subjectDepthBuf[idx + 2] = v;
    subjectDepthBuf[idx + 3] = 255;
  }

  const outDir = path.resolve('public/samples');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'sample-car.png'), encodePngRGBA(WIDTH, HEIGHT, colorBuf));
  fs.writeFileSync(path.join(outDir, 'sample-car-depth.png'), encodePngRGBA(WIDTH, HEIGHT, depthBuf));
  fs.writeFileSync(path.join(outDir, 'sample-car-mask.png'), encodePngRGBA(WIDTH, HEIGHT, maskBuf));
  fs.writeFileSync(
    path.join(outDir, 'sample-car-subject-depth.png'),
    encodePngRGBA(WIDTH, HEIGHT, subjectDepthBuf),
  );
  console.log(
    'Generated sample-car.png, sample-car-depth.png, sample-car-mask.png, and sample-car-subject-depth.png in public/samples/',
  );
}

main();
