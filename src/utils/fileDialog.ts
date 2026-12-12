export interface OpenedImage {
  url: string;
  name: string;
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function getMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/png';
}

function getFileName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export async function openImageFile(title: string): Promise<OpenedImage | null> {
  if (isTauriRuntime()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { readFile } = await import('@tauri-apps/plugin-fs');

    const selected = await open({
      title,
      multiple: false,
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'webp'],
        },
      ],
    });

    if (!selected || Array.isArray(selected)) {
      return null;
    }

    const bytes = await readFile(selected);
    const mime = getMimeFromPath(selected);
    const blob = new Blob([bytes], { type: mime });
    return {
      url: URL.createObjectURL(blob),
      name: getFileName(selected),
    };
  }

  return new Promise<OpenedImage | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp';

    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      resolve({
        url: URL.createObjectURL(file),
        name: file.name,
      });
    };

    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function fileToObjectUrl(file: File): OpenedImage {
  return {
    url: URL.createObjectURL(file),
    name: file.name,
  };
}

export async function encodeRgbaToImageBytes(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  format: 'png' | 'jpg',
  jpgQuality = 0.92,
): Promise<Uint8Array> {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) {
    throw new Error('Could not create 2D canvas context for export');
  }
  const safeRgba = new Uint8ClampedArray(rgba);
  srcCtx.putImageData(new ImageData(safeRgba, width, height), 0, 0);

  let targetCanvas = srcCanvas;
  if (format === 'jpg') {
    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = width;
    bgCanvas.height = height;
    const bgCtx = bgCanvas.getContext('2d');
    if (!bgCtx) {
      throw new Error('Could not create 2D background canvas for JPG export');
    }
    bgCtx.fillStyle = '#0c0d10';
    bgCtx.fillRect(0, 0, width, height);
    bgCtx.drawImage(srcCanvas, 0, 0);
    targetCanvas = bgCanvas;
  }

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    targetCanvas.toBlob(
      (b) => {
        if (!b) reject(new Error('Failed to encode exported image'));
        else resolve(b);
      },
      mime,
      format === 'jpg' ? jpgQuality : undefined,
    );
  });

  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

export async function saveImageFile(
  bytes: Uint8Array,
  defaultName: string,
  format: 'png' | 'jpg',
): Promise<string | null> {
  if (isTauriRuntime()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');

    const targetPath = await save({
      title: 'Export Relit Image',
      defaultPath: defaultName,
      filters: [
        format === 'png'
          ? { name: 'PNG Image', extensions: ['png'] }
          : { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] },
      ],
    });

    if (!targetPath) {
      return null;
    }

    await writeFile(targetPath, bytes);
    return targetPath;
  }

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return defaultName;
}
