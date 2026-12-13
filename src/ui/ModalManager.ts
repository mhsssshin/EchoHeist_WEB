// DOM overlays: modal sheets (pause, results, out-of-loops / overclock offers, vault map, upgrade lab,
// daily vault), the input-blocking ad spinner and toasts.
import { t } from '../game/data/locales';

const $ = (id: string) => document.getElementById(id)!;

export interface Btn { label: string; onClick: () => void; cls?: string; ad?: boolean; cost?: number; disabled?: boolean; id?: string }

/** Upgrade Lab / HUD icons (power, rate, armor, dash) */
export function upgradeIcon(g: string, size = 36): string {
  const s = size;
  const c: Record<string, string> = { power: '#FF4D6D', rate: '#FFD166', armor: '#7CFFB2', dash: '#00F5FF' };
  const col = c[g] || '#fff';
  const body: Record<string, string> = {
    power: `<circle cx="20" cy="20" r="13" fill="none" stroke="${col}" stroke-width="3"/><circle cx="20" cy="20" r="4" fill="${col}"/><path d="M20 2 V11 M20 29 V38 M2 20 H11 M29 20 H38" stroke="${col}" stroke-width="3"/>`,
    rate: `<path d="M6 12 H26 L34 16 L26 20 H6 Z" fill="${col}"/><path d="M6 22 H26 L34 26 L26 30 H6 Z" fill="${col}" opacity=".6"/>`,
    armor: `<path d="M20 4 L33 9 L31 23 Q28 31 20 36 Q12 31 9 23 L7 9 Z" fill="none" stroke="${col}" stroke-width="3.5"/><path d="M14 19 L19 24 L27 14" fill="none" stroke="#fff" stroke-width="3"/>`,
    dash: `<path d="M6 22 L22 22 L18 30 L34 16 L20 16 L24 8 Z" fill="${col}"/>`,
  };
  return `<svg width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true">${body[g] || ''}</svg>`;
}

/**
 * Reliable button activation for mouse, touch and keyboard. Fires on pointerup of a press that began on
 * the element (mobile browsers can drop the synthetic click right after a joystick drag), cancels the
 * touch's synthetic click so it cannot ghost-hit whatever opens underneath, and keeps keyboard
 * activation (Enter/Space produce a click with detail 0).
 */
export function bindPress(el: HTMLElement, fn: () => void) {
  let down = -1;
  el.addEventListener('pointerdown', (e) => { if (e.button === 0 || e.pointerType !== 'mouse') down = e.pointerId; });
  el.addEventListener('pointercancel', () => { down = -1; });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== down) return;
    down = -1;
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return; // dragged off
    e.stopPropagation();
    fn();
  });
  el.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
  el.addEventListener('click', (e) => { e.stopPropagation(); if (e.detail === 0) fn(); });
}

export class ModalManager {
  open = '';
  private toastTimer = 0;
  onOpenChange: ((name: string) => void) | null = null;

  show(name: string, html: string, buttons: Record<string, () => void> = {}, wide = false) {
    const sheet = $('sheet');
    sheet.className = 'sheet' + (wide ? ' wide' : '');
    sheet.innerHTML = html;
    for (const [id, fn] of Object.entries(buttons)) {
      const el = document.getElementById(id);
      if (!el) continue;
      bindPress(el, () => { if ((el as HTMLButtonElement).disabled || this.open !== name) return; fn(); });
    }
    $('modal').classList.remove('hidden');
    this.open = name;
    this.onOpenChange?.(name);
    // keyboard: focus the first enabled button so Enter works
    const first = (sheet.querySelector('button.primary:not([disabled])') || sheet.querySelector('button:not([disabled])')) as HTMLButtonElement | null;
    first?.focus({ preventScroll: true });
  }
  close() {
    $('modal').classList.add('hidden');
    $('sheet').innerHTML = '';
    this.open = '';
    this.onOpenChange?.('');
  }
  btn(b: Btn): string {
    const id = b.id || 'b' + Math.random().toString(36).slice(2, 8);
    const inner = (b.ad ? `<span class="vid">${t('ad')}</span>` : '') + (b.cost ? `<span class="cost">◆${b.cost}</span>` : '') + `<span>${b.label}</span>`;
    return `<button id="${id}" class="btn ${b.cls || ''}" ${b.disabled ? 'disabled' : ''}>${inner}</button>`;
  }
  spinner(on: boolean) { $('adBlocker').classList.toggle('hidden', !on); }
  toast(msg: string, ms = 1800) {
    const el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
  }
}

export const Modals = new ModalManager();
