import { normalizeConfig, UIError } from './protocol.js';
import { getDisplayCoordinator } from './display-coordinator.js';
import type { DisplayEntry } from './display-coordinator.js';
import { renderHtml } from './renderers/html.js';
import { renderStructured, ROOT_CSS } from './renderers/structured.js';
import type { RenderedUI } from './renderers/structured.js';
import type {
  Action,
  ActionEvent,
  CloseReason,
  ContentUI,
  DisplayHandle,
  DisplayState,
  DisplayStrategy,
  NormalizedConfig,
  ReadyResult,
  UIActionHandlers,
  UICallbacks,
  UIOptions,
} from './types.js';

const LOADING_DELAY_MS = 150;
const asError = (value: unknown) => (value instanceof Error ? value : new Error(String(value)));

function notifyError(callbacks: UICallbacks, error: unknown, handle?: DisplayHandle): void {
  try {
    Promise.resolve(callbacks.onError?.(asError(error), handle)).catch(() => {});
  } catch {
    /* Error handlers must not introduce a second unhandled error. */
  }
}

function executeAction(
  action: Exclude<Action, { type: 'NONE' | 'DISMISS' }>,
  handlers: UIActionHandlers | undefined,
  handle: DisplayHandle,
  view: Window,
): void | Promise<void> {
  if (action.type === 'SUPPRESS_TODAY') {
    if (handlers?.suppressToday) return handlers.suppressToday(handle);
    throw new UIError('ACTION_HANDLER_REQUIRED', 'Provide actionHandlers.suppressToday');
  }
  if (handlers?.navigate) return handlers.navigate({ ...action }, handle);
  if (action.type === 'WEB_URL') {
    const tab = view.open('about:blank', '_blank');
    if (!tab) throw new UIError('POPUP_BLOCKED', 'The browser blocked opening a new tab');
    try {
      // A direct noopener request returns null even when the new tab opens successfully.
      tab.opener = null;
      tab.location.replace(action.target);
    } catch (error) {
      tab.close();
      throw error;
    }
    return;
  }
  if (view.navigator.userActivation?.isActive === false) {
    throw new UIError('USER_ACTIVATION_REQUIRED', 'A user gesture is required to open an app');
  }
  view.location.assign(action.target);
}

function loadImage(
  doc: Document,
  url: string,
  timeout: number,
  signal: AbortSignal,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new doc.defaultView!.Image();
    image.referrerPolicy = 'no-referrer';
    const finish = (error?: Error) => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener('abort', abort);
      if (error) {
        image.removeAttribute('src');
        reject(error);
      } else resolve(image);
    };
    const abort = () => finish(new UIError('CANCELLED', 'Display cancelled'));
    const timer = setTimeout(
      () => finish(new UIError('RESOURCE_TIMEOUT', 'Image loading timed out')),
      timeout,
    );
    image.onload = () => finish();
    image.onerror = () => finish(new UIError('RESOURCE_ERROR', 'Image failed to load'));
    signal.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}
