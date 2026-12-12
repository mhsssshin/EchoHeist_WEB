// DOM overlays: modal sheets (pause, results, out-of-loops, hint/ad offers, sector map, gadget lab,
// daily vault), the input-blocking ad spinner and toasts.
import type { GadgetId } from '../game/types';
import { t } from '../game/data/locales';

const $ = (id: string) => document.getElementById(id)!;

export interface Btn { label: string; onClick: () => void; cls?: string; ad?: boolean; cost?: number; disabled?: boolean; id?: string }

export function gadgetIcon(g: GadgetId | string, size = 36): string {
  const s = size;
  const c: Record<string, string> = { dash: '#00F5FF', shield: '#C4B5FD', emp: '#FACC15', lure: '#34D399' };
  const col = c[g] || '#fff';
  const body: Record<string, string> = {
    dash: `<path d="M6 22 L22 22 L18 30 L34 16 L20 16 L24 8 Z" fill="${col}"/>`,
    shield: `<path d="M20 4 L33 9 L31 23 Q28 31 20 36 Q12 31 9 23 L7 9 Z" fill="none" stroke="${col}" stroke-width="3.5"/><path d="M20 11 L27 14 L26 22 Q24 27 20 30" fill="none" stroke="#fff" stroke-width="2.5"/>`,
    emp: `<circle cx="20" cy="20" r="6" fill="${col}"/><circle cx="20" cy="20" r="11.5" fill="none" stroke="${col}" stroke-width="2.5"/><circle cx="20" cy="20" r="17" fill="none" stroke="${col}" stroke-width="2" stroke-dasharray="4 4"/>`,
    lure: `<path d="M8 15 L14 15 L22 8 L22 32 L14 25 L8 25 Z" fill="${col}"/><path d="M26 13 Q31 20 26 27" fill="none" stroke="${col}" stroke-width="3"/><path d="M30 9 Q38 20 30 31" fill="none" stroke="${col}" stroke-width="2.5"/>`,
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
