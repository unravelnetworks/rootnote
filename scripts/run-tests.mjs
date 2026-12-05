// Runs the test files with a progress line, parallel browser tests and a time limit per file.
//
//   node scripts/run-tests.mjs                  release: every file (unit, export fixtures, browsers)
//   node scripts/run-tests.mjs quick            files that start no browser
//   node scripts/run-tests.mjs feature <words>  quick, plus the browser files whose names contain a word
//   options: --jobs N (browser files side by side, 1-6, default 4), --only <file> ... (run just these),
//            --no-build (test the existing dist/ and dist-test/ builds instead of rebuilding)
//
// Before testing, the app and the test-budget build are rebuilt (unless --no-build) and their
// hashes and the git commit are logged, so a run never tests a stale build by accident.
// A file passes only when its node --test process exits 0 and its final summary reports tests
// run and none failed. Every selected file must finish with a result, or the run fails.
// Browser files (those that load the browser harness) run side by side, each worker with its own
// port range (ROOTNOTE_PORT_OFFSET, see tests/harness); the heavy files (large projects, size
// limits) run one at a time after the files without browsers, then the rest in parallel.
// One runner at a time: a lock in tests/out/runner.lock refuses a second one while the first is
// alive. Browsers are closed by ownership only: this run's profiles carry its run id
// (ROOTNOTE_RUN_ID); a profile of an earlier run is closed only when that runner's process has
// ended. Browsers of other tools, of npm test and of a live runner are never touched.
// A file far over its usual time is stopped (its process tree only) and counted as failed.
// Output: progress line in tests/out/progress.txt, one log per file in tests/out/logs/, durations
// of passing files in tests/out/timings.json. Exit code 1 if any file failed or did not finish.
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'out');
const progressFile = join(out, 'progress.txt');
const timingsFile = join(out, 'timings.json');
const lockFile = join(out, 'runner.lock');
const logs = join(out, 'logs');
const fail = (msg) => { console.error(`run-tests: ${msg}`); process.exit(2); };

// Arguments, all checked before anything is built, closed or written.
const args = process.argv.slice(2);
let level = 'release', jobs = 4, build = true, only = null;
const words = [];
if (['quick', 'feature', 'release'].includes(args[0])) level = args.shift();
while (args.length) {
  const a = args.shift();
  if (a === '--jobs') {
    const v = args.shift();
    if (!/^[1-6]$/.test(v ?? '')) fail('--jobs needs a whole number from 1 to 6');
    jobs = Number(v);
  } else if (a === '--no-build') build = false;
  else if (a === '--only') { only = args.splice(0); if (!only.length) fail('--only needs at least one test file'); }
  else if (a.startsWith('-')) fail(`unknown option ${a}`);
  else if (level === 'feature') words.push(a);
  else fail(`unexpected argument ${a}`);
}
if (level === 'feature' && !words.length) fail('feature needs at least one word, e.g. feature authoring');

const list = (dir, prefix) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => `${prefix}${f}`);
const all = [...list('tests', 'tests/'), ...list('tests/fixtures', 'tests/fixtures/')];
// A browser file is one that loads the browser harness, whatever its name.
const browserFiles = new Set(all.filter((f) => /harness\/(cdp|bidi|driver)\.cjs/.test(readFileSync(join(root, f), 'utf8'))));
const isBrowser = (f) => browserFiles.has(f);
let files;
if (only) {
  files = [...new Set(only.map((f) => f.replace(/\\/g, '/')))];
  const unknown = files.filter((f) => !all.includes(f));
  if (unknown.length) fail(`not a test file: ${unknown.join(', ')}`);
} else {
  files = all.filter((f) => level === 'release' || !isBrowser(f)
    || (level === 'feature' && words.some((w) => f.toLowerCase().includes(w.toLowerCase()))));
}
if (!files.length) fail('no test files selected');
// Heavy files: very large projects or the size limits. They run one at a time.
const HEAVY = ['real-cap', 'fill-names', 'cvss-budget', 'references-budget', 'editor-budget', 'bounds', 'draft-upgrade', 'autosave'];
const isHeavy = (f) => isBrowser(f) && HEAVY.some((h) => f.includes(h));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
mkdirSync(logs, { recursive: true });
// One runner at a time. The lock is created atomically (wx), so two runners starting together
// cannot both take it. Any existing lock refuses the run, even one that looks abandoned: removing
// it is left to a person who has checked that no run (and no stuck test process) is left.
function takeLock() {
  try { writeFileSync(lockFile, String(process.pid), { flag: 'wx' }); return; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  let pid = 0;
  try { pid = Number(readFileSync(lockFile, 'utf8').trim()); } catch {}
  if (pid && alive(pid)) fail(`another test run is in progress (process ${pid}); wait for it or stop it first`);
  fail(pid
    ? `tests/out/runner.lock is left from an earlier run (process ${pid}, not running). If no test process of that run is still running, delete the file and start again.`
    : 'tests/out/runner.lock exists but does not name its run, so its owner is unknown. If no test run or test process is running, delete the file and start again.');
}
takeLock();
const runId = `r${process.pid}x${randomBytes(4).toString('hex')}`;

/** Closes harness browsers this run owns, plus those of earlier runs whose runner has ended. */
function closeOwned() {
  if (process.platform !== 'win32') return { closed: 0, failed: 0 };
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe' OR Name='firefox.exe'\" | "
    + "Where-Object { $_.CommandLine -match 'rootnote-(chrome|edge|firefox)-r\\d+x[0-9a-f]+-' } | "
    + "ForEach-Object { '{0} {1}' -f $_.ProcessId, ([regex]::Match($_.CommandLine, 'rootnote-(?:chrome|edge|firefox)-(r(\\d+)x[0-9a-f]+)-').Groups[1].Value) }";
  let rows = [];
  try { rows = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean); } catch { return { closed: 0, failed: 0 }; }
  let closed = 0, failed = 0;
  for (const row of rows) {
    const [pid, owner] = row.split(' ');
    const ownerPid = Number(/^r(\d+)x/.exec(owner)?.[1]);
    if (owner !== runId && (!ownerPid || alive(ownerPid))) continue; // another live run: leave it
    try { process.kill(Number(pid)); closed++; } catch { if (alive(Number(pid))) failed++; }
  }
  return { closed, failed };
}
/** Stops one test process and its children (its own browsers included). */
function killTree(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
    return true;
  } catch { return !alive(pid); }
}

