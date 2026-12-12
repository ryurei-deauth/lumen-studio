import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, UploadCloud, X } from 'lucide-react';
import type { AIProgressState } from '../engine/aiClient';
import { RelightEngine, computeImageRect } from '../engine/RelightEngine';
import { LightGizmo } from './LightGizmo';
import type { LightConfig, MaskSettings, MaterialSettings, ViewMode } from '../types/studio';

interface RelightViewportProps {
  colorUrl: string;
  depthUrl: string | null;
  subjectDepthUrl: string | null;
  maskUrl: string | null;
  bgPlateUrl: string | null;
  useFallbackDepthOnColorLoad: boolean;
  useFallbackMaskOnColorLoad: boolean;
  lights: LightConfig[];
  selectedLightId: string;
  onSelectLight: (id: string) => void;
  onUpdateLight: (id: string, patch: Partial<LightConfig>) => void;
  material: MaterialSettings;
  mask: MaskSettings;
  viewMode: ViewMode;
  showGizmos: boolean;
  panX: number;
  panY: number;
  zoom: number;
  onPanZoomChange: (panX: number, panY: number, zoom: number) => void;
  onDropImageFile: (file: File) => void;
  onColorMeta?: (meta: { detectedTransparent: boolean }) => void;
  onImageDimensionsChange?: (dims: { width: number; height: number }) => void;
  onEngineReady?: (engine: RelightEngine | null) => void;
  aiProgress: AIProgressState | null;
  aiError: string | null;
  onDismissAiError: () => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function RelightViewport({
  colorUrl,
  depthUrl,
  subjectDepthUrl,
  maskUrl,
  bgPlateUrl,
  useFallbackDepthOnColorLoad,
  useFallbackMaskOnColorLoad,
  lights,
  selectedLightId,
  onSelectLight,
  onUpdateLight,
  material,
  mask,
  viewMode,
  showGizmos,
  panX,
  panY,
  zoom,
  onPanZoomChange,
  onDropImageFile,
  onColorMeta,
  onImageDimensionsChange,
  onEngineReady,
  aiProgress,
  aiError,
  onDismissAiError,
}: RelightViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RelightEngine | null>(null);

  const [vpSize, setVpSize] = useState({ width: 1, height: 1 });
  const [imgSize, setImgSize] = useState({ width: 1200, height: 720 });
  const [panning, setPanning] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const panStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    panX: number;
    panY: number;
  } | null>(null);

  // Initialize Three.js engine once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new RelightEngine(el);
    engineRef.current = engine;
    onEngineReady?.(engine);

