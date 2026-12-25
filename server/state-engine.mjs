import fs from 'node:fs';
import path from 'node:path';

export const VALID_MOODS = [
  'idle',
  'thinking',
  'coding',
  'terminal',
  'browsing',
  'error',
  'celebrate',
  'approval',
  'sleep',
  'happy',
];

const APPROVAL_TOOLS = new Set([
  'ask_question',
  'notify_user',
  'enter_plan_mode',
  'exit_plan_mode',
]);

const CODING_TOOLS = new Set([
  'edit_file',
  'write_file',
  'multi_replace_file_content',
  'replace_file_content',
  'write_to_file',
]);

const BROWSING_TOOLS = new Set([
  'search_web',
  'read_url_content',
  'browser',
]);

const INSPECT_TOOLS = new Set([
  'read_file',
  'grep_search',
  'find_by_name',
  'view_file',
  'list_dir',
]);

export function classifyTool(toolName) {
  const name = String(toolName || '').trim().toLowerCase();
  if (!name) return null;

  if (APPROVAL_TOOLS.has(name)) return 'approval';
  if (CODING_TOOLS.has(name)) return 'coding';
  if (name === 'run_command') return 'terminal';
  if (BROWSING_TOOLS.has(name)) return 'browsing';
  if (INSPECT_TOOLS.has(name)) return 'inspect';

  if (/ask_question|approval|confirm|notify_user|plan_mode/.test(name)) return 'approval';
  if (/(^|[_-])(apply_edits?|edit|write|patch|replace|create_file|delete_file|refactor)/.test(name)) return 'coding';
  if (/(^|[_-])(run_command|run_checks?|exec|shell|bash|powershell|terminal|command_status|send_command_input|run_test)/.test(name)) return 'terminal';
  if (/browser|web_search|search_web|fetch_url|read_url|open_url|navigate/.test(name)) return 'browsing';
  if (/(^|[_-])(read_file|read_slices|quick_outline|batch_search|grep|glob|find|search|outline|list_dir|view_file|inspect)/.test(name)) return 'inspect';
  if (/invoke_subagent|subagent|swarm|run_workflow|delegate/.test(name)) return 'subagent';
  return null;
}

