import type { ActionEvent, CloseReason, NormalizedConfig, UIOptions } from '../types.js';
import { createImageFallback } from './image-fallback.js';
import { createInteractionFeedback, INTERACTION_CSS } from './interaction.js';
import {
  buttonStyles,
  closeIcon,
  closeStyles,
  getButtonSlot,
  setStyles,
  viewport,
  widthStyles,
} from './shared.js';

export interface RenderedUI {
  node: HTMLElement;
  focusRoot: HTMLElement;
  updateViewport(): void;
  setPending(event?: Pick<ActionEvent, 'source' | 'elementId'>): void;
  dispose(): void;
}

function createLoadingPanel(doc: Document): HTMLElement {
  const panel = doc.createElement('div');
  panel.className = 'loading-panel';
  panel.setAttribute('role', 'status');
  panel.setAttribute('aria-label', 'Loading');
  return panel;
}

export function renderStructured(
  doc: Document,
  config: NormalizedConfig,
  options: UIOptions,
  image: HTMLImageElement | undefined,
  onAction: (event: ActionEvent) => void,
  close: (reason: CloseReason) => void,
  loading = false,
  htmlBody?: HTMLElement,
): RenderedUI {
  const sheet = config.template.id.startsWith('bottom_sheet');
  const text = config.template.id.endsWith('_image_text');
  const node = doc.createElement('div');
  node.className = 'surface';
  const backdrop = doc.createElement('div');
  backdrop.className = 'backdrop';
  setStyles(backdrop, {
    background: config.styles.overlay.color,
    opacity: String(config.styles.overlay.opacity),
  });
  const stage = doc.createElement('div');
  stage.className = 'stage';
  const card = doc.createElement('article');
  card.className = 'card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', config.data.title || options.labels?.dialog || 'Message');
  card.tabIndex = -1;
  card.style.backgroundColor = config.styles.container.backgroundColor;
  const dismiss = doc.createElement('button');
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', options.labels?.close || 'Close');
  dismiss.setAttribute('data-ui-close', '');
  dismiss.dataset.uiInteractive = 'close';
  setStyles(dismiss, closeStyles(config));
  dismiss.append(closeIcon(doc));
  dismiss.addEventListener('click', () => close('close_button'));
  if (htmlBody) card.append(htmlBody);
  else card.append(dismiss);
  let imageFrame: HTMLDivElement | undefined;
  if (config.data.image) {
    const frame = doc.createElement('div');
    imageFrame = frame;
    frame.className = 'image-frame';
    const ratio = config.styles.image.aspectRatio;
    if (ratio !== 'auto') frame.style.aspectRatio = ratio;
    const media = loading ? createLoadingPanel(doc) : image || createImageFallback(doc);
    media.classList.add('message-image');
    media.style.height = ratio === 'auto' ? 'auto' : '100%';
    if (image) image.alt = config.data.image.alt;
    const action = config.data.image.action;
    if (action.type !== 'NONE' && !loading) {
      const imageButton = doc.createElement('button');
      imageButton.type = 'button';
      imageButton.className = 'image-button';
      imageButton.dataset.uiInteractive = 'image';
      imageButton.setAttribute(
        'aria-label',
        config.data.image.alt || options.labels?.dialog || 'Message',
      );
      imageButton.addEventListener('click', () =>
        onAction({ source: 'image', elementId: 'image', action }),
      );
      imageButton.append(media);
      frame.append(imageButton);
    } else frame.append(media);
    card.append(frame);
  } else if (loading) card.append(createLoadingPanel(doc));
  const hasText = text && Boolean(config.data.title || config.data.body);
  if (hasText) {
    const content = doc.createElement('div');
    content.className = 'text-content';
    for (const key of ['title', 'body'] as const) {
      if (!config.data[key]) continue;
      const element = doc.createElement(key === 'title' ? 'h2' : 'p');
      element.className = key;
      element.textContent = config.data[key];
      const style = config.styles[key];
      setStyles(element, {
        color: style.color,
        'font-size': `${style.fontSize}px`,
        'text-align': style.align,
      });
      content.append(element);
    }
    card.append(content);
  }
  if (config.data.buttons.length) {
    const group = doc.createElement('div');
    group.className = 'buttons';
    const horizontal = config.styles.buttonGroup.direction === 'horizontal';
    group.style.flexDirection = horizontal ? 'row' : 'column';
    group.style.alignItems = horizontal ? 'center' : 'stretch';
    if (hasText) group.style.paddingTop = '0';
    for (const [index, button] of config.data.buttons.entries()) {
      const element = doc.createElement('button');
      element.type = 'button';
      element.disabled = loading;
      element.className = 'business-button';
      element.textContent = button.text;
      element.dataset.uiButton = button.id;
      element.dataset.uiInteractive = 'button';
      setStyles(element, buttonStyles(config.styles.buttons[button.id]));
      const buttonSlot = getButtonSlot(config.data.buttons, index);
      element.addEventListener('click', () =>
        onAction({ source: 'button', elementId: button.id, buttonSlot, action: button.action }),
      );
      group.append(element);
    }
    card.append(group);
  }
  stage.addEventListener('click', (event) => {
    if (event.target === stage && config.behavior.closeOnOverlayClick) close('overlay');
  });
  stage.append(card);
  node.append(backdrop, stage);
  const updateViewport = () => {
    const { mobile, landscape } = viewport(doc, options);
    setStyles(card, widthStyles(config, mobile, landscape));
    const radius = `${config.styles.container.cornerRadius}px`;
    const corners = sheet && mobile ? `${radius} ${radius} 0 0` : radius;
    card.style.borderRadius = corners;
    // Clip the composed image and background once to avoid a light fringe at the rounded edge.
    card.style.clipPath = `inset(0 round ${corners})`;
    stage.style.alignItems = sheet ? 'safe flex-end' : 'safe center';
    stage.style.justifyContent =
      sheet && !mobile
        ? `flex-${config.styles.bottomSheet.desktopPosition === 'left' ? 'start' : 'end'}`
        : 'center';
    stage.style.padding = sheet ? (mobile ? '0' : '24px') : '16px 0';
    if (imageFrame) {
      imageFrame.style.transform = 'none';
      const { width, height } = imageFrame.getBoundingClientRect();
      if (width > 0 && height > 0) {
        // Keep image sampling outside the final clip by one device pixel.
        // Cap overscan for extremely thin images with an auto aspect ratio.
        const pixelRatio = doc.defaultView!.devicePixelRatio || 1;
        const scale = Math.min(1.01, 1 + 2 / (Math.min(width, height) * pixelRatio));
        imageFrame.style.transform = `scale(${scale})`;
      }
    }
  };
  updateViewport();
  const setPending = createInteractionFeedback(node);
  return {
    node,
    focusRoot: card,
    updateViewport,
    setPending,
    dispose() {
      setPending();
    },
  };
}

