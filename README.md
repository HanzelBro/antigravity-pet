# Antigravity Pet

A lightweight, window-docked coding companion plugin for **Antigravity Desktop** — built for tiny RAM & disk footprint with zero external runtime dependencies.

- **OS**: Windows 10 / 11 (x64 & ARM64 — full native overlay); macOS & Linux (MCP App Panel + 0-token task tracking)
- **Overlay RAM**: ~12 MB WorkingSet on Windows (pure Win32 + GDI+, no Electron/Tauri/WebView2)
- **Installed Bundle**: < 1.3 MB total (`0` runtime `node_modules`)
- **AI Cost**: **0 extra tokens** for live activity tracking via Antigravity lifecycle hooks
- **License**: [MIT](./LICENSE)

[English](#english) | [Bahasa Indonesia](#bahasa-indonesia)

---

## English

### Features

- **Dual Visual Styles**: Switch anytime between **Smooth Vector Chibi/Kawaii** (anti-aliased GDI+ on Desktop & Canvas 2D in Panel) and classic **8-bit Pixel Art** (`shared/pet-sprites.json`).
- **4 Built-in Characters**: **Astro-Bot** (`astro`), **Cat** (`cat`), **Slime** (`slime`), and **Fox Shiba** (`fox`), each with unlockable palettes and accessories (`none`, `crown`, `headphones`, `glasses`, `halo`).
- **Flexible Resizing (`50%`–`200%`)**: Presets `S (75%) / M (100%) / L (135%) / XL (175%)`, smooth slider in Panel, right-click submenu, or `Ctrl + Scroll` directly over the pet.
- **Window-Docked or Standalone Overlay (Zero Tray Clutter)**: Automatically docks to the bottom-right corner of your `Antigravity.exe` window (or switches live to **Always-On-Top Standalone** mode via the Panel or right-click menu), moves with it, hides when Antigravity loses focus or minimizes, never steals keyboard focus (`WS_EX_NOACTIVATE`), and leaves **no System Tray icon**.
- **Per-Monitor DPI v2 & Adaptive FPS**: Crisp scaling across mixed-DPI displays and throttled animation cadence (`idle` / `sleep` / `pixel` / reduced-motion) for minimal CPU usage.
- **Automatic 0-Token Task Tracker**: Listens to Antigravity hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `PostInvocation`, `Stop`) via the cross-OS `node server/pet-hook.mjs` runner with dynamic pattern-based tool matching (`coding`, `terminal`, `browsing`, `inspect`, `approval`, `subagent`):
  - Live **Smart Bubble** above the pet showing current goal, active step progress (`[done/total]`), edited file, or terminal command.
  - Stays visible for ~10s on task completion or error, and supports **hover-to-peek** the last finished task when idle.
  - Full **Tasks & Activity** checklist card and recent history in the native MCP App Panel.
- **Multi-Window Shared Bridge**: Multiple Antigravity windows share one primary bridge and overlay safely via automatic secondary forwarding and failover.
- **Hybrid Native UI**: Works simultaneously as a synchronized **MCP App Panel** (`@modelcontextprotocol/ext-apps` v2.2.0, Antigravity Side Pane + Left Sidebar) and a floating **Win32 Desktop Overlay** (Windows only; panel degrades cleanly on macOS/Linux).
- **Coding-Driven Progression & Optional Audio**: Coding edits, terminal runs, and completed turns grant XP, level-ups, and unlock cosmetics with zero negative penalties. Synthesized 8-bit PCM SFX are opt-in (muted by default) with smart dual-synth routing so Overlay and Panel never double-play.

### Platform Support Matrix

| Platform | MCP App Panel & 0-Token Tracker | Native Desktop Overlay | Installer / Build |
| :--- | :---: | :---: | :--- |
| **Windows 10/11 (x64)** | Yes | Yes (Win32 + GDI+) | `scripts/install.ps1` / `antigravity-pet-windows-x64.zip` |
| **Windows 10/11 (ARM64)** | Yes | Yes (x64 static emulation fallback, or native `clangarm64` build) | `scripts/install.ps1` / `build-native.ps1 -Arch arm64` |
| **macOS / Linux** | Yes | Disabled (`Win Only` badge) | `scripts/install.sh` (skips `.exe`) |

### Requirements

- **Antigravity Desktop**
- **Node.js 18+** in `PATH` (runs the pure-ESM MCP server and cross-OS `server/pet-hook.mjs` hook)
- *Only if building native overlay from source (Windows)*: MSYS2 UCRT64 `g++` (`C:\msys64\ucrt64\bin\g++.exe`) for x64, or MSYS2 CLANGARM64 `clang++` (`C:\msys64\clangarm64\bin\clang++.exe`) for ARM64

### Installation

