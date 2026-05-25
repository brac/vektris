// Lightweight in-session event log for tuning the rival AI. Intentional dev
// tooling (hence console output): records decisions to a ring buffer, mirrors
// them to the console, exposes window.vektris, and — in dev — streams lines to
// a file (vektris-session.log) via the Vite middleware so runs can be read back
// directly without copy-pasting the console.

export interface LogEntry {
  readonly t: number;
  readonly tag: string;
  readonly msg: string;
  readonly data?: unknown;
}

const MAX_ENTRIES = 4000;
const FILE_ENDPOINT = '/__vektris_log';
const FLUSH_MS = 400;

const entries: LogEntry[] = [];
const pending: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | undefined;

const formatLine = (e: LogEntry): string => {
  const data = e.data !== undefined ? `\t${JSON.stringify(e.data)}` : '';
  return `${e.t}\t${e.tag}\t${e.msg}${data}`;
};

export function logEvent(tag: string, msg: string, data?: unknown): void {
  const entry: LogEntry = {
    t: Math.round(performance.now()),
    tag,
    msg,
    ...(data !== undefined ? { data } : {}),
  };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();

  if (import.meta.env.DEV) {
    console.debug(`[vektris:${tag}] ${msg}`, data ?? '');
    pending.push(formatLine(entry));
    if (flushTimer === undefined) flushTimer = setTimeout(() => flushFile(false), FLUSH_MS);
  }
}

function flushFile(reset: boolean): void {
  flushTimer = undefined;
  if (!reset && pending.length === 0) return;
  const lines = pending.splice(0, pending.length);
  void fetch(FILE_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reset, lines }),
    keepalive: true,
  }).catch(() => {
    // dev-only logging; ignore transport failures
  });
}

interface VektrisDebug {
  readonly log: readonly LogEntry[];
  dump: () => void;
  clear: () => void;
}

function dump(): void {
  const blob = new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vektris-log.json';
  a.click();
  URL.revokeObjectURL(url);
}

function clear(): void {
  entries.length = 0;
}

export function installDebugApi(): void {
  (globalThis as typeof globalThis & { vektris?: VektrisDebug }).vektris = {
    log: entries,
    dump,
    clear,
  };

  if (import.meta.env.DEV) {
    pending.push(`# vektris session ${new Date().toISOString()}`);
    flushFile(true);
    window.addEventListener('pagehide', () => flushFile(false));
  }
}