export const ROOT_CSS = `
:host { all: initial; color-scheme: light; font-family: Arial, sans-serif; font-size: 16px; line-height: 1.5; }
*, *::before, *::after { box-sizing: border-box; }
.surface, .backdrop, .stage { position: absolute; inset: 0; }
.stage { display: flex; overflow: auto; overscroll-behavior: contain; }
/* Composite image and background before clipping, including fractional-pixel edges. */
.card { position: relative; flex: none; overflow-wrap: anywhere; filter: opacity(1); }
button { font-family: inherit; cursor: pointer; }
.card:focus { outline: none; }
button:focus-visible { outline: 2px solid #4B5CFF; outline-offset: -2px; }
.image-frame { width: 100%; overflow: hidden; }
.message-image { display: block; width: 100%; object-fit: cover; }
.image-button { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: transparent; }
.loading-panel { display: grid; place-items: center; min-height: 120px; background: #EEF2F8; }
.loading-panel.message-image { aspect-ratio: 16 / 9; min-height: 0; }
.loading-panel::before { content: ''; width: 28px; height: 28px; border: 3px solid #CBD5E1; border-top-color: #475569; border-radius: 50%; animation: td-ui-spin .8s linear infinite; }
@keyframes td-ui-spin { to { transform: rotate(360deg); } }
button:disabled { cursor: default; }
.business-button:disabled { opacity: .6; }
.text-content, .buttons { position: relative; background-color: inherit; }
.text-content { padding: 28px 16px 20px; }
.title { margin: 0; font-weight: 600; line-height: 1.4; white-space: pre-wrap; }
.body { margin: 8px 0 0; line-height: 1.5; white-space: pre-wrap; }
.buttons { display: flex; gap: 16px; padding: 20px 24px 16px; }
.business-button { display: flex; flex: 1; align-items: center; justify-content: center; min-width: 0; padding: 10px 12px; line-height: 1.5; white-space: pre-wrap; }
iframe { display: block; width: 100%; height: 100%; border: 0; }
.html-body { overflow: hidden; overflow: clip; max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px); }
.html-body iframe { height: calc(100vh - 32px); height: calc(100dvh - 32px); }
@media (prefers-reduced-motion: reduce) {
  * { scroll-behavior: auto !important; }
  .loading-panel::before { animation: none; }
}
${INTERACTION_CSS}
`;