function untilVisible(doc: Document, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new UIError('CANCELLED', 'Display cancelled'));
  if (doc.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      doc.removeEventListener('visibilitychange', update);
      signal.removeEventListener('abort', abort);
    };
    const update = () => {
      if (doc.visibilityState !== 'hidden') {
        cleanup();
        resolve();
      }
    };
    const abort = () => {
      cleanup();
      reject(new UIError('CANCELLED', 'Display cancelled'));
    };
    doc.addEventListener('visibilitychange', update);
    signal.addEventListener('abort', abort, { once: true });
  });
}
function afterPaint(doc: Document, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new UIError('CANCELLED', 'Display cancelled'));
  return new Promise((resolve, reject) => {
    const view = doc.defaultView!;
    let frame = 0;
    const abort = () => {
      view.cancelAnimationFrame(frame);
      reject(new UIError('CANCELLED', 'Display cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
    frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      });
    });
  });
}
function display(
  doc: Document,
  config: NormalizedConfig,
  options: UIOptions,
  callbacks: UICallbacks,
  coordinator: ReturnType<typeof getDisplayCoordinator>,
  onEnd: () => void,
): DisplayEntry {
  const view = doc.defaultView!;
  const controller = new AbortController();
  const signal = controller.signal;
  let state: DisplayState = 'queued';
  let settleReady: (result: ReadyResult) => void;
  const ready = new Promise<ReadyResult>((resolve) => {
    settleReady = resolve;
  });
  let host: HTMLElement | undefined;
  let content: RenderedUI | undefined;
  let loading: RenderedUI | undefined;
  let loadingTimer: number | undefined;
  let unlock: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let autoRemaining = config.behavior.autoCloseSeconds * 1000;
  let autoStarted = 0,
    busy = false,
    shown = false,
    foreground = false,
    paintAttempt = 0;

  const reportError = (error: unknown) => notifyError(callbacks, error, handle);
  const notify = (callback: (() => unknown) | undefined) => {
    try {
      Promise.resolve(callback?.()).catch(reportError);
    } catch (error) {
      reportError(error);
    }
  };
  const cleanup = () => {
    clearTimeout(timer);
    view.clearTimeout(loadingTimer);
    controller.abort();
    loading?.dispose();
    content?.dispose();
    view.removeEventListener('resize', resize);
    doc.removeEventListener('keydown', keyboard, true);
    doc.removeEventListener('focusin', keepFocus, true);
    doc.removeEventListener('visibilitychange', visibility);
    host?.remove();
    unlock?.();
    onEnd();
  };
  const handle: DisplayHandle = {
    id: coordinator.nextDisplayId(),
    get state() {
      return state;
    },
    ready,
    close(reason: CloseReason = 'programmatic') {
      if (state === 'closed' || state === 'failed') return;
      state = 'closed';
      cleanup();
      settleReady({ status: 'closed' });
      notify(callbacks.onClose ? () => callbacks.onClose!({ reason }, handle) : undefined);
    },
  };
  const currentRenderer = () => (state === 'preparing' ? loading : content);
  const focus = () => {
    const renderer = currentRenderer();
    if (!renderer) return;
    if ('focus' in renderer && typeof renderer.focus === 'function') {
      renderer.focusRoot.focus();
      renderer.focus();
      return;
    }
    // Start on the dialog so buttons get a focus ring only when reached by keyboard navigation.
    renderer.focusRoot.focus({ preventScroll: true });
  };
  const focusable = (): HTMLElement[] =>
    Array.from(
      currentRenderer()?.focusRoot.querySelectorAll<HTMLElement>(
        'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
      ) || [],
    ).filter((element) => element.getClientRects().length > 0);
  const keyboard = (event: KeyboardEvent) => {
    if (!foreground) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      handle.close('escape');
      return;
    }
    if (event.key !== 'Tab') return;
    const elements = focusable(),
      first = elements[0],
      last = elements[elements.length - 1];
    const current = host?.shadowRoot?.activeElement;
    const focusRoot = currentRenderer()?.focusRoot;
    if (!first) {
      event.preventDefault();
      focusRoot?.focus();
    } else if (event.shiftKey && (current === first || current === focusRoot)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const keepFocus = (event: FocusEvent) => {
    if (foreground && event.target !== host && !host?.contains(event.target as Node)) focus();
  };
  const resize = () => currentRenderer()?.updateViewport();
  const resumeAutoClose = () => {
    if (
      !config.behavior.autoCloseSeconds ||
      !shown ||
      !foreground ||
      state !== 'visible' ||
      timer !== undefined ||
      doc.visibilityState === 'hidden'
    )
      return;
    autoStarted = view.performance.now();
    timer = setTimeout(() => handle.close('auto_close'), Math.max(0, autoRemaining));
  };
  const pauseAutoClose = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    autoRemaining -= view.performance.now() - autoStarted;
  };
  const visibility = () => {
    if (doc.visibilityState === 'hidden') pauseAutoClose();
    else resumeAutoClose();
  };
  const confirmShown = () => {
    if (shown) return;
    shown = true;
    resumeAutoClose();
    settleReady({ status: 'shown' });
    notify(callbacks.onShown ? () => callbacks.onShown!(handle) : undefined);
  };
  const action = (event: ActionEvent) => {
    const { action: value } = event;
    if (!foreground || state !== 'visible' || busy || value.type === 'NONE') return;
    if (!shown) {
      if (doc.visibilityState === 'hidden') return;
      // An early click confirms the display without deferring browser navigation past the gesture.
      confirmShown();
      if (!foreground || state !== 'visible' || busy) return;
    }
    const notifyAction = callbacks.onAction
      ? () => callbacks.onAction!({ ...event, action: { ...value } }, handle)
      : undefined;
    if (value.type === 'DISMISS') {
      notify(notifyAction);
      handle.close('action');
      return;
    }
    const shouldClose = value.type === 'SUPPRESS_TODAY' || value.dismiss !== false;
    busy = true;
    content?.setPending(event);
    try {
      notify(notifyAction);
      const completed = executeAction(value, callbacks.actionHandlers, handle, view);
      Promise.resolve(completed)
        .then(() => {
          if (shouldClose) handle.close('action');
        }, reportError)
        .finally(() => {
          busy = false;
          if (state === 'visible') content?.setPending();
        });
    } catch (error) {
      busy = false;
      if (state === 'visible') content?.setPending();
      reportError(error);
    }
  };
  const fail = (error: unknown) => {
    if (state === 'closed' || state === 'failed') return;
    state = 'failed';
    cleanup();
    settleReady({ status: 'failed', error: asError(error) });
    reportError(error);
  };
  const markShown = async () => {
    if (shown || !foreground || state !== 'visible' || signal.aborted) return;
    const attempt = ++paintAttempt;
    try {
      await afterPaint(doc, signal);
      if (attempt !== paintAttempt || !foreground) return;
      await untilVisible(doc, signal);
      if (signal.aborted || attempt !== paintAttempt || !foreground) return;
      confirmShown();
    } catch (error) {
      fail(error);
    }
  };
  const activate = () => {
    focus();
    resumeAutoClose();
    void markShown();
  };
  const setLayer = (zIndex: number, active: boolean) => {
    if (!host) return;
    const changed = active !== foreground;
    foreground = active;
    host.style.zIndex = String(zIndex);
    host.style.pointerEvents = active ? '' : 'none';
    host.inert = !active;
    if (active) host.removeAttribute('aria-hidden');
    else host.setAttribute('aria-hidden', 'true');
    if (!changed) return;
    if (active) activate();
    else pauseAutoClose();
  };
  const close = (reason: CloseReason) => {
    if (foreground) handle.close(reason);
  };
  const mount = (node: HTMLElement) => {
    if (host) {
      host.shadowRoot!.append(node);
      return;
    }
    if (!doc.body)
      throw new UIError('DOM_NOT_READY', 'Call show() after document.body is available');
    host = doc.createElement('div');
    host.dataset.tdContentUi = handle.id;
    host.style.cssText = `all:initial;position:fixed;inset:0;display:block;z-index:${options.zIndex};visibility:hidden;`;
    const shadow = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = ROOT_CSS;
    if (options.nonce) style.nonce = options.nonce;
    shadow.append(style, node);
    doc.body.append(host);
  };
  const showLayer = () => {
    if (!unlock) {
      unlock = coordinator.lockBackground();
      host!.style.visibility = 'visible';
      view.addEventListener('resize', resize);
      doc.addEventListener('keydown', keyboard, true);
      doc.addEventListener('focusin', keepFocus, true);
      doc.addEventListener('visibilitychange', visibility);
    }
    resize();
    coordinator.updateLayers();
  };
  const showLoading = async () => {
    await untilVisible(doc, signal);
    if (signal.aborted || loadingTimer === undefined) return;
    // An initializing iframe must stay hidden when its host becomes visible.
    if (content) {
      content.node.style.visibility = 'hidden';
      content.node.inert = true;
    }
    loading = renderStructured(doc, config, options, undefined, action, close, true);
    mount(loading.node);
    showLayer();
  };
  const start = async (allowLoading: boolean) => {
    if (signal.aborted) return;
    if (!doc.body)
      throw new UIError('DOM_NOT_READY', 'Call show() after document.body is available');
    const isHtml = config.template.id === 'html';
    if (allowLoading && (isHtml || config.data.image?.url)) {
      loadingTimer = view.setTimeout(() => void showLoading().catch(fail), LOADING_DELAY_MS);
    }

    let image: HTMLImageElement | undefined;
    if (config.data.image) {
      if (!config.data.image.url) {
        reportError(
          new UIError('INVALID_URL', 'Expected an absolute HTTP(S) URL', 'data.image.url'),
        );
      } else {
        try {
          image = await loadImage(doc, config.data.image.url, options.resourceTimeoutMs!, signal);
        } catch (error) {
          if (!signal.aborted) reportError(error);
        }
      }
    }
    if (signal.aborted) return;
    if (isHtml) {
      const html = renderHtml(
        doc,
        config,
        options,
        signal,
        action,
        (reason) => {
          if (state === 'visible') close(reason);
        },
        reportError,
        fail,
      );
      content = html;
      mount(html.node);
      await html.ready;
    }
    view.clearTimeout(loadingTimer);
    loadingTimer = undefined;
    await untilVisible(doc, signal);
    if (signal.aborted) return;
    if (!content) {
      content = renderStructured(doc, config, options, image, action, close);
      mount(content.node);
    } else if (loading) {
      content.node.style.removeProperty('visibility');
      content.node.inert = false;
    }
    const wasForeground = foreground;
    loading?.node.remove();
    loading?.dispose();
    loading = undefined;
    state = 'visible';
    showLayer();
    if (wasForeground && foreground) activate();
  };
  return {
    handle,
    zIndex: options.zIndex!,
    isDetached: () => host !== undefined && !doc.body?.contains(host),
    isPreparingVisible: () => state === 'preparing' && Boolean(unlock),
    setLayer,
    start(allowLoading) {
      state = 'preparing';
      Promise.resolve()
        .then(() => start(allowLoading))
        .catch(fail);
    },
  };
}

