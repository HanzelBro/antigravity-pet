# Antigravity Pet

A lightweight, window-docked coding companion plugin for **Antigravity Desktop** on Windows — built for tiny RAM & disk footprint with zero external runtime dependencies.

- **OS**: Windows 10 / 11 (x64)
- **Overlay RAM**: ~12 MB WorkingSet (pure Win32 + GDI+, no Electron/Tauri/WebView2)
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
- **Window-Docked Overlay (Zero Tray Clutter)**: Automatically docks to the bottom-right corner of your `Antigravity.exe` window, moves with it, hides when Antigravity loses focus or minimizes, never steals keyboard focus (`WS_EX_NOACTIVATE`), and leaves **no System Tray icon**.
- **Automatic 0-Token Task Tracker**: Listens to Antigravity hooks (`SessionStart`, `PreInvocation`, `PostToolUse`, `PostInvocation`, `Stop`) without interrupting tool approval prompts:
  - Live **Smart Bubble** above the pet showing current goal, active step progress (`[done/total]`), edited file, or terminal command.
  - Stays visible for ~10s on task completion or error, and supports **hover-to-peek** the last finished task when idle.
  - Full **Tasks & Activity** checklist card and recent history in the native MCP App Panel.
- **Hybrid Native UI**: Works simultaneously as a synchronized **MCP App Panel** (Antigravity Side Pane + Left Sidebar) and a floating **Win32 Desktop Overlay**.
- **Coding-Driven Progression & Optional Audio**: Coding edits, terminal runs, and completed turns grant XP, level-ups, and unlock cosmetics with zero negative penalties. Synthesized 8-bit PCM SFX are opt-in (muted by default) with smart dual-synth routing so Overlay and Panel never double-play.

### Requirements

- **Windows 10 / 11 (x64)**
- **Antigravity Desktop**
- **Node.js 18+** in `PATH` (runs the pure-ESM MCP server)
- *Only if building from source*: MSYS2 UCRT64 `g++` (`C:\msys64\ucrt64\bin\g++.exe`)

### Installation

#### Option 1 — Quick Install from GitHub Releases (Recommended, no compiler needed)

Open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/YOUR_GITHUB_USERNAME/antigravity-pet/main/scripts/install.ps1 | iex
```

Or specify the repository explicitly:

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/YOUR_GITHUB_USERNAME/antigravity-pet/main/scripts/install.ps1))) -Repo "YOUR_GITHUB_USERNAME/antigravity-pet"
```

#### Option 2 — Manual ZIP Install

