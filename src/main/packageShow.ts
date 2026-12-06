// "Package Show…": copies all audio of a show into one folder, optionally numbering the files in
// running order, writing a show file that points to the copies, and writing a cue sheet.
// The original audio files and the original show are never changed.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Entry, PackagePlan, PackageProgress, PackageRequest, PackageResult } from '../shared/types';
import { SHOW_EXTENSION, baseNameAny, existingPath, serializeShow, writeJsonAtomic } from './showFile';
import { buildXlsx, type Cell } from './xlsx';

// ---------------------------------------------------------------------------
// File names
// ---------------------------------------------------------------------------

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** A file name that is valid on both Windows and macOS. */
export function safeFileName(name: string): string {
  let safe = name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').replace(/[. ]+$/, '');
  if (!safe) safe = '_';
  if (RESERVED_WINDOWS.test(safe)) safe = `_${safe}`;
  return safe;
}

const sameKey = (p: string) => path.resolve(p).normalize('NFC').toLowerCase();

/** "Applause.wav" -> "Applause (2).wav" if the name is taken (case-insensitive). */
function uniqueName(name: string, taken: Set<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

interface PlannedCopy {
  source: string;
  name: string;
  size: number;
}

interface DetailedPlan {
  copies: PlannedCopy[];
  /** New file name per entry, or null when the entry's audio is missing. */
  entryNames: (string | null)[];
  missing: string[];
  totalBytes: number;
  showName: string | null;
  xlsxName: string | null;
  csvName: string | null;
}

function makePlan(request: PackageRequest): DetailedPlan {
  const { entries } = request.state;
  const { options } = request;
  const width = Math.max(3, String(entries.length).length);
  const copies: PlannedCopy[] = [];
  const entryNames: (string | null)[] = [];
  const missing: string[] = [];
  const nameBySource = new Map<string, string>();
  const taken = new Set<string>();

  entries.forEach((entry, i) => {
    const source = existingPath(entry.path);
    if (!source) {
      entryNames.push(null);
      missing.push(baseNameAny(entry.path));
      return;
    }
    // Without numbering, a file used by several entries is copied once.
    // With numbering, each entry gets its own numbered copy so the folder reads in running order.
    const reuse = !options.numberFiles ? nameBySource.get(sameKey(source)) : undefined;
    if (reuse) {
      entryNames.push(reuse);
      return;
    }
    let name = safeFileName(baseNameAny(source));
    if (options.numberFiles) name = `${String(i + 1).padStart(width, '0')} ${name}`;
    name = uniqueName(name, taken);
    taken.add(name.toLowerCase());
    nameBySource.set(sameKey(source), name);
    copies.push({ source, name, size: fs.statSync(source).size });
    entryNames.push(name);
  });

  const base = safeFileName(request.showName) || 'Show';
  return {
    copies,
    entryNames,
    missing,
    totalBytes: copies.reduce((sum, c) => sum + c.size, 0),
    showName: options.createShow ? `${base}.${SHOW_EXTENSION}` : null,
    xlsxName: options.cueSheetXlsx ? `${base} - Cue Sheet.xlsx` : null,
    csvName: options.cueSheetCsv ? `${base} - Cue Sheet.csv` : null,
  };
}

/** What packaging would do, for the dialog. */
export function planPackage(request: PackageRequest): PackagePlan {
  const plan = makePlan(request);
  const outputs = [plan.showName, plan.xlsxName, plan.csvName].filter((n): n is string => !!n);
  const existing: string[] = [];
  if (request.destination) {
    for (const copy of plan.copies) {
      const target = path.join(request.destination, copy.name);
      if (fs.existsSync(target) && sameKey(target) !== sameKey(copy.source)) existing.push(copy.name);
    }
    for (const name of outputs) if (fs.existsSync(path.join(request.destination, name))) existing.push(name);
  }
  return {
    fileCount: plan.copies.length,
    totalBytes: plan.totalBytes,
    missing: plan.missing,
    existing,
    examples: plan.copies.slice(0, 3).map((c) => c.name),
    outputs,
  };
}

// ---------------------------------------------------------------------------
// Cue sheet
// ---------------------------------------------------------------------------

const CUE_SHEET_HEADER = ['#', 'Cue', 'File', 'Cue text', 'Comment', 'Length', 'Volume (dB)'];
const CUE_SHEET_WIDTHS = [5, 8, 36, 48, 40, 9, 12];

function formatLength(seconds: number | undefined): string {
  if (seconds === undefined) return '';
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** One row per playlist entry, in running order. */
export function cueSheetRows(entries: Entry[], fileNames: (string | null)[], durations: Record<string, number>): Cell[][] {
  return entries.map((e, i) => [
    i + 1,
    e.cueNumber,
    fileNames[i] ?? `${baseNameAny(e.path)} (missing)`,
    e.cueText,
    e.comment,
    formatLength(durations[e.path]),
    e.volumeDb,
  ]);
}

/**
 * CSV for Excel: UTF-8 with BOM (so å, ä, ö show correctly), CRLF line ends, and the list separator
 * Excel expects for the computer's language (";" where the decimal mark is a comma, e.g. Swedish).
 */
export function buildCsv(rows: Cell[][], separator: ',' | ';'): string {
  const field = (value: Cell, column: number) => {
    let s = value === null ? '' : String(value);
    if (column === 5 && /^\d+:\d\d$/.test(s)) {
      // Excel reads "2:05" as 2 hours 5 minutes; "0:02:05" is read correctly as a time.
      const [m, sec] = s.split(':').map(Number) as [number, number];
      s = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    } else if (typeof value === 'string' && /^[=+\-@]/.test(s)) {
      // Excel would run text starting with = + - @ as a formula (e.g. "- fade out" -> #NAME?).
      // A leading space makes it plain text; quoting alone does not.
      s = ` ${s}`;
    }
    if (typeof value === 'number' && separator === ';') s = s.replace('.', ','); // decimal comma
    return /[";,\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [CUE_SHEET_HEADER, ...rows].map((row) => row.map(field).join(separator));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function buildCueSheetXlsx(showName: string, rows: Cell[][]): Buffer {
  return buildXlsx(`${showName} cue sheet`.slice(0, 31), CUE_SHEET_HEADER, rows, CUE_SHEET_WIDTHS);
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

export interface RunContext {
  appVersion: string;
  csvSeparator: ',' | ';';
  signal: AbortSignal;
  onProgress(progress: PackageProgress): void;
}

export async function runPackage(request: PackageRequest, ctx: RunContext): Promise<PackageResult> {
  const plan = makePlan(request);
  const { destination } = request;
  const result: PackageResult = {
    status: 'done',
    destination,
    showPath: null,
    outputs: [],
    copied: 0,
    skipped: plan.missing.length,
  };

  let copiedBytes = 0;
  let lastReport = 0;
  const report = (fileIndex: number, currentName: string, force = false) => {
    const now = Date.now();
    if (!force && now - lastReport < 100) return;
    lastReport = now;
    ctx.onProgress({ copiedBytes, totalBytes: plan.totalBytes, fileIndex, fileCount: plan.copies.length, currentName });
  };

  try {
    await fs.promises.mkdir(destination, { recursive: true });

    for (const [i, copy] of plan.copies.entries()) {
      const target = path.join(destination, copy.name);
      report(i, copy.name, true);
      if (sameKey(target) !== sameKey(copy.source)) {
        // Copy to a temporary name first, so a cancelled or failed copy never leaves a half file.
        const partial = `${target}.partial`;
        const counter = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            copiedBytes += chunk.length;
            report(i, copy.name);
            callback(null, chunk);
          },
        });
        try {
          await pipeline(fs.createReadStream(copy.source), counter, fs.createWriteStream(partial), { signal: ctx.signal });
          await fs.promises.rename(partial, target);
        } catch (err) {
          await fs.promises.rm(partial, { force: true });
          throw err;
        }
      } else {
        copiedBytes += copy.size; // already in place (packaging into its own folder)
      }
      result.copied++;
    }
    report(plan.copies.length, '', true);

    // The packaged show and cue sheet refer to the new files.
    const entries = request.state.entries.map((e, i) => {
      const name = plan.entryNames[i];
      return { ...e, path: name ? path.join(destination, name) : e.path };
    });
    // Lengths are known by the original paths.
    const rows = cueSheetRows(request.state.entries, plan.entryNames, request.durations);
    const title = request.showName || 'Show';

    if (plan.showName) {
      const showPath = path.join(destination, plan.showName);
      await writeJsonAtomic(showPath, serializeShow({ ...request.state, entries }, showPath, ctx.appVersion));
      result.showPath = showPath;
      result.outputs.push(plan.showName);
    }
    if (plan.xlsxName) {
      await fs.promises.writeFile(path.join(destination, plan.xlsxName), buildCueSheetXlsx(title, rows));
      result.outputs.push(plan.xlsxName);
    }
    if (plan.csvName) {
      await fs.promises.writeFile(path.join(destination, plan.csvName), buildCsv(rows, ctx.csvSeparator), 'utf8');
      result.outputs.push(plan.csvName);
    }
  } catch (err) {
    if (ctx.signal.aborted) {
      result.status = 'cancelled';
    } else {
      result.status = 'failed';
      const code = (err as NodeJS.ErrnoException)?.code;
      result.error =
        code === 'ENOSPC'
          ? 'There is not enough free space at the destination.'
          : code === 'EACCES' || code === 'EPERM'
            ? 'Permission denied at the destination.'
            : err instanceof Error
              ? err.message
              : String(err);
    }
  }
  return result;
}
