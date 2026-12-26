import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { MenuCommand, PackageProgress, StagePlayerApi, UpdateProgress, VolumeSettings } from '../shared/types';

// The only bridge between the UI and the operating system. Keep it small and explicit.
const api: StagePlayerApi = {
  platform: process.platform,
  onMenuCommand: (callback) => {
    ipcRenderer.on('menu-command', (_event, command: MenuCommand) => callback(command));
  },
  getStartupShow: () => ipcRenderer.invoke('get-startup-show'),
  openShowDialog: () => ipcRenderer.invoke('open-show-dialog'),
  openShowFile: (filePath) => ipcRenderer.invoke('open-show-file', filePath),
  saveShow: (state, filePath) => ipcRenderer.invoke('save-show', state, filePath),
  importAudioDialog: () => ipcRenderer.invoke('import-audio-dialog'),
  expandPaths: (paths) => ipcRenderer.invoke('expand-paths', paths),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  readAudioFile: (filePath) => ipcRenderer.invoke('read-audio-file', filePath),
  checkFiles: (paths) => ipcRenderer.invoke('check-files', paths),
  locateFile: (missingPath, otherMissing) => ipcRenderer.invoke('locate-file', missingPath, otherMissing),
  confirmDiscard: () => ipcRenderer.invoke('confirm-discard'),
  setDocumentState: (state) => ipcRenderer.send('set-document-state', state),
  updateMenuState: (state) => ipcRenderer.send('update-menu-state', state),
  writeRecovery: (data) => ipcRenderer.send('write-recovery', data),
  closeWindow: () => ipcRenderer.send('close-window'),
  chooseFolder: (title) => ipcRenderer.invoke('choose-folder', title),
  planPackage: (request) => ipcRenderer.invoke('plan-package', request),
  runPackage: (request) => ipcRenderer.invoke('run-package', request),
  cancelPackage: () => ipcRenderer.send('cancel-package'),
  onPackageProgress: (callback) => {
    ipcRenderer.on('package-progress', (_event, progress: PackageProgress) => callback(progress));
  },
  showInFolder: (filePath) => ipcRenderer.send('show-in-folder', filePath),
  onUpdateProgress: (callback) => {
    ipcRenderer.on('update-progress', (_event, progress: UpdateProgress) => callback(progress));
  },
  cancelUpdate: () => ipcRenderer.send('cancel-update'),
  closeCancelled: () => ipcRenderer.send('close-cancelled'),
  getColumnLayout: () => ipcRenderer.invoke('get-column-layout'),
  saveColumnLayout: (layout) => ipcRenderer.send('save-column-layout', layout),
  popupColumnsMenu: () => ipcRenderer.send('popup-columns-menu'),
  renameAudioFile: (oldPath, newName) => ipcRenderer.invoke('rename-audio-file', oldPath, newName),
  getVolumeSettings: () => ipcRenderer.invoke('get-volume-settings'),
  onVolumeSettings: (callback) => {
    ipcRenderer.on('volume-settings', (_event, settings: VolumeSettings) => callback(settings));
  },
};

contextBridge.exposeInMainWorld('stagePlayer', api);
