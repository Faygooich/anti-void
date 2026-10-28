/**
 * The dark that carries a Матия down to Lowerspace: a black sheet over everything (the interface too),
 * so the room can be swapped for the world below unseen. It outlives the game screen it covered.
 */
class LowerVeil {
  private sheet: HTMLDivElement | null = null;

  private ensure(): HTMLDivElement {
    if (this.sheet) return this.sheet;
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', pointerEvents: 'none', zIndex: '2147483000', transitionProperty: 'opacity', transitionTimingFunction: 'linear' });
    document.body.appendChild(el);
    return (this.sheet = el);
  }

  /** Fades to `opacity` (0 clear, 1 black) over `ms`; resolves when it is there. */
  fade(opacity: number, ms: number): Promise<void> {
    const el = this.ensure();
    el.style.transitionDuration = `${ms}ms`;
    // The browser has to see the start before the change, or it jumps straight to the end.
    void el.offsetWidth;
    el.style.opacity = String(opacity);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Gone at once. */
  drop(): void {
    this.sheet?.remove();
    this.sheet = null;
  }
}

export const lowerVeil = new LowerVeil();
