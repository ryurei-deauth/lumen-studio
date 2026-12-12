import {
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  RotateCcw,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ViewMode } from '../types/studio';

interface TopBarProps {
  imageName: string;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  showGizmos: boolean;
  onToggleGizmos: () => void;
  theme: 'black' | 'yellow' | 'paper';
  onToggleTheme: () => void;
  onImportPhoto: () => void;
  onLoadSample: () => void;
  onOpenExport: () => void;
}

const VIEW_MODES: { id: ViewMode; label: string; shortcut: string }[] = [
  { id: 'relit', label: 'relit', shortcut: '1' },
  { id: 'original', label: 'original', shortcut: '2' },
  { id: 'scene-depth', label: 'scene depth', shortcut: '3' },
  { id: 'subject-depth', label: 'subject depth', shortcut: '4' },
  { id: 'normal', label: 'normal', shortcut: '5' },
  { id: 'mask', label: 'mask', shortcut: '6' },
];

export function TopBar({
  imageName,
  viewMode,
  onViewModeChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  showGizmos,
  onToggleGizmos,
  theme,
  onToggleTheme,
  onImportPhoto,
  onLoadSample,
  onOpenExport,
}: TopBarProps) {
  const surfaceHex = theme === 'black' ? '#141414' : theme === 'yellow' ? '#F7CD15' : '#F2F2EE';
  const inkHex = theme === 'black' ? '#F7CD15' : '#141414';

  return (
    <header className="h-11 shrink-0 bg-[var(--surface)] text-[var(--ink)] border-b border-[var(--ink)] flex items-stretch justify-between lowercase font-normal">
      {/* Left: Brand + Import */}
      <div className="flex items-stretch min-w-0">
        <div className="flex items-center gap-2 px-3 border-r border-[var(--ink)]">
          <Square className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="text-[13px] tracking-[-0.03em]">lumenstudio</span>
        </div>

        <button
          type="button"
          onClick={onImportPhoto}
          title="import photo or transparent png"
          className="flex items-center gap-1.5 px-3 border-r border-[var(--ink)] text-[12px] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <FolderOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
          import photo
        </button>

        <button
          type="button"
          onClick={onLoadSample}
          title="reset to bundled sample scene"
          className="flex items-center gap-1.5 px-2.5 border-r border-[var(--ink)] text-[12px] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
          sample
        </button>

        <span
          className="hidden 2xl:flex items-center px-3 text-[11px] text-[var(--ink-muted)] truncate max-w-[150px]"
          title={imageName.toLowerCase()}
        >
          {imageName.toLowerCase()}
        </span>
      </div>

      {/* Center: Flush 6-cell View Mode Switcher */}
      <div className="flex items-center px-2">
        <div className="flex items-stretch border border-[var(--ink)] divide-x divide-[var(--ink)]">
          {VIEW_MODES.map((m) => {
            const active = viewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onViewModeChange(m.id)}
                title={`${m.label} (${m.shortcut})`}
                className={`px-2 xl:px-2.5 py-1 text-[11px] xl:text-[11.5px] transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--surface)]'
                    : 'bg-transparent text-[var(--ink)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Zoom, Gizmos, Theme Toggle & Export */}
      <div className="flex items-stretch border-l border-[var(--ink)] divide-x divide-[var(--ink)]">
        <div className="flex items-stretch divide-x divide-[var(--ink)]">
          <button
            type="button"
            onClick={onZoomOut}
            title="zoom out"
            className="px-2 flex items-center justify-center hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onZoomFit}
            title="reset zoom & pan (0)"
            className="px-2 text-[11px] tabular-nums hover:bg-[var(--surface-hover)] transition-colors cursor-pointer min-w-[46px] text-center"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            title="zoom in"
            className="px-2 flex items-center justify-center hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleGizmos}
          title="toggle light gizmos (g)"
          style={
            showGizmos
              ? { backgroundColor: inkHex, color: surfaceHex }
              : { color: inkHex }
          }
          className={`flex items-center gap-1.5 px-2.5 text-[11.5px] cursor-pointer whitespace-nowrap ${
            showGizmos ? '' : 'bg-transparent hover:bg-[var(--surface-hover)]'
          }`}
        >
          {showGizmos ? (
            <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
          ) : (
            <EyeOff className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
          gizmos
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title="switch chrome theme (black / yellow / paper)"
          className="flex items-center gap-1.5 px-2.5 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span
            className="w-2.5 h-2.5 border border-[var(--ink)] shrink-0"
            style={{
              backgroundColor:
                theme === 'black' ? '#141414' : theme === 'yellow' ? '#F7CD15' : '#F2F2EE',
            }}
          />
          {theme}
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          title="export full-resolution image (png/jpg)"
          style={{ backgroundColor: inkHex, color: surfaceHex }}
          className="flex items-center gap-1.5 px-3 hover:opacity-90 text-[12px] cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
          export
        </button>
      </div>
    </header>
  );
}
