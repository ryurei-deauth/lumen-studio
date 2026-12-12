import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { ExportModal, type ExportOptions } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { RelightViewport } from './components/RelightViewport';
import { TopBar } from './components/TopBar';
import type { RelightEngine } from './engine/RelightEngine';
import {
  runDepthEstimation,
  runSubjectSeparation,
  type AIBackend,
  type AIProgressState,
  type AITask,
} from './engine/aiClient';
import {
  DEFAULT_LIGHTS,
  DEFAULT_MASK,
  DEFAULT_MATERIAL,
  type LightConfig,
  type MaskSettings,
  type MaterialSettings,
  type StudioPreset,
  type ViewMode,
} from './types/studio';
import { sampleBackgroundLighting } from './utils/colorMatch';
import {
  encodeRgbaToImageBytes,
  fileToObjectUrl,
  openImageFile,
  saveImageFile,
} from './utils/fileDialog';

const SAMPLE_COLOR_URL = '/samples/sample-car.png';
const SAMPLE_DEPTH_URL = '/samples/sample-car-depth.png';
const SAMPLE_SUBJECT_DEPTH_URL = '/samples/sample-car-subject-depth.png';
const SAMPLE_MASK_URL = '/samples/sample-car-mask.png';

function cloneDefaultLights(): LightConfig[] {
  return DEFAULT_LIGHTS.map((l) => ({ ...l }));
}

function getBaseFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function App() {
  const [colorUrl, setColorUrl] = useState<string>(SAMPLE_COLOR_URL);
  const [depthUrl, setDepthUrl] = useState<string | null>(SAMPLE_DEPTH_URL);
  const [subjectDepthUrl, setSubjectDepthUrl] = useState<string | null>(SAMPLE_SUBJECT_DEPTH_URL);
  const [maskUrl, setMaskUrl] = useState<string | null>(SAMPLE_MASK_URL);
  const [bgPlateUrl, setBgPlateUrl] = useState<string | null>(null);
  const [bgPlateName, setBgPlateName] = useState<string | null>(null);
  const [matchedSwatches, setMatchedSwatches] = useState<string[]>([]);

  const [useFallbackDepthOnColorLoad, setUseFallbackDepthOnColorLoad] = useState(false);
  const [useFallbackMaskOnColorLoad, setUseFallbackMaskOnColorLoad] = useState(false);

  const [imageName, setImageName] = useState('sample-car.png');
  const [depthMapName, setDepthMapName] = useState('sample-car-depth.png');
  const [subjectDepthMapName, setSubjectDepthMapName] = useState('sample-car-subject-depth.png');
  const [maskMapName, setMaskMapName] = useState('sample-car-mask.png');
  const [maskSourceLabel, setMaskSourceLabel] = useState('Sample Mask');
  const [imgDims, setImgDims] = useState({ width: 1200, height: 720 });

  const [lights, setLights] = useState<LightConfig[]>(cloneDefaultLights);
  const [selectedLightId, setSelectedLightId] = useState<string>('L1');
  const [material, setMaterial] = useState<MaterialSettings>({ ...DEFAULT_MATERIAL });
  const [mask, setMask] = useState<MaskSettings>({ ...DEFAULT_MASK });
  const [activePresetId, setActivePresetId] = useState<string | null>('studio-key-rim');
  const [viewMode, setViewMode] = useState<ViewMode>('relit');
  const [showGizmos, setShowGizmos] = useState(true);

  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [zoom, setZoom] = useState(1);

  const [aiProgress, setAiProgress] = useState<AIProgressState | null>(null);
  const [aiBusyTask, setAiBusyTask] = useState<AITask | null>(null);
  const [aiBackend, setAiBackend] = useState<AIBackend | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<'black' | 'yellow' | 'paper'>(() => {
    try {
      const saved = localStorage.getItem('lumenstudio-theme-v2');
      if (saved === 'yellow' || saved === 'paper') return saved;
      return 'black';
    } catch {
      return 'black';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('lumenstudio-theme-v2', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'black' ? 'yellow' : prev === 'yellow' ? 'paper' : 'black'));
  }, []);

  const engineRef = useRef<RelightEngine | null>(null);
  const currentImageIdRef = useRef(1);
  const maskSeparatedRef = useRef(mask.separated);
  maskSeparatedRef.current = mask.separated;
  const objectUrlsRef = useRef<string[]>([]);

  const trackObjectUrl = useCallback((url: string) => {
    if (url.startsWith('blob:')) {
      objectUrlsRef.current.push(url);
    }
  }, []);

  useEffect(() => {
    return () => {
      for (const u of objectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const handleEngineReady = useCallback((engine: RelightEngine | null) => {
    engineRef.current = engine;
  }, []);

  const runDepthForImage = useCallback(
    async (targetColorUrl: string, jobImageId: number) => {
      setAiError(null);
      setAiBusyTask('depth');
      try {
        const res = await runDepthEstimation(targetColorUrl, (p) => {
          if (currentImageIdRef.current === jobImageId) {
            setAiProgress(p);
          }
        });
        trackObjectUrl(res.url);
        if (currentImageIdRef.current !== jobImageId) return;
        setUseFallbackDepthOnColorLoad(false);
        setDepthUrl(res.url);
        setDepthMapName(`AI Depth (${res.backend.toUpperCase()})`);
        setAiBackend(res.backend);
      } catch (err) {
        if (currentImageIdRef.current === jobImageId) {
          const msg = err instanceof Error ? err.message : String(err);
          setAiError(`AI Depth unavailable: ${msg}`);
        }
      } finally {
        if (currentImageIdRef.current === jobImageId) {
          setAiBusyTask(null);
          setAiProgress(null);
        }
      }
    },
    [trackObjectUrl],
  );

  const runSubjectForImage = useCallback(
    async (targetColorUrl: string, jobImageId: number) => {
      setAiError(null);
      setAiBusyTask('subject');
      try {
        const res = await runSubjectSeparation(targetColorUrl, (p) => {
          if (currentImageIdRef.current === jobImageId) {
            setAiProgress(p);
          }
        });
        trackObjectUrl(res.url);
        if (currentImageIdRef.current !== jobImageId) return;
        setUseFallbackMaskOnColorLoad(false);
        setMaskUrl(res.url);
        setMaskMapName(`AI Subject (${res.backend.toUpperCase()})`);
        setMaskSourceLabel('AI Matting');
        setAiBackend(res.backend);
        setMask((prev) => ({ ...prev, separated: true }));
      } catch (err) {
        if (currentImageIdRef.current === jobImageId) {
          const msg = err instanceof Error ? err.message : String(err);
          setAiError(`AI Separation unavailable: ${msg}`);
        }
      } finally {
        if (currentImageIdRef.current === jobImageId) {
          setAiBusyTask(null);
          setAiProgress(null);
        }
      }
    },
    [trackObjectUrl],
  );

  const handleUpdateLight = useCallback((id: string, patch: Partial<LightConfig>) => {
    setLights((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setActivePresetId(null);
  }, []);

  const handleResetLightPos = useCallback((id: string) => {
    const def = DEFAULT_LIGHTS.find((l) => l.id === id);
    if (!def) return;
    setLights((prev) =>
      prev.map((l) => (l.id === id ? { ...l, x: def.x, y: def.y, z: def.z } : l)),
    );
    setActivePresetId(null);
  }, []);

  const handleUpdateMaterial = useCallback((patch: Partial<MaterialSettings>) => {
    setMaterial((prev) => ({ ...prev, ...patch }));
    setActivePresetId(null);
  }, []);

  const handleUpdateMask = useCallback(
    (patch: Partial<MaskSettings>) => {
      setMask((prev) => ({ ...prev, ...patch }));
      // If user turns Separate Subject ON for an opaque photo that still uses the preview mask, run AI separation
      if (
        patch.separated === true &&
        maskSourceLabel === 'Preview Mask' &&
        aiBusyTask === null
      ) {
        void runSubjectForImage(colorUrl, currentImageIdRef.current);
      }
    },
    [maskSourceLabel, aiBusyTask, colorUrl, runSubjectForImage],
  );

  const handleApplyPreset = useCallback((preset: StudioPreset) => {
    setLights(preset.lights.map((l) => ({ ...l })));
    setMaterial((prev) => ({ ...prev, ...preset.material }));
    setActivePresetId(preset.id);
  }, []);

  const handleLoadSample = useCallback(() => {
    currentImageIdRef.current += 1;
    setAiError(null);
    setAiProgress(null);
    setAiBusyTask(null);
    setUseFallbackDepthOnColorLoad(false);
    setUseFallbackMaskOnColorLoad(false);
    setColorUrl(SAMPLE_COLOR_URL);
    setDepthUrl(SAMPLE_DEPTH_URL);
    setSubjectDepthUrl(SAMPLE_SUBJECT_DEPTH_URL);
    setMaskUrl(SAMPLE_MASK_URL);
    setBgPlateUrl(null);
    setBgPlateName(null);
    setMatchedSwatches([]);
    setImageName('sample-car.png');
    setDepthMapName('sample-car-depth.png');
    setSubjectDepthMapName('sample-car-subject-depth.png');
    setMaskMapName('sample-car-mask.png');
    setMaskSourceLabel('Sample Mask');
    setMask({ ...DEFAULT_MASK });
    setPanX(0);
    setPanY(0);
    setZoom(1);
  }, []);

  const loadImportedPhoto = useCallback((url: string, name: string) => {
    currentImageIdRef.current += 1;
    setAiError(null);
    setUseFallbackDepthOnColorLoad(true);
    setUseFallbackMaskOnColorLoad(true);
    setDepthUrl(null);
    setSubjectDepthUrl(null);
    setMaskUrl(null);
    setColorUrl(url);
    setImageName(name);
    setDepthMapName('Auto Fallback (Estimating...)');
    setSubjectDepthMapName('Using Scene Depth (Phase 3 AI)');
    setMaskMapName('Detecting...');
    setMaskSourceLabel('Auto');
    setPanX(0);
    setPanY(0);
    setZoom(1);
  }, []);

  const handleImportPhoto = useCallback(async () => {
    const result = await openImageFile('Import Photo or PNG Cutout');
    if (!result) return;
    trackObjectUrl(result.url);
    loadImportedPhoto(result.url, result.name);
  }, [trackObjectUrl, loadImportedPhoto]);

  const handleDropImageFile = useCallback(
    (file: File) => {
      const opened = fileToObjectUrl(file);
      trackObjectUrl(opened.url);
      loadImportedPhoto(opened.url, opened.name);
    },
    [trackObjectUrl, loadImportedPhoto],
  );

  const handleColorMeta = useCallback(
    (meta: { detectedTransparent: boolean }) => {
      if (!useFallbackMaskOnColorLoad) return;
      const jobImageId = currentImageIdRef.current;

      if (meta.detectedTransparent) {
        setMaskMapName('PNG Alpha');
        setMaskSourceLabel('Alpha Channel');
      } else {
        setMaskMapName('Preview Mask');
        setMaskSourceLabel('Preview Mask');
      }

      // Run Depth Anything v2 automatically, then subject separation if opaque & separated is enabled
      void (async () => {
        await runDepthForImage(colorUrl, jobImageId);
        if (
          currentImageIdRef.current === jobImageId &&
          !meta.detectedTransparent &&
          maskSeparatedRef.current
        ) {
          await runSubjectForImage(colorUrl, jobImageId);
        }
      })();
    },
    [useFallbackMaskOnColorLoad, colorUrl, runDepthForImage, runSubjectForImage],
  );

  const handleImportDepthMap = useCallback(async () => {
    const result = await openImageFile('Import Custom Scene Depth Map');
    if (!result) return;
    trackObjectUrl(result.url);
    setUseFallbackDepthOnColorLoad(false);
    setDepthUrl(result.url);
    setDepthMapName(result.name);
  }, [trackObjectUrl]);

  const handleImportSubjectDepthMap = useCallback(async () => {
    const result = await openImageFile('Import Custom Subject Depth Map');
    if (!result) return;
    trackObjectUrl(result.url);
    setSubjectDepthUrl(result.url);
    setSubjectDepthMapName(result.name);
    setMask((prev) => ({ ...prev, separated: true }));
  }, [trackObjectUrl]);

  const handleImportMaskMap = useCallback(async () => {
    const result = await openImageFile('Import Custom Subject Mask');
    if (!result) return;
    trackObjectUrl(result.url);
    setUseFallbackMaskOnColorLoad(false);
    setMaskUrl(result.url);
    setMaskMapName(result.name);
    setMaskSourceLabel('Custom Mask');
    setMask((prev) => ({ ...prev, separated: true }));
  }, [trackObjectUrl]);

  const handleImportBgPlate = useCallback(async () => {
    const result = await openImageFile('Import Background Scene Plate');
    if (!result) return;
    trackObjectUrl(result.url);
    setBgPlateUrl(result.url);
    setBgPlateName(result.name);
    setMatchedSwatches([]);
    setMask((prev) => ({ ...prev, separated: true, removeBackground: false }));
  }, [trackObjectUrl]);

  const handleDropBgPlate = useCallback(
    (file: File) => {
      const opened = fileToObjectUrl(file);
      trackObjectUrl(opened.url);
      setBgPlateUrl(opened.url);
      setBgPlateName(opened.name);
      setMatchedSwatches([]);
      setMask((prev) => ({ ...prev, separated: true, removeBackground: false }));
    },
    [trackObjectUrl],
  );

  const handleClearBgPlate = useCallback(() => {
    setBgPlateUrl(null);
    setBgPlateName(null);
    setMatchedSwatches([]);
  }, []);

  const handleMatchBackgroundColors = useCallback(async () => {
    const targetUrl = bgPlateUrl ?? colorUrl;
    if (!targetUrl) return;
    try {
      const matched = await sampleBackgroundLighting(targetUrl);
      setLights((prev) =>
        prev.map((l) => {
          const found = matched.lightsPatch.find((p) => p.id === l.id);
          return found ? { ...l, ...found.patch } : l;
        }),
      );
      setMaterial((prev) => ({ ...prev, ...matched.materialPatch }));
      setMatchedSwatches(matched.swatches);
      setActivePresetId(null);
      showToast('Matched studio lights to background colors');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAiError(`Color matching failed: ${msg}`);
    }
  }, [bgPlateUrl, colorUrl, showToast]);

  const handleExportImage = useCallback(
    async (options: ExportOptions) => {
      const engine = engineRef.current;
      if (!engine) {
        throw new Error('Relight engine is not ready');
      }

      const { width, height, rgba } = engine.renderExportPixels(options.mode);
      const bytes = await encodeRgbaToImageBytes(
        rgba,
        width,
        height,
        options.format,
        options.jpgQuality,
      );

      const base = getBaseFileName(imageName);
      const suffix = options.mode === 'subject-transparent' ? 'subject' : 'relit';
      const defaultName = `${base}-${suffix}.${options.format}`;
      const saved = await saveImageFile(bytes, defaultName, options.format);
      if (saved) {
        showToast(`Exported ${defaultName} (${width}×${height})`);
      }
    },
    [imageName, showToast],
  );

  const handleResetAll = useCallback(() => {
    setLights(cloneDefaultLights());
    setMaterial({ ...DEFAULT_MATERIAL });
    setMask({ ...DEFAULT_MASK });
    setActivePresetId('studio-key-rim');
    setSelectedLightId('L1');
    setViewMode('relit');
    setShowGizmos(true);
    setMatchedSwatches([]);
    setPanX(0);
    setPanY(0);
    setZoom(1);
  }, []);

  const handlePanZoomChange = useCallback((nextPanX: number, nextPanY: number, nextZoom: number) => {
    setPanX(nextPanX);
    setPanY(nextPanY);
    setZoom(nextZoom);
  }, []);

  const handleZoomFit = useCallback(() => {
    setPanX(0);
    setPanY(0);
    setZoom(1);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === '1') setViewMode('relit');
      else if (e.key === '2') setViewMode('original');
      else if (e.key === '3') setViewMode('scene-depth');
      else if (e.key === '4') setViewMode('subject-depth');
      else if (e.key === '5') setViewMode('normal');
      else if (e.key === '6') setViewMode('mask');
      else if (e.key.toLowerCase() === 'g') setShowGizmos((v) => !v);
      else if (e.key === '0') handleZoomFit();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleZoomFit]);

  return (
    <div className="w-screen h-screen flex flex-col bg-[var(--surface)] text-[var(--ink)] overflow-hidden">
      <TopBar
        imageName={imageName}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(6, Number((z * 1.2).toFixed(2))))}
        onZoomOut={() => setZoom((z) => Math.max(0.2, Number((z / 1.2).toFixed(2))))}
        onZoomFit={handleZoomFit}
        showGizmos={showGizmos}
        onToggleGizmos={() => setShowGizmos((v) => !v)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onImportPhoto={handleImportPhoto}
        onLoadSample={handleLoadSample}
        onOpenExport={() => setExportModalOpen(true)}
      />

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        <RelightViewport
          colorUrl={colorUrl}
          depthUrl={depthUrl}
          subjectDepthUrl={subjectDepthUrl}
          maskUrl={maskUrl}
          bgPlateUrl={bgPlateUrl}
          useFallbackDepthOnColorLoad={useFallbackDepthOnColorLoad}
          useFallbackMaskOnColorLoad={useFallbackMaskOnColorLoad}
          lights={lights}
          selectedLightId={selectedLightId}
          onSelectLight={setSelectedLightId}
          onUpdateLight={handleUpdateLight}
          material={material}
          mask={mask}
          viewMode={viewMode}
          showGizmos={showGizmos}
          panX={panX}
          panY={panY}
          zoom={zoom}
          onPanZoomChange={handlePanZoomChange}
          onDropImageFile={handleDropImageFile}
          onColorMeta={handleColorMeta}
          onImageDimensionsChange={setImgDims}
          onEngineReady={handleEngineReady}
          aiProgress={aiProgress}
          aiError={aiError}
          onDismissAiError={() => setAiError(null)}
        />

        <InspectorPanel
          lights={lights}
          selectedLightId={selectedLightId}
          onSelectLight={setSelectedLightId}
          onUpdateLight={handleUpdateLight}
          onResetLightPos={handleResetLightPos}
          material={material}
          onUpdateMaterial={handleUpdateMaterial}
          mask={mask}
          maskSourceLabel={maskSourceLabel}
          onUpdateMask={handleUpdateMask}
          aiBusyTask={aiBusyTask}
          aiBackend={aiBackend}
          onRunAiDepth={() => void runDepthForImage(colorUrl, currentImageIdRef.current)}
          onRunAiSubject={() => void runSubjectForImage(colorUrl, currentImageIdRef.current)}
          bgPlateUrl={bgPlateUrl}
          bgPlateName={bgPlateName}
          matchedSwatches={matchedSwatches}
          onImportBgPlate={handleImportBgPlate}
          onDropBgPlate={handleDropBgPlate}
          onClearBgPlate={handleClearBgPlate}
          onMatchBackgroundColors={() => void handleMatchBackgroundColors()}
          activePresetId={activePresetId}
          onApplyPreset={handleApplyPreset}
          depthMapName={depthMapName}
          subjectDepthMapName={subjectDepthMapName}
          maskMapName={maskMapName}
          onImportDepthMap={handleImportDepthMap}
          onImportSubjectDepthMap={handleImportSubjectDepthMap}
          onImportMaskMap={handleImportMaskMap}
          onResetAll={handleResetAll}
        />

        {toastMessage && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 bg-[var(--ink)] text-[var(--surface)] border border-[var(--surface)] text-[11.5px] flex items-center gap-2 pointer-events-none lowercase">
            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            {toastMessage.toLowerCase()}
          </div>
        )}
      </main>

      <ExportModal
        open={exportModalOpen}
        imageName={imageName}
        imgSize={imgDims}
        hasBgPlate={Boolean(bgPlateUrl)}
        onClose={() => setExportModalOpen(false)}
        onExport={handleExportImage}
      />
    </div>
  );
}

export default App;
