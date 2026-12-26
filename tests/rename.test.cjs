// Tests for renaming an audio file on disk (Edit › Rename Audio File…).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { renameAudioFile } = require('../dist/main/renameFile.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stageplayer-rename-'));
const make = (name, content = 'x') => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, content);
  return p;
};
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('renames on disk, keeps folder and extension', async () => {
  const p = make('01 Overture.wav', 'A');
  const r = await renameAudioFile(p, '001 Overture (new mix)');
  assert.equal(r.newPath, path.join(dir, '001 Overture (new mix).wav'));
  assert.equal(fs.readFileSync(r.newPath, 'utf8'), 'A');
  assert.equal(fs.existsSync(p), false);
});

test('the extension may be typed, but must stay the same type', async () => {
  const p = make('Doorbell.mp3');
  assert.equal((await renameAudioFile(p, 'Bell.mp3')).newPath, path.join(dir, 'Bell.mp3'));
  const q = make('Thunder.wav');
  assert.match((await renameAudioFile(q, 'Thunder.mp3')).error, /stay a \.wav file/);
  assert.ok(fs.existsSync(q));
});

test('invalid names are refused with a clear message', async () => {
  const p = make('Rain.wav');
  assert.match((await renameAudioFile(p, 'a/b')).error, /cannot contain/);
  assert.match((await renameAudioFile(p, 'What?')).error, /cannot contain/);
  assert.match((await renameAudioFile(p, '   ')).error, /type a name/);
  assert.match((await renameAudioFile(p, 'name.')).error, /end with a dot/);
  assert.match((await renameAudioFile(p, 'con')).error, /reserved/);
  assert.ok(fs.existsSync(p));
});

test('an existing file is never overwritten', async () => {
  const p = make('Act 1.wav', 'one');
  make('Act 2.wav', 'two');
  assert.match((await renameAudioFile(p, 'Act 2')).error, /already a file/);
  assert.equal(fs.readFileSync(path.join(dir, 'Act 2.wav'), 'utf8'), 'two');
});

test('changing only upper/lower case works', async () => {
  const p = make('curtain call.wav');
  const r = await renameAudioFile(p, 'Curtain Call');
  assert.equal(r.newPath, path.join(dir, 'Curtain Call.wav'));
  assert.ok(fs.readdirSync(dir).includes('Curtain Call.wav'));
});

test('a missing file gives a helpful message', async () => {
  assert.match((await renameAudioFile(path.join(dir, 'gone.wav'), 'x')).error, /Locate File/);
});

(async () => {
  console.log('renameFile');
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
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
