import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import SPRITES from '../shared/pet-sprites.json';

const I18N = {
  id: {
    energy: 'Semangat',
    pet: '✋ Elus',
    snack: '🍪 Beri Snack',
    tasks: 'Tugas & Aktivitas',
    taskWorking: 'Sedang Bekerja',
    taskDone: 'Selesai',
    taskIdle: 'Idle',
    noActiveTask: 'Belum ada tugas aktif',
    focusPrefix: 'Fokus:',
    history: 'Riwayat Selesai',
    styleSize: 'Gaya Visual & Ukuran Pet',
    styleSmooth: '✨ Smooth Chibi',
    stylePixel: '👾 8-bit Pixel',
    stats: 'Statistik Coding',
    sSessions: 'Sesi',
    sEdits: 'Edit',
    sCommands: 'Terminal',
    sTurns: 'Selesai',
    char: 'Karakter',
    palette: 'Palet Warna',
    acc: 'Aksesoris',
    settings: 'Pengaturan',
    quick: 'Aksi Cepat ke Antigravity',
    chatPet: '💬 Sapa Pet di Chat',
    attachCtx: '📎 Lampirkan Status Pet',
    emptyBubble: 'Siap nemenin ngoding!',
    overlayOn: 'Overlay: Aktif',
    overlayOff: 'Overlay: Mati',
    overlayWinOnly: 'Overlay: Khusus Win',
    overlayUnsupportedTip: 'Overlay desktop hanya tersedia di Windows 10/11',
    langLabel: '🌐 Bahasa: ID',
    sfxMute: '🔇 SFX: Mute',
    sfxOn: '🔊 SFX: Aktif',
    ovToggleOn: '🪟 Overlay: Nyala',
    ovToggleOff: '🪟 Overlay: Mati',
    autoOn: '🚀 Auto-Start: Nyala',
    autoOff: '🚀 Auto-Start: Mati',
    dockDocked: '📌 Mode: Dock',
    dockStandalone: '📌 Mode: Standalone',
    ctxAttached: 'Status pet ditambahkan ke konteks pesan berikutnya.',
  },
  en: {
    energy: 'Energy',
    pet: '✋ Pet',
    snack: '🍪 Feed Snack',
    tasks: 'Tasks & Activity',
    taskWorking: 'Working',
    taskDone: 'Done',
    taskIdle: 'Idle',
    noActiveTask: 'No active task yet',
    focusPrefix: 'Focus:',
    history: 'Recent Completed',
    styleSize: 'Visual Style & Pet Size',
    styleSmooth: '✨ Smooth Chibi',
    stylePixel: '👾 8-bit Pixel',
    stats: 'Coding Stats',
    sSessions: 'Sessions',
    sEdits: 'Edits',
    sCommands: 'Terminal',
    sTurns: 'Done',
    char: 'Character',
    palette: 'Color Palette',
    acc: 'Accessory',
    settings: 'Settings',
    quick: 'Quick Actions',
    chatPet: '💬 Say Hi to Pet in Chat',
    attachCtx: '📎 Attach Pet Status',
    emptyBubble: 'Ready to code with you!',
    overlayOn: 'Overlay: Live',
    overlayOff: 'Overlay: Off',
    overlayWinOnly: 'Overlay: Win Only',
    overlayUnsupportedTip: 'Desktop overlay is available on Windows 10/11 only',
    langLabel: '🌐 Language: EN',
    sfxMute: '🔇 SFX: Muted',
    sfxOn: '🔊 SFX: On',
    ovToggleOn: '🪟 Overlay: On',
    ovToggleOff: '🪟 Overlay: Off',
    autoOn: '🚀 Auto-Start: On',
    autoOff: '🚀 Auto-Start: Off',
    dockDocked: '📌 Mode: Docked',
    dockStandalone: '📌 Mode: Standalone',
    ctxAttached: 'Pet status attached to your next message context.',
  },
};

const LOGICAL_CANVAS = 272;
let currentCanvasDpr = 0;
let currentState = null;
let animFrame = 0;
let animTime = 0;
let pollInFlight = false;
let lastPlayedSfxSeq = 0;
let audioCtx = null;
let hostCaps = {};
let scaleDebounceTimer = null;
let lastRenderedKey = '';
let lastCatalogKey = '';
let rafId = 0;
const reducedMotionQuery = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

const canvas = document.getElementById('pet-canvas');
const ctx = canvas.getContext('2d');

function syncCanvasDpr() {
  const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);
  const targetPx = Math.round(136 * dpr);
  if (canvas.width !== targetPx || canvas.height !== targetPx || currentCanvasDpr !== dpr) {
    canvas.width = targetPx;
    canvas.height = targetPx;
    currentCanvasDpr = dpr;
  }
  const scale = targetPx / LOGICAL_CANVAS;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}

function play8BitSfx(type) {
  try {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!audioCtx) audioCtx = new AudioContextCtor();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const patterns = {
      click: [[523, 0.05]],
      happy: [[523, 0.06], [659, 0.06], [784, 0.09]],
      snack: [[440, 0.06], [587, 0.06], [880, 0.1]],
      celebrate: [[523, 0.07], [659, 0.07], [784, 0.07], [1046, 0.14]],
      levelup: [[523, 0.06], [659, 0.06], [784, 0.06], [1046, 0.08], [1318, 0.14]],
      approval: [[587, 0.08], [880, 0.12]],
      error: [[330, 0.09], [220, 0.15]],
      notify: [[659, 0.06], [784, 0.08]],
    };

    const notes = patterns[type] || patterns.notify;
    let when = audioCtx.currentTime;
    for (const [freq, dur] of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, when);
      gain.gain.setValueAtTime(0.06, when);
      gain.gain.exponentialRampToValueAtTime(0.001, when + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(when);
      osc.stop(when + dur);
      when += dur + 0.015;
    }
  } catch {
    // Ignore audio errors if autoplay is blocked
  }
}

