// Builds the Android app with the Gradle wrapper in android/.
//   node scripts/android.mjs debug     → installable test APK (signed with the debug key)
//   node scripts/android.mjs release   → release APK + AAB for Google Play (signed when android/keystore.properties exists)
// Copies the results to dist/android/.
//
// Capacitor's plugins compile with a Java 21 toolchain, so Gradle runs on a JDK 21 found on this
// machine (JAVA_HOME, the usual install folders, or Android Studio's bundled JDK), and is told
// about every JDK found so toolchain requests resolve without downloads.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const variant = process.argv[2] ?? 'debug';
if (!['debug', 'release'].includes(variant)) {
  console.error('Usage: node scripts/android.mjs debug|release');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');
const androidDir = join(root, 'android');
if (!existsSync(androidDir)) {
  console.error('android/ is missing. Run: npx cap add android');
  process.exit(1);
}

function parseVersion(text) {
  const m = /version "(\d+)(?:\.(\d+))?/.exec(text);
  if (!m) return 0;
  return m[1] === '1' ? Number(m[2]) : Number(m[1]);
}

function javaMajor(home) {
  const bin = join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  if (!existsSync(bin)) return 0;
  // `java -version` prints to stderr.
  const r = spawnSync(bin, ['-version'], { encoding: 'utf8' });
  return parseVersion(`${r.stderr ?? ''}${r.stdout ?? ''}`);
}

/** JDK folders inside a parent directory (macOS bundles keep the JDK under Contents/Home). */
function jdkDirs(parent) {
  if (!parent || !existsSync(parent)) return [];
  return readdirSync(parent)
    .filter((d) => /jdk|jre|temurin|zulu|openjdk|java/i.test(d))
    .flatMap((d) => [join(parent, d), join(parent, d, 'Contents', 'Home')]);
}

function findJdks() {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? '';
  const localPrograms = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs') : '';
  const candidates = [
    process.env.JAVA_HOME,
    process.env.JAVA_HOME_21_X64, // GitHub-hosted runners
    ...jdkDirs(localPrograms && join(localPrograms, 'Microsoft')),
    ...jdkDirs(localPrograms && join(localPrograms, 'Eclipse Adoptium')),
    ...jdkDirs(join('C:', 'Program Files', 'Microsoft')),
    ...jdkDirs(join('C:', 'Program Files', 'Eclipse Adoptium')),
    ...jdkDirs(join('C:', 'Program Files', 'Java')),
    ...jdkDirs('/Library/Java/JavaVirtualMachines'),
    ...jdkDirs('/usr/lib/jvm'),
    join('C:', 'Program Files', 'Android', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
    join(home, 'android-studio', 'jbr'),
  ].filter(Boolean);
  const seen = new Set();
  const found = [];
  for (const dir of candidates) {
    const key = resolve(dir).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const major = javaMajor(dir);
    if (major > 0) found.push({ home: resolve(dir), major });
  }
  return found;
}

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    process.env.HOME && join(process.env.HOME, 'Library', 'Android', 'sdk'),
    process.env.HOME && join(process.env.HOME, 'Android', 'Sdk'),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(join(p, 'platform-tools'))) ?? null;
}

const jdks = findJdks();
const jdk = jdks.find((j) => j.major === 21);
if (!jdk) {
  const seen = jdks.map((j) => `  Java ${j.major}: ${j.home}`).join('\n') || '  (none)';
  console.error(`No JDK 21 found. Found:\n${seen}\nInstall one (Microsoft Build of OpenJDK 21 or Temurin 21) and set JAVA_HOME to it.`);
  process.exit(1);
}
const sdk = findSdk();
if (!sdk) {
  console.error('Android SDK not found. Install Android Studio, or set ANDROID_HOME.');
  process.exit(1);
}

const tasks = variant === 'debug' ? ['assembleDebug'] : ['assembleRelease', 'bundleRelease'];
const gradlew = join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
const installs = `-Porg.gradle.java.installations.paths=${jdks.map((j) => j.home).join(',')}`;
console.log(`Building Android ${variant} with Java ${jdk.major} at ${jdk.home}`);
const opts = { cwd: androidDir, stdio: 'inherit', env: { ...process.env, JAVA_HOME: jdk.home, ANDROID_HOME: sdk } };
const run =
  process.platform === 'win32'
    ? // .bat files run through cmd.exe, which takes one quoted command line.
      spawnSync([`"${gradlew}"`, ...tasks, '--no-daemon', `"${installs}"`].join(' '), { ...opts, shell: true })
    : spawnSync(gradlew, [...tasks, '--no-daemon', installs], opts);
if (run.status !== 0) process.exit(run.status ?? 1);

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const outDir = join(root, 'dist', 'android');
mkdirSync(outDir, { recursive: true });
const copied = [];
const apkDir = join(androidDir, 'app', 'build', 'outputs', 'apk', variant);
for (const f of existsSync(apkDir) ? readdirSync(apkDir) : []) {
  if (!f.endsWith('.apk')) continue;
  const unsigned = f.includes('unsigned');
  const dest = join(outDir, `sale-watch-${version}-${variant}${unsigned ? '-unsigned' : ''}.apk`);
  copyFileSync(join(apkDir, f), dest);
  copied.push(dest);
}
const aab = join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
if (variant === 'release' && existsSync(aab)) {
  const dest = join(outDir, `sale-watch-${version}-release.aab`);
  copyFileSync(aab, dest);
  copied.push(dest);
}
console.log(copied.length ? `\nBuilt:\n  ${copied.join('\n  ')}` : '\nBuild finished but no APK was found.');
