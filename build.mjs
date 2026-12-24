#!/usr/bin/env node
// Build: bump the patch version, re-render icons if the SVG changed, then (if
// the local CDP bridge is available) reload the unpacked extension in Chrome
// and reload Gmail and Outlook tabs that don't have a draft open.
//   ./build.mjs              bump + reload
//   ./build.mjs --no-reload  bump only
//   ./build.mjs --zip        also write dist/pane-zoom-for-gmail-<version>.zip
//                            (the Chrome Web Store upload: runtime files only)
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));

// 1. version bump (patch), keeping the manifest's formatting
const mf = join(ROOT, 'manifest.json');
let version;
writeFileSync(mf, readFileSync(mf, 'utf8').replace(/"version":\s*"(\d+)\.(\d+)\.(\d+)"/, (_, a, b, c) => {
  version = `${a}.${b}.${+c + 1}`;
  return `"version": "${version}"`;
}));
if (!version) throw new Error('no x.y.z version in manifest.json');
console.log(`version ${version}`);

// 2. icons
const svg = join(ROOT, 'icons/icon.svg');
const png = join(ROOT, 'icons/icon-128.png');
if (!existsSync(png) || statSync(svg).mtimeMs > statSync(png).mtimeMs) {
  execFileSync(join(ROOT, 'icons/render-icons.sh'), { stdio: 'inherit' });
}

// 3. store package
if (process.argv.includes('--zip')) {
  const zip = join(ROOT, 'dist', `pane-zoom-for-gmail-${version}.zip`);
  execFileSync('mkdir', ['-p', join(ROOT, 'dist')]);
  execFileSync('rm', ['-f', zip]);
  execFileSync('zip', ['-q', '-X', zip, 'manifest.json', 'background.js', 'content.js', 'content.css',
    'icons/icon-16.png', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/icon-128.png'], { cwd: ROOT });
  console.log(`package ${zip}`);
}

// 4. reload in Chrome via the CDP bridge, with the extension card's own reload
// (chrome.developerPrivate on chrome://extensions, in a background tab). Never
// with CDP's Extensions.loadUnpacked: Chrome marks those installs
// INSTALLED_VIA_CDP and deletes them the next time it starts.
if (process.argv.includes('--no-reload')) process.exit(0);
const BRIDGE = process.env.CDP_BRIDGE || join(homedir(), '.claude/tools/cdp.mjs');
if (!existsSync(BRIDGE)) {
  console.log('No CDP bridge: reload the extension in chrome://extensions, then reload Gmail.');
  process.exit(0);
}
const cdp = await import(pathToFileURL(BRIDGE).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INSTALL = `Install it once by hand (it then survives Chrome restarts): chrome://extensions → Developer mode on →
  Load unpacked → choose ${ROOT}`;

const { targetId } = await cdp.send('Target.createTarget', { url: 'chrome://extensions/', background: true });
let id;
try {
  const { sessionId } = await cdp.attach(targetId);
  for (let i = 0; i < 20 && !(await cdp.evaluate(sessionId, '!!globalThis.chrome?.developerPrivate')); i++) await sleep(250);
  [id] = await cdp.evaluate(sessionId, `chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true })
    .then((l) => l.filter((e) => e.path === ${JSON.stringify(ROOT)}).map((e) => e.id))`);
  if (id) {
    const err = await cdp.evaluate(sessionId, `chrome.developerPrivate.reload(${JSON.stringify(id)},
      { failQuietly: true, populateErrorForUnpacked: true }).then((e) => e ? e.error : '')`);
    if (err) throw new Error(`extension reload failed: ${err}`);
  }
  await cdp.detach(sessionId);
} finally {
  await cdp.send('Target.closeTarget', { targetId });
}
if (!id) {
  console.log(`Pane Zoom isn't installed in Chrome. ${INSTALL}`);
  process.exit(1);
}
console.log(`extension reloaded (${id})`);

// An install made through CDP (by builds before 1.4.8) is deleted at Chrome's next start. The reload
// above re-installs it the normal way, which clears the flag; say so if it didn't.
try {
  const chromeDir = join(homedir(), 'Library/Application Support/Google/Chrome');
  for (const p of readdirSync(chromeDir)) {
    const f = join(chromeDir, p, 'Secure Preferences');
    if (!existsSync(f)) continue;
    const s = JSON.parse(readFileSync(f, 'utf8')).extensions?.settings?.[id];
    if (s && s.creation_flags & (1 << 15)) console.log(`WARNING: installed through CDP, so Chrome will delete it at its next start. ${INSTALL}`);
  }
} catch { /* not macOS Chrome: skip the check */ }

// Mail tabs the extension runs in (manifest content_scripts matches).
const MAIL = /^https:\/\/(mail\.google\.com|outlook\.(cloud\.microsoft|office\.com|office365\.com|live\.com))\//;
const DRAFT = '[g_editable="true"], [id^="editorParent_"] [contenteditable="true"]'; // Gmail, Outlook
for (const t of await cdp.targets('page')) {
  if (!MAIL.test(t.url)) continue;
  const name = t.url.includes('google') ? 'Gmail' : 'Outlook';
  const { sessionId } = await cdp.attach(t.targetId);
  try {
    if (await cdp.evaluate(sessionId, `!!document.querySelector(${JSON.stringify(DRAFT)})`)) {
      console.log(`${name} tab with a draft open: not reloaded`);
      continue;
    }
    // Page.reload can be dropped silently (seen on a tab idle for days): check, and retry once.
    const before = await cdp.evaluate(sessionId, 'performance.timeOrigin');
    const reloaded = async () => {
      for (let i = 0; i < 20; i++) {
        await sleep(250);
        try { if (await cdp.evaluate(sessionId, 'performance.timeOrigin') !== before) return true; } catch { /* navigating */ }
      }
      return false;
    };
    await cdp.send('Page.reload', {}, sessionId);
    if (!(await reloaded())) { await cdp.send('Page.reload', {}, sessionId); }
    console.log((await reloaded()) ? `${name} tab reloaded` : `${name} tab did not reload: reload it by hand`);
  } finally {
    await cdp.detach(sessionId);
  }
}
process.exit(0);