function hexWithAlpha(hex, alpha) {
  const clean = (hex || '#ffffff').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function roundRectPath(c, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

function drawEllipse(c, cx, cy, rx, ry) {
  c.beginPath();
  c.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
}

function drawChibiFaceCanvas(c, faceCx, faceCy, s, mood, blinking, colors, isDarkVisor) {
  const eyeCol = isDarkVisor ? colors['4'] || '#38bdf8' : colors['0'] || '#1b2136';
  const outlineCol = colors['0'] || '#1b2136';
  const blushCol = colors['5'] || '#fb7185';
  const alertCol = colors['6'] || '#f43f5e';
  const goldCol = colors['7'] || '#facc15';

  const eyeDx = 11.5 * s;
  const eyeY = faceCy - 1.5 * s;
  const eyeRx = 3.8 * s;
  const eyeRy = 4.6 * s;

  if (!isDarkVisor) {
    c.fillStyle = hexWithAlpha(blushCol, mood === 'happy' || mood === 'celebrate' ? 0.65 : 0.42);
    drawEllipse(c, faceCx - 16.5 * s, faceCy + 4.8 * s, 4.6 * s, 2.7 * s);
    c.fill();
    drawEllipse(c, faceCx + 16.5 * s, faceCy + 4.8 * s, 4.6 * s, 2.7 * s);
    c.fill();
  }

  c.strokeStyle = isDarkVisor ? eyeCol : outlineCol;
  c.lineWidth = Math.max(2, 2.2 * s);
  c.lineCap = 'round';
  c.lineJoin = 'round';

  if (mood === 'sleep') {
    for (const side of [-1, 1]) {
      c.beginPath();
      c.arc(faceCx + side * eyeDx, eyeY - 1 * s, 4 * s, 0.15 * Math.PI, 0.85 * Math.PI);
      c.stroke();
    }
    c.fillStyle = outlineCol;
    drawEllipse(c, faceCx, faceCy + 6.5 * s, 2.2 * s, 2.2 * s);
    c.fill();
    return;
  }

  if (mood === 'error') {
    c.strokeStyle = alertCol;
    c.lineWidth = Math.max(2.4, 2.5 * s);
    const d = 3.2 * s;
    for (const side of [-1, 1]) {
      const ex = faceCx + side * eyeDx;
      c.beginPath();
      c.moveTo(ex - d, eyeY - d);
      c.lineTo(ex + d, eyeY + d);
      c.moveTo(ex + d, eyeY - d);
      c.lineTo(ex - d, eyeY + d);
      c.stroke();
    }
    c.beginPath();
    c.arc(faceCx, faceCy + 8.5 * s, 5.5 * s, 1.15 * Math.PI, 1.85 * Math.PI);
    c.stroke();
    return;
  }

  if (mood === 'happy' || mood === 'celebrate') {
    for (const side of [-1, 1]) {
      c.beginPath();
      c.arc(faceCx + side * eyeDx, eyeY + 1.5 * s, 4.2 * s, 1.1 * Math.PI, 1.9 * Math.PI);
      c.stroke();
    }
    c.fillStyle = isDarkVisor ? goldCol : '#f47284';
    c.beginPath();
    c.arc(faceCx, faceCy + 3.8 * s, 5.2 * s, 0, Math.PI);
    c.closePath();
    c.fill();
    c.stroke();
    return;
  }

  if (blinking) {
    for (const side of [-1, 1]) {
      const ex = faceCx + side * eyeDx;
      c.beginPath();
      c.moveTo(ex - 4 * s, eyeY);
      c.lineTo(ex + 4 * s, eyeY);
      c.stroke();
    }
  } else {
    let lookX = 0;
    let lookY = 0;
    if (mood === 'thinking' || mood === 'approval') {
      lookX = Math.sin(animTime * 2.2) * 1.3 * s;
      lookY = -1.1 * s;
    } else if (mood === 'coding' || mood === 'terminal' || mood === 'browsing') {
      lookX = Math.sin(animTime * 5.0) * 1.4 * s;
      lookY = 0.6 * s;
    }
    for (const side of [-1, 1]) {
      const ex = faceCx + side * eyeDx + lookX;
      const ey = eyeY + lookY;
      c.fillStyle = isDarkVisor ? eyeCol : outlineCol;
      drawEllipse(c, ex, ey, eyeRx, eyeRy);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.95)';
      drawEllipse(c, ex - 1.3 * s, ey - 1.6 * s, 1.45 * s, 1.65 * s);
      c.fill();
      drawEllipse(c, ex + 1.2 * s, ey + 1.5 * s, 0.7 * s, 0.7 * s);
      c.fill();
    }
  }

  if (mood === 'thinking' || mood === 'approval') {
    c.fillStyle = isDarkVisor ? eyeCol : outlineCol;
    drawEllipse(c, faceCx + 1 * s, faceCy + 6 * s, 1.9 * s, 2.2 * s);
    c.fill();
  } else {
    c.beginPath();
    c.arc(faceCx - 2.2 * s, faceCy + 4.2 * s, 2.3 * s, 0.1 * Math.PI, 0.9 * Math.PI);
    c.stroke();
    c.beginPath();
    c.arc(faceCx + 2.2 * s, faceCy + 4.2 * s, 2.3 * s, 0.1 * Math.PI, 0.9 * Math.PI);
    c.stroke();
  }
}

function drawSmoothAccessoryCanvas(c, accId, headCx, headCy, s) {
  if (!accId || accId === 'none') return;
  if (accId === 'crown') {
    const y = headCy - 24 * s;
    const g = c.createLinearGradient(headCx, y - 6 * s, headCx, y + 8 * s);
    g.addColorStop(0, '#fde047');
    g.addColorStop(1, '#eab308');
    c.fillStyle = g;
    c.strokeStyle = '#713f12';
    c.lineWidth = Math.max(1.8, 1.8 * s);
    c.beginPath();
    c.moveTo(headCx - 11 * s, y + 8 * s);
    c.lineTo(headCx - 13 * s, y - 3 * s);
    c.lineTo(headCx - 5 * s, y + 3 * s);
    c.lineTo(headCx, y - 6 * s);
    c.lineTo(headCx + 5 * s, y + 3 * s);
    c.lineTo(headCx + 13 * s, y - 3 * s);
    c.lineTo(headCx + 11 * s, y + 8 * s);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#f43f5e';
    drawEllipse(c, headCx, y + 4 * s, 2.1 * s, 2.1 * s);
    c.fill();
  } else if (accId === 'halo') {
    const y = headCy - 27 * s + Math.sin(animTime * 3) * 1.8 * s;
    c.strokeStyle = 'rgba(254, 240, 138, 0.45)';
    c.lineWidth = 6 * s;
    drawEllipse(c, headCx, y, 13 * s, 4.2 * s);
    c.stroke();
    c.strokeStyle = '#facc15';
    c.lineWidth = 2.6 * s;
    drawEllipse(c, headCx, y, 13 * s, 4.2 * s);
    c.stroke();
  } else if (accId === 'headphones') {
    c.strokeStyle = '#334155';
    c.lineWidth = 4 * s;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(headCx, headCy - 7 * s, 24 * s, 1.06 * Math.PI, 1.94 * Math.PI);
    c.stroke();
    for (const side of [-1, 1]) {
      const ex = headCx + side * 24.5 * s;
      c.fillStyle = '#1e293b';
      drawEllipse(c, ex, headCy - 1 * s, 4.8 * s, 7.2 * s);
      c.fill();
      c.fillStyle = '#38bdf8';
      drawEllipse(c, ex - side * 1 * s, headCy - 1 * s, 2.2 * s, 4.8 * s);
      c.fill();
    }
  } else if (accId === 'glasses') {
    const eyeDx = 11.5 * s;
    const gy = headCy - 1.5 * s;
    c.strokeStyle = '#1e293b';
    c.fillStyle = 'rgba(56, 189, 248, 0.25)';
    c.lineWidth = 2.2 * s;
    for (const side of [-1, 1]) {
      drawEllipse(c, headCx + side * eyeDx, gy, 7.2 * s, 5.5 * s);
      c.fill();
      c.stroke();
    }
    c.beginPath();
    c.moveTo(headCx - 4.3 * s, gy - 0.5 * s);
    c.lineTo(headCx + 4.3 * s, gy - 0.5 * s);
    c.stroke();
  }
}

function drawSmoothPetCanvas(charId, colors, mood, accessory) {
  const w = LOGICAL_CANVAS;
  const h = LOGICAL_CANVAS;
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;

  const s = 2.65;
  const cx = w * 0.5;
  const baseY = h - 22;

  const cOut = colors['0'] || '#1b2136';
  const cPri = colors['1'] || '#e7eefc';
  const cSec = colors['2'] || '#9fb4dc';
  const cShd = colors['3'] || '#223456';
  const cAcc = colors['4'] || '#38bdf8';
  const cAlt = colors['5'] || '#ff9e44';
  const cErr = colors['6'] || '#f43f5e';
  const cGld = colors['7'] || '#facc15';

  const speed = mood === 'celebrate' || mood === 'happy' ? 5.2 : mood === 'sleep' ? 1.4 : 2.6;
  const breath = Math.sin(animTime * speed);
  const bounceAmp =
    mood === 'celebrate' ? 6 * s : mood === 'happy' ? 4 * s : mood === 'sleep' ? 0.6 * s : 2.2 * s;
  let bobY = -Math.abs(breath) * bounceAmp;
  if (mood === 'error') bobY += Math.sin(animTime * 24) * 1.2 * s;

  const sx = 1 + breath * (charId === 'slime' ? 0.055 : 0.025);
  const sy = 1 - breath * (charId === 'slime' ? 0.055 : 0.025);
  const blinking = animTime % 3.8 > 3.62;

  // Ground shadow
  const shadowScale = 1 - Math.abs(bobY) / (30 * s + 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  drawEllipse(ctx, cx, baseY - 3 * s, 26 * s * shadowScale, 5.5 * s * shadowScale);
  ctx.fill();

  // Mood Aura
  if (['coding', 'terminal', 'thinking', 'celebrate', 'error', 'approval'].includes(mood)) {
    const auraHex = mood === 'error' ? cErr : mood === 'celebrate' ? cGld : cAcc;
    ctx.fillStyle = hexWithAlpha(auraHex, 0.14 + 0.06 * Math.sin(animTime * 4));
    drawEllipse(ctx, cx, baseY - 32 * s + bobY, 34 * s, 30 * s);
    ctx.fill();
  }

  ctx.strokeStyle = cOut;
  ctx.lineWidth = Math.max(2.5, 2.2 * s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let headCx = cx;
  let headCy = baseY - 40 * s + bobY;

  if (charId === 'slime') {
    const sw = 31 * s * sx;
    const sh = 26 * s * sy;
    const bottom = baseY - 4 * s;
    const top = bottom - sh * 2;
    headCy = bottom - sh * 0.92;

    const grad = ctx.createLinearGradient(cx, top, cx, bottom + 2 * s);
    grad.addColorStop(0, cSec);
    grad.addColorStop(0.35, cPri);
    grad.addColorStop(1, cShd);

    ctx.beginPath();
    ctx.moveTo(cx - sw, bottom - 7 * s);
    ctx.bezierCurveTo(cx - sw, top + 2 * s, cx - sw * 0.55, top - 2 * s, cx, top);
    ctx.bezierCurveTo(cx + sw * 0.55, top - 2 * s, cx + sw, top + 2 * s, cx + sw, bottom - 7 * s);
    ctx.bezierCurveTo(cx + sw, bottom + 1.5 * s, cx + sw * 0.45, bottom + s, cx, bottom + s);
    ctx.bezierCurveTo(cx - sw * 0.45, bottom + s, cx - sw, bottom + 1.5 * s, cx - sw, bottom - 7 * s);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    drawEllipse(ctx, cx - 10.5 * s, top + 12 * s, 6.2 * s, 3.2 * s);
    ctx.fill();
    drawEllipse(ctx, cx - 16.5 * s, top + 17.5 * s, 2.2 * s, 1.8 * s);
    ctx.fill();

    drawChibiFaceCanvas(ctx, cx, headCy + 2 * s, s, mood, blinking, colors, false);
  } else if (charId === 'cat' || charId === 'fox') {
    const isFox = charId === 'fox';
    const wag = Math.sin(animTime * (mood === 'happy' || mood === 'celebrate' ? 8.5 : 3.2));
    const bodyY = baseY - 17 * s + bobY * 0.6;

    // Fluffy tail
    const tx = cx + 17 * s;
    const ty = bodyY + 4 * s;
    const tipX = cx + (30 + wag * 5) * s;
    const tipY = bodyY - (14 + Math.abs(wag) * 3) * s;
    ctx.beginPath();
    ctx.moveTo(tx, ty + 3 * s);
    ctx.bezierCurveTo(cx + 28 * s, ty + s, tipX + 6 * s, tipY + 6 * s, tipX, tipY);
    ctx.bezierCurveTo(tipX - 7 * s, tipY + s, cx + 22 * s, ty - 4 * s, tx - 2 * s, ty - 3 * s);
    ctx.closePath();
    ctx.fillStyle = cPri;
    ctx.fill();
    if (isFox) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = cSec;
      drawEllipse(ctx, tipX - 1.5 * s, tipY + 2.5 * s, 5 * s, 4.5 * s);
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();

    // Torso + Belly
    const bw = 17 * s * sx;
    const bh = 13.5 * s * sy;
    ctx.fillStyle = cPri;
    drawEllipse(ctx, cx, bodyY, bw, bh);
    ctx.fill();
    ctx.fillStyle = cSec;
    drawEllipse(ctx, cx, bodyY + 1.5 * s, bw * 0.55, bh * 0.68);
    ctx.fill();
    drawEllipse(ctx, cx, bodyY, bw, bh);
    ctx.stroke();

    // Paws
    for (const side of [-1, 1]) {
      ctx.fillStyle = isFox ? cSec : cPri;
      drawEllipse(ctx, cx + side * 9.5 * s, baseY - 6.5 * s + bobY * 0.3, 4.6 * s, 3.4 * s);
      ctx.fill();
      ctx.stroke();
    }

    // Ears
    headCy = baseY - 40.5 * s + bobY;
    const earW = (isFox ? 11 : 9.5) * s;
    const earH = (isFox ? 18 : 15) * s;
    for (const side of [-1, 1]) {
      const ex = headCx + side * 15.5 * s;
      const ey = headCy - 12 * s;
      ctx.fillStyle = isFox ? cShd : cPri;
      ctx.beginPath();
      ctx.moveTo(ex - side * earW * 0.45, ey + 2 * s);
      ctx.lineTo(ex + side * earW * 0.42, ey - earH);
      ctx.lineTo(ex + side * earW * 0.85, ey + 8 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFox ? cSec : cAlt;
      ctx.beginPath();
      ctx.moveTo(ex - side * earW * 0.15, ey + 2 * s);
      ctx.lineTo(ex + side * earW * 0.35, ey - earH * 0.62);
      ctx.lineTo(ex + side * earW * 0.6, ey + 5 * s);
      ctx.closePath();
      ctx.fill();
    }

    // Head
    const hrX = 24 * s * sx;
    const hrY = 20 * s * sy;
    const hGrad = ctx.createLinearGradient(headCx, headCy - hrY, headCx, headCy + hrY);
    hGrad.addColorStop(0, cPri);
    hGrad.addColorStop(1, cShd);
    ctx.fillStyle = cPri;
    drawEllipse(ctx, headCx, headCy, hrX, hrY);
    ctx.fill();

    if (isFox) {
      ctx.fillStyle = cSec;
      drawEllipse(ctx, headCx - 11 * s, headCy + 7.5 * s, 11.5 * s, 8.8 * s);
      ctx.fill();
      drawEllipse(ctx, headCx + 11 * s, headCy + 7.5 * s, 11.5 * s, 8.8 * s);
      ctx.fill();
      drawEllipse(ctx, headCx, headCy + 9.5 * s, 11 * s, 7.5 * s);
      ctx.fill();
    } else {
      ctx.fillStyle = cShd;
      roundRectPath(ctx, headCx - 1.5 * s, headCy - hrY + 2 * s, 3 * s, 6.5 * s, 1.5 * s);
      ctx.fill();
      ctx.fillStyle = cSec;
      drawEllipse(ctx, headCx, headCy + 8 * s, 9.5 * s, 6.2 * s);
      ctx.fill();
    }

    drawEllipse(ctx, headCx, headCy, hrX, hrY);
    ctx.stroke();

    ctx.fillStyle = cOut;
    drawEllipse(ctx, headCx, headCy + 3.2 * s, 2.3 * s, 1.6 * s);
    ctx.fill();

    if (!isFox) {
      ctx.save();
      ctx.strokeStyle = hexWithAlpha(cOut, 0.55);
      ctx.lineWidth = Math.max(1.2, 1.2 * s);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(headCx + side * 19 * s, headCy + 3 * s);
        ctx.lineTo(headCx + side * 28 * s, headCy + 1.5 * s);
        ctx.moveTo(headCx + side * 19 * s, headCy + 6.5 * s);
        ctx.lineTo(headCx + side * 28 * s, headCy + 7.5 * s);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawChibiFaceCanvas(ctx, headCx, headCy + 1.5 * s, s, mood, blinking, colors, false);
  } else {
    // Astro-Bot Smooth Chibi
    const bodyY = baseY - 16.5 * s + bobY * 0.6;
    const antBob = Math.sin(animTime * 4.2) * 1.8 * s;
    headCy = baseY - 41 * s + bobY;

    // Antenna
    ctx.beginPath();
    ctx.moveTo(headCx, headCy - 19 * s);
    ctx.lineTo(headCx + antBob * 0.4, headCy - 29 * s);
    ctx.stroke();
    const antHex = mood === 'error' ? cErr : mood === 'celebrate' ? cGld : cAlt;
    ctx.fillStyle = hexWithAlpha(antHex, 0.35);
    drawEllipse(ctx, headCx + antBob * 0.4, headCy - 30.5 * s, 6 * s, 6 * s);
    ctx.fill();
    ctx.fillStyle = antHex;
    drawEllipse(ctx, headCx + antBob * 0.4, headCy - 30.5 * s, 3.6 * s, 3.6 * s);
    ctx.fill();
    ctx.stroke();

    // Boots
    for (const side of [-1, 1]) {
      ctx.fillStyle = cSec;
      drawEllipse(ctx, cx + side * 8.5 * s, baseY - 6.5 * s + bobY * 0.25, 5.2 * s, 3.5 * s);
      ctx.fill();
      ctx.stroke();
    }

    // Body + Chest Core
    const bw = 30 * s * sx;
    const bh = 23 * s * sy;
    const bGrad = ctx.createLinearGradient(cx, bodyY - bh * 0.5, cx, bodyY + bh * 0.5);
    bGrad.addColorStop(0, cPri);
    bGrad.addColorStop(1, cSec);
    roundRectPath(ctx, cx - bw * 0.5, bodyY - bh * 0.5, bw, bh, 10 * s);
    ctx.fillStyle = bGrad;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = cAcc;
    drawEllipse(ctx, cx, bodyY + s, 4.8 * s, 4.8 * s);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    drawEllipse(ctx, cx - 1.5 * s, bodyY - 0.5 * s, 1.5 * s, 1.5 * s);
    ctx.fill();

    // Arms
    for (const side of [-1, 1]) {
      const wave =
        mood === 'celebrate' || mood === 'happy'
          ? -5 * s - Math.abs(Math.sin(animTime * 7)) * 5 * s
          : Math.sin(animTime * 2.5) * 1.5 * s;
      ctx.fillStyle = cSec;
      drawEllipse(ctx, cx + side * 19.5 * s, bodyY - s + wave, 4.5 * s, 6.2 * s);
      ctx.fill();
      ctx.stroke();
    }

    // Helmet
    const hw = 48 * s * sx;
    const hh = 39 * s * sy;
    const hGrad = ctx.createLinearGradient(headCx, headCy - hh * 0.5, headCx, headCy + hh * 0.5);
    hGrad.addColorStop(0, '#ffffff');
    hGrad.addColorStop(0.25, cPri);
    hGrad.addColorStop(1, cSec);
    roundRectPath(ctx, headCx - hw * 0.5, headCy - hh * 0.5, hw, hh, 16 * s);
    ctx.fillStyle = hGrad;
    ctx.fill();
    ctx.stroke();

    // Visor
    const vw = 37 * s * sx;
    const vh = 25 * s * sy;
    roundRectPath(ctx, headCx - vw * 0.5, headCy - vh * 0.46, vw, vh, 10.5 * s);
    ctx.fillStyle = cShd;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    drawEllipse(ctx, headCx - 8.5 * s, headCy - 7 * s, 6 * s, 2.5 * s);
    ctx.fill();

    drawChibiFaceCanvas(ctx, headCx, headCy + 1.5 * s, s * 0.92, mood, blinking, colors, true);
  }

  drawSmoothAccessoryCanvas(ctx, accessory, headCx, headCy, s);

  // Mood badge text
  ctx.font = `700 ${Math.round(12 * s)}px system-ui, sans-serif`;
  if (mood === 'sleep') {
    const drift = (animTime * 0.7) % 1;
    ctx.fillStyle = hexWithAlpha(cAcc, 0.9 - drift * 0.4);
    ctx.fillText('Zzz', headCx + 20 * s, headCy - (24 + drift * 10) * s);
  } else if (mood === 'celebrate' || mood === 'happy') {
    ctx.fillStyle = mood === 'celebrate' ? cGld : cAlt;
    ctx.fillText(mood === 'celebrate' ? '✨' : '♥', headCx + 24 * s, headCy - 20 * s);
  } else if (mood === 'coding') {
    ctx.fillStyle = cAcc;
    ctx.fillText('</>', headCx + 21 * s, headCy - 18 * s);
  } else if (mood === 'terminal') {
    ctx.fillStyle = cGld;
    ctx.fillText('>_', headCx + 23 * s, headCy - 18 * s);
  } else if (mood === 'error') {
    ctx.fillStyle = cErr;
    ctx.fillText('?!', headCx + 23 * s, headCy - 20 * s);
  }
}

function drawPixelPetCanvas(charData, colors, mood, accessory) {
  const frames = charData.states[mood] || charData.states.idle;
  const grid = frames[animFrame % frames.length];
  ctx.clearRect(0, 0, LOGICAL_CANVAS, LOGICAL_CANVAS);
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.fillRect(58, 240, 156, 12);

  const scale = 14.5;
  const ox = 20;
  const bob = animFrame % 2 === 1 && mood !== 'sleep' ? -6 : 0;
  const oy = 18 + bob;

  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.' || !colors[ch]) continue;
      ctx.fillStyle = colors[ch];
      ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
  }

  const acc = SPRITES.accessories?.[accessory];
  if (acc && Array.isArray(acc.grid) && acc.grid.length > 0) {
    for (let y = 0; y < acc.grid.length; y++) {
      const row = acc.grid[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch === '.' || !acc.colors?.[ch]) continue;
        ctx.fillStyle = acc.colors[ch];
        ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
      }
    }
  }
}

function drawSprite() {
  if (!currentState) return;
  syncCanvasDpr();
  const charId = currentState.character || 'astro';
  const charData = SPRITES.characters[charId] || SPRITES.characters.astro;
  const palettes = charData.palettes || [];
  const paletteObj = palettes.find((p) => p.id === currentState.palette) || palettes[0];
  const colors = paletteObj?.colors || {};
  const isPixel = currentState.renderStyle === 'pixel';
  canvas.classList.toggle('pixel-mode', isPixel);

  if (isPixel) {
    drawPixelPetCanvas(charData, colors, currentState.mood, currentState.accessory);
  } else {
    drawSmoothPetCanvas(charId, colors, currentState.mood, currentState.accessory);
  }
}

function formatTimeShort(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function renderTaskTracker(nextState, t) {
  const tracker = nextState.taskTracker || {};
  document.getElementById('lbl-tasks').textContent = t.tasks;

  const pill = document.getElementById('task-pill');
  const goalEl = document.getElementById('task-goal');
  const focusEl = document.getElementById('task-focus');
  const stepsEl = document.getElementById('task-steps');
  const histLbl = document.getElementById('lbl-history');
  const histEl = document.getElementById('task-history');

  pill.classList.remove('working', 'done');
  if (tracker.active) {
    pill.textContent = t.taskWorking;
    pill.classList.add('working');
    goalEl.textContent = tracker.goal || t.taskWorking;
    if (tracker.currentFocus) {
      focusEl.textContent = `${t.focusPrefix} ${tracker.currentFocus}`;
      focusEl.classList.remove('hidden');
    } else {
      focusEl.classList.add('hidden');
    }
  } else if (tracker.lastCompleted) {
    pill.textContent = t.taskDone;
    pill.classList.add('done');
    goalEl.textContent = tracker.lastCompleted;
    focusEl.classList.add('hidden');
  } else {
    pill.textContent = t.taskIdle;
    goalEl.textContent = t.noActiveTask;
    focusEl.classList.add('hidden');
  }

  const steps = Array.isArray(tracker.steps) ? tracker.steps : [];
  stepsEl.innerHTML = '';
  if (steps.length > 0 && (tracker.active || steps.some((s) => s.status === 'done'))) {
    stepsEl.classList.remove('hidden');
    for (const s of steps.slice(0, 6)) {
      const row = document.createElement('div');
      row.className = `step-item ${s.status || 'pending'}`;
      const icon = s.status === 'done' ? '✓' : s.status === 'in_progress' ? '⟳' : s.status === 'failed' ? '✕' : '○';
      row.textContent = `${icon} ${s.title}`;
      stepsEl.appendChild(row);
    }
  } else {
    stepsEl.classList.add('hidden');
  }

  const history = Array.isArray(tracker.recentHistory) ? tracker.recentHistory : [];
  histEl.innerHTML = '';
  if (history.length > 0) {
    histLbl.textContent = t.history;
    histLbl.classList.remove('hidden');
    histEl.classList.remove('hidden');
    for (const item of history.slice(0, 5)) {
      const box = document.createElement('div');
      box.className = 'history-item';

      const main = document.createElement('div');
      main.className = 'history-main';
      const title = document.createElement('div');
      title.className = 'history-title';
      const mark = item.status === 'error' ? '⚠' : item.status === 'canceled' ? '⏹' : '✓';
      title.textContent = `${mark} ${item.title}`;
      main.appendChild(title);

      if (item.detail) {
        const meta = document.createElement('div');
        meta.className = 'history-meta';
        meta.textContent = item.detail;
        main.appendChild(meta);
      }

      const tm = document.createElement('span');
      tm.className = 'history-meta';
      tm.textContent = formatTimeShort(item.finishedAt);

      box.appendChild(main);
      box.appendChild(tm);
      histEl.appendChild(box);
    }
  } else {
    histLbl.classList.add('hidden');
    histEl.classList.add('hidden');
  }
}

function renderState(nextState) {
  if (!nextState) return;
  const isFirst = currentState === null;
  const stateKey = JSON.stringify([
    nextState.updatedAt,
    nextState.overlayConnected,
    nextState.bubbleText,
    nextState.mood,
    nextState.sfxSeq,
    nextState.petScale,
    nextState.renderStyle,
    nextState.overlayDockMode,
    nextState.overlaySupported,
    Boolean(hostCaps?.message),
    Boolean(hostCaps?.updateModelContext),
  ]);
  if (!isFirst && stateKey === lastRenderedKey) return;
  lastRenderedKey = stateKey;
  currentState = nextState;

  if (isFirst) {
    lastPlayedSfxSeq = nextState.sfxSeq || 0;
  } else if (
    !nextState.muted &&
    nextState.sfxTarget === 'panel' &&
    (nextState.sfxSeq || 0) > lastPlayedSfxSeq
  ) {
    lastPlayedSfxSeq = nextState.sfxSeq;
    play8BitSfx(nextState.sfxType);
  } else if ((nextState.sfxSeq || 0) > lastPlayedSfxSeq) {
    lastPlayedSfxSeq = nextState.sfxSeq;
  }

  const lang = nextState.language === 'en' ? 'en' : 'id';
  const t = I18N[lang];
  const charObj = SPRITES.characters[nextState.character] || SPRITES.characters.astro;

  document.getElementById('pet-title').textContent = charObj.name;
  document.getElementById('level-badge').textContent = `Lv.${nextState.level}`;
  document.getElementById('mood-badge').textContent = nextState.mood;

  const overlaySupported = nextState.overlaySupported !== false;
  const ovBadge = document.getElementById('overlay-badge');
  ovBadge.textContent = !overlaySupported
    ? t.overlayWinOnly
    : nextState.overlayConnected
      ? t.overlayOn
      : t.overlayOff;
  ovBadge.classList.toggle('live', overlaySupported && Boolean(nextState.overlayConnected));

  const bubble = document.getElementById('speech-bubble');
  if (nextState.bubbleText) {
    bubble.textContent = nextState.bubbleText;
    bubble.classList.remove('empty');
  } else {
    bubble.textContent = t.emptyBubble;
    bubble.classList.add('empty');
  }

  const xpPct = Math.min(100, Math.round((nextState.xp / Math.max(1, nextState.xpToNext)) * 100));
  document.getElementById('xp-text').textContent = `${nextState.xp} / ${nextState.xpToNext}`;
  document.getElementById('xp-fill').style.width = `${xpPct}%`;

  document.getElementById('lbl-energy').textContent = t.energy;
  document.getElementById('energy-text').textContent = `${nextState.energy}%`;
  document.getElementById('energy-fill').style.width = `${nextState.energy}%`;

  document.getElementById('btn-pet').textContent = t.pet;
  document.getElementById('btn-snack').textContent = t.snack;

  renderTaskTracker(nextState, t);

  // Style & Size controls
  document.getElementById('lbl-style').textContent = t.styleSize;
  const btnSmooth = document.getElementById('btn-style-smooth');
  const btnPixel = document.getElementById('btn-style-pixel');
  btnSmooth.textContent = t.styleSmooth;
  btnPixel.textContent = t.stylePixel;
  btnSmooth.classList.toggle('active', nextState.renderStyle !== 'pixel');
  btnPixel.classList.toggle('active', nextState.renderStyle === 'pixel');

  const pct = Math.round((Number(nextState.petScale) || 1) * 100);
  const slider = document.getElementById('scale-slider');
  if (document.activeElement !== slider) {
    slider.value = String(pct);
  }
  document.getElementById('scale-val').textContent = `${pct}%`;
  for (const btn of document.querySelectorAll('#size-presets button')) {
    const sVal = Math.round(Number(btn.dataset.scale) * 100);
    btn.classList.toggle('active', Math.abs(pct - sVal) <= 5);
  }

  document.getElementById('lbl-stats').textContent = t.stats;
  document.getElementById('lbl-s-sessions').textContent = t.sSessions;
  document.getElementById('lbl-s-edits').textContent = t.sEdits;
  document.getElementById('lbl-s-commands').textContent = t.sCommands;
  document.getElementById('lbl-s-turns').textContent = t.sTurns;

  document.getElementById('stat-sessions').textContent = String(nextState.stats?.sessions || 0);
  document.getElementById('stat-edits').textContent = String(nextState.stats?.edits || 0);
  document.getElementById('stat-commands').textContent = String(nextState.stats?.commands || 0);
  document.getElementById('stat-turns').textContent = String(nextState.stats?.turnsCompleted || 0);

  document.getElementById('lbl-char').textContent = t.char;
  document.getElementById('lbl-palette').textContent = t.palette;
  document.getElementById('lbl-acc').textContent = t.acc;
  document.getElementById('lbl-settings').textContent = t.settings;

  document.getElementById('btn-lang').textContent = t.langLabel;
  document.getElementById('btn-mute').textContent = nextState.muted ? t.sfxMute : t.sfxOn;
  const btnOverlay = document.getElementById('btn-overlay');
  const btnAutostart = document.getElementById('btn-autostart');
  const btnDockMode = document.getElementById('btn-dock-mode');
  btnOverlay.textContent = nextState.overlayEnabled ? t.ovToggleOn : t.ovToggleOff;
  btnAutostart.textContent = nextState.overlayAutoStart ? t.autoOn : t.autoOff;
  const isStandalone = nextState.overlayDockMode === 'standalone';
  btnDockMode.textContent = isStandalone ? t.dockStandalone : t.dockDocked;
  btnDockMode.classList.toggle('active', isStandalone);
  for (const btn of [btnOverlay, btnAutostart, btnDockMode]) {
    btn.disabled = !overlaySupported;
    btn.title = overlaySupported ? '' : t.overlayUnsupportedTip;
  }

  const catalogKey = `${nextState.character}|${nextState.palette}|${nextState.accessory}|${nextState.level}|${nextState.language}`;
  if (isFirst || catalogKey !== lastCatalogKey) {
    lastCatalogKey = catalogKey;

    // Character Buttons
    const charList = document.getElementById('char-list');
    charList.innerHTML = '';
    for (const [id, c] of Object.entries(SPRITES.characters)) {
      const btn = document.createElement('button');
      btn.textContent = c.name;
      btn.classList.toggle('active', id === nextState.character);
      btn.onclick = () => runAction({ action: 'set_character', character: id });
      charList.appendChild(btn);
    }

    // Palette Buttons
    const palList = document.getElementById('palette-list');
    palList.innerHTML = '';
    for (const p of charObj.palettes || []) {
      const unlocked = nextState.level >= (p.unlockLevel || 1);
      const btn = document.createElement('button');
      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.style.background = p.colors?.['1'] || '#fff';
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(unlocked ? p.name : `${p.name} (Lv.${p.unlockLevel})`));
      btn.disabled = !unlocked;
      btn.classList.toggle('active', p.id === nextState.palette);
      btn.onclick = () => runAction({ action: 'set_palette', palette: p.id });
      palList.appendChild(btn);
    }

    // Accessories
    const accList = document.getElementById('acc-list');
    accList.innerHTML = '';
    for (const [id, acc] of Object.entries(SPRITES.accessories || {})) {
      const unlocked = nextState.level >= (acc.unlockLevel || 1);
      const btn = document.createElement('button');
      btn.textContent = unlocked ? acc.name : `${acc.name} (Lv.${acc.unlockLevel})`;
      btn.disabled = !unlocked;
      btn.classList.toggle('active', id === nextState.accessory);
      btn.onclick = () => runAction({ action: 'set_accessory', accessory: id });
      accList.appendChild(btn);
    }
  }

  // Quick Actions visibility gated by host capabilities
  const qaCard = document.getElementById('quick-actions-card');
  const canMsg = Boolean(hostCaps?.message);
  const canCtx = Boolean(hostCaps?.updateModelContext);
  qaCard.classList.toggle('hidden', !canMsg && !canCtx);
  document.getElementById('btn-chat-pet').classList.toggle('hidden', !canMsg);
  document.getElementById('btn-attach-ctx').classList.toggle('hidden', !canCtx);
  document.getElementById('lbl-quick').textContent = t.quick;
  document.getElementById('btn-chat-pet').textContent = t.chatPet;
  document.getElementById('btn-attach-ctx').textContent = t.attachCtx;

  drawSprite();
}

const app = new App({ name: 'Antigravity Pet', version: '1.1.0' }, {});

async function runAction(args) {
  try {
    const res = await app.callServerTool({
      name: 'pet_app_action',
      arguments: args,
    });
    if (res?.structuredContent) {
      renderState(res.structuredContent);
    }
  } catch {
    // Ignore transient abort on view teardown
  }
}

async function pollState() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    await runAction({ action: 'get_state' });
  } finally {
    pollInFlight = false;
  }
}

function applyTheme(ctxObj) {
  if (ctxObj?.theme) applyDocumentTheme(ctxObj.theme);
  if (ctxObj?.styles?.variables) applyHostStyleVariables(ctxObj.styles.variables);
}

app.ontoolinput = () => {};
app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    renderState(result.structuredContent);
  }
};
app.onhostcontextchanged = (ctxObj) => applyTheme(ctxObj);

