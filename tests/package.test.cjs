// Tests for "Package Show…" (planning, copying, show file, cue sheets).
// Run with: npm test
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const pkg = require('../dist/main/packageShow.js');
const sf = require('../dist/main/showFile.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stageplayer-pkg-'));
const touch = (rel, content = 'audio') => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
};
const entry = (p, extra = {}) => ({ id: 'x', path: p, cueNumber: '', cueText: '', comment: '', volumeDb: 0, ...extra });
const settings = { autoAdvanceOnStop: true, autoAdvanceOnEnd: true, stopFadeSeconds: 0 };
const options = (o = {}) => ({ createShow: true, numberFiles: false, cueSheetXlsx: false, cueSheetCsv: false, ...o });
const request = (entries, destination, o, durations = {}) => ({
  state: { settings, entries, selectedIndex: 0 },
  showName: 'Spring Show',
  destination,
  options: options(o),
  durations,
});
const ctx = (signal = new AbortController().signal) => ({ appVersion: 'test', csvSeparator: ';', signal, onProgress: () => {} });

/** Reads the files of a zip archive (enough to look inside an .xlsx). */
function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let p = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const size = buffer.readUInt32LE(p + 20);
    const nameLength = buffer.readUInt16LE(p + 28);
    const extra = buffer.readUInt16LE(p + 30);
    const comment = buffer.readUInt16LE(p + 32);
    const offset = buffer.readUInt32LE(p + 42);
    const name = buffer.toString('utf8', p + 46, p + 46 + nameLength);
    const dataStart = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
    files[name] = zlib.inflateRawSync(buffer.subarray(dataStart, dataStart + size)).toString('utf8');
    p += 46 + nameLength + extra + comment;
  }
  return files;
}

const a = touch('music/Överture.wav', 'A'.repeat(1000));
const b = touch('sfx/door bell.mp3', 'B'.repeat(500));
const other = touch('other/Överture.wav', 'C'.repeat(10)); // same name, different file
const missing = path.join(root, 'gone/lost.wav');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('numbering: every entry gets its own copy, 001 002 003 …, original names kept', () => {
  const plan = pkg.planPackage(request([entry(a), entry(b), entry(a), entry(missing)], '', { numberFiles: true }));
  assert.equal(plan.fileCount, 3);
  assert.deepEqual(plan.examples, ['001 Överture.wav', '002 door bell.mp3', '003 Överture.wav']);
  assert.deepEqual(plan.missing, ['lost.wav']);
  assert.equal(plan.totalBytes, 2500);
});

test('no numbering: a file used twice is copied once; same name from other folder gets (2)', () => {
  const plan = pkg.planPackage(request([entry(a), entry(a), entry(other)], '', {}));
  assert.equal(plan.fileCount, 2);
  assert.deepEqual(plan.examples, ['Överture.wav', 'Överture (2).wav']);
});

test('file names are made safe for both Windows and macOS', () => {
  assert.equal(pkg.safeFileName('Q1: Intro?.wav'), 'Q1_ Intro_.wav');
  assert.equal(pkg.safeFileName('con.wav'), '_con.wav');
  assert.equal(pkg.safeFileName('Act 1. '), 'Act 1');
});

test('outputs are named after the show', () => {
  const plan = pkg.planPackage(request([entry(a)], '', { cueSheetXlsx: true, cueSheetCsv: true }));
  assert.deepEqual(plan.outputs, ['Spring Show.stageshow', 'Spring Show - Cue Sheet.xlsx', 'Spring Show - Cue Sheet.csv']);
});