    const updateSize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      setVpSize({ width: w, height: h });
      engine.resize(w, h);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);

    return () => {
      ro.disconnect();
      onEngineReady?.(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, [onEngineReady]);

  // Load color texture when colorUrl changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !colorUrl) return;
    let cancelled = false;

    engine
      .setColorTexture(colorUrl, {
        generateFallbackDepth: useFallbackDepthOnColorLoad,
        generateFallbackMask: useFallbackMaskOnColorLoad,
      })
      .then((meta) => {
        if (!cancelled) {
          const dims = { width: meta.width, height: meta.height };
          setImgSize(dims);
          onImageDimensionsChange?.(dims);
          onColorMeta?.({ detectedTransparent: meta.detectedTransparent });
        }
      })
      .catch((err) => {
        console.error('Failed to load color texture:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [
    colorUrl,
    useFallbackDepthOnColorLoad,
    useFallbackMaskOnColorLoad,
    onColorMeta,
    onImageDimensionsChange,
  ]);

  // Load depth texture when depthUrl changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !depthUrl) return;
    let cancelled = false;

    engine.setDepthTexture(depthUrl).catch((err) => {
      if (!cancelled) {
        console.error('Failed to load depth texture:', err);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [depthUrl]);

  // Load dedicated subject depth texture when subjectDepthUrl changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let cancelled = false;

    engine.setSubjectDepthTexture(subjectDepthUrl).catch((err) => {
      if (!cancelled) {
        console.error('Failed to load subject depth texture:', err);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [subjectDepthUrl]);

  // Load mask texture when maskUrl changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !maskUrl) return;
    let cancelled = false;

    engine.setMaskTexture(maskUrl).catch((err) => {
      if (!cancelled) {
        console.error('Failed to load mask texture:', err);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [maskUrl]);

  // Load or clear custom background plate
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    let cancelled = false;

    engine.setBackgroundPlate(bgPlateUrl).catch((err) => {
      if (!cancelled) {
        console.error('Failed to load background plate:', err);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [bgPlateUrl]);

  // Push shader uniforms & quad transform whenever state changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.updateState({
      lights,
      material,
      mask,
      viewMode,
      panX,
      panY,
      zoom,
    });
  }, [lights, material, mask, viewMode, panX, panY, zoom, vpSize, imgSize]);

  const rect = computeImageRect(
    vpSize.width,
    vpSize.height,
    imgSize.width,
    imgSize.height,
    panX,
    panY,
    zoom,
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    setPanning(true);
    panStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      panX,
      panY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.pointerX;
    const dy = e.clientY - panStartRef.current.pointerY;
    onPanZoomChange(panStartRef.current.panX + dx, panStartRef.current.panY + dy, zoom);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panning) return;
    setPanning(false);
    panStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;

    const bounds = el.getBoundingClientRect();
    const cx = e.clientX - bounds.left - vpSize.width * 0.5;
    const cy = e.clientY - bounds.top - vpSize.height * 0.5;

    const factor = Math.exp(-e.deltaY * 0.0014);
    const nextZoom = clamp(zoom * factor, 0.2, 6.0);
    const ratio = nextZoom / zoom;

    const nextPanX = cx - (cx - panX) * ratio;
    const nextPanY = cy - (cy - panY) * ratio;
    onPanZoomChange(nextPanX, nextPanY, nextZoom);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onDropImageFile(file);
    }
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex-1 h-full overflow-hidden studio-viewport-grid ${
        panning ? 'cursor-grabbing' : 'cursor-default'
      }`}
    >
      {/* Exact-aligned transparency checkerboard behind subject */}
      {rect.width > 0 && rect.height > 0 && (
        <div
          style={{
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
          className="absolute studio-checkerboard border border-white/15 pointer-events-none"
        />
      )}

      {/* Three.js WebGL canvas host */}
      <div ref={containerRef} className="absolute inset-0 z-10 pointer-events-none" />

      {/* Draggable 3D light gizmos */}
      {showGizmos &&
        lights.map((light) => (
          <LightGizmo
            key={light.id}
            light={light}
            rect={rect}
            selected={light.id === selectedLightId}
            onSelect={() => onSelectLight(light.id)}
            onChange={(patch) => onUpdateLight(light.id, patch)}
          />
        ))}

      {/* Drag-and-drop overlay */}
      {dragOver && (
        <div className="absolute inset-4 z-30 border border-dashed border-[#F7CD15] bg-[#1A1A1A]/95 flex flex-col items-center justify-center gap-3 pointer-events-none lowercase">
          <div className="w-10 h-10 border border-[#F7CD15] flex items-center justify-center">
            <UploadCloud className="w-5 h-5 text-[#F7CD15]" strokeWidth={1.5} />
          </div>
          <p className="text-[13px] text-[#f2f2ee]">drop photo or png cutout to relight</p>
          <p className="text-[11px] text-[#f2f2ee]/60">supports transparent png, jpg, and webp</p>
        </div>
      )}

      {/* Floating AI Progress Box */}
      {aiProgress?.active && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 min-w-[260px] max-w-sm px-3 py-2 bg-[var(--surface)] text-[var(--ink)] border border-[var(--ink)] flex items-center gap-2.5 pointer-events-none lowercase">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={1.5} />
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate">{aiProgress.message.toLowerCase()}</span>
              <span className="tabular-nums shrink-0 opacity-75">
                {aiProgress.percent !== null
                  ? `${aiProgress.percent}%`
                  : aiProgress.backend?.toLowerCase() ?? ''}
              </span>
            </div>
            {aiProgress.percent !== null && (
              <div className="h-[2px] w-full bg-[var(--ink)]/20 overflow-hidden">
                <div
                  className="h-full bg-[var(--ink)] transition-all duration-150"
                  style={{ width: `${aiProgress.percent}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dismissible AI Error Box */}
      {aiError && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-md px-3 py-2 bg-[#141414] text-[#F7CD15] border border-[#F7CD15] flex items-center gap-2.5 text-[11px] lowercase">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
          <span className="flex-1">{aiError.toLowerCase()}</span>
          <button
            type="button"
            onClick={onDismissAiError}
            className="p-0.5 hover:opacity-70 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      )}

      {/* Bottom-left subtle interaction hint */}
      <div className="absolute left-3 bottom-3 z-20 px-2.5 py-1 bg-[#141414] border border-white/20 text-[11px] text-[#e8e8e4] pointer-events-none lowercase">
        drag lights to move · scroll over light for z-height · drag canvas to pan · scroll to zoom
      </div>
    </div>
  );
}