async function init() {
  await app.connect();
  applyTheme(app.getHostContext());
  hostCaps = app.getHostCapabilities() || {};
  await pollState();
}

init().catch(() => {});

// Bind UI buttons
canvas.onclick = () => runAction({ action: 'pet' });
document.getElementById('btn-pet').onclick = () => runAction({ action: 'pet' });
document.getElementById('btn-snack').onclick = () => runAction({ action: 'snack' });
document.getElementById('btn-clear-history').onclick = () => runAction({ action: 'clear_task_history' });
document.getElementById('btn-style-smooth').onclick = () => runAction({ action: 'set_render_style', style: 'smooth' });
document.getElementById('btn-style-pixel').onclick = () => runAction({ action: 'set_render_style', style: 'pixel' });

for (const btn of document.querySelectorAll('#size-presets button')) {
  btn.onclick = () => runAction({ action: 'set_scale', scale: Number(btn.dataset.scale) });
}

const scaleSlider = document.getElementById('scale-slider');
scaleSlider.oninput = () => {
  const pct = Number(scaleSlider.value);
  document.getElementById('scale-val').textContent = `${pct}%`;
  clearTimeout(scaleDebounceTimer);
  scaleDebounceTimer = setTimeout(() => {
    runAction({ action: 'set_scale', scale: pct / 100 });
  }, 120);
};

