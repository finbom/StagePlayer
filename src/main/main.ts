import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  powerSaveBlocker,
  protocol,
  screen,
  shell,
} from 'electron';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  ColumnLayout,
  DiscardChoice,
  LoadedShow,
  LocateResult,
  MenuCommand,
  MenuState,
  PackageRequest,
  RecoveryData,
  ShowState,
} from '../shared/types';
import { applyMenuState, buildMenu, columnItems, menuHasColumns } from './menu';
import { planPackage, runPackage } from './packageShow';
import { renameAudioFile } from './renameFile';
import {
  checkForUpdates,
  downloadVerified,
  expectedSha256,
  pickAsset,
  sha256OfFile,
  type ReleaseAsset,
  type UpdateCheck,
  type UpdateKind,
} from './updates';
import { loadPrefs, savePrefs, type Prefs, type ThemeSetting } from './prefs';
import {
  AUDIO_EXTENSIONS,
  SHOW_EXTENSION,
  deserializeShow,
  baseNameAny,
  expandPaths,
  findRelinks,
  isAudioPath,
  isShowPath,
  naturalSort,
  serializeShow,
  writeJsonAtomic,
  writeJsonAtomicSync,
  type SavedShow,
} from './showFile';

const APP_NAME = 'StagePlayer';
const isMac = process.platform === 'darwin';
const SCHEME = 'app';
const RENDERER_DIR = path.join(__dirname, '..', 'renderer');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const AUDIO_FILTERS = [{ name: 'Audio Files (MP3, WAV)', extensions: AUDIO_EXTENSIONS }];
const SHOW_FILTERS = [{ name: 'StagePlayer Shows', extensions: [SHOW_EXTENSION] }];

// The UI is served from a private app:// scheme instead of file:// (Electron security best practice).
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win: BrowserWindow | null = null;
let prefs: Prefs;
let documentState: { filePath: string | null; dirty: boolean } = { filePath: null, dirty: false };
let menuState: MenuState | null = null;
let allowClose = false;
let keepAwakeId: number | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

