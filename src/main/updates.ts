// "Check for Updates…": asks GitHub for the latest published release, and can download the right
// file for this computer and verify its SHA256 checksum before it is used. Runs only when the user
// chooses the menu item; StagePlayer never contacts the internet on its own.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const RELEASES_API = 'https://api.github.com/repos/finbom/StagePlayer/releases/latest';
export const RELEASES_PAGE = 'https://github.com/finbom/StagePlayer/releases/latest';

/** "v1.2.10" -> [1, 2, 10]. Anything after "-" or "+" (pre-release, build) is ignored. */
const parts = (version: string) =>
  version
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]!
    .split('.')
    .map((p) => Number.parseInt(p, 10) || 0);

/** True if `candidate` is a newer version than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parts(candidate);
  const b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
  /** SHA256 computed by GitHub when the file was uploaded, if available. */
  sha256: string | null;
}

export interface UpdateCheck {
  latestVersion: string;
  url: string;
  newer: boolean;
  assets: ReleaseAsset[];
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const userAgent = (version: string) => ({ 'User-Agent': `StagePlayer/${version}` });

export async function checkForUpdates(fetchFn: Fetch, currentVersion: string, api = RELEASES_API): Promise<UpdateCheck> {
  const response = await fetchFn(api, { headers: { Accept: 'application/vnd.github+json', ...userAgent(currentVersion) } });
  if (!response.ok) throw new Error(`GitHub answered with status ${response.status}`);
  const release = (await response.json()) as {
    tag_name?: string;
    html_url?: string;
    assets?: { name: string; browser_download_url: string; size: number; digest?: string | null }[];
  };
  if (!release.tag_name) throw new Error('No release information found');
  const latestVersion = release.tag_name.replace(/^v/i, '');
  return {
    latestVersion,
    url: release.html_url ?? RELEASES_PAGE,
    newer: isNewerVersion(latestVersion, currentVersion),
    assets: (release.assets ?? []).map((a) => ({
      name: a.name,
      url: a.browser_download_url,
      size: a.size,
      sha256: a.digest?.startsWith('sha256:') ? a.digest.slice(7).toLowerCase() : null,
    })),
  };
}

/** Which kind of StagePlayer is running decides which file to download. */
export type UpdateKind = 'installer' | 'portable' | 'dmg';

/**
 * File names since 0.3.1: StagePlayer-<version>-Windows-Installer.exe, …-Windows-Portable.exe,
 * …-macOS-AppleSilicon.dmg. The older names (StagePlayer-Setup-<version>.exe, …-Portable.exe,
 * …-mac-arm64.dmg) are still recognised.
 */
export function pickAsset(assets: ReleaseAsset[], kind: UpdateKind): ReleaseAsset | null {
  const patterns =
    kind === 'installer'
      ? [/^StagePlayer-.+-Windows-Installer\.exe$/i, /^StagePlayer-Setup-.+\.exe$/i]
      : kind === 'portable'
        ? [/^StagePlayer-.+-Windows-Portable\.exe$/i, /^StagePlayer-.+-Portable\.exe$/i]
        : [/^StagePlayer-.+-macOS-AppleSilicon\.dmg$/i, /^StagePlayer-.+-mac-arm64\.dmg$/i];
  for (const pattern of patterns) {
    const match = assets.find((a) => pattern.test(a.name));
    if (match) return match;
  }
  return null;
}

/** The expected SHA256 of an asset: GitHub's own digest, or the release's SHA256SUMS.txt. */
export async function expectedSha256(fetchFn: Fetch, asset: ReleaseAsset, assets: ReleaseAsset[], currentVersion: string): Promise<string | null> {
  if (asset.sha256) return asset.sha256;
  const sums = assets.find((a) => a.name === 'SHA256SUMS.txt');
  if (!sums) return null;
  const response = await fetchFn(sums.url, { headers: userAgent(currentVersion) });
  if (!response.ok) return null;
  for (const line of (await response.text()).split(/\r?\n/)) {
    const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (match && match[2] === asset.name) return match[1]!.toLowerCase();
  }
  return null;
}

export async function sha256OfFile(filePath: string): Promise<string | null> {
  try {
    const hash = createHash('sha256');
    await pipeline(fs.createReadStream(filePath), hash);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

/**
 * Downloads an asset to `target`, verifying its SHA256 while it streams. The file only appears
 * under its real name if the checksum matches; otherwise it is deleted and an error is thrown.
 */
export async function downloadVerified(
  fetchFn: Fetch,
  asset: ReleaseAsset,
  target: string,
  expected: string,
  currentVersion: string,
  onProgress: (received: number, total: number) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetchFn(asset.url, { headers: userAgent(currentVersion), signal });
  if (!response.ok || !response.body) throw new Error(`The download failed (status ${response.status})`);
  const total = Number(response.headers.get('content-length')) || asset.size;
  const hash = createHash('sha256');
  let received = 0;
  let lastReport = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      const now = Date.now();
      if (now - lastReport > 100) {
        lastReport = now;
        onProgress(received, total);
      }
      callback(null, chunk);
    },
  });
  const partial = `${target}.download`;
  try {
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), meter, fs.createWriteStream(partial), { signal });
    onProgress(received, total);
    if (hash.digest('hex') !== expected.toLowerCase()) {
      throw new Error('The downloaded file did not pass the security check (checksum mismatch). Nothing was installed.');
    }
    await fs.promises.rename(partial, target);
  } finally {
    await fs.promises.rm(partial, { force: true });
  }
}