document.getElementById('btn-lang').onclick = () => {
  const next = currentState?.language === 'en' ? 'id' : 'en';
  runAction({ action: 'set_language', language: next });
};
document.getElementById('btn-mute').onclick = () => {
  runAction({ action: 'set_muted', muted: !currentState?.muted });
};
document.getElementById('btn-overlay').onclick = () => {
  runAction({ action: 'set_overlay_enabled', enabled: !currentState?.overlayEnabled });
};
document.getElementById('btn-autostart').onclick = () => {
  runAction({ action: 'set_overlay_autostart', autoStart: !currentState?.overlayAutoStart });
};
document.getElementById('btn-dock-mode').onclick = () => {
  const next = currentState?.overlayDockMode === 'standalone' ? 'docked' : 'standalone';
  runAction({ action: 'set_overlay_dock_mode', mode: next });
};

document.getElementById('btn-chat-pet').onclick = async () => {
  if (!hostCaps?.message || !currentState) return;
  const text =
    currentState.language === 'en'
      ? `Check on my Antigravity Pet (${currentState.character}, Lv.${currentState.level}, mood: ${currentState.mood}) and react to it briefly!`
      : `Sapa Antigravity Pet-ku (${currentState.character}, Lv.${currentState.level}, mood: ${currentState.mood}) dan kasih reaksi singkat dong!`;
  await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
};

