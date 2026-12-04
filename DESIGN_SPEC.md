# Spesifikasi Desain: Antigravity Pet

Dokumen ini merangkum seluruh keputusan desain final untuk membangun **Pet AI khusus Antigravity Desktop** dengan arsitektur khusus Windows yang super hemat RAM dan storage (tanpa Rust/Tauri maupun WebView2 tambahan di overlay).

---

## 1. Ringkasan & Lokasi Proyek

- **Target OS**: Khusus **Windows** (0 MB instalasi toolchain baru; memanfaatkan `g++ 14.2.0` MSYS2 UCRT64 dan `Node.js v24.18.0` yang sudah terpasang).
- **Source Repository**: `<repo-root>`
- **Target Instalasi Plugin Antigravity**: `%USERPROFILE%\.gemini\config\plugins\antigravity-pet`
  - Dideploy bersih dari source repo via `scripts/deploy-plugin.ps1` atau `npm.cmd run deploy` (0 `node_modules`, total bundle < 2 MB).
- **Penyimpanan State Persisten**: `${PLUGIN_DATA}/pet-state.json` (dikelola oleh server MCP agar tersinkron antara Panel Native dan Floating Overlay).

---

## 2. Bentuk Tampilan (Hybrid)

Pet tampil serentak dan tersinkronisasi melalui dua permukaan:

1. **Panel Native Antigravity (MCP App)**
   - Disajikan sebagai resource `ui://antigravity-pet/panel.html` dengan MIME `text/html;profile=mcp-app`.
   - Memiliki entrypoint ganda melalui `com.google.antigravity/ui.entrypoints`:
     - `aux_pane` (Side Pane — panel samping di dalam percakapan aktif, mendukung interaksi chat langsung).
     - `global` (Sidebar kiri — tampilan penuh tanpa terikat percakapan tertentu).
   - Dibundle menjadi 1 dokumen HTML self-contained dengan `esbuild` + `@modelcontextprotocol/ext-apps` (dev-only di repo source; tidak ada `node_modules` yang dideploy).
   - **Fungsi Panel**:
     - Menampilkan sprite pet live (HTML5 Canvas `image-rendering: pixelated`), status aktivitas agen, level/XP, energi, dan statistik sesi coding.
     - Pemilih karakter (3 karakter bawaan), palet warna, dan aksesoris.
     - Interaksi perawatan ringan (elus, beri snack).
     - Pengaturan bahasa (Indonesia/Inggris), pengaturan audio SFX (Mute/Unmute), serta tombol toggle nyala/mati & auto-start untuk Floating Desktop Overlay.
     - Tombol *Quick Actions* untuk mengajak ngobrol atau mengirim konteks/prompt cepat ke Antigravity (otomatis tersembunyi di `global` view karena tidak memiliki capability `message`/`updateModelContext`).

2. **Floating Desktop Overlay (Native C++ Win32 — `pet-overlay.exe`)**
   - Binary C++ Win32 standalone (~200–400 KB, **RAM ~3–10 MB**) berbasis `UpdateLayeredWindow` (32-bit premultiplied BGRA DIB dengan area `alpha=0` otomatis *click-through*) dan `WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` (tidak pernah mencuri fokus ketik dan **tanpa ikon System Tray** maupun Taskbar).
   - **Menyatu dengan Jendela Antigravity (`Antigravity.exe`)**:
     - Posisi overlay otomatis menempel (*docking*) di pojok kanan bawah jendela Antigravity, ikut bergeser saat jendela dipindah atau di-resize.
     - Otomatis ikut sembunyi saat Antigravity di-minimize atau saat pengguna pindah fokus ke aplikasi lain, dan langsung muncul kembali begitu Antigravity aktif.
   - **Interaksi**:
     - **Drag**: geser bebas dan simpan offset relatif terhadap jendela Antigravity ke state persisten.
     - **Klik tunggal pada pet**: elus pet (`happy` + XP ringan).
     - **Klik kanan**: menu cepat (Elus Pet, Beri Snack, Ganti Karakter, Suara SFX, Reset Posisi Pojok, Tutup Overlay).
   - **Lifecycle Pintar**:
     - Otomatis menyala saat Antigravity/MCP Server aktif (jika toggle `overlayAutoStart` dan `overlayEnabled` aktif).
     - Otomatis ikut tutup (grace period ~10 detik) saat Antigravity Desktop dan bridge lokal berhenti agar tidak menyisakan proses di background.

