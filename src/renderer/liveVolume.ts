// Live volume: the "fader" for lowering music under dialogue without reaching for the mixing desk.
// Always shown in the playback area (slider + Duck button). Number keys, the mouse wheel and the
// D key are options in Playback › Volume Control, all off by default. Number keys, wheel and duck
// fade over the chosen Volume Fade Time; dragging the slider follows the mouse directly.
import type { VolumeSettings } from '../shared/types.js';
import type { Player } from './audio.js';
import { $ } from './util.js';

const OFF: VolumeSettings = {
  numberKeys: false,
  mouseWheel: false,
  duckKey: false,
  duckLevel: 0.3,
  fadeSeconds: 0.5,
  resetOnNewCue: true,
};
const WHEEL_STEP = 0.05;

export function createLiveVolume(player: Player, wheelArea: HTMLElement) {
  let settings = OFF;
  let level = 1;
  let ducked = false;
  let levelBeforeDuck = 1;

  const block = $('#level');
  const value = $('#level-value');
  const slider = $<HTMLInputElement>('#level-slider');
  const duckLabel = $('#btn-duck-label');
  const flash = $('#level-flash');
  const percent = (l: number) => `${Math.round(l * 100)} %`;

  function render(): void {
    value.textContent = percent(level);
    slider.value = String(Math.round(level * 100));
    block.classList.toggle('is-down', !ducked && level < 0.995);
    block.classList.toggle('is-ducked', ducked);
    duckLabel.textContent = ducked ? 'Ducked' : 'Duck';
  }

  // A large, short-lived "Volume 30 %" so a key press or wheel turn is confirmed at a glance.
  let flashTimer = 0;
  let hideTimer = 0;
  function showFlash(): void {
    flash.textContent = ducked ? `Ducked · ${percent(level)}` : `Volume ${percent(level)}`;
    flash.classList.toggle('ducked', ducked);
    flash.classList.remove('fading');
    flash.hidden = false;
    window.clearTimeout(flashTimer);
    window.clearTimeout(hideTimer);
    flashTimer = window.setTimeout(() => {
      flash.classList.add('fading');
      hideTimer = window.setTimeout(() => (flash.hidden = true), 250);
    }, 900);
  }

  function apply(next: number, fadeSeconds: number, announce: boolean): void {
    level = Math.round(Math.max(0, Math.min(1, next)) * 100) / 100;
    player.setLiveLevel(level, fadeSeconds);
    render();
    if (announce) showFlash();
  }

  /** A manual change (keys, wheel, slider) takes over from a duck. */
  function setLevel(next: number, fromSlider = false): void {
    ducked = false;
    apply(next, fromSlider ? 0.05 : settings.fadeSeconds, !fromSlider);
  }

  function toggleDuck(): void {
    if (ducked) {
      ducked = false;
      apply(levelBeforeDuck, settings.fadeSeconds, true);
    } else {
      levelBeforeDuck = level;
      ducked = true;
      apply(Math.min(level, settings.duckLevel), settings.fadeSeconds, true);
    }
  }

  // Slider: drag with the mouse. It never keeps keyboard focus, so ↑ ↓ ← → stay playlist keys.
  slider.addEventListener('input', () => setLevel(Number(slider.value) / 100, true));
  slider.addEventListener('change', () => slider.blur());
  slider.addEventListener('pointerup', () => slider.blur());
  $('#btn-duck').addEventListener('click', toggleDuck);

  // Mouse wheel over the playback area (if switched on). A wheel notch is one step; touchpads,
  // which send many small movements, are added up first.
  let wheelSum = 0;
  wheelArea.addEventListener(
    'wheel',
    (e) => {
      if (!settings.mouseWheel || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      wheelSum += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      if (Math.abs(wheelSum) < 40) return;
      const steps = Math.sign(wheelSum);
      wheelSum = 0;
      setLevel(level - steps * WHEEL_STEP);
    },
    { passive: false },
  );

  render();

  return {
    /** Number keys and D, if switched on. Returns true if the key was used. */
    handleKey(e: KeyboardEvent): boolean {
      if (settings.numberKeys && /^[0-9]$/.test(e.key)) {
        setLevel(e.key === '0' ? 1 : Number(e.key) / 10);
        return true;
      }
      if (settings.duckKey && e.key.toLowerCase() === 'd') {
        toggleDuck();
        return true;
      }
      return false;
    },
    toggleDuck,
    /** A new cue is about to start: back to 100 % if that option is on. */
    onNewCue(): void {
      if (!settings.resetOnNewCue || (level === 1 && !ducked)) return;
      ducked = false;
      apply(1, 0, false);
    },
    updateSettings(next: VolumeSettings): void {
      settings = next;
    },
    /** For tests and the status display. */
    state: () => ({ level, ducked }),
  };
}