document.getElementById('btn-attach-ctx').onclick = async () => {
  if (!hostCaps?.updateModelContext || !currentState) return;
  const t = I18N[currentState.language === 'en' ? 'en' : 'id'];
  await app.updateModelContext({
    content: [
      {
        type: 'text',
        text: `Antigravity Pet Status: character=${currentState.character}, style=${currentState.renderStyle}, scale=${Math.round((currentState.petScale || 1) * 100)}%, level=${currentState.level}, energy=${currentState.energy}%, mood=${currentState.mood}, edits=${currentState.stats?.edits || 0}, commands=${currentState.stats?.commands || 0}.`,
      },
    ],
  });
  document.getElementById('quick-hint').textContent = t.ctxAttached;
};

let lastRafTs = 0;
function getFrameIntervalMs() {
  if (currentState?.renderStyle === 'pixel' || reducedMotionQuery?.matches) return 420;
  if (currentState?.mood === 'sleep') return 120;
  if (currentState?.mood === 'idle') return 66;
  return 34;
}

function animLoop(ts) {
  if (document.hidden) {
    rafId = 0;
    return;
  }
  const intervalMs = getFrameIntervalMs();
  if (ts - lastRafTs >= intervalMs) {
    const dt = lastRafTs ? Math.min(0.5, (ts - lastRafTs) / 1000) : intervalMs / 1000;
    lastRafTs = ts;
    animTime += dt;
    animFrame = Math.floor(animTime / 0.42) % 2;
    drawSprite();
  }
  rafId = requestAnimationFrame(animLoop);
}

function startAnimLoop() {
  if (!rafId && !document.hidden) {
    lastRafTs = 0;
    rafId = requestAnimationFrame(animLoop);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  } else {
    startAnimLoop();
    pollState();
  }
});

startAnimLoop();

setInterval(() => {
  if (!document.hidden) {
    pollState();
  }
}, 1500);