---

## 3. Arsitektur & Alur Data

```mermaid
flowchart LR
    AGY["Antigravity Desktop"] -->|"hooks.json -> bin/pet-hook.exe (~50 KB, <5 ms)"| Bridge["Pure Node.js MCP Server & HTTP/SSE Bridge"]
    AGY <-->|"MCP Tools (pet_open_panel, pet_say, pet_react, pet_get_status) & ui://"| Bridge
    Bridge <-->|"State Persisten"| Store[("${PLUGIN_DATA}/pet-state.json")]
    Sprites[("shared/pet-sprites.json")] -->|"Single Source of Truth"| Panel["Native Panel (HTML5 Canvas)"]
    Sprites -->|"Single Source of Truth"| Overlay["Win32 C++ Overlay (pet-overlay.exe)"]
    Bridge <-->|"MCP App PostMessage + app.callServerTool"| Panel
    Bridge <-->|"Localhost HTTP / SSE"| Overlay
    Panel -->|"app.sendMessage() / app.updateModelContext()"| AGY
```

---

## 4. Strategi Build (Single-Stage, Zero New Toolchain)

Semua komponen langsung dicompile dan dijalankan dalam **1 tahap** tanpa instalasi Rust, Cargo, atau MSVC Build Tools:

- **MCP Server & Event Bridge (`server/mcp-server.mjs`, `server/state-engine.mjs`)**: Pure Node.js ESM tanpa runtime dependencies (`0 node_modules` di folder plugin, RAM ~25–35 MB).
- **Hook Runner (`native/pet-hook.cpp` -> `bin/pet-hook.exe`)**: Binary C++ Win32 kecil (~50–100 KB) menggunakan WinHTTP (timeout ketat 250 ms) agar `hooks.json` tidak men-spawn `node.exe` berulang kali dan selalu mengembalikan `{}` dengan exit code `0`.
- **Floating Overlay (`native/pet-overlay.cpp` -> `bin/pet-overlay.exe`)**: Binary C++ Win32 statis penuh (tanpa ketergantungan DLL MSYS2 eksternal) menggunakan Win32 `CreateThread`, `CRITICAL_SECTION`, WinHTTP SSE, `UpdateLayeredWindow`, dan `PlaySoundW`.
- **Panel UI (`ui/panel.html`, `ui/panel.js`, `ui/build-ui.mjs`)**: Dibundle ke 1 file `dist/panel.html` menggunakan `esbuild` + `@modelcontextprotocol/ext-apps`.

---

## 5. Otak AI & Integrasi Antigravity (Hybrid 0-Token + Antigravity Native Only)

- **Tanpa API key eksternal** (tidak memakai provider pihak ketiga maupun Gemini API key terpisah).
- **Live Activity Mirroring (0-Token via `hooks.json` + `pet-hook.exe`)**:
  - Event `SessionStart`, `PreInvocation`, `PostToolUse`, `PostInvocation`, dan `Stop` dikirim ke bridge lokal untuk mengubah animasi, ekspresi, XP, energi, serta memunculkan *speech bubble* lokal secara instan tanpa biaya token (`PreToolUse` sengaja tidak dipakai agar tidak pernah mengganggu dialog izin eksekusi tool).
- **Speech Bubble & Notifikasi Pintar**:
  - Memunculkan balon teks (dan SFX opsional jika unmute) saat tugas selesai, agen menunggu persetujuan (`approval`), atau terjadi error pada eksekusi tool/terminal.
