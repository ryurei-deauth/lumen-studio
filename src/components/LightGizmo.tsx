import { useRef, useState } from 'react';
import type { ImageRect } from '../engine/RelightEngine';
import type { LightConfig } from '../types/studio';

interface LightGizmoProps {
  light: LightConfig;
  rect: ImageRect;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<LightConfig>) => void;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function formatLightTag(id: string): string {
  const num = id.replace(/\D+/g, '').padStart(2, '0');
  return num ? `light ${num}` : id.toLowerCase();
}

export function LightGizmo({ light, rect, selected, onSelect, onChange }: LightGizmoProps) {
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    lightX: number;
    lightY: number;
  } | null>(null);

  if (!light.enabled || rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const px = rect.left + light.x * rect.width;
  const py = rect.top + light.y * rect.height;
  const ringSize = selected ? 32 : 26;
  const lightLabel = formatLightTag(light.id);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect();
    setDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      lightX: light.x,
      lightY: light.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    e.stopPropagation();
    const dx = (e.clientX - dragStartRef.current.pointerX) / rect.width;
    const dy = (e.clientY - dragStartRef.current.pointerY) / rect.height;
    onChange({
      x: clamp(dragStartRef.current.lightX + dx, -0.6, 1.6),
      y: clamp(dragStartRef.current.lightY + dy, -0.6, 1.6),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    setDragging(false);
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    const delta = e.deltaY * 0.0018;
    onChange({
      z: Number(clamp(light.z + delta, 0.05, 2.5).toFixed(2)),
    });
  };

  const showLabel = selected || hovered || dragging;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${lightLabel} ${light.name.toLowerCase()}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        left: `${px}px`,
        top: `${py}px`,
        transform: 'translate(-50%, -50%)',
      }}
      className={`absolute z-20 select-none touch-none ${
        dragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Crisp circular reticle + crosshair dot (no soft glow) */}
      <svg
        width={ringSize}
        height={ringSize}
        viewBox="0 0 32 32"
        className="block overflow-visible pointer-events-none"
      >
        {/* Outer contrast hairline */}
        <circle
          cx="16"
          cy="16"
          r="12"
          fill="none"
          stroke="#141414"
          strokeWidth={selected ? '2.5' : '2'}
          style={{ borderRadius: '999px' }}
        />
        <circle
          cx="16"
          cy="16"
          r="12"
          fill="none"
          stroke={selected ? '#F7CD15' : '#f2f2ee'}
          strokeWidth="1"
          style={{ borderRadius: '999px' }}
        />

        {/* 1px crosshair ticks */}
        <line x1="16" y1="0" x2="16" y2="6" stroke="#141414" strokeWidth="2" />
        <line x1="16" y1="26" x2="16" y2="32" stroke="#141414" strokeWidth="2" />
        <line x1="0" y1="16" x2="6" y2="16" stroke="#141414" strokeWidth="2" />
        <line x1="26" y1="16" x2="32" y2="16" stroke="#141414" strokeWidth="2" />

        <line
          x1="16"
          y1="0"
          x2="16"
          y2="6"
          stroke={selected ? '#F7CD15' : '#f2f2ee'}
          strokeWidth="1"
        />
        <line
          x1="16"
          y1="26"
          x2="16"
          y2="32"
          stroke={selected ? '#F7CD15' : '#f2f2ee'}
          strokeWidth="1"
        />
        <line
          x1="0"
          y1="16"
          x2="6"
          y2="16"
          stroke={selected ? '#F7CD15' : '#f2f2ee'}
          strokeWidth="1"
        />
        <line
          x1="26"
          y1="16"
          x2="32"
          y2="16"
          stroke={selected ? '#F7CD15' : '#f2f2ee'}
          strokeWidth="1"
        />

        {/* Center color dot with 1px dark outline */}
        <circle
          cx="16"
          cy="16"
          r={selected ? '4' : '3.2'}
          fill={light.color}
          stroke="#141414"
          strokeWidth="1"
        />
      </svg>

      {/* Tiny flat lowercase tag */}
      {showLabel && (
        <div
          className={`absolute left-1/2 top-full mt-1.5 -translate-x-1/2 px-1.5 py-0.5 text-[10px] whitespace-nowrap pointer-events-none tabular-nums lowercase border ${
            selected
              ? 'bg-[#F7CD15] text-[#141414] border-[#141414]'
              : 'bg-[#141414] text-[#f2f2ee] border-white/30'
          }`}
        >
          <span>{lightLabel}</span>
          <span className="opacity-70 ml-1.5">z {light.z.toFixed(2)}</span>
        </div>
      )}
    </div>
  );
}
