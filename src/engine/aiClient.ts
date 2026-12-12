import type { AIBackend, AITask } from '../workers/aiWorker';

export type { AIBackend, AITask };

export interface AIProgressState {
  active: boolean;
  task: AITask;
  stage: 'downloading' | 'loading' | 'inferring';
  percent: number | null;
  message: string;
  backend?: AIBackend;
}

interface WorkerResponse {
  id: number;
  type: 'progress' | 'result' | 'error';
  task: AITask;
  stage?: 'downloading' | 'loading' | 'inferring';
  percent?: number | null;
  message?: string;
  backend?: AIBackend;
  rgbaBuffer?: ArrayBuffer;
  width?: number;
  height?: number;
}

interface PendingJob {
  resolve: (res: { url: string; backend: AIBackend }) => void;
  reject: (err: Error) => void;
  onProgress: (state: AIProgressState) => void;
}

let workerInstance: Worker | null = null;
let nextJobId = 1;
const pendingJobs = new Map<number, PendingJob>();

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/aiWorker.ts', import.meta.url), {
      type: 'module',
    });

    workerInstance.onmessage = async (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const job = pendingJobs.get(msg.id);
      if (!job) return;

      if (msg.type === 'progress') {
        job.onProgress({
          active: true,
          task: msg.task,
          stage: msg.stage ?? 'loading',
          percent: msg.percent ?? null,
          message: msg.message ?? 'Processing...',
          backend: msg.backend,
        });
        return;
      }

      if (msg.type === 'error') {
        pendingJobs.delete(msg.id);
        job.reject(new Error(msg.message || 'AI inference failed'));
        return;
      }

      if (msg.type === 'result' && msg.rgbaBuffer && msg.width && msg.height) {
        pendingJobs.delete(msg.id);
        try {
          const url = await rgbaBufferToPngUrl(msg.rgbaBuffer, msg.width, msg.height);
          job.resolve({ url, backend: msg.backend ?? 'wasm' });
        } catch (err) {
          job.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    workerInstance.onerror = (err) => {
      const error = new Error(err.message || 'AI worker crashed');
      for (const [id, job] of pendingJobs.entries()) {
        pendingJobs.delete(id);
        job.reject(error);
      }
      workerInstance = null;
    };
  }
  return workerInstance;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for AI processing'));
    img.src = url;
  });
}

async function imageUrlToRgbaPayload(
  url: string,
  maxDim = 1024,
): Promise<{ buffer: ArrayBuffer; width: number; height: number }> {
  const img = await loadImage(url);
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create 2D canvas context');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const copy = new Uint8ClampedArray(imgData.data);
  return { buffer: copy.buffer, width, height };
}

function rgbaBufferToPngUrl(
  buffer: ArrayBuffer,
  width: number,
  height: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Could not create 2D canvas context'));
      return;
    }
    const imgData = new ImageData(new Uint8ClampedArray(buffer), width, height);
    ctx.putImageData(imgData, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode AI output PNG'));
        return;
      }
      resolve(URL.createObjectURL(blob));
    }, 'image/png');
  });
}

async function dispatchJob(
  type: 'estimate-depth' | 'separate-subject',
  task: AITask,
  imageUrl: string,
  onProgress: (state: AIProgressState) => void,
): Promise<{ url: string; backend: AIBackend }> {
  onProgress({
    active: true,
    task,
    stage: 'loading',
    percent: null,
    message: 'Preparing image...',
  });

  const payload = await imageUrlToRgbaPayload(imageUrl, 1024);
  const worker = getWorker();
  const id = nextJobId++;

  return new Promise((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, onProgress });
    worker.postMessage(
      {
        id,
        type,
        rgbaBuffer: payload.buffer,
        width: payload.width,
        height: payload.height,
      },
      [payload.buffer],
    );
  });
}

export function runDepthEstimation(
  imageUrl: string,
  onProgress: (state: AIProgressState) => void,
): Promise<{ url: string; backend: AIBackend }> {
  return dispatchJob('estimate-depth', 'depth', imageUrl, onProgress);
}

export function runSubjectSeparation(
  imageUrl: string,
  onProgress: (state: AIProgressState) => void,
): Promise<{ url: string; backend: AIBackend }> {
  return dispatchJob('separate-subject', 'subject', imageUrl, onProgress);
}
