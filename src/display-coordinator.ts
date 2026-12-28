import type { DisplayHandle, DisplayStrategy } from './types.js';

export interface DisplayEntry {
  handle: DisplayHandle;
  zIndex: number;
  isDetached?(): boolean;
  isPreparingVisible?(): boolean;
  start(showLoading: boolean): void;
  setLayer(zIndex: number, foreground: boolean): void;
}

const MAX_Z_INDEX = 2147483647;
const MAX_WAITING_DISPLAYS = 10;
const MAX_STACK_DEPTH = 5;

class DisplayCoordinator {
  private active: DisplayEntry[] = [];
  private waiting: DisplayEntry[] = [];
  private sequence = 0;
  private restoreFocus: HTMLElement | null = null;
  private backgroundLocks = 0;
  private unlock?: () => void;
  private hostObserver?: MutationObserver;
  private watchedBody?: HTMLElement | null;

  constructor(private readonly doc: Document) {}

  nextDisplayId(): string {
    return `td-ui-${++this.sequence}`;
  }

  add(entry: DisplayEntry, strategy: DisplayStrategy): void {
    this.closeDetached();
    this.advanceQueue();
    if (this.active.length === 0 && this.waiting.length === 0 && this.backgroundLocks === 0) {
      this.restoreFocus = this.doc.activeElement as HTMLElement | null;
    }
    if (strategy === 'queue' && (this.active.length || this.waiting.length)) {
      if (this.waiting.length >= MAX_WAITING_DISPLAYS) {
        entry.handle.close('queue_full');
        return;
      }
      this.waiting.push(entry);
      return;
    }
    if (
      (strategy === 'single' && this.active.length) ||
      (strategy === 'stack' && this.active.length >= MAX_STACK_DEPTH)
    ) {
      entry.handle.close('skipped');
      return;
    }
    const showLoading = this.active.length === 0;
    this.active.push(entry);
    this.watchHosts();
    entry.start(showLoading);
  }

  remove(entry: DisplayEntry): void {
    this.active = this.active.filter((item) => item !== entry);
    this.waiting = this.waiting.filter((item) => item !== entry);
    this.advanceQueue();
    this.watchHosts();
    this.updateLayers();
    if (!this.active.length && !this.backgroundLocks) {
      const focus = this.restoreFocus;
      this.restoreFocus = null;
      if (focus?.isConnected) focus.focus({ preventScroll: true });
    }
  }

  private advanceQueue(): void {
    if (this.active.length || !this.doc.body) return;
    const next = this.waiting.shift();
    if (!next) return;
    this.active.push(next);
    next.start(true);
  }

  private closeDetached(): void {
    for (const entry of [...this.active]) {
      if (entry.isDetached?.()) entry.handle.close();
    }
  }

  private watchHosts(): void {
    const body = this.active.length || this.waiting.length ? this.doc.body : undefined;
    if (body === this.watchedBody) return;
    this.watchedBody = body;
    this.hostObserver?.disconnect();
    if (body === undefined) return;

    this.hostObserver ??= new this.doc.defaultView!.MutationObserver(() => {
      this.closeDetached();
      this.advanceQueue();
      this.watchHosts();
    });
    // Watch body replacement and removals of hosts mounted directly under it.
    if (this.doc.documentElement)
      this.hostObserver.observe(this.doc.documentElement, { childList: true });
    if (body) this.hostObserver.observe(body, { childList: true });
  }

  updateLayers(): void {
    const visible = this.active.filter(
      (entry) => entry.handle.state === 'visible' || entry.isPreparingVisible?.(),
    );
    if (!visible.length) return;
    const highest = visible.reduce((max, entry) => Math.max(max, entry.zIndex), 0);
    const base = Math.min(highest, MAX_Z_INDEX - (visible.length - 1));
    visible.forEach((entry, index) => entry.setLayer(base + index, index === visible.length - 1));
  }

  lockBackground(): () => void {
    if (this.backgroundLocks++ === 0) {
      const { body, defaultView } = this.doc;
      const overflow = body.style.getPropertyValue('overflow');
      const priority = body.style.getPropertyPriority('overflow');
      body.style.setProperty('overflow', 'hidden');
      const siblings = Array.from(body.children).filter(
        (element): element is HTMLElement =>
          element instanceof defaultView!.HTMLElement &&
          !element.hasAttribute('data-td-content-ui'),
      );
      const inert = siblings.map((element) => [element, element.inert] as const);
      for (const element of siblings) element.inert = true;
      this.unlock = () => {
        if (overflow) body.style.setProperty('overflow', overflow, priority);
        else body.style.removeProperty('overflow');
        for (const [element, original] of inert) element.inert = original;
      };
    }
    return () => {
      if (--this.backgroundLocks === 0) {
        this.unlock?.();
        this.unlock = undefined;
      }
    };
  }
}

export function getDisplayCoordinator(doc: Document): DisplayCoordinator {
  // Separate bundles share one coordinator per document using a versioned key.
  const key = Symbol.for('td-content-ui.display-coordinator.v1');
  const sharedDocument = doc as Document & { [key]?: DisplayCoordinator };
  const existing = sharedDocument[key];
  if (existing) return existing;

  const coordinator = new DisplayCoordinator(doc);
  Object.defineProperty(sharedDocument, key, { value: coordinator });
  return coordinator;
}
