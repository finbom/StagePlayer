// Tests for Check for Updates: version comparison, choosing the right file, checksums, and
// downloading with verification. A local HTTP server plays the part of GitHub.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const u = require('../dist/main/updates.js');

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const installer = Buffer.alloc(300_000, 7); // stands in for StagePlayer-Setup-9.9.9.exe
const portable = Buffer.from('portable');
const dmg = Buffer.from('dmg');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stageplayer-upd-'));

let base = '';
const files = {
  '/dl/StagePlayer-Setup-9.9.9.exe': installer,
  '/dl/StagePlayer-9.9.9-Portable.exe': portable,
  '/dl/StagePlayer-9.9.9-mac-arm64.dmg': dmg,
  '/dl/tampered.exe': Buffer.from('not what GitHub said'),
  '/dl/SHA256SUMS.txt': Buffer.from(`${sha(portable)}  StagePlayer-9.9.9-Portable.exe\n${sha(dmg)}  StagePlayer-9.9.9-mac-arm64.dmg\n`),
};
const release = () => ({
  tag_name: 'v9.9.9',
  html_url: `${base}/release`,
  assets: [
    { name: 'StagePlayer-Setup-9.9.9.exe', browser_download_url: `${base}/dl/StagePlayer-Setup-9.9.9.exe`, size: installer.length, digest: `sha256:${sha(installer)}` },
    { name: 'StagePlayer-9.9.9-Portable.exe', browser_download_url: `${base}/dl/StagePlayer-9.9.9-Portable.exe`, size: portable.length, digest: null },
    { name: 'StagePlayer-9.9.9-mac-arm64.dmg', browser_download_url: `${base}/dl/StagePlayer-9.9.9-mac-arm64.dmg`, size: dmg.length },
    { name: 'SHA256SUMS.txt', browser_download_url: `${base}/dl/SHA256SUMS.txt`, size: 0 },
  ],
});
const server = http.createServer((req, res) => {
  if (req.url === '/latest') return res.end(JSON.stringify(release()));
  const body = files[req.url];
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { 'content-length': body.length });
  // Send in chunks so progress and cancelling can be observed.
  let i = 0;
  const next = () => {
    if (i >= body.length) return res.end();
    res.write(body.subarray(i, i + 50_000));
    i += 50_000;
    setTimeout(next, 5);
  };
  next();
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('version comparison', () => {
  assert.equal(u.isNewerVersion('0.3.0', '0.2.0'), true);
  assert.equal(u.isNewerVersion('v0.2.1', '0.2.0'), true);
  assert.equal(u.isNewerVersion('0.10.0', '0.9.9'), true);
  assert.equal(u.isNewerVersion('1.0.0', '1.0'), false);
  assert.equal(u.isNewerVersion('0.2.0', '0.2.0'), false);
  assert.equal(u.isNewerVersion('0.1.9', '0.2.0'), false);
  assert.equal(u.isNewerVersion('0.3.0-beta', '0.3.0'), false);
});

test('reads the release and picks the right file for installer, portable and Mac', async () => {
  const r = await u.checkForUpdates(fetch, '0.3.0', `${base}/latest`);
  assert.equal(r.latestVersion, '9.9.9');
  assert.equal(r.newer, true);
  assert.equal(u.pickAsset(r.assets, 'installer').name, 'StagePlayer-Setup-9.9.9.exe');
  assert.equal(u.pickAsset(r.assets, 'portable').name, 'StagePlayer-9.9.9-Portable.exe');
  assert.equal(u.pickAsset(r.assets, 'dmg').name, 'StagePlayer-9.9.9-mac-arm64.dmg');
  assert.equal(u.pickAsset([], 'installer'), null);
});

test('new file names (0.3.1+) are preferred; old names still work', () => {
  const asset = (name) => ({ name, url: '', size: 0, sha256: null });
  const both = [
    'StagePlayer-Setup-0.3.0.exe', 'StagePlayer-0.3.0-Portable.exe', 'StagePlayer-0.3.0-mac-arm64.dmg',
    'StagePlayer-0.3.1-Windows-Installer.exe', 'StagePlayer-0.3.1-Windows-Portable.exe', 'StagePlayer-0.3.1-macOS-AppleSilicon.dmg',
  ].map(asset);
  assert.equal(u.pickAsset(both, 'installer').name, 'StagePlayer-0.3.1-Windows-Installer.exe');
  assert.equal(u.pickAsset(both, 'portable').name, 'StagePlayer-0.3.1-Windows-Portable.exe');
  assert.equal(u.pickAsset(both, 'dmg').name, 'StagePlayer-0.3.1-macOS-AppleSilicon.dmg');
  const newOnly = both.slice(3);
  assert.equal(u.pickAsset(newOnly, 'installer').name, 'StagePlayer-0.3.1-Windows-Installer.exe');
  assert.equal(u.pickAsset(newOnly, 'portable').name, 'StagePlayer-0.3.1-Windows-Portable.exe');
  // The installer must never be picked as the portable file or the other way round.
  assert.equal(u.pickAsset([asset('StagePlayer-0.3.1-Windows-Portable.exe')], 'installer'), null);
  assert.equal(u.pickAsset([asset('StagePlayer-0.3.1-Windows-Installer.exe')], 'portable'), null);
});

test('checksum comes from GitHub, or from SHA256SUMS.txt when GitHub has none', async () => {
  const r = await u.checkForUpdates(fetch, '0.3.0', `${base}/latest`);
  assert.equal(await u.expectedSha256(fetch, u.pickAsset(r.assets, 'installer'), r.assets, '0.3.0'), sha(installer));
  assert.equal(await u.expectedSha256(fetch, u.pickAsset(r.assets, 'portable'), r.assets, '0.3.0'), sha(portable));
  const noSums = r.assets.filter((a) => a.name !== 'SHA256SUMS.txt');
  assert.equal(await u.expectedSha256(fetch, u.pickAsset(noSums, 'dmg'), noSums, '0.3.0'), null);
});

test('download is verified and reports progress', async () => {
  const r = await u.checkForUpdates(fetch, '0.3.0', `${base}/latest`);
  const asset = u.pickAsset(r.assets, 'installer');
  const target = path.join(dir, asset.name);
  const seen = [];
  await u.downloadVerified(fetch, asset, target, sha(installer), '0.3.0', (rec, total) => seen.push([rec, total]), new AbortController().signal);
  assert.deepEqual(fs.readFileSync(target), installer);
  assert.equal(await u.sha256OfFile(target), sha(installer));
  assert.deepEqual(seen.at(-1), [installer.length, installer.length]);
  assert.ok(seen.length >= 2);
});

test('a file that does not match the checksum is rejected and removed', async () => {
  const asset = { name: 'tampered.exe', url: `${base}/dl/tampered.exe`, size: 20, sha256: sha(installer) };
  const target = path.join(dir, 'tampered.exe');
  await assert.rejects(
    u.downloadVerified(fetch, asset, target, sha(installer), '0.3.0', () => {}, new AbortController().signal),
    /did not pass the security check/,
  );
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(`${target}.download`), false);
});

test('cancelling a download leaves nothing behind', async () => {
  const r = await u.checkForUpdates(fetch, '0.3.0', `${base}/latest`);
  const asset = u.pickAsset(r.assets, 'installer');
  const target = path.join(dir, 'cancelled.exe');
  const abort = new AbortController();
  // Cancel as soon as the first data has arrived (the whole test file takes only ~30 ms).
  const promise = u.downloadVerified(fetch, asset, target, sha(installer), '0.3.0', (rec, total) => { if (rec < total) abort.abort(); }, abort.signal);
  await assert.rejects(promise);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(`${target}.download`), false);
});

server.listen(0, '127.0.0.1', async () => {
  base = `http://127.0.0.1:${server.address().port}`;
  console.log('updates');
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
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${tests.length - failed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
});