/** Create a renderer instance. Importing the module has no DOM or global side effects. */
export function createContentUI(options: UIOptions = {}): ContentUI {
  const settings = {
    device: 'auto' as const,
    zIndex: 2147483000,
    resourceTimeoutMs: 10000,
    ...options,
    labels: { ...options.labels },
  };
  if (
    !['auto', 'desktop', 'mobile'].includes(settings.device) ||
    !Number.isInteger(settings.zIndex) ||
    settings.zIndex < 0 ||
    settings.zIndex > 2147483647 ||
    !Number.isFinite(settings.resourceTimeoutMs) ||
    settings.resourceTimeoutMs < 100 ||
    settings.resourceTimeoutMs > 60000 ||
    (settings.nonce !== undefined && !/^[a-z\d+/_=-]+$/i.test(settings.nonce))
  ) {
    throw new UIError('INVALID_OPTIONS', 'Invalid device, zIndex, resource timeout or nonce');
  }
  const handles = new Set<DisplayHandle>();
  let destroyed = false;
  return {
    show(input, callbacks = {}, presentation = {}) {
      let config: NormalizedConfig;
      let strategy: DisplayStrategy;
      try {
        if (destroyed) throw new UIError('DESTROYED', 'This UI instance has been destroyed');
        if (typeof document === 'undefined' || !document.defaultView)
          throw new UIError('BROWSER_REQUIRED', 'Rendering requires a browser document');
        config = normalizeConfig(input);
        strategy = presentation.strategy ?? 'single';
        if (!['single', 'queue', 'stack'].includes(strategy))
          throw new UIError('INVALID_OPTIONS', 'Invalid display strategy');
      } catch (error) {
        notifyError(callbacks, error);
        throw error;
      }
      const coordinator = getDisplayCoordinator(document);
      const actionHandlers = callbacks.actionHandlers && { ...callbacks.actionHandlers };
      const entry = display(
        document,
        config,
        settings,
        { ...callbacks, actionHandlers },
        coordinator,
        () => {
          handles.delete(entry.handle);
          coordinator.remove(entry);
        },
      );
      handles.add(entry.handle);
      coordinator.add(entry, strategy);
      return entry.handle;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const handle of [...handles]) handle.close('destroyed');
    },
  };
}

let sharedUI: ContentUI | undefined;

/** Shared renderer with default options. Close an individual display through its handle. */
export const contentUI = Object.freeze<Pick<ContentUI, 'show'>>({
  show(config, callbacks, options) {
    sharedUI ??= createContentUI();
    return sharedUI.show(config, callbacks, options);
  },
});