#### Option 1 — Quick Install from GitHub Releases (Recommended, no compiler needed)

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/HanzelBro/antigravity-pet/main/scripts/install.ps1 | iex
```

Or specify the repository explicitly:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/HanzelBro/antigravity-pet/main/scripts/install.ps1))) -Repo "HanzelBro/antigravity-pet"
```

**macOS / Linux (Bash — panel-only mode):**

```bash
curl -fsSL https://raw.githubusercontent.com/HanzelBro/antigravity-pet/main/scripts/install.sh | bash -s -- --from-release
```

#### Option 2 — Manual ZIP Install

1. Download `antigravity-pet-windows-x64.zip` from [GitHub Releases](https://github.com/HanzelBro/antigravity-pet/releases/latest).
2. Extract its contents directly into:
   ```text
   %USERPROFILE%\.gemini\config\plugins\antigravity-pet
   ```
   *(Make sure `plugin.json` is directly inside `antigravity-pet\plugin.json`.)*
3. Restart **Antigravity Desktop** (or reload MCP servers in **Settings → Plugins**).

#### Option 3 — Build & Deploy from Source

```powershell
git clone https://github.com/HanzelBro/antigravity-pet.git
cd antigravity-pet
npm install
npm run deploy
```

On macOS / Linux, run `./scripts/install.sh --from-source` instead. Then restart **Antigravity Desktop**.

### Controls & Usage

- **Move pet**: Left-click and drag anywhere inside the Antigravity window (offset persists across sessions).
- **Pet / praise**: Single left-click on the pet.
- **Peek last completed task**: Hover your mouse over the pet while idle.
- **Resize quickly**: Hold `Ctrl` and scroll the mouse wheel over the pet (`50%`–`200%`).
- **Context menu**: Right-click the pet for Visual Style, Size presets, Character picker, Always-On-Top (Standalone) toggle, Sound Effects toggle, Reset Corner Position, or Close Overlay.
- **Full Panel**: Open **Antigravity Pet** from the Antigravity sidebar or ask the agent `"Open the Antigravity Pet panel"`.
- **MCP Tools exposed to the agent**: `pet_open_panel`, `pet_say`, `pet_react`, `pet_get_status`.

### Uninstall

Run from a cloned repo (or download `scripts/uninstall.ps1`):

```powershell
# Remove plugin files while keeping saved level/XP/settings
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1

# Also delete saved pet progress & settings
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1 -PurgeData
```

### Development & Releasing

```powershell
npm run build    # Bundle UI (dist/panel.html) + compile Win32 binaries (dist/bin/*.exe)
npm test         # Run end-to-end MCP, hook, overlay SSE, and RAM assertions
npm run package  # Create dist/antigravity-pet-windows-x64.zip
npm run deploy   # Build and install directly to %USERPROFILE%\.gemini\config\plugins\antigravity-pet
```

Pushing a version tag (e.g., `git tag v1.1.0 && git push origin v1.1.0`) automatically builds, runs `objdump` DLL audits + Windows/Linux `tests/verify.mjs`, and publishes `antigravity-pet-windows-x64.zip` to GitHub Releases. See [DESIGN_SPEC.md](./DESIGN_SPEC.md) for architectural details.

---

## Bahasa Indonesia

### Fitur Utama

- **Dua Gaya Visual**: Tukar kapan saja antara mode **Smooth Vector Chibi/Kawaii** (anti-aliased GDI+ di Overlay & Canvas 2D di Panel) dan mode klasik **8-bit Pixel Art** (`shared/pet-sprites.json`).
- **4 Karakter Bawaan**: **Astro-Bot** (`astro`), **Kucing** (`cat`), **Slime** (`slime`), dan **Fox Shiba** (`fox`), lengkap dengan palet warna dan aksesoris (`none`, `crown`, `headphones`, `glasses`, `halo`) yang terbuka seiring naik level.
- **Ukuran Fleksibel (`50%`–`200%`)**: Preset cepat `S (75%) / M (100%) / L (135%) / XL (175%)`, slider halus di Panel, menu klik kanan, atau `Ctrl + Scroll` langsung di atas pet.
- **Menyatu atau Standalone (Tanpa System Tray)**: Overlay menempel otomatis di pojok kanan bawah jendela `Antigravity.exe` (atau beralih langsung ke mode **Selalu di Atas / Standalone** via Panel atau klik kanan), ikut bergerak/bersembunyi saat Antigravity di-minimize atau kehilangan fokus, tidak pernah mencuri fokus ketik (`WS_EX_NOACTIVATE`), dan **tidak memenuhi System Tray**.
- **Per-Monitor DPI v2 & Adaptive FPS**: Tampilan tajam di layar multi-DPI dan animasi hemat CPU (`idle` / `sleep` / `pixel` / reduced-motion).
- **Pelacak Tugas Otomatis (0 Token)**: Memanfaatkan hooks Antigravity (`SessionStart`, `PreInvocation`, `PostToolUse`, `PostInvocation`, `Stop`) lewat runner lintas-OS `node server/pet-hook.mjs` dengan pencocokan tool berbasis pola dinamis (`coding`, `terminal`, `browsing`, `inspect`, `approval`, `subagent`):
  - **Smart Bubble** live menampilkan tujuan tugas aktif, progres checklist langkah (`[selesai/total]`), file yang sedang diedit, atau perintah terminal.
  - Tetap muncul ~10 detik saat tugas selesai atau error, dan bisa **hover di atas pet** saat idle untuk mengintip tugas terakhir yang selesai.
  - Kartu **Tugas & Aktivitas** beserta riwayat tugas terbaru tersedia di Panel MCP App.
- **Bridge Multi-Window**: Banyak jendela Antigravity berbagi satu bridge utama dan overlay secara aman dengan forwarding sekunder serta failover otomatis.
- **Tampilan Hybrid Tersinkron**: Hadir serentak sebagai **Panel Native** (`@modelcontextprotocol/ext-apps` v2.2.0, Side Pane + Sidebar kiri) dan **Floating Overlay** ringan di Windows (mode panel-only rapi di macOS/Linux).
- **Progresi Coding & Audio Opsional**: Aktivitas coding nyata memberi XP dan menaikkan level tanpa hukuman negatif. Efek suara 8-bit bersifat opsional (mute secara default) dan tidak pernah berbunyi ganda antara Panel dan Overlay.

### Dukungan Platform

- **Windows 10/11 (x64)**: Penuh (Panel + Overlay Win32 native).
- **Windows 10/11 (ARM64)**: Penuh (`scripts/install.ps1` otomatis fallback ke biner statis x64 via emulasi, atau build native via `build-native.ps1 -Arch arm64` + MSYS2 `clangarm64`).
- **macOS / Linux**: Mode Panel + pelacak tugas 0-token via `scripts/install.sh` (overlay desktop dinonaktifkan dengan badge `Khusus Win`).

### Persyaratan

- **Antigravity Desktop**
- **Node.js 18+** di `PATH`
- *Khusus build overlay native dari source (Windows)*: MSYS2 UCRT64 `g++` (`C:\msys64\ucrt64\bin\g++.exe`) untuk x64 atau CLANGARM64 `clang++` (`C:\msys64\clangarm64\bin\clang++.exe`) untuk ARM64

### Cara Instalasi

#### Opsi 1 — Instalasi Cepat via GitHub Releases (Direkomendasikan, tanpa compiler)

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/HanzelBro/antigravity-pet/main/scripts/install.ps1 | iex
```

**macOS / Linux (Bash — mode panel-only):**

```bash
curl -fsSL https://raw.githubusercontent.com/HanzelBro/antigravity-pet/main/scripts/install.sh | bash -s -- --from-release
```

#### Opsi 2 — Instalasi Manual dari File ZIP Release

1. Unduh `antigravity-pet-windows-x64.zip` dari halaman [GitHub Releases](https://github.com/HanzelBro/antigravity-pet/releases/latest).
2. Ekstrak seluruh isinya langsung ke folder:
   ```text
   %USERPROFILE%\.gemini\config\plugins\antigravity-pet
   ```
   *(Pastikan file `plugin.json` berada langsung di `antigravity-pet\plugin.json`.)*
3. Restart **Antigravity Desktop** (atau muat ulang server MCP di **Settings → Plugins**).

#### Opsi 3 — Build & Deploy dari Source

```powershell
git clone https://github.com/HanzelBro/antigravity-pet.git
cd antigravity-pet
npm install
npm run deploy
```

Di macOS / Linux, jalankan `./scripts/install.sh --from-source`. Setelah itu restart **Antigravity Desktop**.

### Kontrol & Penggunaan

- **Geser posisi**: Klik kiri dan seret pet ke area jendela Antigravity yang diinginkan (posisi tersimpan permanen).
- **Elus pet**: Klik kiri sekali pada pet.
- **Intip tugas terakhir**: Arahkan kursor (hover) ke atas pet saat sedang idle.
- **Ubah ukuran cepat**: Tahan `Ctrl` lalu scroll mouse di atas pet (`50%`–`200%`).
- **Menu cepat**: Klik kanan pada pet untuk mengganti Gaya Visual, Ukuran, Karakter, Mode Selalu di Atas (Standalone), Audio SFX, Reset Posisi Pojok, atau Tutup Overlay.
- **Panel Lengkap**: Buka **Antigravity Pet** dari sidebar kiri atau minta agen `"Open the Antigravity Pet panel"`.

### Uninstall

```powershell
# Hapus plugin tetapi simpan data level/XP/pengaturan pet
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1

# Hapus plugin beserta seluruh data progres & pengaturan
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1 -PurgeData
```
