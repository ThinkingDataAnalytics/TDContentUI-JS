import type { ButtonStyle, NormalizedConfig, UIButton, UIOptions } from '../types.js';

export const CLOSE_PATH =
  'M12 10.586l6.95-6.95 1.414 1.414-6.95 6.95 6.95 6.95-1.414 1.414-6.95-6.95-6.95 6.95-1.414-1.414 6.95-6.95-6.95-6.95L5.05 3.636l6.95 6.95z';

export function closeBackground(config: NormalizedConfig): string {
  const close = config.styles.closeButton;
  return (
    close.backgroundColor +
    Math.round(close.backgroundOpacity * 255)
      .toString(16)
      .padStart(2, '0')
  );
}
export function setStyles(
  element: HTMLElement,
  properties: Record<string, string>,
  priority = '',
): void {
  for (const [key, value] of Object.entries(properties))
    element.style.setProperty(key, value, priority);
}
export function getButtonSlot(buttons: readonly Pick<UIButton, 'id'>[], index: number): 1 | 2 {
  if (buttons.every(({ id }) => id === 'primary' || id === 'secondary')) {
    return buttons[index].id === 'secondary' ? 2 : 1;
  }
  return index === 0 ? 1 : 2;
}
export function buttonStyles(style: ButtonStyle): Record<string, string> {
  return {
    color: style.textColor,
    'background-color': style.backgroundColor,
    'border-color': style.borderColor,
    'border-width': `${style.borderWidth}px`,
    'border-style': 'solid',
    'border-radius': `${style.cornerRadius}px`,
    'font-size': `${style.fontSize}px`,
    'padding-top': `${style.paddingVertical}px`,
    'padding-bottom': `${style.paddingVertical}px`,
  };
}
export function closeIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', CLOSE_PATH);
  svg.append(path);
  return svg;
}
export function closeStyles(config: NormalizedConfig): Record<string, string> {
  return {
    position: 'absolute',
    top: '4px',
    right: '4px',
    left: 'auto',
    bottom: 'auto',
    display: config.behavior.showCloseButton ? 'flex' : 'none',
    'align-items': 'center',
    'justify-content': 'center',
    'box-sizing': 'border-box',
    width: '24px',
    height: '24px',
    'min-width': '0',
    'min-height': '0',
    'max-width': 'none',
    'max-height': 'none',
    padding: '0',
    margin: '0',
    border: '0',
    'border-radius': '50%',
    transform: 'none',
    cursor: 'pointer',
    background: closeBackground(config),
    color: config.styles.closeButton.color,
    'z-index': '1',
  };
}
export function viewport(
  doc: Document,
  options: UIOptions,
): { mobile: boolean; landscape: boolean } {
  const view = doc.defaultView!;
  const landscape = view.innerWidth > view.innerHeight;
  const navigator = view.navigator as Navigator & { userAgentData?: { mobile: boolean } };
  const mobileLandscape =
    landscape &&
    (navigator.userAgentData?.mobile === true ||
      /\b(?:iPhone|iPod)\b|\bAndroid\b.*\bMobile\b/i.test(navigator.userAgent));
  return {
    mobile:
      options.device === 'mobile' ||
      (options.device !== 'desktop' && (view.innerWidth <= 600 || mobileLandscape)),
    landscape,
  };
}
export function widthStyles(
  config: NormalizedConfig,
  mobile: boolean,
  landscape: boolean,
): Record<string, string> {
  return {
    width: mobile
      ? `${landscape ? config.styles.container.landscapeWidthPercent : config.styles.container.widthPercent}%`
      : `${config.styles.container.maxWidth}px`,
    'max-width': mobile ? '100%' : '70%',
  };
}
