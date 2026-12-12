import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ColumnLayout, VolumeSettings } from '../shared/types';
import { writeJsonAtomicSync } from './showFile';

export type ThemeSetting = 'system' | 'light' | 'dark';

/** App-wide preferences (not part of a show file). */
export interface Prefs {
  theme: ThemeSetting;
  keepAwake: boolean;
  recentFiles: string[];
  lastDirectory: string | null;
  windowBounds: { x: number; y: number; width: number; height: number; maximized: boolean } | null;
  /** Playlist columns (checked in detail by the renderer). */
  columns: ColumnLayout | null;
  volume: VolumeSettings;
}

export const DUCK_LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5];
export const VOLUME_FADES = [0, 0.25, 0.5, 1, 2];

export const DEFAULT_VOLUME: VolumeSettings = {
  numberKeys: false,
  mouseWheel: false,
  duckKey: false,
  duckLevel: 0.3,
  fadeSeconds: 0.5,
  resetOnNewCue: true,
};

function loadVolume(raw: Partial<VolumeSettings> | undefined): VolumeSettings {
  const v = raw ?? {};
  const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d);
  return {
    numberKeys: bool(v.numberKeys, DEFAULT_VOLUME.numberKeys),
    mouseWheel: bool(v.mouseWheel, DEFAULT_VOLUME.mouseWheel),
    duckKey: bool(v.duckKey, DEFAULT_VOLUME.duckKey),
    duckLevel: DUCK_LEVELS.includes(v.duckLevel as number) ? (v.duckLevel as number) : DEFAULT_VOLUME.duckLevel,
    fadeSeconds: VOLUME_FADES.includes(v.fadeSeconds as number) ? (v.fadeSeconds as number) : DEFAULT_VOLUME.fadeSeconds,
    resetOnNewCue: bool(v.resetOnNewCue, DEFAULT_VOLUME.resetOnNewCue),
  };
}

const DEFAULTS: Prefs = {
  columns: null,
  volume: DEFAULT_VOLUME,
  theme: 'system',
  keepAwake: true,
  recentFiles: [],
  lastDirectory: null,
  windowBounds: null,
};

const prefsPath = () => path.join(app.getPath('userData'), 'prefs.json');

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(fs.readFileSync(prefsPath(), 'utf8')) as Partial<Prefs>;
    return {
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
      keepAwake: typeof raw.keepAwake === 'boolean' ? raw.keepAwake : DEFAULTS.keepAwake,
      recentFiles: Array.isArray(raw.recentFiles) ? raw.recentFiles.filter((f) => typeof f === 'string').slice(0, 10) : [],
      lastDirectory: typeof raw.lastDirectory === 'string' ? raw.lastDirectory : null,
      windowBounds: raw.windowBounds && typeof raw.windowBounds.width === 'number' ? raw.windowBounds : null,
      columns: raw.columns && typeof raw.columns === 'object' && Array.isArray(raw.columns.order) ? raw.columns : null,
      volume: loadVolume(raw.volume),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    writeJsonAtomicSync(prefsPath(), prefs);
  } catch (err) {
    console.error('Could not save preferences', err);
  }
}
