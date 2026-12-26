// Copies the dashboard (site/) into mobile/www for the phone app.
// The sale data is left out: the app reads it live from your GitHub repo.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const from = resolve(root, '..', 'site');
const to = join(root, 'www');
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true, filter: (src) => !src.startsWith(join(from, 'data') + sep) && src !== join(from, 'data') });
console.log(`Copied the dashboard to ${to}`);
