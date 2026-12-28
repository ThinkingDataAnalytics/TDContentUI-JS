import { UIError } from '../protocol.js';
import type { ActionEvent, CloseReason, NormalizedConfig, UIOptions } from '../types.js';
import { renderStructured, type RenderedUI } from './structured.js';
import { createImageFallback } from './image-fallback.js';
import { INTERACTION_CSS } from './interaction.js';
import { closeIcon, closeStyles, setStyles, viewport, widthStyles } from './shared.js';

const READY_MESSAGE_GRACE_MS = 250;
const DOCUMENT_CHECK_INTERVAL_MS = 1000;
const DOCUMENT_CHECK_TIMEOUT_MS = 1000;

/** Runs only inside the sandbox. Keep all dependencies local so it can be serialized. */
function htmlBootstrap(
  channel: string,
  documentToken: string,
  settings: {
    width: number;
    portrait: number;
    landscape: number;
    overlayClose: boolean;
    embedded: boolean;
    imageTimeoutMs: number;
    fallbackImage: string;
  },
  createFallback: typeof createImageFallback,
): void {
  document.currentScript?.remove();
  const hostWindow = parent;
  const postToHost = hostWindow.postMessage.bind(hostWindow);
  const send = (payload: object) => postToHost({ ...payload, channel }, '*');
  const documentId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  const getContainer = () => document.querySelector<HTMLElement>('[data-inapp-container]')!;
  const update = (mobile: boolean, landscape: boolean) => {
    const container = getContainer();
    container.style.setProperty(
      'width',
      mobile ? `${landscape ? settings.landscape : settings.portrait}%` : `${settings.width}px`,
      'important',
    );
    container.style.setProperty('max-width', mobile ? '100%' : '70%', 'important');
  };
  const close = () => send({ type: 'close', reason: 'close_button' });
  Object.defineProperty(window, 'AEInAppBridge', {
    value: Object.freeze({ close }),
    configurable: false,
    writable: false,
  });
  window.addEventListener('message', (event) => {
    if (event.source !== hostWindow || !event.data || event.data.channel !== channel) return;
    if (event.data.type === 'viewport' && !settings.embedded)
      update(event.data.mobile === true, event.data.landscape === true);
    if (event.data.type === 'check_document') {
      send({ type: 'document_active', documentToken, documentId, checkId: event.data.checkId });
    }
    if (event.data.type === 'focus') {
      // Enter the dialog without giving an iframe's first button an automatic focus ring.
      getContainer().focus({ preventScroll: true });
    }
  });
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest('[data-inapp-close],[data-inapp-control]');
      if (control) {
        if (control.matches('[data-inapp-control]')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (
          !control.matches(':disabled,[aria-disabled="true"]') &&
          getComputedStyle(control).display !== 'none'
        )
          close();
      } else if (
        target === document.querySelector('[data-ui-html-host]') &&
        settings.overlayClose
      ) {
        send({ type: 'close', reason: 'overlay' });
      }
    },
    true,
  );
  document.addEventListener('submit', (event) => event.preventDefault(), true);
  document.addEventListener(
    'keydown',
    (event) => {
      const container = getContainer();
      if (event.key === 'Escape') {
        event.preventDefault();
        send({ type: 'close', reason: 'escape' });
      }
      if (event.key !== 'Tab') return;
      const elements = Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      const first = elements[0],
        last = elements[elements.length - 1];
      if (!first) {
        event.preventDefault();
        if (settings.embedded)
          send({ type: 'focus_footer', documentToken, backward: event.shiftKey });
        else container.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === container)
      ) {
        event.preventDefault();
        if (settings.embedded) send({ type: 'focus_footer', documentToken, backward: true });
        else last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        if (settings.embedded) send({ type: 'focus_footer', documentToken, backward: false });
        else first.focus();
      }
    },
    true,
  );
  const replaceImage = (image: HTMLImageElement, timedOut: boolean) => {
    if (image.getAttribute('src') === settings.fallbackImage) return;
    image
      .closest('picture')
      ?.querySelectorAll('source')
      .forEach((source) => {
        source.removeAttribute('srcset');
      });
    image.removeAttribute('srcset');
    image.removeAttribute('sizes');
    image.setAttribute('data-ui-image-fallback', '');
    image.alt = 'Image unavailable';
    image.src = settings.fallbackImage;
    send({ type: 'image_fallback', timedOut });
  };
  document.addEventListener(
    'error',
    (event) => {
      if (!(event.target instanceof HTMLImageElement)) return;
      const image = event.target;
      if (image.getAttribute('src') !== settings.fallbackImage) {
        replaceImage(image, false);
        return;
      }
      // The host CSP can also block the built-in data URL.
      const fallback = createFallback(document);
      for (const key of ['id', 'class', 'width', 'height', 'style']) {
        const value = image.getAttribute(key);
        if (value !== null) fallback.setAttribute(key, value);
      }
      image.replaceWith(fallback);
    },
    true,
  );
  document.addEventListener(
    'load',
    (event) => {
      if (
        event.target instanceof HTMLImageElement &&
        event.target.getAttribute('src') !== settings.fallbackImage
      ) {
        event.target.removeAttribute('data-ui-image-fallback');
      }
    },
    true,
  );
  let ready = false;
  let imageTimer = 0;
  const finish = () => {
    if (ready) return;
    ready = true;
    window.clearTimeout(imageTimer);
    for (const image of Array.from(document.images)) {
      if (image.complete ? image.naturalWidth === 0 : image.loading !== 'lazy') {
        replaceImage(image, !image.complete);
      }
    }
    if (settings.embedded) {
      const host = document.querySelector<HTMLElement>('[data-ui-html-host]')!;
      const resize = () =>
        send({ type: 'resize_content', documentToken, height: host.offsetHeight });
      if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(host);
      else {
        new MutationObserver(resize).observe(host, {
          attributes: true,
          childList: true,
          subtree: true,
        });
        window.addEventListener('resize', resize);
        window.addEventListener('load', resize, true);
      }
      resize();
    }
    send({ type: 'ready', documentToken, documentId });
  };
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      send({ type: 'booted' });
      imageTimer = window.setTimeout(finish, settings.imageTimeoutMs);
    },
    { once: true },
  );
  // Let template scripts finish their load handlers before measuring the content.
  window.addEventListener('load', () => window.setTimeout(finish, 0), { once: true });
}

