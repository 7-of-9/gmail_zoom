#!/usr/bin/env node
// Loads test/fit.html in headless Chrome at a few zoom levels and checks that
// every message body keeps the asked-for zoom and nothing sticks out.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const page = join(dirname(fileURLToPath(import.meta.url)), 'fit.html');
let failed = 0;
for (const z of [0.9, 1.3, 1.7, 3]) {
  const prof = mkdtempSync(join(tmpdir(), 'gpz-fit-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=4000', '--window-size=1000,1000', '--dump-dom', `file://${page}?z=${z}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const res = JSON.parse(dom.match(/RESULT (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const subj = res.subject;
    delete res.subject;
    // draft text on screen = newest body text on screen; nothing set on the editor itself
    const dr = res.draft;
    delete res.draft;
    const want = Math.round(z * parseFloat(subj.newestBody) / parseFloat(dr.editorFont) * 100) / 100;
    const draftOk = parseFloat(dr.wrapZoom) === want && dr.editorStyleZoom === '';
    if (!draftOk) failed++;
    console.log(`${draftOk ? 'ok  ' : 'FAIL'} z=${z} draft ${JSON.stringify({ ...dr, want })}`);
    const subjOk = parseFloat(subj.zoom) === z && subj.size === '14px';
    if (!subjOk) failed++;
    console.log(`${subjOk ? 'ok  ' : 'FAIL'} z=${z} subject ${JSON.stringify(subj)}`);
    for (const [id, r] of Object.entries(res)) {
      const ok = parseFloat(r.zoom) === z && (z <= 1 || r.overflowPx <= 1) && r.sizes.join() === '14px';
      if (!ok) failed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} z=${z} ${id} ${JSON.stringify(r)}`);
    }
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
// Chrome's zoom keys (no Shift) zoom the pane instead of the page
{
  const prof = mkdtempSync(join(tmpdir(), 'gpz-keys-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=4000', '--window-size=1000,1000', '--dump-dom', `file://${page}?z=1.3&keys=1`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const r = JSON.parse(dom.match(/KEYS (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const ok = r.plusPrevented && r.minusPrevented && r.zeroPrevented && r.before === '130%'
      && r.afterPlus === '140%' && r.afterMinus === '130%' && r.afterZero === '100%' && r.tip === 3;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} keys ${JSON.stringify(r)}`);
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
// Compose windows (test/compose.html). Popup, no conversation: the keys change
// the level for the draft and go back to Chrome once it's closed; the bar sits
// at the start of the compose title, which moves right for it. Full-screen
// compose over a conversation: the bar moves from the pane to the compose, and
// back when the compose is minimised.
for (const q of ['', '?full=1']) {
  const prof = mkdtempSync(join(tmpdir(), 'gpz-compose-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=5000', '--window-size=1000,1000', '--dump-dom', `file://${join(dirname(page), 'compose.html')}${q}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const r = JSON.parse(dom.match(/COMPOSE (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const placed = r.bar === 'title' && r.barWidth > 0 && r.pad === `${r.barWidth + 10}px`;
    // wrapper zoom = level x 14px base / 13px editor text
    const ok = placed && r.start === '1.29' && (r.full
      ? r.minimised === 'pane' && r.padAfter === ''
      : r.plus && r.afterPlus === '1.4' && r.afterPlus2 === '1.51' && r.minus && r.afterMinus === '1.4'
        && r.zero && r.afterZero === '1.08' && r.editorStyleZoom === '' && !r.noDraftPrevented && r.closed === 'hidden');
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} compose${q ? ' full-screen' : ''} ${JSON.stringify(r)}`);
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
// Outlook on the web (test/outlook.html): account from the folder list, subject,
// bodies and drafts at one size, the bar on the subject line (or, with only a new
// message open, on its Subject field), zoom keys.
for (const q of ['', '?new=1']) {
  const prof = mkdtempSync(join(tmpdir(), 'gpz-outlook-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=5000', '--window-size=1200,900', '--dump-dom', `file://${join(dirname(page), 'outlook.html')}${q}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const r = JSON.parse(dom.match(/OUTLOOK (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const key = createHash('sha256').update('gpz1|someone@example.com').digest('base64url');
    const acctOk = r.keys.includes(`gmailPaneZoom.v3.${key}`) && r.last === key;
    const pad = (z) => `${Math.round((r.barWidth + 10) / z)}px`;
    // editor wrapper zoom = level x 14px base / 16px editor text
    const ok = acctOk && r.barWidth > 0 && r.wrap === '1.05' && (r.new
      ? r.bar === 'field' && r.fieldPad === pad(1) && r.plus && r.afterPlus === '1.14' && r.zero && r.afterZero === '0.88'
        && r.closed === 'hidden' && !r.noDraftPrevented
      : r.bar === 'subject' && r.subjectZoom === '1.2' && r.subjectSize === '14px' && r.subjectPad === pad(1.2)
        && r.bodyZoom === '1.2' && r.smallSize === '14px' && r.wideFits && /gpz-fit/.test(r.wideFit) && r.editorZoom === ''
        && [[r.notice, '1.2'], [r.noticeAfterPlus, '1.3']].every(([n, z]) => n.zoom === z && n.shrunk === 0 && n.box && n.transform === 'none' && n.wrapHolds && n.fits)
        && r.plus && r.afterPlus === '1.3' && r.wrapAfterPlus === '1.14' && r.minus && r.afterMinus === '1.2'
        && r.zero && r.afterZero === '1' && r.barAfter === 'subject' && r.subjectPadAfter === pad(1));
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} outlook${q ? ' new message' : ''} ${JSON.stringify(r)}`);
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
// Gmail's slow :has() rules (test/has.html): non-subject :has() with no anchor on
// the page set aside, the rest untouched, back as soon as the anchor appears, set
// aside again a minute after it's gone
{
  const prof = mkdtempSync(join(tmpdir(), 'gpz-has-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=90000', '--dump-dom', `file://${join(dirname(page), 'has.html')}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const r = JSON.parse(dom.match(/HAS (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const want = [':not(*)', '.real:has(:focus-visible) .x', ':not(*)', '.real:has(.cls) .y', '.keep', '.sub:has(:hover)', ':not(*)', ':not(*)', ':not(*)'];
    const ok = JSON.stringify(r.parked) === JSON.stringify(want) && /:has\(/.test(r.lateRule) && r.lateColor === 'rgb(1, 2, 3)'
      && /:has\(/.test(r.after20s) && r.after75s === ':not(*)';
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} has ${JSON.stringify(r)}`);
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
// Upgrade from per-sender levels: median becomes the level, senders deleted
{
  const prof = mkdtempSync(join(tmpdir(), 'gpz-migrate-'));
  try {
    const dom = execFileSync(CHROME, ['--headless=new', `--user-data-dir=${prof}`, '--allow-file-access-from-files',
      '--virtual-time-budget=4000', '--dump-dom', `file://${join(dirname(page), 'migrate.html')}`],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const r = JSON.parse(dom.match(/MIGRATE (\{.*?\})<\/pre>/s)[1].replace(/&quot;/g, '"'));
    const ok = r.pct === '100%' && r.doc.d[0] === 1 && r.doc.d[1] === 3001 && r.doc.x === 3000 && !Object.keys(r.doc.s).length;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} migrate ${JSON.stringify(r)}`);
  } finally {
    rmSync(prof, { recursive: true, force: true });
  }
}
process.exit(failed ? 1 : 0);