function xpForLevel(level) {
  return 100 + Math.max(0, level - 1) * 60;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function cleanSnippet(text, maxLen = 72) {
  if (!text) return '';
  let s = String(text)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (s.length > maxLen) {
    s = `${s.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return s;
}

function shortBaseName(filePath) {
  if (!filePath) return '';
  const cleaned = String(filePath).trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  const base = idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
  return cleanSnippet(base, 40);
}

function formatStepRatio(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  const doneCount = steps.filter((s) => s.status === 'done').length;
  return `${doneCount}/${steps.length}`;
}

function buildTurnDetail(turnStats, steps, lang) {
  const parts = [];
  if (turnStats?.edits > 0) {
    parts.push(`${turnStats.edits} edit`);
  }
  if (turnStats?.commands > 0) {
    parts.push(`${turnStats.commands} cmd`);
  }
  if (Array.isArray(steps) && steps.length > 0) {
    const doneCount = steps.filter((s) => s.status === 'done').length;
    parts.push(`${doneCount}/${steps.length} step`);
  }
  if (parts.length === 0 && turnStats?.tools > 0) {
    parts.push(`${turnStats.tools} ${lang === 'en' ? 'tools' : 'aksi'}`);
  }
  return parts.join(', ');
}

function defaultTaskTracker() {
  return {
    active: false,
    goal: '',
    currentFocus: '',
    lastCompleted: '',
    steps: [],
    turnStats: { edits: 0, commands: 0, tools: 0, errors: 0 },
    startedAt: 0,
    completedAt: 0,
    recentHistory: [],
  };
}

/**
 * Manages persistent Antigravity Pet state, XP progression, mood transitions,
 * localized dialog selection, and anti-double SFX coordination.
 */
export class PetStateEngine {
  constructor({ dataDir, spritesData, onChange }) {
    this.dataDir = dataDir;
    this.statePath = path.join(dataDir, 'pet-state.json');
    this.spritesData = spritesData;
    this.onChange = onChange || (() => {});
    this.overlayConnected = false;
    this.lastActivityAt = Date.now();
    this.saveTimer = null;

    this.state = this.loadInitialState();
    this.normalizeCustomizations();
  }

  defaultState() {
    return {
      character: 'astro',
      palette: 'cobalt',
      accessory: 'none',
      renderStyle: 'smooth',
      petScale: 1.0,
      language: 'id',
      muted: true,
      overlayEnabled: true,
      overlayAutoStart: true,
      overlayDockMode: 'docked',
      overlayPos: { x: -1, y: -1 },
      overlayOffset: { dx: -18, dy: -12 },
      level: 1,
      xp: 0,
      xpToNext: xpForLevel(1),
      energy: 100,
      mood: 'idle',
      bubbleText: '',
      bubbleExpiresAt: 0,
      taskTracker: defaultTaskTracker(),
      stats: {
        sessions: 0,
        edits: 0,
        commands: 0,
        toolCalls: 0,
        turnsCompleted: 0,
        pets: 0,
        snacks: 0,
      },
      sfxSeq: 0,
      sfxType: 'none',
      sfxTarget: 'none',
      updatedAt: Date.now(),
    };
  }

  loadInitialState() {
    const base = this.defaultState();
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      if (!fs.existsSync(this.statePath)) return base;
      const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      const rawTracker = raw?.taskTracker || {};
      const mergedTracker = {
        ...defaultTaskTracker(),
        lastCompleted: typeof rawTracker.lastCompleted === 'string' ? rawTracker.lastCompleted : '',
        completedAt: Number(rawTracker.completedAt) || 0,
        recentHistory: Array.isArray(rawTracker.recentHistory)
          ? rawTracker.recentHistory.slice(0, 10)
          : [],
      };
      const merged = {
        ...base,
        ...raw,
        renderStyle: raw?.renderStyle === 'pixel' ? 'pixel' : 'smooth',
        petScale: clamp(Math.round((Number(raw?.petScale) || 1) * 100) / 100, 0.5, 2.0),
        overlayDockMode: raw?.overlayDockMode === 'standalone' ? 'standalone' : 'docked',
        overlayPos: {
          x: typeof raw?.overlayPos?.x === 'number' ? raw.overlayPos.x : -1,
          y: typeof raw?.overlayPos?.y === 'number' ? raw.overlayPos.y : -1,
        },
        overlayOffset: {
          dx: typeof raw?.overlayOffset?.dx === 'number' ? raw.overlayOffset.dx : -18,
          dy: typeof raw?.overlayOffset?.dy === 'number' ? raw.overlayOffset.dy : -12,
        },
        taskTracker: mergedTracker,
        stats: {
          ...base.stats,
          ...(raw?.stats || {}),
        },
      };
      if (!VALID_MOODS.includes(merged.mood)) merged.mood = 'idle';
      if (merged.language !== 'id' && merged.language !== 'en') merged.language = 'id';
      merged.level = Math.max(1, Number(merged.level) || 1);
      merged.xp = Math.max(0, Number(merged.xp) || 0);
      merged.xpToNext = xpForLevel(merged.level);
      merged.energy = clamp(Number(merged.energy ?? 100), 10, 100);
      // Clear stale ephemeral bubble/sleep on fresh startup
      if (Date.now() > (merged.bubbleExpiresAt || 0)) {
        merged.bubbleText = '';
        merged.bubbleExpiresAt = 0;
      }
      if (merged.mood === 'sleep' || merged.mood === 'error') {
        merged.mood = 'idle';
      }
      return merged;
    } catch {
      return base;
    }
  }

  normalizeCustomizations() {
    const chars = this.spritesData?.characters || {};
    if (!chars[this.state.character]) {
      this.state.character = Object.keys(chars)[0] || 'astro';
    }
    const charObj = chars[this.state.character];
    const palettes = charObj?.palettes || [];
    const validPalette = palettes.find(
      (p) => p.id === this.state.palette && this.state.level >= (p.unlockLevel || 1),
    );
    if (!validPalette && palettes.length > 0) {
      this.state.palette = palettes[0].id;
    }
    const accessories = this.spritesData?.accessories || {};
    const acc = accessories[this.state.accessory];
    if (!acc || this.state.level < (acc.unlockLevel || 1)) {
      this.state.accessory = 'none';
    }
  }

  reloadFromDisk() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.state = this.loadInitialState();
    this.normalizeCustomizations();
    return this.getSnapshot();
  }

  setOverlayConnected(connected) {
    const next = Boolean(connected);
    if (this.overlayConnected !== next) {
      this.overlayConnected = next;
      this.onChange(this.getSnapshot());
    }
  }

  getSnapshot() {
    const now = Date.now();
    const bubbleActive = Boolean(this.state.bubbleText) && (this.state.bubbleExpiresAt === 0 || now < this.state.bubbleExpiresAt);
    return {
      ...this.state,
      bubbleText: bubbleActive ? this.state.bubbleText : '',
      overlayConnected: this.overlayConnected,
      overlaySupported: process.platform === 'win32',
    };
  }

  pickDialog(category) {
    const lang = this.state.language === 'en' ? 'en' : 'id';
    const pools = this.spritesData?.dialogs?.[lang] || this.spritesData?.dialogs?.id || {};
    const list = pools[category] || pools.idle || ['...'];
    return list[Math.floor(Math.random() * list.length)];
  }

  emitSfx(type) {
    if (this.state.muted || !type || type === 'none') return;
    this.state.sfxSeq = (this.state.sfxSeq || 0) + 1;
    this.state.sfxType = type;
    this.state.sfxTarget = this.overlayConnected ? 'overlay' : 'panel';
  }

  addXp(amount, energyDelta = 0) {
    this.state.xp += Math.max(0, amount);
    this.state.energy = clamp(this.state.energy + energyDelta, 10, 100);
    let leveledUp = false;
    while (this.state.xp >= this.state.xpToNext) {
      this.state.xp -= this.state.xpToNext;
      this.state.level += 1;
      this.state.xpToNext = xpForLevel(this.state.level);
      leveledUp = true;
    }
    if (leveledUp) {
      this.state.mood = 'celebrate';
      this.setBubble(this.pickDialog('levelup'), 6000);
      this.emitSfx('levelup');
    }
    return leveledUp;
  }

  setBubble(text, durationMs = 4500) {
    if (!text) {
      this.state.bubbleText = '';
      this.state.bubbleExpiresAt = 0;
      return;
    }
    const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 140);
    this.state.bubbleText = clean;
    this.state.bubbleExpiresAt = Date.now() + clamp(durationMs, 1500, 30000);
  }

  scheduleSave(immediate = false) {
    if (immediate) {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      this.persistNow();
      return;
    }
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 200);
  }

  persistNow() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = `${this.statePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.statePath);
    } catch (err) {
      process.stderr.write(`[antigravity-pet] Failed to persist state: ${err?.message || err}\n`);
    }
  }

  commit({ persistImmediate = false } = {}) {
    this.state.updatedAt = Date.now();
    this.scheduleSave(persistImmediate);
    const snap = this.getSnapshot();
    this.onChange(snap);
    return snap;
  }

  applyHookEvent(payload) {
    this.lastActivityAt = Date.now();
    const eventName = String(payload?.hookEventName || payload?.event || '');
    const toolName = String(payload?.toolCall?.name || '').toLowerCase();
    const args = payload?.toolCall?.args || {};
    const hasError = Boolean(payload?.error && String(payload.error).trim().length > 0);
    const lang = this.state.language === 'en' ? 'en' : 'id';
    const tracker = this.state.taskTracker || (this.state.taskTracker = defaultTaskTracker());

    switch (eventName) {
      case 'SessionStart': {
        this.state.stats.sessions += 1;
        tracker.active = false;
        tracker.goal = '';
        tracker.currentFocus = '';
        tracker.steps = [];
        tracker.turnStats = { edits: 0, commands: 0, tools: 0, errors: 0 };
        this.state.mood = 'happy';
        this.setBubble(this.pickDialog('session_start'), 4500);
        const leveled = this.addXp(10, 10);
        if (!leveled) this.emitSfx('notify');
        return this.commit();
      }
      case 'PreInvocation': {
        const userGoal = cleanSnippet(payload?.lastUserInput || '', 72);
        if (!tracker.active || (userGoal && userGoal !== tracker.goal)) {
          tracker.active = true;
          tracker.startedAt = Date.now();
          tracker.turnStats = { edits: 0, commands: 0, tools: 0, errors: 0 };
          tracker.steps = [];
          if (userGoal) tracker.goal = userGoal;
        }
        this.state.mood = 'thinking';
        const ratio = formatStepRatio(tracker.steps);
        if (tracker.currentFocus) {
          this.setBubble(`⚙ ${ratio ? `[${ratio}] ` : ''}${tracker.currentFocus}`, 25000);
        } else if (tracker.goal) {
          const prefix = lang === 'en' ? 'Working' : 'Mengerjakan';
          this.setBubble(`⚙ ${prefix}: ${tracker.goal}`, 25000);
        } else {
          this.setBubble(this.pickDialog('thinking'), 5000);
        }
        return this.commit();
      }
      case 'PostToolUse': {
        this.state.stats.toolCalls += 1;
        tracker.active = true;
        if (!tracker.startedAt) tracker.startedAt = Date.now();
        if (!tracker.goal && payload?.lastUserInput) {
          tracker.goal = cleanSnippet(payload.lastUserInput, 72);
        }
        tracker.turnStats.tools = (tracker.turnStats.tools || 0) + 1;

        const category = classifyTool(toolName);
        if (category === 'coding') {
          this.state.stats.edits += 1;
          tracker.turnStats.edits = (tracker.turnStats.edits || 0) + 1;
        }
        if (category === 'terminal') {
          this.state.stats.commands += 1;
          tracker.turnStats.commands = (tracker.turnStats.commands || 0) + 1;
        }

        if (hasError) {
          tracker.turnStats.errors = (tracker.turnStats.errors || 0) + 1;
          this.state.mood = 'error';
          const errShort = cleanSnippet(payload.error, 60);
          const label = toolName || 'tool';
          this.setBubble(
            `⚠ ${lang === 'en' ? 'Failed' : 'Gagal'} (${label}): ${errShort}`,
            8000,
          );
          this.addXp(3, 0);
          this.emitSfx('error');
        } else {
          if (toolName === 'update_focus' && args?.focus) {
            const focus = cleanSnippet(args.focus, 72);
            tracker.currentFocus = focus;
            this.state.mood = 'thinking';
            const ratio = formatStepRatio(tracker.steps);
            this.setBubble(`⚙ ${ratio ? `[${ratio}] ` : ''}${focus}`, 25000);
          } else if (toolName === 'update_steps' && Array.isArray(args?.steps)) {
            tracker.steps = args.steps.slice(0, 12).map((s) => ({
              title: cleanSnippet(s?.title || '', 60),
              status: String(s?.status || 'pending'),
            }));
            const total = tracker.steps.length;
            const doneCount = tracker.steps.filter((s) => s.status === 'done').length;
            const inProg = tracker.steps.find((s) => s.status === 'in_progress');
            const lastDone = [...tracker.steps].reverse().find((s) => s.status === 'done');
            if (inProg) {
              tracker.currentFocus = inProg.title;
              this.state.mood = 'thinking';
              this.setBubble(`⚙ [${doneCount}/${total}] ${inProg.title}`, 25000);
            } else if (doneCount === total && total > 0 && lastDone) {
              const summary = `${lang === 'en' ? 'Done' : 'Selesai'}: ${lastDone.title} (${doneCount}/${total})`;
              tracker.lastCompleted = `✓ ${summary}`;
              this.state.mood = 'celebrate';
              this.setBubble(tracker.lastCompleted, 10000);
            }
          } else if (category === 'approval') {
            this.state.mood = 'approval';
            this.setBubble(`🔔 ${this.pickDialog('approval')}`, 10000);
            this.emitSfx('approval');
          } else if (category === 'coding') {
            const rawTarget = args.Path || args.TargetFile || args.path || args.edits?.[0]?.path || '';
            const extraCount = Array.isArray(args.edits) && args.edits.length > 1 ? args.edits.length - 1 : 0;
            const baseName = shortBaseName(rawTarget);
            const fname = baseName && extraCount > 0 ? `${baseName} (+${extraCount})` : baseName;
            const actionText = fname
              ? `${lang === 'en' ? 'Edited' : 'Selesai edit'} ${fname}`
              : this.pickDialog('coding');
            tracker.currentFocus = fname ? `${lang === 'en' ? 'Edit' : 'Edit'} ${fname}` : tracker.currentFocus;
            if (fname) tracker.lastCompleted = `✓ ${actionText}`;
            this.state.mood = 'coding';
            this.setBubble(`✎ ${actionText}`, 15000);
          } else if (category === 'terminal') {
            const cmdLabel = cleanSnippet(
              args.toolSummary || args.CommandLine || args.command || args.commands?.[0]?.name || args.commands?.[0]?.command || '',
              55,
            );
            const actionText = cmdLabel
              ? `${lang === 'en' ? 'Ran' : 'Selesai'}: ${cmdLabel}`
              : this.pickDialog('terminal');
            tracker.currentFocus = cmdLabel || (lang === 'en' ? 'Running command' : 'Menjalankan perintah');
            if (cmdLabel) tracker.lastCompleted = `✓ ${actionText}`;
            this.state.mood = 'terminal';
            this.setBubble(`⌘ ${actionText}`, 15000);
          } else if (category === 'browsing') {
            const q = cleanSnippet(args.query || args.Url || args.url || '', 50);
            this.state.mood = 'browsing';
            this.setBubble(
              `🌐 ${q ? `${lang === 'en' ? 'Checking' : 'Cek'}: ${q}` : this.pickDialog('browsing')}`,
              15000,
            );
          } else if (category === 'inspect') {
            const rawTarget =
              args.Path ||
              args.path ||
              args.paths?.[0] ||
              args.Query ||
              args.query ||
              args.Pattern ||
              args.pattern ||
              args.queries?.[0]?.pattern ||
              '';
            const target = shortBaseName(rawTarget);
            this.state.mood = 'thinking';
            if (tracker.steps.length === 0 || !this.state.bubbleText || Date.now() >= this.state.bubbleExpiresAt) {
              this.setBubble(
                `🔍 ${target ? `${lang === 'en' ? 'Inspecting' : 'Cek'} ${target}` : this.pickDialog('thinking')}`,
                12000,
              );
            }
          } else if (category === 'subagent') {
            const role = cleanSnippet(args.Role || args.TypeName || args.role || args.name || '', 45);
            this.state.mood = 'thinking';
            this.setBubble(`🤖 Subagent: ${role || 'worker'}`, 15000);
          }
          const xpGain = category === 'coding' ? 12 : category === 'terminal' ? 10 : 5;
          this.addXp(xpGain, 2);
        }
        return this.commit();
      }
      case 'PostInvocation': {
        if (tracker.active) {
          this.state.mood = 'thinking';
        }
        return this.commit();
      }
      case 'Stop': {
        this.state.stats.turnsCompleted += 1;
        const termReason = String(payload?.terminationReason || '');
        const title = tracker.goal || tracker.currentFocus || (lang === 'en' ? 'Task' : 'Tugas');
        const detail = buildTurnDetail(tracker.turnStats, tracker.steps, lang);
        const status = hasError || termReason === 'ERROR'
          ? 'error'
          : termReason === 'USER_CANCELED'
            ? 'canceled'
            : 'done';

        tracker.active = false;
        tracker.completedAt = Date.now();
        tracker.currentFocus = '';
        tracker.recentHistory = [
          {
            title: cleanSnippet(title, 72),
            status,
            detail,
            finishedAt: tracker.completedAt,
          },
          ...(tracker.recentHistory || []),
        ].slice(0, 10);

        let completionText = '';
        if (status === 'error') {
          completionText = `⚠ ${lang === 'en' ? 'Error' : 'Error'}: ${cleanSnippet(payload?.error || title, 75)}`;
          this.state.mood = 'error';
          this.emitSfx('error');
        } else if (status === 'canceled') {
          completionText = `⏹ ${lang === 'en' ? 'Canceled' : 'Dibatalkan'}: ${cleanSnippet(title, 65)}`;
          this.state.mood = 'idle';
        } else {
          completionText = `✓ ${lang === 'en' ? 'Done' : 'Selesai'}: ${cleanSnippet(title, 62)}${detail ? ` (${detail})` : ''}`;
          this.state.mood = 'celebrate';
          const leveled = this.addXp(18, 5);
          if (!leveled) this.emitSfx('celebrate');
        }

        tracker.lastCompleted = completionText;
        this.setBubble(completionText, 10000);
        return this.commit({ persistImmediate: true });
      }
      default:
        return this.getSnapshot();
    }
  }

  say(text, mood = null, durationMs = 5000) {
    this.lastActivityAt = Date.now();
    if (mood && VALID_MOODS.includes(mood)) {
      this.state.mood = mood;
    }
    this.setBubble(text, durationMs);
    this.emitSfx(mood === 'error' ? 'error' : mood === 'celebrate' ? 'celebrate' : 'notify');
    return this.commit();
  }

  react(mood, text = '', durationMs = 5000) {
    this.lastActivityAt = Date.now();
    const targetMood = VALID_MOODS.includes(mood) ? mood : 'happy';
    this.state.mood = targetMood;
    this.setBubble(text || this.pickDialog(targetMood), durationMs);
    const sfxMap = {
      error: 'error',
      celebrate: 'celebrate',
      approval: 'approval',
      happy: 'happy',
    };
    this.emitSfx(sfxMap[targetMood] || 'notify');
    return this.commit();
  }

  applyAction(action, params = {}) {
    switch (action) {
      case 'get_state':
        return { snapshot: this.getSnapshot(), overlayChanged: false };

      case 'pet': {
        this.lastActivityAt = Date.now();
        this.state.stats.pets += 1;
        this.state.mood = 'happy';
        this.setBubble(this.pickDialog('pet'), 4200);
        const leveled = this.addXp(8, 6);
        if (!leveled) this.emitSfx('happy');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'snack': {
        this.lastActivityAt = Date.now();
        this.state.stats.snacks += 1;
        this.state.mood = 'happy';
        this.setBubble(this.pickDialog('snack'), 4200);
        const leveled = this.addXp(15, 25);
        if (!leveled) this.emitSfx('snack');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_character': {
        const charId = String(params.character || '');
        const charObj = this.spritesData?.characters?.[charId];
        if (charObj) {
          this.state.character = charId;
          const validPalette = (charObj.palettes || []).find(
            (p) => p.id === this.state.palette && this.state.level >= (p.unlockLevel || 1),
          );
          if (!validPalette && charObj.palettes?.length) {
            this.state.palette = charObj.palettes[0].id;
          }
          this.emitSfx('click');
        }
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_palette': {
        const palId = String(params.palette || '');
        const palettes = this.spritesData?.characters?.[this.state.character]?.palettes || [];
        const target = palettes.find((p) => p.id === palId);
        if (target && this.state.level >= (target.unlockLevel || 1)) {
          this.state.palette = palId;
          this.emitSfx('click');
        }
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_accessory': {
        const accId = String(params.accessory || 'none');
        const acc = this.spritesData?.accessories?.[accId];
        if (acc && this.state.level >= (acc.unlockLevel || 1)) {
          this.state.accessory = accId;
          this.emitSfx('click');
        }
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_language': {
        const lang = params.language === 'en' ? 'en' : 'id';
        this.state.language = lang;
        this.setBubble(this.pickDialog('happy'), 3200);
        this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_muted': {
        const nextMuted = typeof params.muted === 'boolean' ? params.muted : !this.state.muted;
        this.state.muted = nextMuted;
        if (!nextMuted) this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_overlay_enabled': {
        const enabled = typeof params.enabled === 'boolean' ? params.enabled : !this.state.overlayEnabled;
        this.state.overlayEnabled = enabled;
        this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: true };
      }

      case 'set_overlay_autostart': {
        const autoStart = typeof params.autoStart === 'boolean' ? params.autoStart : !this.state.overlayAutoStart;
        this.state.overlayAutoStart = autoStart;
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_overlay_dock_mode': {
        const nextMode = params.mode === 'standalone' || params.mode === 'docked'
          ? params.mode
          : (this.state.overlayDockMode === 'standalone' ? 'docked' : 'standalone');
        this.state.overlayDockMode = nextMode;
        this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'save_position': {
        const x = Number(params.x);
        const y = Number(params.y);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          this.state.overlayPos = { x: Math.round(x), y: Math.round(y) };
          return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
        }
        return { snapshot: this.getSnapshot(), overlayChanged: false };
      }

      case 'save_offset': {
        const dx = Number(params.dx);
        const dy = Number(params.dy);
        if (Number.isFinite(dx) && Number.isFinite(dy)) {
          this.state.overlayOffset = { dx: Math.round(dx), dy: Math.round(dy) };
          return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
        }
        return { snapshot: this.getSnapshot(), overlayChanged: false };
      }

      case 'reset_offset': {
        this.state.overlayOffset = { dx: -18, dy: -12 };
        this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_render_style': {
        const nextStyle = params.style === 'pixel' ? 'pixel' : 'smooth';
        this.state.renderStyle = nextStyle;
        this.emitSfx('click');
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      case 'set_scale': {
        const parsed = Number(params.scale);
        if (Number.isFinite(parsed)) {
          this.state.petScale = clamp(Math.round(parsed * 100) / 100, 0.5, 2.0);
          return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
        }
        return { snapshot: this.getSnapshot(), overlayChanged: false };
      }

      case 'clear_task_history': {
        if (!this.state.taskTracker) this.state.taskTracker = defaultTaskTracker();
        this.state.taskTracker.recentHistory = [];
        this.state.taskTracker.lastCompleted = '';
        return { snapshot: this.commit({ persistImmediate: true }), overlayChanged: false };
      }

      default:
        return { snapshot: this.getSnapshot(), overlayChanged: false };
    }
  }

  tickTimers() {
    const now = Date.now();
    let changed = false;

    if (this.state.bubbleText && this.state.bubbleExpiresAt > 0 && now >= this.state.bubbleExpiresAt) {
      this.state.bubbleText = '';
      this.state.bubbleExpiresAt = 0;
      changed = true;
    }

    const idleElapsed = now - this.lastActivityAt;
    if (idleElapsed > 180_000 && this.state.mood !== 'sleep') {
      this.state.mood = 'sleep';
      changed = true;
    } else if (idleElapsed > 20_000 && this.state.mood !== 'idle' && this.state.mood !== 'sleep') {
      this.state.mood = 'idle';
      changed = true;
    }

    if (changed) {
      this.state.updatedAt = now;
      this.onChange(this.getSnapshot());
    }
  }
}