function prepare() {
  const sh = (cmd, a) => execFileSync(cmd, a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (build) {
    sh(process.execPath, ['scripts/build.mjs']);
    sh(process.execPath, ['scripts/build-test-budget.mjs']);
  }
  const hash = (p) => existsSync(join(root, p)) ? createHash('sha256').update(readFileSync(join(root, p))).digest('hex').slice(0, 16) : 'missing';
  let commit = 'unknown', dirty = '';
  try { commit = sh('git', ['rev-parse', '--short', 'HEAD']).trim(); dirty = sh('git', ['status', '--porcelain']).trim() ? ' with uncommitted changes' : ''; } catch {}
  return `commit ${commit}${dirty}; ${build ? 'rebuilt' : 'existing build'}: dist/rootnote.html ${hash('dist/rootnote.html')}, dist-test/rootnote-test-budget.html ${hash('dist-test/rootnote-test-budget.html')}`;
}

const start = Date.now();
const results = new Map(); // file -> { ok, seconds, note }
const running = new Map();
const children = new Set();
let stopping = false;
const stuck = new Set(); // pids of test processes that could not be stopped
// Durations of passing files from earlier runs; anything that is not a sane number of seconds is
// ignored, so a damaged file can never produce a NaN or endless time limit.
const timings = {};
try {
  const saved = JSON.parse(readFileSync(timingsFile, 'utf8'));
  for (const [f, v] of Object.entries(saved ?? {})) if (all.includes(f) && Number.isFinite(v) && v >= 0 && v <= 21600) timings[f] = v;
} catch {}
const mins = (ms) => Math.max(0, Math.round(ms / 60000));
function progress(final = false) {
  const done = results.size, failed = [...results.values()].filter((r) => !r.ok).length;
  const remaining = files.filter((f) => !results.has(f));
  // Time left: each remaining file's last passing duration (a first run guesses 2 min per
  // browser file, 2 s per other file); browser files share the workers.
  const guess = (f) => timings[f] ?? (isBrowser(f) ? 120 : 2);
  const rb = remaining.filter(isBrowser);
  const left = remaining.filter((f) => !isBrowser(f)).reduce((n, f) => n + guess(f), 0) / Math.min(jobs, 4)
    + rb.reduce((n, f) => n + guess(f), 0) / Math.max(1, Math.min(jobs, rb.length));
  const line = final
    ? `Done: ${files.length} files | ${failed} failed | ${mins(Date.now() - start)} min`
    : `Tests ${done}/${files.length} | ${failed} failed | ${mins(Date.now() - start)} min so far | about ${Math.ceil(left / 60)} min left | now: ${[...running.keys()].map((f) => f.replace(/^tests\//, '')).join(', ')}`;
  writeFileSync(progressFile, line + '\n');
  return line;
}

// The final summary node --test prints: the last "ℹ tests N" and "ℹ fail N" lines.
const lastNumber = (text, name) => { const m = [...text.matchAll(new RegExp(`^ℹ ${name} (\\d+)$`, 'gm'))].pop(); return m ? Number(m[1]) : null; };

function runFile(file, slot) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    running.set(file, t0);
    progress();
    let text = '', timedOut = false, spawnError = null, killFailed = false;
    const child = spawn(process.execPath, ['--test', '--test-concurrency=1', file], {
      cwd: root, detached: process.platform !== 'win32',
      env: { ...process.env, ROOTNOTE_PORT_OFFSET: String(slot * 1000), ROOTNOTE_RUN_ID: runId },
    });
    children.add(child);
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    // Time limit: three times the last passing duration, at least 10 minutes (30 for heavy files).
    const limit = Math.min(21600, Math.max(isHeavy(file) ? 1800 : 600, 3 * (timings[file] ?? 0))) * 1000;
    let finished = false;
    // At the limit the file's process tree is stopped. If it cannot be stopped, the file is
    // recorded as failed at once (not waiting for a close that may never come) and no further
    // files start.
    const timer = setTimeout(() => {
      timedOut = true;
      if (!killTree(child.pid)) { killFailed = true; stopping = true; stuck.add(child.pid); finish(null, 'kill-failed'); }
    }, limit);
    const finish = (code, signal) => {
      if (finished) return;
      finished = true;
      children.delete(child);
      clearTimeout(timer);
      running.delete(file);
      const seconds = Math.round((Date.now() - t0) / 1000);
      const tests = lastNumber(text, 'tests'), failedCount = lastNumber(text, 'fail');
      const ok = !timedOut && !spawnError && code === 0 && !signal && tests > 0 && failedCount === 0;
      let note = '';
      if (spawnError) note = `could not start: ${spawnError.message}`;
      else if (timedOut) note = `stopped after ${Math.round(limit / 60000)} min (time limit)${killFailed ? '; its processes could not all be stopped' : ''}`;
      else if (!ok) note = (tests === 0 || tests === null ? 'no test summary (no tests ran or the process crashed)\n' : '')
        + text.split('\n').filter((l) => /✖|AssertionError|Error:/.test(l)).slice(0, 4).join('\n');
      results.set(file, { ok, seconds, note });
      if (ok) timings[file] = seconds; // failed or stopped runs never become the next baseline
      writeFileSync(join(logs, file.replace(/[\\/]/g, '__') + '.log'), `exit ${code} signal ${signal} ${seconds}s\n${text}`);
      console.log(`${ok ? 'PASS' : 'FAIL'} ${file} (${seconds}s)${note ? '\n' + note.trimEnd() : ''}`);
      console.log(progress());
      if (killFailed) stopping = true; // do not start more files after a stuck process
      resolve();
    };
    child.on('error', (e) => { spawnError = e; finish(null, null); });
    child.on('close', finish);
  });
}