function start(): void {
  prefs = loadPrefs();
  nativeTheme.themeSource = prefs.theme;

  protocol.handle(SCHEME, (request) => {
    const { pathname } = new URL(request.url);
    const target = path.normalize(path.join(RENDERER_DIR, decodeURIComponent(pathname)));
    if (!target.startsWith(RENDERER_DIR + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(target).toString());
  });

  if (isMac) {
    app.setAboutPanelOptions({
      applicationName: APP_NAME,
      applicationVersion: app.getVersion(),
      version: `Electron ${process.versions.electron}`,
      credits: 'A simple music and sound player for theatre rehearsals.',
    });
    // The packaged app gets its Dock icon from the bundle; show it in development too.
    if (!app.isPackaged) app.dock?.setIcon(path.join(ASSETS_DIR, 'icon-256.png'));
  }

  registerIpc();
  rebuildMenu();
  setKeepAwake(prefs.keepAwake);
  createWindow();
}

function createWindow(): void {
  const bounds = prefs.windowBounds;
  const onScreen = bounds !== null && isOnScreen(bounds);
  win = new BrowserWindow({
    width: bounds?.width ?? 1280,
    height: bounds?.height ?? 800,
    x: onScreen ? bounds.x : undefined,
    y: onScreen ? bounds.y : undefined,
    minWidth: 900,
    minHeight: 560,
    title: APP_NAME,
    icon: path.join(ASSETS_DIR, 'icon.ico'),
    show: false,
    backgroundColor: backgroundColor(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (prefs.windowBounds?.maximized) win.maximize();

  win.once('ready-to-show', () => win?.show());
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.on('will-navigate', (e) => e.preventDefault()); // e.g. a file dropped outside the drop zone
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', onWindowClose);
  win.on('closed', () => {
    win = null;
  });

  updateTitle();
  void win.loadURL(`${SCHEME}://stageplayer/index.html`);
}

/** Only restore the saved window position if it is still on a connected screen. */
function isOnScreen(b: { x: number; y: number; width: number; height: number }): boolean {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
  });
}

// Brand colours: Stage Ink (dark) and Paper (light).
const backgroundColor = () => (nativeTheme.shouldUseDarkColors ? '#17131d' : '#f6f1e7');

// ---------------------------------------------------------------------------
// Window title, closing and crash recovery
// ---------------------------------------------------------------------------

function documentName(): string {
  return documentState.filePath ? path.basename(documentState.filePath, path.extname(documentState.filePath)) : 'Untitled';
}

function updateTitle(): void {
  if (!win) return;
  if (isMac) {
    // macOS convention: document name as title, a dot in the close button for unsaved
    // changes, and the file's icon in the title bar (⌘-click shows its folder).
    win.setTitle(documentName());
    win.setDocumentEdited(documentState.dirty);
    win.setRepresentedFilename(documentState.filePath ?? '');
  } else {
    // Windows convention: "*Name - App" when there are unsaved changes.
    win.setTitle(`${documentState.dirty ? '*' : ''}${documentName()} - ${APP_NAME}`);
  }
}

function askSaveChanges(): DiscardChoice {
  if (!win) return 'discard';
  const response = dialog.showMessageBoxSync(win, {
    type: 'warning',
    title: APP_NAME,
    message: `Do you want to save changes to ${documentName()}?`,
    detail: "Your changes will be lost if you don't save them.",
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
  });
  return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel';
}

function onWindowClose(event: Electron.Event): void {
  if (!allowClose && documentState.dirty) {
    event.preventDefault();
    const choice = askSaveChanges();
    if (choice === 'save') {
      send({ type: 'saveAndClose' });
    } else if (choice === 'discard') {
      allowClose = true;
      setImmediate(() => win?.close());
    } else {
      pendingInstaller = null; // closing was cancelled, so don't install either
    }
    return;
  }
  saveWindowBounds();
  removeRecovery();
}

function saveWindowBounds(): void {
  if (!win) return;
  prefs.windowBounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
  savePrefs(prefs);
}

const recoveryPath = () => path.join(app.getPath('userData'), 'recovery.json');

interface RecoveryFile {
  filePath: string | null;
  show: SavedShow;
}

function writeRecovery(data: RecoveryData | null): void {
  if (!data) {
    removeRecovery();
    return;
  }
  try {
    const payload: RecoveryFile = { filePath: data.filePath, show: serializeShow(data.state, null, app.getVersion()) };
    writeJsonAtomicSync(recoveryPath(), payload);
  } catch (err) {
    console.error('Could not write recovery file', err);
  }
}

function removeRecovery(): void {
  try {
    fs.rmSync(recoveryPath(), { force: true });
  } catch {
    // ignore
  }
}

async function getStartupShow(): Promise<LoadedShow | null> {
  if (fs.existsSync(recoveryPath()) && win) {
    try {
      const recovery = JSON.parse(fs.readFileSync(recoveryPath(), 'utf8')) as RecoveryFile;
      const name = recovery.filePath ? path.basename(recovery.filePath) : 'an untitled show';
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        title: APP_NAME,
        message: `${APP_NAME} was not closed properly.`,
        detail: `Unsaved changes to ${name} were recovered. Do you want to restore them?`,
        buttons: ['Restore', 'Discard'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (response === 0) {
        const { state, missing } = deserializeShow(recovery.show, null);
        return { filePath: recovery.filePath, state, missing, restored: true };
      }
    } catch (err) {
      console.error('Could not read recovery file', err);
    }
    removeRecovery();
  }

  // A show passed on the command line (e.g. "Open with…").
  const arg = process.argv.slice(1).find((a) => isShowPath(a) && fs.existsSync(a));
  return arg ? openShowAt(arg) : null;
}

// ---------------------------------------------------------------------------
// Show files
// ---------------------------------------------------------------------------

function errorText(err: unknown): string {
  if (err instanceof SyntaxError) return 'The file is damaged or is not a StagePlayer show.';
  const code = (err as NodeJS.ErrnoException)?.code;
  if (code === 'ENOENT') return 'The file could not be found.';
  if (code === 'EACCES' || code === 'EPERM') return 'Permission denied.';
  return err instanceof Error ? err.message : String(err);
}

async function showError(message: string, err: unknown): Promise<void> {
  if (win) await dialog.showMessageBox(win, { type: 'error', title: APP_NAME, message, detail: errorText(err) });
}

async function openShowAt(filePath: string): Promise<LoadedShow | null> {
  try {
    const raw: unknown = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
    const { state, missing } = deserializeShow(raw, filePath);
    addRecent(filePath);
    return { filePath, state, missing, restored: false };
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') removeRecent(filePath);
    await showError(`Could not open "${path.basename(filePath)}".`, err);
    return null;
  }
}

async function saveShow(state: ShowState, filePath: string | null): Promise<string | null> {
  let target = filePath;
  if (!target) {
    if (!win) return null;
    const result = await dialog.showSaveDialog(win, {
      title: 'Save Show As',
      defaultPath: path.join(prefs.lastDirectory ?? app.getPath('documents'), `${documentName()}.${SHOW_EXTENSION}`),
      filters: SHOW_FILTERS,
    });
    if (result.canceled || !result.filePath) return null;
    target = result.filePath;
    if (!isShowPath(target)) target += `.${SHOW_EXTENSION}`;
  }
  try {
    await writeJsonAtomic(target, serializeShow(state, target, app.getVersion()));
    addRecent(target);
    return target;
  } catch (err) {
    await showError(`Could not save "${path.basename(target)}".`, err);
    return null;
  }
}

function addRecent(filePath: string): void {
  prefs.recentFiles = [filePath, ...prefs.recentFiles.filter((f) => f.toLowerCase() !== filePath.toLowerCase())].slice(0, 10);
  prefs.lastDirectory = path.dirname(filePath);
  savePrefs(prefs);
  if (isMac) app.addRecentDocument(filePath); // Dock menu and Finder "Recent Items"
  rebuildMenu();
}

function removeRecent(filePath: string): void {
  prefs.recentFiles = prefs.recentFiles.filter((f) => f.toLowerCase() !== filePath.toLowerCase());
  savePrefs(prefs);
  rebuildMenu();
}

async function locateFile(missingPath: string, otherMissing: string[]): Promise<LocateResult | null> {
  if (!win) return null;
  const oldDir = path.dirname(missingPath);
  const missingName = baseNameAny(missingPath); // the path may come from the other OS
  const result = await dialog.showOpenDialog(win, {
    title: `Locate "${missingName}"`,
    message: `Locate "${missingName}"`, // macOS shows this instead of the title
    defaultPath: fs.existsSync(oldDir) ? oldDir : (prefs.lastDirectory ?? undefined),
    properties: ['openFile'],
    filters: AUDIO_FILTERS,
  });
  const chosen = result.filePaths[0];
  if (result.canceled || !chosen) return null;

  const relinked: Record<string, string> = { [missingPath]: chosen };
  const matches = Object.entries(findRelinks(missingPath, chosen, otherMissing));

  if (matches.length) {
    const n = matches.length;
    const names = matches.slice(0, 8).map(([, p]) => `•  ${path.basename(p)}`);
    if (n > 8) names.push(`…and ${n - 8} more`);
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: APP_NAME,
      message: `${n} other missing file${n === 1 ? ' was' : 's were'} found in the same place.`,
      detail: `Do you want to update ${n === 1 ? 'that link' : 'all these links'} too?\n\n${names.join('\n')}`,
      buttons: [n === 1 ? 'Update Both' : `Update All ${n + 1}`, 'Only This File'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) for (const [oldPath, newPath] of matches) relinked[oldPath] = newPath;
  }

  prefs.lastDirectory = path.dirname(chosen);
  savePrefs(prefs);
  return { relinked };
}

// ---------------------------------------------------------------------------
// Menu, theme, keep-awake, help
// ---------------------------------------------------------------------------

function send(command: MenuCommand): void {
  win?.webContents.send('menu-command', command);
}

function rebuildMenu(): void {
  Menu.setApplicationMenu(
    buildMenu({
      prefs,
      state: menuState,
      isDev: !app.isPackaged,
      send,
      clearRecent: () => {
        prefs.recentFiles = [];
        savePrefs(prefs);
        rebuildMenu();
      },
      setTheme,
      setKeepAwake,
      showShortcuts,
      showAbout,
      checkUpdates: () => void checkUpdates(),
      setVolume: (patch) => {
        prefs.volume = { ...prefs.volume, ...patch };
        savePrefs(prefs);
        win?.webContents.send('volume-settings', prefs.volume);
      },
    }),
  );
}

// net.fetch uses the system's proxy settings, like a browser would.
const fetchFn = (url: string, init?: RequestInit) => net.fetch(url, init);
let updateBusy = false;
let updateAbort: AbortController | null = null;
/** Installer to start when StagePlayer has closed (Windows). */
let pendingInstaller: string | null = null;

/** Installed (NSIS), portable .exe, or Mac .dmg: decides which release file fits this computer. */
function updateKind(): UpdateKind {
  if (isMac) return 'dmg';
  return process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'installer';
}

function errorDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function checkUpdates(): Promise<void> {
  if (!win || updateBusy) return;
  updateBusy = true;
  try {
    await checkUpdatesNow();
  } finally {
    updateBusy = false;
  }
}

async function checkUpdatesNow(): Promise<void> {
  if (!win) return;
  const current = app.getVersion();
  let result: UpdateCheck;
  try {
    result = await checkForUpdates(fetchFn, current);
  } catch (err) {
    if (win) {
      await dialog.showMessageBox(win, {
        type: 'warning',
        title: APP_NAME,
        message: 'Could not check for updates',
        detail: `Check your internet connection and try again.\n\n(${errorDetail(err)})`,
      });
    }
    return;
  }
  if (!win) return;
  if (!result.newer) {
    await dialog.showMessageBox(win, {
      type: 'info',
      title: APP_NAME,
      message: 'You have the latest version',
      detail: `${APP_NAME} ${current} is the newest version.`,
    });
    return;
  }

  const kind = updateKind();
  const asset = pickAsset(result.assets, kind);
  const what =
    kind === 'installer'
      ? 'StagePlayer downloads the installer, checks it and starts it. Your settings and recent shows are kept.'
      : kind === 'dmg'
        ? 'StagePlayer downloads the new version, checks it and opens it, so you can drag it to Applications.'
        : 'StagePlayer downloads the new portable version, checks it and saves it in your Downloads folder.';
  const buttons = asset ? [kind === 'installer' ? 'Download and Install' : 'Download', 'Release Notes', 'Later'] : ['Open Download Page', 'Later'];
  const { response } = await dialog.showMessageBox(win, {
    type: 'info',
    title: APP_NAME,
    message: `${APP_NAME} ${result.latestVersion} is available`,
    detail: `You have version ${current}. ${asset ? what : ''}`,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    noLink: true,
  });
  if (!asset) {
    if (response === 0) void shell.openExternal(result.url);
    return;
  }
  if (response === 1) void shell.openExternal(result.url);
  if (response !== 0) return;

  const file = await downloadUpdate(result, asset, kind);
  if (file) await applyUpdate(result.latestVersion, file, kind);
}

/** Downloads and verifies the update. Returns the file, or null if cancelled or failed. */
async function downloadUpdate(result: UpdateCheck, asset: ReleaseAsset, kind: UpdateKind): Promise<string | null> {
  const current = app.getVersion();
  const dir = kind === 'installer' ? path.join(app.getPath('temp'), 'StagePlayer-update') : app.getPath('downloads');
  const target = path.join(dir, asset.name);
  const progress = (received: number, total: number) => {
    win?.setProgressBar(total ? received / total : 2); // 2 = indeterminate
    win?.webContents.send('update-progress', { phase: 'progress', version: result.latestVersion, received, total });
  };
  updateAbort = new AbortController();
  win?.webContents.send('update-progress', { phase: 'start', version: result.latestVersion, received: 0, total: asset.size });
  try {
    const expected = await expectedSha256(fetchFn, asset, result.assets, current);
    if (!expected) throw new Error('No checksum was published for this file, so it cannot be verified. Download it from the release page instead.');
    await fs.promises.mkdir(dir, { recursive: true });
    // Already downloaded and still intact (e.g. "Later" last time)? Then use it.
    if ((await sha256OfFile(target)) !== expected) {
      await downloadVerified(fetchFn, asset, target, expected, current, progress, updateAbort.signal);
    }
    return target;
  } catch (err) {
    if (!updateAbort.signal.aborted && win) {
      win.webContents.send('update-progress', { phase: 'done', version: result.latestVersion, received: 0, total: 0 });
      const { response } = await dialog.showMessageBox(win, {
        type: 'error',
        title: APP_NAME,
        message: 'The update could not be downloaded',
        detail: `${errorDetail(err)}\n\nYou can download it from the release page instead.`,
        buttons: ['Open Release Page', 'Close'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (response === 0) void shell.openExternal(result.url);
    }
    return null;
  } finally {
    updateAbort = null;
    win?.setProgressBar(-1);
    win?.webContents.send('update-progress', { phase: 'done', version: result.latestVersion, received: 0, total: 0 });
  }
}

async function applyUpdate(version: string, file: string, kind: UpdateKind): Promise<void> {
  if (!win) return;
  if (kind === 'installer') {
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      title: APP_NAME,
      message: `${APP_NAME} ${version} is ready to install`,
      detail:
        'StagePlayer closes and the installer starts. If Windows asks for permission, confirm to continue.\n\n' +
        'If you choose Later, the downloaded installer is kept and used the next time you check for updates.',
      buttons: ['Install Now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response !== 0) return;
    // Started when the app has really closed (after any "save changes?" question), see will-quit.
    pendingInstaller = file;
    win.close();
  } else if (kind === 'dmg') {
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      title: APP_NAME,
      message: `${APP_NAME} ${version} has been downloaded`,
      detail:
        'StagePlayer quits and the new version opens in Finder. Drag StagePlayer to Applications and choose Replace.\n\n' +
        'The first time, macOS may ask you to confirm the app again (System Settings › Privacy & Security › Open Anyway).',
      buttons: ['Quit and Open', 'Show in Finder', 'Later'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 0) {
      await shell.openPath(file);
      win.close();
    } else if (response === 1) {
      shell.showItemInFolder(file);
    }
  } else {
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      title: APP_NAME,
      message: `${APP_NAME} ${version} has been downloaded`,
      detail: `Saved as ${file}\n\nClose StagePlayer and use the new file instead of the old one.`,
      buttons: ['Show in Explorer', 'OK'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) shell.showItemInFolder(file);
  }
}

app.on('will-quit', () => {
  if (!pendingInstaller) return;
  // --updated: upgrade the existing installation in place (the installer asks for elevation itself
  // if that installation needs it); --force-run: start the new version when it is done.
  spawn(pendingInstaller, ['--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  pendingInstaller = null;
});

/** Excel's CSV list separator follows the language: ";" where the decimal mark is a comma. */
function csvSeparator(): ',' | ';' {
  try {
    return new Intl.NumberFormat(app.getSystemLocale()).format(1.5).includes(',') ? ';' : ',';
  } catch {
    return ',';
  }
}

let packageAbort: AbortController | null = null;

function setTheme(theme: ThemeSetting): void {
  prefs.theme = theme;
  nativeTheme.themeSource = theme;
  win?.setBackgroundColor(backgroundColor());
  savePrefs(prefs);
}

function setKeepAwake(on: boolean): void {
  prefs.keepAwake = on;
  savePrefs(prefs);
  if (on && keepAwakeId === null) keepAwakeId = powerSaveBlocker.start('prevent-display-sleep');
  if (!on && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = null;
  }
}

function showShortcuts(): void {
  if (!win) return;
  void dialog.showMessageBox(win, {
    type: 'info',
    title: 'Keyboard Shortcuts',
    message: 'Keyboard Shortcuts',
    detail: [
      'Space  —  Play the selected entry / Pause / Resume',
      'Esc  —  Stop',
      'Esc again or Shift+Esc  —  Stop everything immediately',
      '↓ / ↑  —  Select next / previous entry',
      '← / →  —  Back / forward 5 seconds',
      isMac ? 'Return  —  Edit cue and comment' : 'F2 or Enter  —  Edit cue and comment',
      'Esc (while editing)  —  Leave the text field',
      isMac ? '⌫ (Delete)  —  Remove entry' : 'Delete  —  Remove entry',
      isMac ? '⌘↑ / ⌘↓  —  Move entry up / down' : 'Ctrl+↑ / Ctrl+↓  —  Move entry up / down',
      isMac ? '⌘D  —  Duplicate entry' : 'Ctrl+D  —  Duplicate entry',
      isMac ? '⌘I  —  Import audio files' : 'Ctrl+I  —  Import audio files',
      isMac ? '⌘Z / ⇧⌘Z  —  Undo / Redo' : 'Ctrl+Z / Ctrl+Y  —  Undo / Redo',
      isMac ? '⌘N / ⌘O / ⌘S  —  New / Open / Save' : 'Ctrl+N / Ctrl+O / Ctrl+S  —  New / Open / Save',
      isMac ? '⌘+ / ⌘−  —  Zoom in / out' : 'Ctrl+Plus / Ctrl+Minus  —  Zoom in / out',
      '',
      'Volume (switch on in Playback › Volume Control):',
      '1 … 9, 0  —  Volume 10 … 90 %, 100 %',
      'D  —  Duck the volume down / back up',
      'Mouse wheel over the top area  —  Volume up / down',
    ].join('\n'),
  });
}

function showAbout(): void {
  if (!win) return;
  void dialog.showMessageBox(win, {
    type: 'info',
    title: `About ${APP_NAME}`,
    icon: nativeImage.createFromPath(path.join(ASSETS_DIR, 'icon-256.png')).resize({ width: 64, height: 64 }),
    message: `${APP_NAME} ${app.getVersion()}`,
    detail: `A simple music and sound player for theatre rehearsals.\n\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
  });
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function registerIpc(): void {
  ipcMain.handle('get-startup-show', () => getStartupShow());

  ipcMain.handle('open-show-dialog', async () => {
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: 'Open Show',
      defaultPath: prefs.lastDirectory ?? undefined,
      properties: ['openFile'],
      filters: [...SHOW_FILTERS, { name: 'All Files', extensions: ['*'] }],
    });
    const file = result.filePaths[0];
    return result.canceled || !file ? null : openShowAt(file);
  });

  ipcMain.handle('open-show-file', (_e, filePath: string) => openShowAt(filePath));
  ipcMain.handle('save-show', (_e, state: ShowState, filePath: string | null) => saveShow(state, filePath));

  ipcMain.handle('import-audio-dialog', async () => {
    if (!win) return [];
    const result = await dialog.showOpenDialog(win, {
      title: 'Import Audio Files',
      defaultPath: prefs.lastDirectory ?? undefined,
      properties: ['openFile', 'multiSelections'],
      filters: AUDIO_FILTERS,
    });
    if (result.canceled || !result.filePaths.length) return [];
    prefs.lastDirectory = path.dirname(result.filePaths[0]!);
    savePrefs(prefs);
    return naturalSort(result.filePaths);
  });

  ipcMain.handle('expand-paths', (_e, paths: string[]) => expandPaths(paths));

  ipcMain.handle('read-audio-file', async (_e, filePath: string) => {
    if (!isAudioPath(filePath)) throw new Error('Not a supported audio file');
    return fs.promises.readFile(filePath);
  });

  ipcMain.handle('check-files', (_e, paths: string[]) => paths.map((p) => fs.existsSync(p)));
  ipcMain.handle('locate-file', (_e, missingPath: string, others: string[]) => locateFile(missingPath, others));
  ipcMain.handle('confirm-discard', () => askSaveChanges());

  ipcMain.on('set-document-state', (_e, state: { filePath: string | null; dirty: boolean }) => {
    documentState = state;
    updateTitle();
  });

  ipcMain.on('update-menu-state', (_e, state: MenuState) => {
    menuState = state;
    if (menuHasColumns(Menu.getApplicationMenu(), state)) applyMenuState(Menu.getApplicationMenu(), state);
    else rebuildMenu(); // first time: create View › Columns from the renderer's column list
  });

  ipcMain.handle('get-column-layout', () => prefs.columns);
  ipcMain.handle('get-volume-settings', () => prefs.volume);
  ipcMain.handle('rename-audio-file', (_e, oldPath: string, newName: string) => renameAudioFile(oldPath, newName));
  ipcMain.on('save-column-layout', (_e, layout: ColumnLayout) => {
    prefs.columns = layout;
    savePrefs(prefs);
  });
  ipcMain.on('popup-columns-menu', () => {
    if (win) Menu.buildFromTemplate(columnItems(menuState, send, false)).popup({ window: win });
  });

  ipcMain.on('write-recovery', (_e, data: RecoveryData | null) => writeRecovery(data));

  ipcMain.handle('choose-folder', async (_e, title: string) => {
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title,
      message: title, // macOS shows this instead of the title
      defaultPath: prefs.lastDirectory ?? undefined,
      properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle('plan-package', (_e, request: PackageRequest) => planPackage(request));

  ipcMain.handle('run-package', async (_e, request: PackageRequest) => {
    packageAbort?.abort();
    packageAbort = new AbortController();
    const powerBlock = powerSaveBlocker.start('prevent-app-suspension'); // don't sleep mid-copy
    try {
      return await runPackage(request, {
        appVersion: app.getVersion(),
        csvSeparator: csvSeparator(),
        signal: packageAbort.signal,
        onProgress: (progress) => win?.webContents.send('package-progress', progress),
      });
    } finally {
      powerSaveBlocker.stop(powerBlock);
      packageAbort = null;
    }
  });

  ipcMain.on('cancel-package', () => packageAbort?.abort());
  ipcMain.on('cancel-update', () => updateAbort?.abort());
  // "Save changes?" -> Save, but saving was cancelled: the window stays open, so don't install.
  ipcMain.on('close-cancelled', () => {
    pendingInstaller = null;
  });
  ipcMain.on('show-in-folder', (_e, filePath: string) => shell.showItemInFolder(filePath));

  ipcMain.on('close-window', () => {
    allowClose = true;
    win?.close();
  });
}
