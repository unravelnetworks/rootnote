// Runs the test files with a progress line, parallel browser tests and a time limit per file.
//
//   node scripts/run-tests.mjs                  release: every file (unit, export fixtures, browsers)
//   node scripts/run-tests.mjs quick            unit and export fixture tests only (no browsers)
//   node scripts/run-tests.mjs feature <words>  quick, plus the browser tests whose names contain a word
//   options: --jobs N (browser files side by side, default 4), --only <file> ..., --no-cleanup
//
// Browser files run side by side, each worker with its own port range (ROOTNOTE_PORT_OFFSET,
// see tests/harness); the heavy files (large projects, the size limits) run first, one at a time.
// A file that runs far longer than last time is stopped and counted as failed. Before the run,
// browsers left over from earlier test runs are closed: only those started by the test harness
// (headless, with a rootnote-* temporary profile), never a browser you use.
// Progress: one line in tests/out/progress.txt and on the terminal; durations in tests/out/timings.json
// (used for the time left and the time limits next run). Exit code 1 if any file failed.
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'out');
mkdirSync(out, { recursive: true });
const progressFile = join(out, 'progress.txt');
const timingsFile = join(out, 'timings.json');

const args = process.argv.slice(2);
const flag = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const jobs = Math.max(1, Number(flag('--jobs', 4)));
const cleanup = !args.includes('--no-cleanup');
const level = ['quick', 'feature', 'release'].includes(args[0]) ? args.shift() : 'release';
const onlyAt = args.indexOf('--only');
const only = onlyAt < 0 ? null : args.slice(onlyAt + 1);
const words = level === 'feature' ? args.filter((a) => !a.startsWith('--')) : [];

// Heavy files: very large projects or the size limits. They run one at a time, before the rest.
const HEAVY = ['real-cap', 'fill-names', 'cvss-budget', 'references-budget', 'editor-budget', 'bounds', 'draft-upgrade', 'autosave'];
const list = (dir, prefix) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `${prefix}${f}`);
const all = [...list('tests', 'tests/'), ...list('tests/fixtures', 'tests/fixtures/')];
const isBrowser = (f) => f.includes('.e2e.');
let files = only ?? all.filter((f) => {
  if (level === 'release') return true;
  if (!isBrowser(f)) return true;
  return level === 'feature' && words.some((w) => f.toLowerCase().includes(w.toLowerCase()));
});
const timings = existsSync(timingsFile) ? JSON.parse(readFileSync(timingsFile, 'utf8')) : {};

/** Closes browsers started by the test harness (headless, rootnote-* profile) and their tests. */
function closeLeftovers() {
  if (process.platform !== 'win32') return 0;
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe' OR Name='firefox.exe'\" | "
    + "Where-Object { $_.CommandLine -match 'rootnote-(chrome|edge|firefox)-' -and $_.CommandLine -match 'headless' } | "
    + 'ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }';
  try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).length; } catch { return 0; }
}
const killTree = (pid) => { try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-pid, 'SIGKILL'); } catch {} };

const start = Date.now();
const results = new Map(); // file -> { ok, seconds, note }
const running = new Map(); // file -> started ms
const children = new Set();
const mins = (ms) => Math.max(0, Math.round(ms / 60000));
function progress(final = false) {
  const done = results.size, failed = [...results.values()].filter((r) => !r.ok).length;
  const remaining = files.filter((f) => !results.has(f));
  // Time left: each remaining file's last duration (a first run guesses 2 min per browser file,
  // 2 s per other file); browser files share the workers.
  const guess = (f) => timings[f] ?? (isBrowser(f) ? 120 : 2);
  const left = remaining.filter((f) => !isBrowser(f)).reduce((n, f) => n + guess(f), 0) / Math.min(jobs, 4)
    + remaining.filter(isBrowser).reduce((n, f) => n + guess(f), 0) / Math.max(1, Math.min(jobs, remaining.filter(isBrowser).length));
  const line = final
    ? `Done: ${files.length} files | ${failed} failed | ${mins(Date.now() - start)} min`
    : `Tests ${done}/${files.length} | ${failed} failed | ${mins(Date.now() - start)} min so far | about ${Math.ceil(left / 60)} min left | now: ${[...running.keys()].map((f) => f.replace(/^tests\//, '')).join(', ')}`;
  writeFileSync(progressFile, line + '\n');
  return line;
}

function runFile(file, slot) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    running.set(file, t0);
    progress();
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', file], {
      cwd: root, env: { ...process.env, ROOTNOTE_PORT_OFFSET: String(slot * 1000) }, detached: process.platform !== 'win32',
    });
    children.add(child);
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    // Time limit: three times the last duration, at least 10 minutes (30 for heavy files).
    const heavy = HEAVY.some((h) => file.includes(h));
    const limit = Math.max(heavy ? 1800 : 600, 3 * (timings[file] ?? 0)) * 1000;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, limit);
    child.on('close', () => {
      children.delete(child);
      clearTimeout(timer);
      running.delete(file);
      const seconds = Math.round((Date.now() - t0) / 1000);
      const ok = !timedOut && /^ℹ fail 0$/m.test(text);
      const note = timedOut ? `stopped after ${Math.round(limit / 60000)} min (time limit)` : ok ? '' : text.split('\n').filter((l) => /✖|AssertionError|Error:/.test(l)).slice(0, 4).join('\n');
      results.set(file, { ok, seconds, note });
      if (!timedOut) timings[file] = seconds;
      console.log(`${ok ? 'PASS' : 'FAIL'} ${file} (${seconds}s)${note ? '\n' + note : ''}`);
      console.log(progress());
      resolve();
    });
  });
}

async function pool(queue, width, slotBase) {
  const workers = Array.from({ length: Math.min(width, queue.length) }, async (_, k) => {
    while (queue.length) await runFile(queue.shift(), slotBase + k);
  });
  await Promise.all(workers);
}

// Stopped with Ctrl+C: stop the running files and their browsers too, so nothing is left behind.
process.on('SIGINT', () => { for (const c of children) killTree(c.pid); if (cleanup) closeLeftovers(); process.exit(130); });

if (cleanup) { const n = closeLeftovers(); if (n) console.log(`Closed ${n} test browser process${n === 1 ? '' : 'es'} left over from an earlier run.`); }
console.log(`${level}: ${files.length} files, browser files ${jobs} at a time`);
console.log(progress());
const unit = files.filter((f) => !isBrowser(f));
const heavy = files.filter((f) => isBrowser(f) && HEAVY.some((h) => f.includes(h)));
const light = files.filter((f) => isBrowser(f) && !heavy.includes(f)).sort((a, b) => (timings[b] ?? 60) - (timings[a] ?? 60)); // longest first
await pool([...unit], Math.min(jobs, 4), 0);
await pool([...heavy], 1, 0);
await pool([...light], jobs, 0);
writeFileSync(timingsFile, JSON.stringify(timings, null, 1) + '\n');
if (cleanup) closeLeftovers();
const failed = [...results].filter(([, r]) => !r.ok).map(([f]) => f);
console.log(progress(true));
if (failed.length) console.log(`Failed:\n${failed.map((f) => `  ${f}`).join('\n')}`);
console.log(`ALLDONE fails=${failed.length}`);
process.exit(failed.length ? 1 : 0);
