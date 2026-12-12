import { useState } from 'react';
import { Download, Image as ImageIcon, Layers, Loader2, X } from 'lucide-react';

export interface ExportOptions {
  mode: 'composite' | 'subject-transparent';
  format: 'png' | 'jpg';
  jpgQuality: number;
}

interface ExportModalProps {
  open: boolean;
  imageName: string;
  imgSize: { width: number; height: number };
  hasBgPlate: boolean;
  onClose: () => void;
  onExport: (options: ExportOptions) => Promise<void>;
}

export function ExportModal({
  open,
  imageName,
  imgSize,
  hasBgPlate,
  onClose,
  onExport,
}: ExportModalProps) {
  const [mode, setMode] = useState<'composite' | 'subject-transparent'>('composite');
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [jpgQuality, setJpgQuality] = useState(0.92);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const effectiveFormat = mode === 'subject-transparent' ? 'png' : format;

  const handleSubmit = async () => {
    setError(null);
    setExporting(true);
    try {
      await onExport({
        mode,
        format: effectiveFormat,
        jpgQuality,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#141414]/80 flex items-center justify-center p-4 lowercase font-normal">
      <div className="w-full max-w-md bg-[var(--surface)] text-[var(--ink)] border border-[var(--ink)] overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--ink)] flex items-center justify-between">
          <div className="inline-flex items-center gap-2 px-2 py-0.5 border border-[var(--ink)] text-[12px]">
            <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>export full-resolution image</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="p-1 border border-transparent hover:border-[var(--ink)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4">
          <div className="flex items-center justify-between text-[11px] px-3 py-2 border border-[var(--ink)]">
            <span className="truncate max-w-[200px]" title={imageName.toLowerCase()}>
              {imageName.toLowerCase()}
            </span>
            <span className="tabular-nums">
              {imgSize.width} × {imgSize.height} px
            </span>
          </div>

          {/* Export Mode Cards */}
          <div className="space-y-1.5">
            <span className="text-[11px] text-[var(--ink-muted)]">export mode</span>
            <div className="border border-[var(--ink)] divide-y divide-[var(--ink)]">
              <button
                type="button"
                onClick={() => setMode('composite')}
                className={`w-full p-3 text-left transition-colors cursor-pointer flex items-start gap-3 ${
                  mode === 'composite'
                    ? 'bg-[var(--ink)] text-[var(--surface)]'
                    : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <ImageIcon className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.5} />
                <div className="space-y-1">
                  <div className="text-[12px]">full composite</div>
                  <div className="text-[11px] opacity-75">
                    {hasBgPlate
                      ? 'relit subject composited over your custom background plate.'
                      : 'complete relit scene with current subject/background lighting.'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('subject-transparent')}
                className={`w-full p-3 text-left transition-colors cursor-pointer flex items-start gap-3 ${
                  mode === 'subject-transparent'
                    ? 'bg-[var(--ink)] text-[var(--surface)]'
                    : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <Layers className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={1.5} />
                <div className="space-y-1">
                  <div className="text-[12px]">relit subject only (transparent png)</div>
                  <div className="text-[11px] opacity-75">
                    isolated subject with clean feathered alpha edges, ready for compositing.
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Format Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[var(--ink-muted)]">file format</span>
              {mode === 'subject-transparent' && (
                <span>png required for transparency</span>
              )}
            </div>
            <div className="grid grid-cols-2 border border-[var(--ink)] divide-x divide-[var(--ink)]">
              {(['png', 'jpg'] as const).map((fmt) => {
                const disabled = mode === 'subject-transparent' && fmt === 'jpg';
                const active = effectiveFormat === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    disabled={disabled}
                    onClick={() => setFormat(fmt)}
                    className={`py-1.5 text-[11.5px] transition-colors ${
                      disabled
                        ? 'opacity-35 cursor-not-allowed'
                        : active
                          ? 'bg-[var(--ink)] text-[var(--surface)] cursor-pointer'
                          : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)] cursor-pointer'
                    }`}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* JPG Quality Slider */}
          {effectiveFormat === 'jpg' && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span>jpeg quality</span>
                <span className="tabular-nums">{Math.round(jpgQuality * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1}
                step={0.01}
                value={jpgQuality}
                onChange={(e) => setJpgQuality(parseFloat(e.target.value))}
                className="studio-slider"
              />
            </div>
          )}

          {error && (
            <div className="p-2.5 bg-[var(--ink)] text-[var(--surface)] text-[11px]">
              {error.toLowerCase()}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--ink)] grid grid-cols-2 divide-x divide-[var(--ink)]">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="py-2.5 text-[12px] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={exporting}
            className="flex items-center justify-center gap-1.5 py-2.5 bg-[var(--ink)] text-[var(--surface)] hover:opacity-90 text-[12px] transition-opacity cursor-pointer disabled:opacity-60"
          >
            {exporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                rendering...
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                export {effectiveFormat}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
