// The "Package Show" dialog: choose a folder and options, see what will happen, copy with progress.
import type { PackageOptions, PackagePlan, PackageRequest, PackageResult } from '../shared/types.js';
import { api } from './api.js';
import { $, formatBytes } from './util.js';

export interface PackageDialogDeps {
  /** The current show, its name and known durations. */
  requestBase(): Pick<PackageRequest, 'state' | 'showName' | 'durations'>;
  openShow(filePath: string): void;
  isMac: boolean;
}

const OPTIONS_KEY = 'stageplayer.package.options';
const DEFAULT_OPTIONS: PackageOptions = { createShow: true, numberFiles: false, cueSheetXlsx: true, cueSheetCsv: false };

type Phase = 'setup' | 'running' | 'result';

export function createPackageDialog(deps: PackageDialogDeps) {
  const dialog = $<HTMLDialogElement>('#pkg-dialog');
  const setup = $('#pkg-setup');
  const running = $('#pkg-running');
  const resultView = $('#pkg-result');
  const dest = $('#pkg-dest');
  const summary = $('#pkg-summary');
  const warning = $('#pkg-warning');
  const progress = $<HTMLProgressElement>('#pkg-progress');
  const progressText = $('#pkg-progress-text');
  const resultText = $('#pkg-result-text');
  const resultList = $('#pkg-result-list');
  const btnReveal = $<HTMLButtonElement>('#pkg-reveal');
  const btnOpen = $<HTMLButtonElement>('#pkg-open');
  const btnCancel = $<HTMLButtonElement>('#pkg-cancel');
  const btnStart = $<HTMLButtonElement>('#pkg-start');
  const checks = {
    createShow: $<HTMLInputElement>('#pkg-show'),
    numberFiles: $<HTMLInputElement>('#pkg-number'),
    cueSheetXlsx: $<HTMLInputElement>('#pkg-xlsx'),
    cueSheetCsv: $<HTMLInputElement>('#pkg-csv'),
  };
  const sep = deps.isMac ? '/' : '\\';
  btnReveal.textContent = deps.isMac ? 'Show in Finder' : 'Show in Explorer';

  let destination = '';
  let phase: Phase = 'setup';
  let planToken = 0;
  let result: PackageResult | null = null;

  // Remember the chosen options between uses (a convenience; works without it).
  let saved: PackageOptions = DEFAULT_OPTIONS;
  try {
    saved = { ...DEFAULT_OPTIONS, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') };
  } catch {
    // ignore
  }
  for (const [key, input] of Object.entries(checks)) input.checked = saved[key as keyof PackageOptions];

  const options = (): PackageOptions => ({
    createShow: checks.createShow.checked,
    numberFiles: checks.numberFiles.checked,
    cueSheetXlsx: checks.cueSheetXlsx.checked,
    cueSheetCsv: checks.cueSheetCsv.checked,
  });
  const request = (): PackageRequest => ({ ...deps.requestBase(), destination, options: options() });

  function line(parent: HTMLElement, label: string, text: string): void {
    const div = document.createElement('div');
    if (label) {
      const strong = document.createElement('strong');
      strong.textContent = label;
      div.append(strong, ' ');
    }
    div.append(text);
    parent.append(div);
  }

  const list = (names: string[], max = 4) => names.slice(0, max).join(', ') + (names.length > max ? `, … (${names.length - max} more)` : '');

  function renderPlan(plan: PackagePlan): void {
    summary.replaceChildren();
    const n = plan.fileCount;
    line(summary, `${n} audio file${n === 1 ? '' : 's'}`, `(${formatBytes(plan.totalBytes)}) will be copied.`);
    if (plan.examples.length) line(summary, 'Names:', list(plan.examples, 3) + (n > 3 ? ', …' : ''));
    if (plan.outputs.length) line(summary, 'Also creates:', plan.outputs.join(', '));

    warning.replaceChildren();
    if (plan.missing.length) {
      line(warning, `${plan.missing.length} file${plan.missing.length === 1 ? ' is' : 's are'} missing and will be skipped:`, list(plan.missing));
    }
    if (plan.existing.length) {
      line(warning, `${plan.existing.length} file${plan.existing.length === 1 ? '' : 's'} already exist in the folder and will be replaced:`, list(plan.existing));
    }
    warning.hidden = !warning.childElementCount;

    btnStart.textContent = plan.existing.length ? 'Replace and Package' : 'Package';
    btnStart.disabled = !destination || (n === 0 && plan.outputs.length === 0);
  }

  async function refreshPlan(): Promise<void> {
    const token = ++planToken;
    const plan = await api.planPackage(request());
    if (token === planToken && phase === 'setup') renderPlan(plan);
  }

  function setPhase(next: Phase): void {
    phase = next;
    setup.hidden = next !== 'setup';
    running.hidden = next !== 'running';
    resultView.hidden = next !== 'result';
    btnCancel.hidden = next === 'result';
    btnStart.hidden = next === 'running';
    btnReveal.hidden = next !== 'result' || !result || result.status === 'failed';
    btnOpen.hidden = next !== 'result' || !result?.showPath || result.status !== 'done';
    if (next === 'result') {
      btnStart.textContent = 'Close';
      btnStart.disabled = false;
    }
  }

  function renderDestination(): void {
    // Shown right-to-left so a long path is cut at the start and the folder name stays visible.
    const span = document.createElement('span');
    span.dir = 'ltr';
    span.textContent = destination || 'No folder chosen';
    dest.replaceChildren(span);
    dest.title = destination;
    dest.classList.toggle('empty', !destination);
  }

  function showResult(r: PackageResult): void {
    result = r;
    resultList.replaceChildren();
    const item = (text: string) => {
      const li = document.createElement('li');
      li.textContent = text;
      resultList.append(li);
    };
    if (r.status === 'done') {
      resultText.textContent = `Done. ${r.copied} audio file${r.copied === 1 ? '' : 's'} packaged in ${r.destination}`;
      for (const name of r.outputs) item(name);
      if (r.skipped) item(`${r.skipped} missing file${r.skipped === 1 ? ' was' : 's were'} skipped`);
    } else if (r.status === 'cancelled') {
      resultText.textContent = `Packaging was cancelled. The ${r.copied} file${r.copied === 1 ? '' : 's'} already copied are still in the folder.`;
    } else {
      resultText.textContent = `Packaging failed: ${r.error ?? 'unknown error'}`;
      if (r.copied) item(`${r.copied} file${r.copied === 1 ? ' was' : 's were'} copied before the error.`);
    }
    setPhase('result');
  }

  async function start(): Promise<void> {
    progress.value = 0;
    progressText.textContent = 'Starting…';
    setPhase('running');
    showResult(await api.runPackage(request()));
  }

  api.onPackageProgress((p) => {
    progress.value = p.totalBytes ? p.copiedBytes / p.totalBytes : 1;
    progressText.textContent = p.currentName
      ? `Copying file ${Math.min(p.fileIndex + 1, p.fileCount)} of ${p.fileCount}: ${p.currentName}\n${formatBytes(p.copiedBytes)} of ${formatBytes(p.totalBytes)}`
      : 'Writing show file and cue sheet…';
  });

  $('#pkg-choose').addEventListener('click', async () => {
    const folder = await api.chooseFolder('Choose a folder for the packaged show');
    if (!folder) return;
    destination = folder;
    renderDestination();
    void refreshPlan();
  });

  for (const input of Object.values(checks)) {
    input.addEventListener('change', () => {
      try {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(options()));
      } catch {
        // ignore
      }
      void refreshPlan();
    });
  }

  btnStart.addEventListener('click', () => {
    if (phase === 'setup') void start();
    else if (phase === 'result') dialog.close();
  });
  btnCancel.addEventListener('click', () => {
    if (phase === 'running') api.cancelPackage();
    else dialog.close();
  });
  btnReveal.addEventListener('click', () => {
    if (!result) return;
    const first = result.outputs[0];
    api.showInFolder(first ? `${result.destination}${sep}${first}` : result.destination);
  });
  btnOpen.addEventListener('click', () => {
    const showPath = result?.showPath;
    dialog.close();
    if (showPath) deps.openShow(showPath);
  });
  // Esc closes the dialog, except while copying.
  dialog.addEventListener('cancel', (e) => {
    if (phase === 'running') e.preventDefault();
  });

  return {
    open(): void {
      if (dialog.open) return;
      result = null;
      setPhase('setup');
      renderDestination();
      summary.replaceChildren();
      warning.hidden = true;
      btnStart.textContent = 'Package';
      btnStart.disabled = true;
      dialog.showModal();
      void refreshPlan();
    },
    isOpen: () => dialog.open,
  };
}