1. Download `antigravity-pet-windows-x64.zip` from [GitHub Releases](https://github.com/YOUR_GITHUB_USERNAME/antigravity-pet/releases/latest).
2. Extract its contents directly into:
   ```text
   %USERPROFILE%\.gemini\config\plugins\antigravity-pet
   ```
   *(Make sure `plugin.json` is directly inside `antigravity-pet\plugin.json`.)*
3. Restart **Antigravity Desktop** (or reload MCP servers in **Settings → Plugins**).

#### Option 3 — Build & Deploy from Source

```powershell
git clone https://github.com/YOUR_GITHUB_USERNAME/antigravity-pet.git
cd antigravity-pet
npm install
npm run deploy
```

Then restart **Antigravity Desktop**.

### Controls & Usage

- **Move pet**: Left-click and drag anywhere inside the Antigravity window (offset persists across sessions).
- **Pet / praise**: Single left-click on the pet.
- **Peek last completed task**: Hover your mouse over the pet while idle.
- **Resize quickly**: Hold `Ctrl` and scroll the mouse wheel over the pet (`50%`–`200%`).
- **Context menu**: Right-click the pet for Visual Style, Size presets, Character picker, Sound Effects toggle, Reset Corner Position, or Close Overlay.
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

Pushing a version tag (e.g., `git tag v1.0.0 && git push origin v1.0.0`) automatically builds, runs `objdump` DLL audits + `tests/verify.mjs`, and publishes `antigravity-pet-windows-x64.zip` to GitHub Releases. See [DESIGN_SPEC.md](./DESIGN_SPEC.md) for architectural details.

---

## Bahasa Indonesia

### Fitur Utama

- **Dua Gaya Visual**: Tukar kapan saja antara mode **Smooth Vector Chibi/Kawaii** (anti-aliased GDI+ di Overlay & Canvas 2D di Panel) dan mode klasik **8-bit Pixel Art** (`shared/pet-sprites.json`).
- **4 Karakter Bawaan**: **Astro-Bot** (`astro`), **Kucing** (`cat`), **Slime** (`slime`), dan **Fox Shiba** (`fox`), lengkap dengan palet warna dan aksesoris (`none`, `crown`, `headphones`, `glasses`, `halo`) yang terbuka seiring naik level.
- **Ukuran Fleksibel (`50%`–`200%`)**: Preset cepat `S (75%) / M (100%) / L (135%) / XL (175%)`, slider halus di Panel, menu klik kanan, atau `Ctrl + Scroll` langsung di atas pet.
- **Menyatu dengan Jendela Antigravity (Tanpa System Tray)**: Overlay menempel otomatis di pojok kanan bawah jendela `Antigravity.exe`, ikut bergerak/bersembunyi saat Antigravity di-minimize atau kehilangan fokus, tidak pernah mencuri fokus ketik (`WS_EX_NOACTIVATE`), dan **tidak memenuhi System Tray**.
- **Pelacak Tugas Otomatis (0 Token)**: Memanfaatkan hooks Antigravity (`SessionStart`, `PreInvocation`, `PostToolUse`, `PostInvocation`, `Stop`) tanpa mengganggu dialog persetujuan tool:
  - **Smart Bubble** live menampilkan tujuan tugas aktif, progres checklist langkah (`[selesai/total]`), file yang sedang diedit, atau perintah terminal.
  - Tetap muncul ~10 detik saat tugas selesai atau error, dan bisa **hover di atas pet** saat idle untuk mengintip tugas terakhir yang selesai.
  - Kartu **Tugas & Aktivitas** beserta riwayat tugas terbaru tersedia di Panel MCP App.
- **Tampilan Hybrid Tersinkron**: Hadir serentak sebagai **Panel Native** di dalam Antigravity (Side Pane + Sidebar kiri) dan **Floating Overlay** ringan di atas jendela Antigravity.
- **Progresi Coding & Audio Opsional**: Aktivitas coding nyata memberi XP dan menaikkan level tanpa hukuman negatif. Efek suara 8-bit bersifat opsional (mute secara default) dan tidak pernah berbunyi ganda antara Panel dan Overlay.

### Persyaratan

- **Windows 10 / 11 (x64)**
- **Antigravity Desktop**
- **Node.js 18+** di `PATH`
- *Khusus jika build dari source*: MSYS2 UCRT64 `g++` (`C:\msys64\ucrt64\bin\g++.exe`)

### Cara Instalasi

#### Opsi 1 — Instalasi Cepat via GitHub Releases (Direkomendasikan, tanpa compiler)

Buka PowerShell lalu jalankan:

```powershell
irm https://raw.githubusercontent.com/YOUR_GITHUB_USERNAME/antigravity-pet/main/scripts/install.ps1 | iex
```

#### Opsi 2 — Instalasi Manual dari File ZIP Release

1. Unduh `antigravity-pet-windows-x64.zip` dari halaman [GitHub Releases](https://github.com/YOUR_GITHUB_USERNAME/antigravity-pet/releases/latest).
2. Ekstrak seluruh isinya langsung ke folder:
   ```text
   %USERPROFILE%\.gemini\config\plugins\antigravity-pet
   ```
   *(Pastikan file `plugin.json` berada langsung di `antigravity-pet\plugin.json`.)*
3. Restart **Antigravity Desktop** (atau muat ulang server MCP di **Settings → Plugins**).

#### Opsi 3 — Build & Deploy dari Source

```powershell
git clone https://github.com/YOUR_GITHUB_USERNAME/antigravity-pet.git
cd antigravity-pet
npm install
npm run deploy
```

Setelah itu restart **Antigravity Desktop**.

### Kontrol & Penggunaan

- **Geser posisi**: Klik kiri dan seret pet ke area jendela Antigravity yang diinginkan (posisi tersimpan permanen).
- **Elus pet**: Klik kiri sekali pada pet.
- **Intip tugas terakhir**: Arahkan kursor (hover) ke atas pet saat sedang idle.
- **Ubah ukuran cepat**: Tahan `Ctrl` lalu scroll mouse di atas pet (`50%`–`200%`).
- **Menu cepat**: Klik kanan pada pet untuk mengganti Gaya Visual, Ukuran, Karakter, Audio SFX, Reset Posisi Pojok, atau Tutup Overlay.
- **Panel Lengkap**: Buka **Antigravity Pet** dari sidebar kiri atau minta agen `"Open the Antigravity Pet panel"`.

### Uninstall

```powershell
# Hapus plugin tetapi simpan data level/XP/pengaturan pet
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1

# Hapus plugin beserta seluruh data progres & pengaturan
powershell -ExecutionPolicy Bypass -File scripts/uninstall.ps1 -PurgeData
```