test('packaging copies files, writes a show that opens with the copies, and cue sheets', async () => {
  const dest = path.join(root, 'package');
  const entries = [
    entry(a, { cueNumber: 'Q1', cueText: 'House lights down', comment: 'Start på SM:s signal', volumeDb: -4.5 }),
    entry(b, { cueNumber: 'Q2', cueText: '=not a formula', comment: 'Two\nlines' }),
    entry(missing, { cueNumber: 'Q3' }),
  ];
  const req = request(entries, dest, { numberFiles: true, cueSheetXlsx: true, cueSheetCsv: true }, { [a]: 125.4 });
  const result = await pkg.runPackage(req, ctx());
  assert.equal(result.status, 'done');
  assert.equal(result.copied, 2);
  assert.equal(result.skipped, 1);
  assert.equal(fs.readFileSync(path.join(dest, '001 Överture.wav'), 'utf8'), 'A'.repeat(1000));
  assert.equal(fs.readFileSync(path.join(dest, '002 door bell.mp3'), 'utf8'), 'B'.repeat(500));
  assert.deepEqual(fs.readdirSync(dest).filter((f) => f.endsWith('.partial')), []);

  // The packaged show points to the copies, as relative paths in the same folder.
  const saved = JSON.parse(fs.readFileSync(result.showPath, 'utf8'));
  assert.deepEqual(saved.entries.map((e) => e.file).slice(0, 2), ['001 Överture.wav', '002 door bell.mp3']);
  const loaded = sf.deserializeShow(saved, result.showPath);
  assert.equal(loaded.state.entries[0].path, path.join(dest, '001 Överture.wav'));
  assert.equal(loaded.state.entries[0].comment, 'Start på SM:s signal');
  assert.equal(loaded.missing.length, 1); // the missing entry is kept, still missing

  // CSV: BOM, ";" separator, Swedish decimal comma for volume, length as h:mm:ss (Excel reads
  // "2:05" as hours), formula-like text neutralised with a leading space (verified in Excel).
  const csv = fs.readFileSync(path.join(dest, 'Spring Show - Cue Sheet.csv'), 'utf8');
  assert.ok(csv.startsWith('﻿#;Cue;File;Cue text;Comment;Length;Volume (dB)\r\n'));
  assert.ok(csv.includes('1;Q1;001 Överture.wav;House lights down;Start på SM:s signal;0:02:05;"-4,5"\r\n'));
  assert.ok(csv.includes('" =not a formula"'));
  assert.ok(csv.includes('"Two\nlines"'));
  assert.ok(csv.includes('lost.wav (missing)'));

  // Excel: a valid zip with the expected parts and content.
  const xlsx = readZip(fs.readFileSync(path.join(dest, 'Spring Show - Cue Sheet.xlsx')));
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/styles.xml']) {
    assert.ok(xlsx[part], `missing ${part}`);
  }
  const sheet = xlsx['xl/worksheets/sheet1.xml'];
  assert.ok(sheet.includes('<t xml:space="preserve">001 Överture.wav</t>'));
  assert.ok(sheet.includes('<v>-4.5</v>'));
  assert.ok(sheet.includes('Two\nlines'));
  assert.ok(sheet.includes('state="frozen"'));
});

test('a second run into the same folder reports the files it would replace', () => {
  const dest = path.join(root, 'package');
  const plan = pkg.planPackage(request([entry(a)], dest, { numberFiles: true, cueSheetCsv: true }));
  assert.deepEqual(plan.existing, ['001 Överture.wav', 'Spring Show.stageshow', 'Spring Show - Cue Sheet.csv']);
});

test('packaging into the folder the files already are in does not copy them onto themselves', async () => {
  const dir = path.join(root, 'music');
  const result = await pkg.runPackage(request([entry(a)], dir, { createShow: true }), ctx());
  assert.equal(result.status, 'done');
  assert.equal(fs.readFileSync(a, 'utf8'), 'A'.repeat(1000));
  assert.deepEqual(pkg.planPackage(request([entry(a)], dir, { createShow: false })).existing, []);
});

test('cancelling stops the copy and leaves no half-copied files', async () => {
  const dest = path.join(root, 'cancelled');
  const abort = new AbortController();
  abort.abort();
  const result = await pkg.runPackage(request([entry(a), entry(b)], dest, {}), ctx(abort.signal));
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(fs.readdirSync(dest).filter((f) => f.endsWith('.partial')), []);
});

(async () => {
  console.log('packageShow');
  let failed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failed++;
      console.log(`  ✗ ${name}\n    ${String(err.stack ?? err).split('\n').join('\n    ')}`);
    }
  }
  // Keep a sample cue sheet for manual inspection when asked to.
  if (process.env.KEEP_SAMPLE) {
    fs.cpSync(path.join(root, 'package'), process.env.KEEP_SAMPLE, { recursive: true });
  }
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
