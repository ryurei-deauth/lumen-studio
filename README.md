# LumenStudio

A free, offline-capable, open-source native desktop photo relighting app built with **Tauri v2**, **React**, **TypeScript**, **Tailwind CSS**, **Three.js**, and local **ONNX AI** (`@huggingface/transformers`).

Drop in any photo or transparent PNG, separate the subject from the background locally with zero API keys, and relight the subject and background independently in real time by dragging 3D lights directly over the canvas.

## Features

- **100% Local AI Pipeline (Zero API Keys)**
  - Runs `@huggingface/transformers` inside a dedicated Web Worker (WebGPU with automatic WASM fallback) so the UI stays 60fps.
  - **Depth Estimation:** `onnx-community/depth-anything-v2-small-ONNX`
  - **Subject / Background Separation:** `onnx-community/ormbg-ONNX`
  - Models are cached locally after first download; custom depth, subject depth, and mask overrides can also be imported at any time.
- **Real-Time Multi-Pass GLSL Relighting Engine**
  - **RGB-Guided Joint Bilateral Depth Filtering** (`Surface Smoothness` & `Edge Sharpness`) to keep smooth surfaces clean while snapping depth boundaries to real photo edges.
  - **Dedicated Subject Depth Layer** (`uSubjectDepthMap`) with boundary-clamped/extrapolated Sobel normals to prevent silhouette halos, plus independent `Subject Relief / Depth` and `Scene / Bg Relief` sliders.
  - **Full-Resolution Micro-Relief Pipeline:** Difference-of-Gaussians (DoG) micro-height extraction fused with macro depth and combined via Reoriented Normal Mapping (`Micro-Detail Strength`, `Detail Scale`, `Depth Contrast / Gamma`).
  - **3 Independent 3D Lights:** Point or directional lights with color gels, intensity (`0–12`), Z-height, falloff, and per-light or global targeting (`Subject Only` | `Background Only` | `Full Scene`).
  - **Physically Calibrated Shading:** Wrapped diffuse, dielectric specular with quick `Matte` / `Satin` / `Glossy` finishes, subtle Fresnel rim, and `Original Mix` blending.
- **Background Scene Matching & Full-Resolution Export**
  - Drop or import a custom background plate behind the separated subject, or toggle `Remove Background` for a clean transparent cutout.
  - **Match Background Colors** samples sky and edge hues from the background to auto-tune ambient and rim lighting.
  - Native Tauri export dialog for full-resolution **Full Composite** (PNG / JPG) or **Relit Subject Only (Transparent PNG)**.
- **Swiss Industrial Minimalist UI**
  - Stark flat wireframe interface with 1-click theme switching (`black` / `yellow` / `paper`), crosshair light gizmos, and 5 starter lighting presets (`Studio Key + Rim`, `Golden Hour`, `Neon Split`, `Moody Backlight`, `Soft Daylight`).

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `1` | Relit view |
| `2` | Original photo |
| `3` | Scene Depth map |
| `4` | Subject Depth map |
| `5` | Normal map |
| `6` | Subject Mask |
| `G` | Toggle light gizmos |
| `0` | Reset zoom & pan |

- **Drag gizmo:** Move light X/Y position
- **Scroll over gizmo:** Adjust light Z-height (spread)
- **Drag canvas / Scroll:** Pan & zoom viewport

## Prerequisites

- [Node.js](https://nodejs.org/) (v20+)
- [Rust](https://rustup.rs/) (stable toolchain for Tauri v2)
- Platform-specific [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS; WebView2 + Visual Studio C++ Build Tools on Windows)

## Getting Started

```bash
git clone https://github.com/ryurei-deauth/lumen-studio.git
cd lumen-studio
npm install
npm run tauri dev
```

### Build for Production

```bash
npm run tauri build
```

### Regenerate Bundled Sample Assets

```bash
npm run generate:assets
```

## Tech Stack

- **Desktop Shell:** Tauri v2 (Rust), `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`
- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Graphics:** Three.js + custom multi-pass GLSL `ShaderMaterial`
- **Local AI:** `@huggingface/transformers` (ONNX Runtime WebGPU / WASM)