export function renderHtml(
  doc: Document,
  config: NormalizedConfig,
  options: UIOptions,
  signal: AbortSignal,
  onAction: (event: ActionEvent) => void,
  close: (reason: CloseReason) => void,
  onError: (error: Error) => void,
  onFatalError: (error: Error) => void,
): RenderedUI & { ready: Promise<void>; focus(): void } {
  const view = doc.defaultView!;
  const embedded = config.data.buttons.length > 0;
  const resourceTimeoutMs = options.resourceTimeoutMs!;
  const parsed = new view.DOMParser().parseFromString(config.data.html!, 'text/html');
  if (parsed.querySelector('iframe,object,embed,base,meta[http-equiv="refresh" i],script[src]')) {
    throw new UIError(
      'UNSAFE_HTML',
      'Nested frames, external scripts, base and refresh elements are not supported',
    );
  }
  let container = parsed.querySelector<HTMLElement>('[data-inapp-container],[role="dialog"],.card');
  if (!container) {
    container = parsed.createElement('article');
    while (parsed.body.firstChild) container.append(parsed.body.firstChild);
    parsed.body.append(container);
  }
  container.setAttribute('data-inapp-container', '');
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  if (!container.hasAttribute('aria-label') && !container.hasAttribute('aria-labelledby'))
    container.setAttribute('aria-label', options.labels?.dialog || 'Message');
  container.tabIndex = -1;
  const host = container.parentElement?.closest<HTMLElement>('.overlay') || parsed.body;
  host.setAttribute('data-ui-html-host', '');
  setStyles(
    host,
    {
      position: embedded ? 'relative' : 'fixed',
      inset: '0',
      display: 'flex',
      'align-items': embedded ? 'flex-start' : 'safe center',
      'justify-content': 'center',
      overflow: 'auto',
      padding: embedded ? '0' : '16px 0',
      margin: '0',
      background: 'transparent',
      'box-sizing': 'border-box',
    },
    'important',
  );
  const { mobile, landscape } = viewport(doc, options);
  setStyles(
    container,
    {
      position: 'relative',
      flex: 'none',
      'box-sizing': 'border-box',
      ...(embedded
        ? { width: '100%', 'max-width': '100%' }
        : widthStyles(config, mobile, landscape)),
      'max-height': 'none',
      overflow: 'hidden',
      'overflow-wrap': 'anywhere',
      'border-radius': `${config.styles.container.cornerRadius}px`,
      'background-color': config.styles.container.backgroundColor,
    },
    'important',
  );
  let closes = Array.from(parsed.querySelectorAll<HTMLElement>('[data-inapp-close]'));
  if (!closes.length && config.behavior.showCloseButton) {
    const element = parsed.createElement('button');
    element.setAttribute('data-inapp-close', '');
    container.append(element);
    closes = [element];
  }
  for (const element of closes) {
    element.dataset.uiInteractive = 'close';
    element.setAttribute('type', 'button');
    element.setAttribute('aria-label', options.labels?.close || 'Close');
    element.replaceChildren(closeIcon(parsed));
    setStyles(element, closeStyles(config), 'important');
  }
  const style = parsed.createElement('style');
  style.textContent = `html,body{margin:0;background:transparent!important;font-family:Arial,sans-serif}[data-ui-html-host]::before{content:''!important;position:fixed!important;inset:0!important;background:${config.styles.overlay.color}!important;opacity:${config.styles.overlay.opacity}!important;pointer-events:none!important}[data-inapp-container]:focus{outline:none!important}[data-inapp-close] svg{display:block!important;flex:none!important;width:16px!important;height:16px!important;transform:none!important;margin:0!important}`;
  if (embedded) style.textContent += '\n[data-ui-html-host]::before { display: none !important; }';
  style.textContent += INTERACTION_CSS;
  style.textContent += '\n[data-ui-image-fallback] { max-width: 100%; }';
  parsed.head.append(style);
  const randomToken = () =>
    Array.from(view.crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join(
      '-',
    );
  const channel = `td-ui-${randomToken()}`;
  const documentToken = randomToken();
  const policy = parsed.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  const scripts = options.nonce ? `'nonce-${options.nonce}'` : "'unsafe-inline'";
  policy.content = `default-src 'none'; script-src ${scripts}; style-src 'unsafe-inline'; img-src https: http: data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const referrer = parsed.createElement('meta');
  referrer.name = 'referrer';
  referrer.content = 'no-referrer';
  const bootstrap = parsed.createElement('script');
  bootstrap.textContent = `(${htmlBootstrap.toString()})(${JSON.stringify(channel)},${JSON.stringify(documentToken)},${JSON.stringify(
    {
      width: config.styles.container.maxWidth,
      portrait: config.styles.container.widthPercent,
      landscape: config.styles.container.landscapeWidthPercent,
      overlayClose: !embedded && config.behavior.closeOnOverlayClick,
      embedded,
      imageTimeoutMs: resourceTimeoutMs,
      fallbackImage:
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(createImageFallback(parsed).outerHTML),
    },
  )},${createImageFallback.toString()});`;
  parsed.head.prepend(bootstrap);
  if (options.nonce)
    for (const element of parsed.querySelectorAll('script,style'))
      element.setAttribute('nonce', options.nonce);
  parsed.head.prepend(policy, referrer);
  const node = doc.createElement('iframe');
  node.title = options.labels?.dialog || 'Message';
  node.setAttribute('sandbox', 'allow-scripts');
  node.referrerPolicy = 'no-referrer';
  // A host Trusted Types policy may reject srcdoc; fail before registering listeners/promises.
  node.srcdoc = `<!doctype html>\n${parsed.documentElement.outerHTML}`;
  let surface: RenderedUI | undefined;
  let htmlBody: HTMLElement | undefined;
  if (embedded) {
    node.tabIndex = 0;
    htmlBody = doc.createElement('div');
    htmlBody.className = 'html-body';
    htmlBody.append(node);
    surface = renderStructured(doc, config, options, undefined, onAction, close, false, htmlBody);
  }
  let resolveReady: () => void, rejectReady: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let settled = false,
    booted = false;
  let initializedDocument: string | undefined;
  let documentCheckId = 0;
  let documentTimer: number | undefined;
  const scheduleDocumentCheck = () => {
    view.clearTimeout(documentTimer);
    const checkId = ++documentCheckId;
    if (!initializedDocument || doc.visibilityState === 'hidden') return;
    // A replacement document can commit without ever firing load on the iframe.
    documentTimer = view.setTimeout(() => {
      documentTimer = view.setTimeout(() => {
        if (doc.visibilityState !== 'hidden')
          onFatalError(new UIError('HTML_DOCUMENT_CHANGED', 'The HTML popup document changed'));
      }, DOCUMENT_CHECK_TIMEOUT_MS);
      node.contentWindow?.postMessage({ channel, type: 'check_document', checkId }, '*');
    }, DOCUMENT_CHECK_INTERVAL_MS);
  };
  const failInitialization = () => {
    if (settled) return;
    settled = true;
    rejectReady(new UIError('RESOURCE_TIMEOUT', 'HTML initialization timed out'));
  };
  let readyTimer = view.setTimeout(failInitialization, resourceTimeoutMs);
  const onMessage = (event: MessageEvent) => {
    if (event.source !== node.contentWindow || !event.data || event.data.channel !== channel)
      return;
    if (event.data.type === 'booted' && !settled && !booted) {
      booted = true;
      view.clearTimeout(readyTimer);
      // Leave time for the iframe to apply its image fallback and send ready.
      readyTimer = view.setTimeout(failInitialization, resourceTimeoutMs + READY_MESSAGE_GRACE_MS);
    }
    if (
      event.data.type === 'ready' &&
      !settled &&
      event.data.documentToken === documentToken &&
      typeof event.data.documentId === 'string'
    ) {
      settled = true;
      initializedDocument = event.data.documentId;
      view.clearTimeout(readyTimer);
      resolveReady();
      scheduleDocumentCheck();
    }
    if (
      event.data.type === 'document_active' &&
      initializedDocument &&
      event.data.documentToken === documentToken &&
      event.data.documentId === initializedDocument &&
      event.data.checkId === documentCheckId
    )
      scheduleDocumentCheck();
    if (event.data.type === 'image_fallback') {
      const timedOut = event.data.timedOut === true;
      onError(
        new UIError(
          timedOut ? 'RESOURCE_TIMEOUT' : 'RESOURCE_ERROR',
          timedOut ? 'HTML image loading timed out' : 'HTML image failed to load',
        ),
      );
    }
    if (
      event.data.type === 'close' &&
      ['close_button', 'overlay', 'escape'].includes(event.data.reason)
    )
      close(event.data.reason);
    if (
      htmlBody &&
      event.data.type === 'resize_content' &&
      event.data.documentToken === documentToken
    ) {
      // Size the visible body without changing the viewport used by the template's vh units.
      const height = event.data.height;
      if (Number.isFinite(height) && height >= 0)
        htmlBody.style.height = `${Math.max(1, height)}px`;
    }
    if (
      surface &&
      initializedDocument &&
      event.data.type === 'focus_footer' &&
      event.data.documentToken === documentToken
    ) {
      const buttons = surface.focusRoot.querySelectorAll<HTMLButtonElement>('[data-ui-button]');
      const button = event.data.backward ? buttons[buttons.length - 1] : buttons[0];
      button?.focus({ preventScroll: true });
    }
  };
  view.addEventListener('message', onMessage);
  doc.addEventListener('visibilitychange', scheduleDocumentCheck);
  const abort = () => {
    view.clearTimeout(readyTimer);
    view.clearTimeout(documentTimer);
    if (!settled) {
      settled = true;
      rejectReady(new UIError('CANCELLED', 'Display cancelled'));
    }
  };
  signal.addEventListener('abort', abort, { once: true });
  return {
    node: surface?.node ?? node,
    focusRoot: surface?.focusRoot ?? node,
    ready,
    focus() {
      node.focus({ preventScroll: true });
      node.contentWindow?.postMessage({ channel, type: 'focus' }, '*');
    },
    updateViewport() {
      if (surface) {
        surface.updateViewport();
        return;
      }
      const screen = viewport(doc, options);
      node.contentWindow?.postMessage({ channel, type: 'viewport', ...screen }, '*');
    },
    setPending(target) {
      surface?.setPending(target);
    },
    dispose() {
      surface?.dispose();
      view.removeEventListener('message', onMessage);
      doc.removeEventListener('visibilitychange', scheduleDocumentCheck);
      signal.removeEventListener('abort', abort);
      abort();
    },
  };
}