- **Quick Actions ke Antigravity**:
  - Dari Panel Native (`aux_pane`): menggunakan `app.sendMessage()` dan `app.updateModelContext()` setelah mengecek `app.getHostCapabilities()`.
- **Agent-Controlled Pet (MCP Tools)**:
  - Server MCP mengekspos `pet_open_panel`, `pet_say`, `pet_react`, `pet_get_status` untuk agen, serta `pet_app_action` (`visibility: ["app"]`) khusus UI Panel.
  - Aturan penggunaan ringan ditaruh di `rules/AGENTS.md` agar agen tahu kapan pantas menggunakan tool pet tanpa mengganggu tugas utama.

---

## 6. Visual, Karakter, Bahasa & Audio

- **Gaya Visual**: Default **Smooth Vector Chibi/Kawaii** anti-aliased (GDI+ pada Overlay C++ & HTML5 Canvas 2D pada Panel) dengan opsi **8-bit Pixel Art** (`shared/pet-sprites.json`) yang dapat ditukar kapan saja.
- **Ukuran Fleksibel**: Preset `S (75%) / M (100%) / L (135%) / XL (175%)`, slider halus `50%–200%` di Panel, submenu ukuran pada klik kanan Overlay, serta `Ctrl + Scroll` langsung di atas pet.
- **4 Karakter Bawaan** (dapat diganti kapan saja dari Panel Native atau menu klik kanan Overlay):
  1. **Astro-Bot** (`astro`)
  2. **Kucing** (`cat`)
  3. **Slime** (`slime`)
  4. **Fox Shiba** (`fox`)
- **Pelacak Tugas Otomatis (0-Token via Hooks)**:
  - Menampilkan judul tugas (`lastUserInput`), fokus/checklist aktif (`update_focus`, `update_steps`), aksi file/terminal yang selesai, serta ringkasan selesai/error pada Smart Bubble Overlay (muncul 10 detik saat selesai + hover peek saat idle) dan kartu **Tugas & Aktivitas** di Panel.
- **State Animasi yang Didukung (10 state)**:
  - `idle`, `thinking`, `coding`, `terminal`, `browsing`, `error`, `celebrate`, `approval`, `sleep`, `happy`.
- **Kepribadian & Bahasa Dialog**:
  - Default **Bahasa Indonesia santai & suportif** (tersedia toggle ke **Bahasa Inggris** di Panel Native).
- **Efek Suara (SFX — Dual Synth Anti-Dobel)**:
  - **Default Mute (Opt-in)** — tidak berbunyi sebelum diaktifkan pengguna.
  - **Tanpa file audio eksternal**: Overlay C++ menghasilkan gelombang PCM 8-bit di memori (`PlaySoundW` `SND_MEMORY | SND_ASYNC`) saat tersambung (`sfxTarget: "overlay"`), sedangkan Panel Native memakai Web Audio API hanya saat Overlay tidak aktif (`sfxTarget: "panel"`), sehingga bunyi tidak pernah dobel.

---

## 7. Mekanik Gamifikasi (Coding-Driven Progression)

- **Tanpa penalti negatif**: tidak ada mekanik lapar yang membuat pet sakit atau mati jika ditinggal lama.
- **Progresi Berbasis Aktivitas Coding**:
  - Aktivitas nyata di Antigravity (edit file, menjalankan perintah terminal, menyelesaikan giliran/tugas) otomatis memberi **XP**, mengisi **energi/semangat**, dan mencatat statistik sesi.
  - Naik level membuka **aksesoris pixel** (`none`, `crown`, `headphones`, `glasses`, `halo`) dan **palet warna** baru untuk tiap karakter.
- **Interaksi Ringan**:
  - Klik / elus pet dan tombol beri snack memicu reaksi `happy` + bonus interaksi ringan.
