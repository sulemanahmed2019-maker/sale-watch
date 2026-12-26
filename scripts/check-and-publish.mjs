// For running the checker on your own computer (Windows Task Scheduler) instead of on GitHub:
// gets the latest brand list, runs the check, and pushes the new sale data so the website updates.
// Put NTFY_TOPIC=your-topic in a file named .env next to package.json to get phone alerts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const env = { ...process.env };
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in env)) env[m[1]] = m[2];
  }
}
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env }).status === 0;
const hasRemote = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: root }).status === 0;

if (hasRemote) run('git', ['pull', '--rebase', '--autostash']);
run(process.execPath, ['checker/check.mjs', ...process.argv.slice(2)]);
if (hasRemote) {
  run('git', ['add', 'site/data']);
  const changed = spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: root }).status !== 0;
  if (changed && run('git', ['commit', '-m', 'Update sale data', '--quiet'])) run('git', ['push']);
}
