// Types shared between the main process, the preload bridge and the renderer.
// Only type declarations live here, so nothing from this file exists at runtime.

export interface ShowSettings {
  /** After Stop, select the entry following the stopped one. */
  autoAdvanceOnStop: boolean;
  /** When an entry plays to its end, select the entry following it. */
  autoAdvanceOnEnd: boolean;
  /** Fade-out time used by Stop, in seconds (0 = cut). */
  stopFadeSeconds: number;
}

export interface Entry {
  /** Runtime id, regenerated when a show is opened. */
  id: string;
  /** Absolute path of the audio file at runtime. */
  path: string;
  cueNumber: string;
  cueText: string;
  comment: string;
  volumeDb: number;
}

export interface ShowState {
  settings: ShowSettings;
  entries: Entry[];
  selectedIndex: number;
}

export interface LoadedShow {
  filePath: string | null;
  state: ShowState;
  /** Absolute paths that could not be found on disk. */
  missing: string[];
  /** True when the show came from crash recovery (it then counts as unsaved). */
  restored: boolean;
}

export interface ExpandedPaths {
  audio: string[];
  shows: string[];
  ignored: number;
}

export interface LocateResult {
  /** Old path -> new path. */
  relinked: Record<string, string>;
}

export interface PackageOptions {
  /** Write a .stageshow in the destination that points to the copied files. */
  createShow: boolean;
  /** Prefix copied files with their position in the playlist: "001 ", "002 ", … */
  numberFiles: boolean;
  cueSheetXlsx: boolean;
  cueSheetCsv: boolean;
}

export interface PackageRequest {
  state: ShowState;
  /** Used for the new show file and cue sheet names. */
  showName: string;
  destination: string;
  options: PackageOptions;
  /** Known lengths in seconds by audio path, for the cue sheet. */
  durations: Record<string, number>;
}

export interface PackagePlan {
  fileCount: number;
  totalBytes: number;
  /** File names of entries whose audio file cannot be found (they are skipped). */
  missing: string[];
  /** Files in the destination that would be replaced. */
  existing: string[];
  /** The first few new audio file names, as a preview. */
  examples: string[];
  /** Show file and cue sheet names that will be created. */
  outputs: string[];
}

export interface PackageProgress {
  copiedBytes: number;
  totalBytes: number;
  fileIndex: number;
  fileCount: number;
  currentName: string;
}

export interface PackageResult {
  status: 'done' | 'cancelled' | 'failed';
  error?: string;
  destination: string;
  showPath: string | null;
  /** Show file and cue sheets that were written. */
  outputs: string[];
  copied: number;
  skipped: number;
}

export interface UpdateProgress {
  phase: 'start' | 'progress' | 'done';
  version: string;
  received: number;
  total: number;
}

/** Live volume control (Playback › Volume Control). Saved in the app settings. */
export interface VolumeSettings {
  /** Keys 1–9 set 10–90 %, 0 sets 100 %. */
  numberKeys: boolean;
  /** Mouse wheel over the playback area changes the volume. */
  mouseWheel: boolean;
  /** The D key ducks the volume down to duckLevel and back up. */
  duckKey: boolean;
  /** 0.1–0.5: the level the volume fades down to when ducking. */
  duckLevel: number;
  /** Fade time in seconds for number keys, mouse wheel and duck. */
  fadeSeconds: number;
  /** Return to 100 % when a new cue starts. */
  resetOnNewCue: boolean;
}

/** Playlist columns: order, hidden ones and widths in pixels. Saved in the app settings. */
export interface ColumnLayout {
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
}

export interface MenuState {
  settings: ShowSettings;
  /** The playlist columns, for View › Columns and the header's right-click menu. */
  columns: { id: string; title: string; visible: boolean }[];
  hasEntries: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export type MenuCommand =
  | {
      type:
        | 'new'
        | 'open'
        | 'save'
        | 'saveAs'
        | 'saveAndClose'
        | 'import'
        | 'package'
        | 'undo'
        | 'redo'
        | 'edit'
        | 'rename'
        | 'remove'
        | 'duplicate'
        | 'moveUp'
        | 'moveDown'
        | 'playPause'
        | 'stop'
        | 'panic'
        | 'next'
        | 'seekBack'
        | 'seekForward';
    }
  | { type: 'openRecent'; path: string }
  | { type: 'toggleColumn'; column: string }
  | { type: 'duck' }
  | { type: 'resetColumns' }
  | { type: 'setAutoAdvanceOnStop' | 'setAutoAdvanceOnEnd'; value: boolean }
  | { type: 'setStopFade'; value: number };

export type DiscardChoice = 'save' | 'discard' | 'cancel';

export interface RecoveryData {
  state: ShowState;
  filePath: string | null;
}

/** The API the preload script exposes to the renderer as `window.stagePlayer`. */
export interface StagePlayerApi {
  /** 'win32', 'darwin', … */
  platform: string;
  onMenuCommand(callback: (command: MenuCommand) => void): void;
  getStartupShow(): Promise<LoadedShow | null>;
  openShowDialog(): Promise<LoadedShow | null>;
  openShowFile(filePath: string): Promise<LoadedShow | null>;
  /** Saves to `filePath`, or asks for a location when it is null. Returns the saved path or null. */
  saveShow(state: ShowState, filePath: string | null): Promise<string | null>;
  importAudioDialog(): Promise<string[]>;
  expandPaths(paths: string[]): Promise<ExpandedPaths>;
  getPathForFile(file: File): string;
  readAudioFile(filePath: string): Promise<Uint8Array>;
  checkFiles(paths: string[]): Promise<boolean[]>;
  locateFile(missingPath: string, otherMissing: string[]): Promise<LocateResult | null>;
  confirmDiscard(): Promise<DiscardChoice>;
  setDocumentState(state: { filePath: string | null; dirty: boolean }): void;
  updateMenuState(state: MenuState): void;
  writeRecovery(data: RecoveryData | null): void;
  closeWindow(): void;
  chooseFolder(title: string): Promise<string | null>;
  planPackage(request: PackageRequest): Promise<PackagePlan>;
  runPackage(request: PackageRequest): Promise<PackageResult>;
  cancelPackage(): void;
  onPackageProgress(callback: (progress: PackageProgress) => void): void;
  showInFolder(filePath: string): void;
  onUpdateProgress(callback: (progress: UpdateProgress) => void): void;
  cancelUpdate(): void;
  /** Tells the main process that closing was cancelled (e.g. the save dialog was cancelled). */
  closeCancelled(): void;
  getColumnLayout(): Promise<ColumnLayout | null>;
  saveColumnLayout(layout: ColumnLayout): void;
  /** Shows the column list as a context menu (right-click on the playlist header). */
  popupColumnsMenu(): void;
  /** Renames an audio file on disk; the extension and folder stay the same. */
  renameAudioFile(oldPath: string, newName: string): Promise<{ newPath?: string; error?: string }>;
  getVolumeSettings(): Promise<VolumeSettings>;
  onVolumeSettings(callback: (settings: VolumeSettings) => void): void;
}
