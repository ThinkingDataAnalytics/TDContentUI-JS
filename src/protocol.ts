import { TEMPLATE_IDS } from './types.js';
import type { Action, ButtonStyle, NormalizedConfig, TemplateId, UIStyles } from './types.js';

export class UIError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly path = '',
  ) {
    super(path ? `${path}: ${message}` : message);
    this.name = 'UIError';
  }
}
export function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new UIError('INVALID_CONFIG', 'Expected an object', path);
  }
  return value as Record<string, unknown>;
}
function string(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new UIError('INVALID_CONFIG', 'Expected a string', path);
  return value;
}
function choice<T extends string>(value: unknown, choices: readonly T[], path: string): T {
  if (!choices.includes(value as T)) throw new UIError('INVALID_CONFIG', 'Unsupported value', path);
  return value as T;
}
function number(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new UIError('INVALID_CONFIG', `Expected a number in ${min}–${max}`, path);
  }
  return value;
}
function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new UIError('INVALID_CONFIG', 'Expected a boolean', path);
  return value;
}
function color(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^#[a-f\d]{6}$/i.test(value)) {
    throw new UIError('INVALID_CONFIG', 'Expected a six-digit hex color', path);
  }
  return value;
}
export function webUrl(value: unknown, path: string): string {
  const target = string(value, path);
  try {
    // The URL parser repairs missing or extra slashes. Require an explicit scheme and host.
    if (!/^https?:\/\/[^/?#]/i.test(target) || /[\s<>\\]/.test(target) || /\$[[(]/.test(target))
      throw new Error();
    new URL(target);
    return target;
  } catch {
    throw new UIError('INVALID_URL', 'Expected an absolute HTTP(S) URL', path);
  }
}

function imageUrl(value: unknown): string {
  const path = 'data.image.url';
  if (typeof value !== 'string') return '';
  const input = value.trim();
  const wrapped = /^!?\[[^\]\r\n]*\]\(\s*(?:<([^\s<>]+)>|([^\s<>]+))\s*\)$/.exec(input);
  const target = wrapped ? (wrapped[1] ?? wrapped[2]).replace(/\\([&()])/g, '$1') : input;
  try {
    return webUrl(target, path);
  } catch {
    // Keep the image slot but never request an invalid resource.
    return '';
  }
}

function parseAction(value: unknown, path: string, image = false): Action {
  const input = record(value, path);
  const type = choice(
    input.type,
    ['NONE', 'DISMISS', 'SUPPRESS_TODAY', 'WEB_URL', 'DEEP_LINK'],
    `${path}.type`,
  );
  if ((!image && type === 'NONE') || (image && type === 'SUPPRESS_TODAY')) {
    throw new UIError('INVALID_ACTION', 'Action is not valid for this element', path);
  }
  if (type === 'WEB_URL' || type === 'DEEP_LINK') {
    const target = string(input.target, `${path}.target`);
    if (type === 'WEB_URL') webUrl(target, `${path}.target`);
    else if (
      !/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(target) ||
      /^(javascript|data|file|intent|https?):/i.test(target) ||
      /\$[[(]/.test(target)
    ) {
      throw new UIError('INVALID_URL', 'Invalid deep link', `${path}.target`);
    }
    return {
      type,
      target,
      dismiss: input.dismiss === undefined ? true : bool(input.dismiss, `${path}.dismiss`),
    };
  }
  return { type };
}

export function createDefaultStyles(id: TemplateId): UIStyles {
  choice(id, TEMPLATE_IDS, 'template.id');
  const sheet = id.startsWith('bottom_sheet');
  const image = id.endsWith('_image');
  const primary: ButtonStyle = {
    textColor: '#FFFFFF',
    backgroundColor: '#4B5CFF',
    borderColor: '#4B5CFF',
    borderWidth: 1,
    cornerRadius: 8,
    fontSize: 14,
    paddingVertical: 10,
  };
  return {
    container: {
      backgroundColor: '#FFFFFF',
      cornerRadius: 12,
      widthPercent: sheet ? 100 : 70,
      landscapeWidthPercent: 50,
      maxWidth: 500,
    },
    image: { aspectRatio: sheet ? (image ? '3/2' : '16/9') : image ? '1/1' : '2/1', fit: 'cover' },
    bottomSheet: { desktopPosition: 'right' },
    title: { color: '#20232B', fontSize: 18, align: sheet && !image ? 'left' : 'center' },
    body: { color: '#6B7280', fontSize: 14, align: sheet && !image ? 'left' : 'center' },
    buttonGroup: { direction: id === 'modal_image' ? 'vertical' : 'horizontal' },
    buttons: {
      primary,
      secondary: { ...primary, textColor: '#4B5CFF', backgroundColor: '#FFFFFF' },
    },
    closeButton: { color: '#23252B', backgroundColor: '#FFFFFF', backgroundOpacity: 0.9 },
    overlay: { color: '#000000', opacity: sheet ? 0.55 : 0.7 },
  };
}

function parseStyles(value: unknown, id: TemplateId): UIStyles {
  const defaults = createDefaultStyles(id);
  const input = value === undefined ? {} : record(value, 'styles');
  const group = <Key extends Exclude<keyof UIStyles, 'buttons'>>(key: Key): UIStyles[Key] => ({
    ...defaults[key],
    ...(input[key] === undefined ? {} : record(input[key], `styles.${key}`)),
  });
  const c = group('container'),
    i = group('image'),
    s = group('bottomSheet');
  const t = group('title'),
    b = group('body'),
    g = group('buttonGroup');
  const x = group('closeButton'),
    o = group('overlay');
  color(c.backgroundColor, 'styles.container.backgroundColor');
  number(c.cornerRadius, 0, 100, 'styles.container.cornerRadius');
  number(c.widthPercent, 1, 100, 'styles.container.widthPercent');
  number(c.landscapeWidthPercent, 1, 100, 'styles.container.landscapeWidthPercent');
  number(c.maxWidth, 100, 1200, 'styles.container.maxWidth');
  const ratios = ['1/1', '2/1', '3/4', 'auto'];
  if (id === 'html') ratios.push('3/2', '16/9');
  else if (id.startsWith('bottom_sheet')) ratios.push(id.endsWith('_image') ? '3/2' : '16/9');
  choice(i.aspectRatio, ratios, 'styles.image.aspectRatio');
  choice(i.fit, ['cover'], 'styles.image.fit');
  choice(s.desktopPosition, ['left', 'right'], 'styles.bottomSheet.desktopPosition');
  for (const [key, style] of [
    ['title', t],
    ['body', b],
  ] as const) {
    color(style.color, `styles.${key}.color`);
    number(style.fontSize, 8, 72, `styles.${key}.fontSize`);
    choice(style.align, ['left', 'center', 'right'], `styles.${key}.align`);
  }
  choice(g.direction, ['horizontal', 'vertical'], 'styles.buttonGroup.direction');
  color(x.color, 'styles.closeButton.color');
  color(x.backgroundColor, 'styles.closeButton.backgroundColor');
  number(x.backgroundOpacity, 0, 1, 'styles.closeButton.backgroundOpacity');
  color(o.color, 'styles.overlay.color');
  number(o.opacity, 0, 1, 'styles.overlay.opacity');
  const buttons: UIStyles['buttons'] = Object.create(null);
  const overrides = input.buttons === undefined ? {} : record(input.buttons, 'styles.buttons');
  for (const key of new Set([...Object.keys(defaults.buttons), ...Object.keys(overrides)])) {
    const override = Object.prototype.hasOwnProperty.call(overrides, key)
      ? record(overrides[key], `styles.buttons.${key}`)
      : {};
    const style = {
      ...defaults.buttons[key === 'secondary' ? 'secondary' : 'primary'],
      ...override,
    };
    for (const property of ['textColor', 'backgroundColor', 'borderColor'] as const)
      color(style[property], `styles.buttons.${key}.${property}`);
    number(style.borderWidth, 0, 20, `styles.buttons.${key}.borderWidth`);
    number(style.cornerRadius, 0, 100, `styles.buttons.${key}.cornerRadius`);
    number(style.fontSize, 8, 72, `styles.buttons.${key}.fontSize`);
    number(style.paddingVertical, 0, 100, `styles.buttons.${key}.paddingVertical`);
    buttons[key] = style;
  }
  return {
    container: c,
    image: i,
    bottomSheet: s,
    title: t,
    body: b,
    buttonGroup: g,
    buttons,
    closeButton: x,
    overlay: o,
  };
}

/** Validate at the public boundary and build a detached snapshot for async rendering. */
export function normalizeConfig(value: unknown): NormalizedConfig {
  const input = record(value, 'config');
  const template = record(input.template, 'template');
  const id = choice(template.id, TEMPLATE_IDS, 'template.id');
  if (template.version !== 1)
    throw new UIError(
      'UNSUPPORTED_VERSION',
      'Only template version 1 is supported',
      'template.version',
    );
  const source = record(input.data, 'data');
  const data: NormalizedConfig['data'] = { buttons: [] };
  if (source.buttons !== undefined) {
    if (!Array.isArray(source.buttons) || source.buttons.length > 2)
      throw new UIError('INVALID_CONFIG', 'At most two buttons are supported', 'data.buttons');
    const ids = new Set<string>();
    data.buttons = source.buttons.map((item, index) => {
      const path = `data.buttons.${index}`,
        button = record(item, path);
      const buttonId = string(button.id, `${path}.id`);
      if (!/^[a-zA-Z][\w-]{0,63}$/.test(buttonId) || ids.has(buttonId))
        throw new UIError('INVALID_CONFIG', 'Button IDs must be unique identifiers', `${path}.id`);
      ids.add(buttonId);
      const text = string(button.text, `${path}.text`);
      if (!text.trim())
        throw new UIError('INVALID_CONFIG', 'Button text is required', `${path}.text`);
      return { id: buttonId, text, action: parseAction(button.action, `${path}.action`) };
    });
  }
  if (id === 'html') {
    data.html = string(source.html, 'data.html');
    if (!data.html.trim() || data.html.length > 200000)
      throw new UIError('INVALID_HTML', 'HTML must contain 1–200000 characters', 'data.html');
  } else {
    if (source.image !== undefined) {
      const image = record(source.image, 'data.image');
      data.image = {
        url: imageUrl(image.url),
        alt: image.alt === undefined ? '' : string(image.alt, 'data.image.alt'),
        action:
          image.action === undefined
            ? { type: 'NONE' }
            : parseAction(image.action, 'data.image.action', true),
      };
    }
    for (const key of ['title', 'body'] as const)
      if (source[key] !== undefined) data[key] = string(source[key], `data.${key}`);
    if (id.endsWith('_image') && !data.image)
      throw new UIError('INVALID_CONFIG', 'Image templates require an image', 'data.image');
    if (
      id.endsWith('_image_text') &&
      !data.image &&
      !data.title?.trim() &&
      !data.body?.trim() &&
      !data.buttons.length
    ) {
      throw new UIError('INVALID_CONFIG', 'Message content is empty', 'data');
    }
  }
  const styles = parseStyles(input.styles, id);
  for (const button of data.buttons)
    if (!styles.buttons[button.id]) styles.buttons[button.id] = { ...styles.buttons.primary };
  const behaviorInput = input.behavior === undefined ? {} : record(input.behavior, 'behavior');
  const behavior = {
    showCloseButton:
      behaviorInput.showCloseButton === undefined
        ? true
        : bool(behaviorInput.showCloseButton, 'behavior.showCloseButton'),
    closeOnOverlayClick:
      behaviorInput.closeOnOverlayClick === undefined
        ? false
        : bool(behaviorInput.closeOnOverlayClick, 'behavior.closeOnOverlayClick'),
    autoCloseSeconds:
      behaviorInput.autoCloseSeconds === undefined
        ? 0
        : number(behaviorInput.autoCloseSeconds, 0, 60, 'behavior.autoCloseSeconds'),
  };
  if (!Number.isInteger(behavior.autoCloseSeconds))
    throw new UIError('INVALID_CONFIG', 'Expected an integer', 'behavior.autoCloseSeconds');
  return { template: { id, version: 1 }, data, styles, behavior };
}
