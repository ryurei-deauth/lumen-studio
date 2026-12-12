import { useState } from 'react';
import {
  ImagePlus,
  Layers,
  Loader2,
  Palette,
  Power,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Sun,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { AIBackend, AITask } from '../engine/aiClient';
import {
  GEL_SWATCHES,
  STUDIO_PRESETS,
  type LightConfig,
  type LightTargetOverride,
  type MaskSettings,
  type MaterialSettings,
  type StudioPreset,
  type TargetMode,
} from '../types/studio';

interface InspectorPanelProps {
  lights: LightConfig[];
  selectedLightId: string;
  onSelectLight: (id: string) => void;
  onUpdateLight: (id: string, patch: Partial<LightConfig>) => void;
  onResetLightPos: (id: string) => void;
  material: MaterialSettings;
  onUpdateMaterial: (patch: Partial<MaterialSettings>) => void;
  mask: MaskSettings;
  maskSourceLabel: string;
  onUpdateMask: (patch: Partial<MaskSettings>) => void;
  aiBusyTask: AITask | null;
  aiBackend: AIBackend | null;
  onRunAiDepth: () => void;
  onRunAiSubject: () => void;
  bgPlateUrl: string | null;
  bgPlateName: string | null;
  matchedSwatches: string[];
  onImportBgPlate: () => void;
  onDropBgPlate: (file: File) => void;
  onClearBgPlate: () => void;
  onMatchBackgroundColors: () => void;
  activePresetId: string | null;
  onApplyPreset: (preset: StudioPreset) => void;
  depthMapName: string;
  subjectDepthMapName: string;
  maskMapName: string;
  onImportDepthMap: () => void;
  onImportSubjectDepthMap: () => void;
  onImportMaskMap: () => void;
  onResetAll: () => void;
}

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  tooltip?: string;
  format?: (v: number) => string;
  onChange: (value: number) => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  tooltip,
  format,
  onChange,
}: SliderRowProps) {
  return (
    <div className="space-y-1" title={tooltip}>
      <div className="flex items-center justify-between text-[11px]">
        <span>{label}</span>
        <span className="tabular-nums">
          {format ? format(value) : value.toFixed(2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider"
      />
    </div>
  );
}

const SURFACE_FINISHES: Array<{
  id: string;
  label: string;
  tip: string;
  patch: Partial<MaterialSettings>;
}> = [
  {
    id: 'matte',
    label: 'matte',
    tip: 'soft fabric, skin, and natural portraits without plastic shine',
    patch: { specularIntensity: 0.06, glossiness: 0.22, fresnelIntensity: 0.15, smoothness: 8.0 },
  },
  {
    id: 'satin',
    label: 'satin',
    tip: 'balanced natural photo sheen',
    patch: { specularIntensity: 0.22, glossiness: 0.36, fresnelIntensity: 0.25, smoothness: 7.0 },
  },
  {
    id: 'glossy',
    label: 'glossy',
    tip: 'high-gloss highlights for car paint, glass, and metal',
    patch: { specularIntensity: 1.4, glossiness: 0.78, fresnelIntensity: 0.55, smoothness: 5.5 },
  },
];

const TARGET_MODE_OPTIONS: { id: TargetMode; label: string; tip: string }[] = [
  { id: 'subject', label: 'subject only', tip: 'relight only the separated subject' },
  { id: 'background', label: 'background only', tip: 'relight only the background' },
  { id: 'full', label: 'full scene', tip: 'relight subject and background together' },
];

const LIGHT_TARGET_OPTIONS: { id: LightTargetOverride; label: string }[] = [
  { id: 'auto', label: 'auto' },
  { id: 'subject', label: 'subject' },
  { id: 'background', label: 'bg' },
  { id: 'full', label: 'full' },
];

function formatLightShort(id: string): string {
  const num = id.replace(/\D+/g, '').padStart(2, '0');
  return num ? `light ${num}` : id.toLowerCase();
}

export function InspectorPanel({
  lights,
  selectedLightId,
  onSelectLight,
  onUpdateLight,
  onResetLightPos,
  material,
  onUpdateMaterial,
  mask,
  maskSourceLabel,
  onUpdateMask,
  aiBusyTask,
  aiBackend,
  onRunAiDepth,
  onRunAiSubject,
  bgPlateUrl,
  bgPlateName,
  matchedSwatches,
  onImportBgPlate,
  onDropBgPlate,
  onClearBgPlate,
  onMatchBackgroundColors,
  activePresetId,
  onApplyPreset,
  depthMapName,
  subjectDepthMapName,
  maskMapName,
  onImportDepthMap,
  onImportSubjectDepthMap,
  onImportMaskMap,
  onResetAll,
}: InspectorPanelProps) {
  const [plateDragOver, setPlateDragOver] = useState(false);
  const selectedLight = lights.find((l) => l.id === selectedLightId) ?? lights[0];

  return (
    <aside className="w-[336px] shrink-0 h-full bg-[var(--surface)] text-[var(--ink)] border-l border-[var(--ink)] flex flex-col lowercase font-normal">
      <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-[var(--ink)]">
        {/* Section 1: Subject Separation */}
        <section className="p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
              <Scissors className="w-3 h-3" strokeWidth={1.5} />
              <span>subject separation</span>
            </div>
            <span className="text-[10.5px] text-[var(--ink-muted)] truncate">
              {maskSourceLabel.toLowerCase()}
            </span>
          </div>

          {/* Flush toggle & Target Mode */}
          <div className="border border-[var(--ink)] divide-y divide-[var(--ink)]">
            <button
              type="button"
              onClick={() => onUpdateMask({ separated: !mask.separated })}
              title="toggle subject/background isolation mask"
              className={`w-full flex items-center justify-between px-3 py-2 text-[12px] transition-colors cursor-pointer ${
                mask.separated
                  ? 'bg-[var(--ink)] text-[var(--surface)]'
                  : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span>separate subject</span>
              <span className="text-[11px] tabular-nums">
                {mask.separated ? 'on' : 'off'}
              </span>
            </button>

            <div
              className={`grid grid-cols-3 divide-x divide-[var(--ink)] ${
                !mask.separated ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              {TARGET_MODE_OPTIONS.map((opt) => {
                const active = mask.targetMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.tip}
                    onClick={() => onUpdateMask({ targetMode: opt.id })}
                    className={`py-1.5 px-1 text-[10.5px] transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--surface)]'
                        : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div
              className={`flex items-center justify-between px-3 py-2 ${
                !mask.separated ? 'opacity-40 pointer-events-none' : ''
              }`}
              title="hide original background to reveal transparent cutout"
            >
              <span className="text-[11.5px]">remove background</span>
              <button
                type="button"
                role="switch"
                aria-checked={mask.removeBackground}
                onClick={() => onUpdateMask({ removeBackground: !mask.removeBackground })}
                className={`relative w-8 h-4 border border-[var(--ink)] transition-colors cursor-pointer ${
                  mask.removeBackground ? 'bg-[var(--ink)]' : 'bg-transparent'
                }`}
              >
                <span
                  className={`absolute top-[2px] left-[2px] w-2.5 h-2.5 transition-transform ${
                    mask.removeBackground
                      ? 'translate-x-4 bg-[var(--surface)]'
                      : 'translate-x-0 bg-[var(--ink)]'
                  }`}
                />
              </button>
            </div>
          </div>

          {mask.separated && (
            <div className="space-y-3 pt-1">
              <SliderRow
                label="mask feather"
                tooltip="softens the transition edge between subject and background"
                value={mask.feather}
                min={0}
                max={20}
                step={0.5}
                format={(v) => `${v.toFixed(1)} px`}
                onChange={(v) => onUpdateMask({ feather: v })}
              />
              <SliderRow
                label="edge expand / choke"
                tooltip="negative values shrink (choke) the mask edge; positive values expand it"
                value={mask.edgeExpand}
                min={-12}
                max={12}
                step={0.5}
                format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} px`}
                onChange={(v) => onUpdateMask({ edgeExpand: v })}
              />
            </div>
          )}

          <button
            type="button"
            disabled={aiBusyTask !== null}
            onClick={onRunAiSubject}
            title="run local onnx subject segmentation (ormbg-onnx) in a background worker"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-[var(--ink)] hover:bg-[var(--surface-hover)] text-[11.5px] transition-colors cursor-pointer disabled:opacity-45"
          >
            {aiBusyTask === 'subject' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Wand2 className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
            {aiBusyTask === 'subject' ? 'separating subject...' : 'run ai separation'}
          </button>
        </section>

        {/* Section 2: Background Scene */}
        <section className="p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
              <ImagePlus className="w-3 h-3" strokeWidth={1.5} />
              <span>background scene</span>
            </div>
            {bgPlateName && (
              <button
                type="button"
                onClick={onClearBgPlate}
                title="remove custom background plate"
                className="flex items-center gap-1 px-1.5 py-0.5 border border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--surface)] text-[10.5px] transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
                clear
              </button>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setPlateDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setPlateDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setPlateDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file && file.type.startsWith('image/')) {
                onDropBgPlate(file);
              }
            }}
            className={`border border-[var(--ink)] divide-y divide-[var(--ink)] transition-colors ${
              plateDragOver ? 'bg-[var(--surface-hover)]' : ''
            }`}
          >
            <div className="p-2.5">
              {bgPlateUrl && bgPlateName ? (
                <div className="flex items-center gap-2.5">
                  <img
                    src={bgPlateUrl}
                    alt={bgPlateName}
                    className="w-10 h-7 object-cover shrink-0 border border-[var(--ink)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] truncate" title={bgPlateName.toLowerCase()}>
                      {bgPlateName.toLowerCase()}
                    </div>
                    <div className="text-[10px] text-[var(--ink-muted)]">custom plate active</div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-[var(--ink-muted)] leading-snug">
                  drop a background scene here or import one to place behind your separated subject.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onImportBgPlate}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 hover:bg-[var(--surface-hover)] text-[11.5px] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              {bgPlateName ? 'replace background plate' : 'import background plate'}
            </button>

            <button
              type="button"
              onClick={onMatchBackgroundColors}
              title="sample sky & edge colors from the background to auto-tune ambient & rim lights"
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 hover:bg-[var(--ink)] hover:text-[var(--surface)] text-[11.5px] transition-colors cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5" strokeWidth={1.5} />
              match background colors
            </button>

            {matchedSwatches.length > 0 && (
              <div className="flex items-center justify-between px-3 py-2 text-[10.5px]">
                <span className="text-[var(--ink-muted)]">matched palette</span>
                <div className="flex items-center gap-1">
                  {matchedSwatches.map((hex, idx) => (
                    <span
                      key={`${hex}-${idx}`}
                      title={hex.toLowerCase()}
                      style={{ backgroundColor: hex }}
                      className="w-3.5 h-3.5 border border-[var(--ink)]"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Section 3: Lighting Presets */}
        <section className="p-4 space-y-3.5">
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
            <Sparkles className="w-3 h-3" strokeWidth={1.5} />
            <span>lighting presets</span>
          </div>

          <div className="grid grid-cols-2 border-t border-l border-[var(--ink)]">
            {STUDIO_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.description.toLowerCase()}
                  onClick={() => onApplyPreset(preset)}
                  className={`px-2.5 py-2 border-r border-b border-[var(--ink)] text-[11px] text-left transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                    isActive
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span className="truncate">{preset.name.toLowerCase()}</span>
                  <span className="flex items-center gap-0.5 shrink-0">
                    {preset.lights.slice(0, 3).map((l) => (
                      <span
                        key={l.id}
                        className={`w-1.5 h-1.5 border ${
                          isActive ? 'border-[var(--surface)]' : 'border-[var(--ink)]'
                        }`}
                        style={{
                          backgroundColor: l.color,
                          opacity: l.enabled ? 1 : 0.25,
                        }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 4: Lights */}
        <section className="p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
              <Sun className="w-3 h-3" strokeWidth={1.5} />
              <span>lights</span>
            </div>
            <span className="text-[10.5px] text-[var(--ink-muted)]">up to 3 active</span>
          </div>

          {/* Flush 3-Light tabs */}
          <div className="grid grid-cols-3 border border-[var(--ink)] divide-x divide-[var(--ink)]">
            {lights.map((l) => {
              const isSelected = l.id === selectedLight.id;
              return (
                <div
                  key={l.id}
                  onClick={() => onSelectLight(l.id)}
                  role="button"
                  tabIndex={0}
                  className={`flex items-center justify-between px-2 py-1.5 text-[11px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 border shrink-0 ${
                        isSelected ? 'border-[var(--surface)]' : 'border-[var(--ink)]'
                      }`}
                      style={{
                        backgroundColor: l.color,
                        opacity: l.enabled ? 1 : 0.25,
                      }}
                    />
                    <span className="truncate">{formatLightShort(l.id)}</span>
                  </div>
                  <button
                    type="button"
                    title={l.enabled ? 'disable light' : 'enable light'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateLight(l.id, { enabled: !l.enabled });
                    }}
                    className={`p-0.5 cursor-pointer ${l.enabled ? 'opacity-100' : 'opacity-35'}`}
                  >
                    <Power className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Selected light framed card */}
          <div className="border border-[var(--ink)] p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="w-2.5 h-2.5 border border-[var(--ink)]"
                  style={{ backgroundColor: selectedLight.color }}
                />
                <span className="text-[12px]">
                  {formatLightShort(selectedLight.id)} · {selectedLight.name.toLowerCase()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onResetLightPos(selectedLight.id)}
                className="text-[10.5px] px-1.5 py-0.5 border border-[var(--ink)] hover:bg-[var(--ink)] hover:text-[var(--surface)] transition-colors cursor-pointer"
              >
                reset pos
              </button>
            </div>

            {/* Color picker + gel swatches */}
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={selectedLight.color}
                  onChange={(e) => onUpdateLight(selectedLight.id, { color: e.target.value })}
                  className="w-5 h-5 swiss-color"
                />
                <span className="text-[11px] tabular-nums lowercase">
                  {selectedLight.color.toLowerCase()}
                </span>
              </label>

              <div className="flex items-center gap-1">
                {GEL_SWATCHES.map((swatch) => {
                  const active = selectedLight.color.toLowerCase() === swatch;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      title={swatch}
                      onClick={() => onUpdateLight(selectedLight.id, { color: swatch })}
                      style={{ backgroundColor: swatch }}
                      className={`w-4 h-4 border cursor-pointer ${
                        active ? 'border-[var(--ink)] scale-110' : 'border-[var(--ink)]/50'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Point / Directional toggle */}
            <div className="grid grid-cols-2 border border-[var(--ink)] divide-x divide-[var(--ink)]">
              {(['point', 'directional'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onUpdateLight(selectedLight.id, { type: t })}
                  className={`py-1 text-[11px] transition-colors cursor-pointer ${
                    selectedLight.type === t
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {/* Per-light Target override when subject separation is active */}
            {mask.separated && (
              <div className="space-y-1">
                <span className="text-[10.5px] text-[var(--ink-muted)]">light target</span>
                <div className="grid grid-cols-4 border border-[var(--ink)] divide-x divide-[var(--ink)]">
                  {LIGHT_TARGET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateLight(selectedLight.id, { target: opt.id })}
                      className={`py-1 text-[10.5px] transition-colors cursor-pointer ${
                        selectedLight.target === opt.id
                          ? 'bg-[var(--ink)] text-[var(--surface)]'
                          : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <SliderRow
              label="intensity"
              tooltip="brightness of this light source"
              value={selectedLight.intensity}
              min={0}
              max={12}
              step={0.1}
              onChange={(v) => onUpdateLight(selectedLight.id, { intensity: v })}
            />
            <SliderRow
              label="z-height (spread)"
              tooltip="distance of the light above the photo plane (or scroll over gizmo)"
              value={selectedLight.z}
              min={0.05}
              max={2.5}
              step={0.02}
              onChange={(v) => onUpdateLight(selectedLight.id, { z: v })}
            />
            <SliderRow
              label="falloff"
              tooltip="how quickly point light brightness fades with distance"
              value={selectedLight.falloff}
              min={0.05}
              max={2.5}
              step={0.05}
              onChange={(v) => onUpdateLight(selectedLight.id, { falloff: v })}
            />
          </div>
        </section>

        {/* Section 5: Surface & Shading */}
        <section className="p-4 space-y-3.5">
          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
            <Sliders className="w-3 h-3" strokeWidth={1.5} />
            <span>surface &amp; shading</span>
          </div>

          {/* Quick Surface Finish selector */}
          <div className="space-y-1.5">
            <span className="text-[11px] text-[var(--ink-muted)]">surface finish</span>
            <div className="grid grid-cols-3 border border-[var(--ink)] divide-x divide-[var(--ink)]">
              {SURFACE_FINISHES.map((fin) => {
                const active =
                  Math.abs(material.specularIntensity - (fin.patch.specularIntensity ?? 0)) < 0.05;
                return (
                  <button
                    key={fin.id}
                    type="button"
                    title={fin.tip}
                    onClick={() => onUpdateMaterial(fin.patch)}
                    className={`py-1.5 text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--surface)]'
                        : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {fin.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail & Relief subsection */}
          <div className="pt-2 border-t border-[var(--ink)] space-y-3">
            <div className="inline-block px-2 py-0.5 border border-[var(--ink)] text-[10.5px]">
              detail &amp; relief
            </div>
            <SliderRow
              label="surface smoothness"
              tooltip="smooths depth noise so paint, skin, and fabric look clean"
              value={material.smoothness}
              min={0}
              max={20}
              step={0.1}
              format={(v) => `${v.toFixed(1)} px`}
              onChange={(v) => onUpdateMaterial({ smoothness: v })}
            />
            <SliderRow
              label="edge sharpness"
              tooltip="controls how sharply depth snaps to real rgb edges in the photo"
              value={material.edgeSharpness}
              min={0}
              max={1}
              step={0.02}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => onUpdateMaterial({ edgeSharpness: v })}
            />
            <SliderRow
              label="depth contrast / gamma"
              tooltip="boosts midtone 3d relief separation on flatter subjects"
              value={material.depthGamma}
              min={0.4}
              max={2.5}
              step={0.05}
              onChange={(v) => onUpdateMaterial({ depthGamma: v })}
            />
            <SliderRow
              label="subject relief / depth"
              tooltip="controls how strongly 3d contours on the isolated subject catch light without distorting the background"
              value={material.subjectNormalStrength}
              min={0}
              max={8}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) => onUpdateMaterial({ subjectNormalStrength: v })}
            />
            <SliderRow
              label="scene / bg relief"
              tooltip="controls 3d contour relief on the background and full scene"
              value={material.sceneNormalStrength}
              min={0}
              max={8}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) => onUpdateMaterial({ sceneNormalStrength: v })}
            />
            <SliderRow
              label="micro-detail strength"
              tooltip="fuses fine surface texture (seams, badges, engravings) into depth and normals"
              value={material.microDetailStrength}
              min={0}
              max={1}
              step={0.02}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => onUpdateMaterial({ microDetailStrength: v })}
            />
            <SliderRow
              label="detail scale"
              tooltip="texture scale for micro-detail extraction (fine vs. medium relief)"
              value={material.detailScale}
              min={1}
              max={10}
              step={0.2}
              format={(v) => `${v.toFixed(1)} px`}
              onChange={(v) => onUpdateMaterial({ detailScale: v })}
            />
          </div>

          {/* Shading parameters */}
          <div className="pt-2 border-t border-[var(--ink)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px]">ambient tint</span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={material.ambientColor}
                  onChange={(e) => onUpdateMaterial({ ambientColor: e.target.value })}
                  className="w-5 h-5 swiss-color"
                />
                <span className="text-[10.5px] tabular-nums lowercase">
                  {material.ambientColor.toLowerCase()}
                </span>
              </label>
            </div>
            <SliderRow
              label="ambient light"
              tooltip="base fill brightness in shadow areas"
              value={material.ambientIntensity}
              min={0}
              max={1.5}
              step={0.02}
              onChange={(v) => onUpdateMaterial({ ambientIntensity: v })}
            />
            <SliderRow
              label="specular intensity"
              tooltip="strength of glossy highlights on paint, glass, and metal"
              value={material.specularIntensity}
              min={0}
              max={3.0}
              step={0.05}
              onChange={(v) => onUpdateMaterial({ specularIntensity: v })}
            />
            <SliderRow
              label="glossiness"
              tooltip="tightness of specular reflections (higher = sharper shine)"
              value={material.glossiness}
              min={0.05}
              max={1.0}
              step={0.02}
              onChange={(v) => onUpdateMaterial({ glossiness: v })}
            />
            <SliderRow
              label="fresnel rim"
              tooltip="edge-grazing rim glow that separates subject silhouettes"
              value={material.fresnelIntensity}
              min={0}
              max={2.5}
              step={0.05}
              onChange={(v) => onUpdateMaterial({ fresnelIntensity: v })}
            />
            <SliderRow
              label="original mix"
              tooltip="blends original photo colors back in for a natural finish"
              value={material.originalMix}
              min={0}
              max={1.0}
              step={0.02}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => onUpdateMaterial({ originalMix: v })}
            />
          </div>
        </section>

        {/* Section 6: Depth & Mask Maps */}
        <section className="p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-[var(--ink)] text-[11px]">
              <Layers className="w-3 h-3" strokeWidth={1.5} />
              <span>depth &amp; mask maps</span>
            </div>
            {aiBackend && (
              <span className="text-[10px] px-1.5 py-0.5 bg-[var(--ink)] text-[var(--surface)]">
                {aiBackend.toLowerCase()}
              </span>
            )}
          </div>

          <div className="border border-[var(--ink)] divide-y divide-[var(--ink)]">
            <div className="p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--ink-muted)]">scene depth</span>
                <span className="truncate max-w-[165px]" title={depthMapName.toLowerCase()}>
                  {depthMapName.toLowerCase()}
                </span>
              </div>
              <div className="grid grid-cols-2 border border-[var(--ink)] divide-x divide-[var(--ink)]">
                <button
                  type="button"
                  disabled={aiBusyTask !== null}
                  onClick={onRunAiDepth}
                  title="estimate 3d depth locally using depth anything v2"
                  className="flex items-center justify-center gap-1 px-2 py-1.5 hover:bg-[var(--surface-hover)] text-[11px] transition-colors cursor-pointer disabled:opacity-45"
                >
                  {aiBusyTask === 'depth' ? (
                    <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Wand2 className="w-3 h-3" strokeWidth={1.5} />
                  )}
                  ai depth
                </button>
                <button
                  type="button"
                  onClick={onImportDepthMap}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 hover:bg-[var(--surface-hover)] text-[11px] transition-colors cursor-pointer"
                >
                  <Upload className="w-3 h-3" strokeWidth={1.5} />
                  import
                </button>
              </div>
            </div>

            <div className="p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--ink-muted)]">subject depth</span>
                <span className="truncate max-w-[165px]" title={subjectDepthMapName.toLowerCase()}>
                  {subjectDepthMapName.toLowerCase()}
                </span>
              </div>
              <button
                type="button"
                onClick={onImportSubjectDepthMap}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--ink)] hover:bg-[var(--surface-hover)] text-[11px] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                import custom subject depth
              </button>
            </div>

            <div className="p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--ink-muted)]">subject mask</span>
                <span className="truncate max-w-[165px]" title={maskMapName.toLowerCase()}>
                  {maskMapName.toLowerCase()}
                </span>
              </div>
              <button
                type="button"
                onClick={onImportMaskMap}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 border border-[var(--ink)] hover:bg-[var(--surface-hover)] text-[11px] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                import custom mask
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <div className="border-t border-[var(--ink)]">
        <button
          type="button"
          onClick={onResetAll}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 hover:bg-[var(--ink)] hover:text-[var(--surface)] text-[11.5px] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
          reset all studio settings
        </button>
      </div>
    </aside>
  );
}
