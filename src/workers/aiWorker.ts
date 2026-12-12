import { env, pipeline, RawImage } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;

export type AITask = 'depth' | 'subject';
export type AIBackend = 'webgpu' | 'wasm';

interface WorkerRequest {
  id: number;
  type: 'estimate-depth' | 'separate-subject';
  rgbaBuffer: ArrayBuffer;
  width: number;
  height: number;
}

interface ProgressInfo {
  status?: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
}

const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small-ONNX';
const SUBJECT_MODEL = 'onnx-community/ormbg-ONNX';

let depthPipelinePromise: Promise<{ pipe: unknown; backend: AIBackend }> | null = null;
let subjectPipelinePromise: Promise<{ pipe: unknown; backend: AIBackend }> | null = null;

async function detectWebGPU(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function createProgressTracker(id: number, task: AITask) {
  const fileTotals = new Map<string, { loaded: number; total: number }>();

  return (info: ProgressInfo) => {
    const status = info.status ?? '';
    if (status === 'progress' && info.file) {
      const loaded = info.loaded ?? 0;
      const total = info.total ?? 0;
      fileTotals.set(info.file, { loaded, total });

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileTotals.values()) {
        if (entry.total > 0) {
          sumLoaded += entry.loaded;
          sumTotal += entry.total;
        }
      }

      const percent =
        sumTotal > 0
          ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100))
          : info.progress !== undefined
            ? Math.min(99, Math.round(info.progress))
            : null;

      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'downloading',
        percent,
        message:
          task === 'depth'
            ? 'Downloading Depth Anything v2...'
            : 'Downloading Subject Matting model...',
      });
    } else if (status === 'initiate' || status === 'download') {
      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'downloading',
        percent: null,
        message:
          task === 'depth'
            ? 'Fetching Depth Anything v2 weights...'
            : 'Fetching Subject Matting weights...',
      });
    } else if (status === 'ready') {
      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'loading',
        percent: null,
        message: 'Initializing ONNX runtime...',
      });
    }
  };
}

async function loadPipelineWithFallback(
  taskName: 'depth-estimation' | 'background-removal',
  modelId: string,
  onProgress: (info: ProgressInfo) => void,
): Promise<{ pipe: unknown; backend: AIBackend }> {
  const hasWebGPU = await detectWebGPU();
  const attempts: Array<{ device: AIBackend; dtype: 'fp16' | 'q8' | 'fp32' }> = hasWebGPU
    ? [
        { device: 'webgpu', dtype: 'fp16' },
        { device: 'webgpu', dtype: 'q8' },
        { device: 'wasm', dtype: 'q8' },
      ]
    : [
        { device: 'wasm', dtype: 'q8' },
        { device: 'wasm', dtype: 'fp32' },
      ];

  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      const pipe = await (pipeline as Function)(taskName, modelId, {
        device: attempt.device,
        dtype: attempt.dtype,
        progress_callback: onProgress,
      });
      return { pipe, backend: attempt.device };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function getDepthPipeline(id: number): Promise<{ pipe: unknown; backend: AIBackend }> {
  if (!depthPipelinePromise) {
    const tracker = createProgressTracker(id, 'depth');
    depthPipelinePromise = loadPipelineWithFallback('depth-estimation', DEPTH_MODEL, tracker).catch(
      (err) => {
        depthPipelinePromise = null;
        throw err;
      },
    );
  }
  return depthPipelinePromise;
}

function getSubjectPipeline(id: number): Promise<{ pipe: unknown; backend: AIBackend }> {
  if (!subjectPipelinePromise) {
    const tracker = createProgressTracker(id, 'subject');
    subjectPipelinePromise = loadPipelineWithFallback(
      'background-removal',
      SUBJECT_MODEL,
      tracker,
    ).catch((err) => {
      subjectPipelinePromise = null;
      throw err;
    });
  }
  return subjectPipelinePromise;
}

function rawImageToGrayRgba(img: RawImage, useAlphaIfRgba: boolean): {
  buffer: ArrayBuffer;
  width: number;
  height: number;
} {
  const w = img.width;
  const h = img.height;
  const ch = img.channels;
  const src = img.data;
  const out = new Uint8ClampedArray(w * h * 4);
  const total = w * h;

  if (ch === 1) {
    for (let i = 0; i < total; i++) {
      const v = src[i];
      const o = i * 4;
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
  } else if (ch === 4 && useAlphaIfRgba) {
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const v = src[o + 3];
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
  } else {
    for (let i = 0; i < total; i++) {
      const s = i * ch;
      const v = Math.round(0.299 * src[s] + 0.587 * src[s + 1] + 0.114 * src[s + 2]);
      const o = i * 4;
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
  }

  return { buffer: out.buffer, width: w, height: h };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, rgbaBuffer, width, height } = event.data;
  const task: AITask = type === 'estimate-depth' ? 'depth' : 'subject';

  try {
    const rawImg = new RawImage(new Uint8ClampedArray(rgbaBuffer), width, height, 4);

    if (type === 'estimate-depth') {
      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'loading',
        percent: null,
        message: 'Preparing Depth Anything v2...',
      });

      const { pipe, backend } = await getDepthPipeline(id);

      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'inferring',
        percent: null,
        backend,
        message: `Estimating 3D depth (${backend.toUpperCase()})...`,
      });

      const result = await (pipe as (img: RawImage) => Promise<unknown>)(rawImg);
      const first = Array.isArray(result) ? result[0] : result;
      const depthImg = (first as { depth: RawImage }).depth;
      const packed = rawImageToGrayRgba(depthImg, false);

      (self as unknown as Worker).postMessage(
        {
          id,
          type: 'result',
          task,
          backend,
          rgbaBuffer: packed.buffer,
          width: packed.width,
          height: packed.height,
        },
        [packed.buffer],
      );
    } else {
      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'loading',
        percent: null,
        message: 'Preparing Subject Matting...',
      });

      const { pipe, backend } = await getSubjectPipeline(id);

      self.postMessage({
        id,
        type: 'progress',
        task,
        stage: 'inferring',
        percent: null,
        backend,
        message: `Separating subject (${backend.toUpperCase()})...`,
      });

      const result = await (pipe as (img: RawImage) => Promise<unknown>)(rawImg);
      const maskImg = (Array.isArray(result) ? result[0] : result) as RawImage;
      const packed = rawImageToGrayRgba(maskImg, true);

      (self as unknown as Worker).postMessage(
        {
          id,
          type: 'result',
          task,
          backend,
          rgbaBuffer: packed.buffer,
          width: packed.width,
          height: packed.height,
        },
        [packed.buffer],
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({
      id,
      type: 'error',
      task,
      message,
    });
  }
};