async function pool(queue, width) {
  const workers = Array.from({ length: Math.min(width, queue.length) }, async (_, k) => {
    while (queue.length && !stopping) await runFile(queue.shift(), k);
  });
  await Promise.all(workers);
}

function release() { try { if (readFileSync(lockFile, 'utf8').trim() === String(process.pid)) rmSync(lockFile); } catch {} }
// Stopped with Ctrl+C: stop this run's test processes and browsers, then release the lock.
// The lock is kept when a test process could not be stopped, so no new run overlaps it.
process.on('SIGINT', () => {
  stopping = true;
  for (const c of children) if (!killTree(c.pid)) stuck.add(c.pid);
  const cleanup = closeOwned();
  if (!stuck.size && !cleanup.failed) release();
  else console.log(`Some test processes or browsers of this run could not be stopped${stuck.size ? ` (${[...stuck].join(', ')})` : ''}; tests/out/runner.lock is kept until you have stopped them and deleted it.`);
  process.exit(130);
});

let info;
try { info = prepare(); } catch (e) { release(); fail(`build failed: ${(e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' ')}`); }
const before = closeOwned();
if (before.closed) console.log(`Closed ${before.closed} test browser process(es) left by an earlier run that has ended.`);
console.log(`${level}: ${files.length} files (${files.filter(isBrowser).length} with browsers, ${jobs} at a time); ${info}`);
console.log(progress());
await pool(files.filter((f) => !isBrowser(f)), Math.min(jobs, 4));
await pool(files.filter(isHeavy), 1);
await pool(files.filter((f) => isBrowser(f) && !isHeavy(f)).sort((a, b) => (timings[b] ?? 60) - (timings[a] ?? 60)), jobs);
writeFileSync(timingsFile, JSON.stringify(timings, null, 1) + '\n');
const after = closeOwned();
for (const pid of [...stuck]) if (!alive(pid)) stuck.delete(pid);
if (!stuck.size && !after.failed) release();
else console.log(`Some test processes of this run are still running${stuck.size ? ` (${[...stuck].join(', ')})` : ''}; tests/out/runner.lock is kept until you have stopped them and deleted it.`);
const missing = files.filter((f) => !results.has(f));
const failed = [...results].filter(([, r]) => !r.ok).map(([f]) => f);
console.log(progress(true));
if (failed.length) console.log(`Failed:\n${failed.map((f) => `  ${f}`).join('\n')}`);
if (missing.length) console.log(`Not run (stopped early):\n${missing.map((f) => `  ${f}`).join('\n')}`);
if (after.failed) console.log(`${after.failed} test browser process(es) of this run could not be closed.`);
const bad = failed.length + missing.length + (after.failed || stuck.size ? 1 : 0);
console.log(`ALLDONE fails=${bad}`);
process.exit(bad ? 1 : 0);
