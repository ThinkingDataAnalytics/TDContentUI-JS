import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import {
  contentUI,
  createContentUI,
  createDefaultStyles,
  getSDKVersion,
  TEMPLATE_IDS,
} from '../dist/td-content-ui.js';
import { normalizeConfig } from '../.build/protocol.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const image = { url: 'https://example.com/image.png', alt: '图片', action: { type: 'NONE' } };
function config(id = 'modal_image') {
  return {
    template: { id, version: 1 },
    data:
      id === 'html'
        ? { html: '<p>Hello</p>', buttons: [] }
        : { image, title: 'Hello', buttons: [] },
  };
}

test('ESM and CJS expose templates and the shared renderer without requiring a browser', () => {
  const cjs = createRequire(import.meta.url)('../dist/td-content-ui.cjs');
  assert.deepEqual(cjs.TEMPLATE_IDS, TEMPLATE_IDS);
  assert.equal(getSDKVersion(), version);
  assert.equal(cjs.getSDKVersion(), version);
  assert.equal('adaptInAppMessage' in cjs, false);
  assert.throws(() => cjs.contentUI.show({}), { code: 'BROWSER_REQUIRED' });
  assert.throws(() => contentUI.show({}), { code: 'BROWSER_REQUIRED' });
  const ui = createContentUI();
  assert.throws(() => ui.show({}), { code: 'BROWSER_REQUIRED' });
  ui.destroy();
});

test('AMD exposes templates and the shared renderer through define', () => {
  const exports = {};
  const define = (dependencies, factory) => {
    assert.deepEqual(Array.from(dependencies), ['exports']);
    factory(exports);
  };
  define.amd = {};
  const source = readFileSync(new URL('../dist/td-content-ui.amd.js', import.meta.url), 'utf8');
  runInNewContext(source, { define });

  assert.deepEqual(Array.from(exports.TEMPLATE_IDS), TEMPLATE_IDS);
  assert.equal(exports.getSDKVersion(), version);
  assert.equal(typeof exports.createContentUI, 'function');
  assert.throws(() => exports.contentUI.show({}), { code: 'BROWSER_REQUIRED' });
});

test('UI configuration requires an object and a supported template id', () => {
  const source = config('modal_image_text');
  source.data.body = '你好 "朋友"\nC:\\files\\image.png';
  assert.equal(normalizeConfig(source).data.body, source.data.body);
  assert.throws(() => normalizeConfig(JSON.stringify(source)), { path: 'config' });
  assert.throws(() => normalizeConfig(config('image_text')), { path: 'template.id' });
});

test('UIConfig ignores unknown top-level fields and rejects missing required fields', () => {
  const source = config('modal_image_text');
  assert.deepEqual(
    normalizeConfig({ ...source, display: null, layout: 'bottom_sheet' }),
    normalizeConfig(source),
  );
  for (const [input, path] of [
    [{ data: source.data, layout: 'modal' }, 'template'],
    [{ template: source.template, content: source.data }, 'data'],
    [{ ...source, template: { version: 1 } }, 'template.id'],
    [{ ...source, template: { id: 'modal_image_text' } }, 'template.version'],
  ]) {
    assert.throws(() => normalizeConfig(input), { path });
  }
});

test('HTML requires markup and validates optional native buttons', () => {
  const source = config('html');
  source.data.buttons = [{ id: 'primary', text: 'Close', action: { type: 'DISMISS' } }];
  assert.deepEqual(normalizeConfig(source).data, source.data);
  source.data.buttons[0].id = '3';
  assert.throws(() => normalizeConfig(source), { path: 'data.buttons.0.id' });
  assert.throws(() => normalizeConfig({ ...source, data: {} }), {
    code: 'INVALID_CONFIG',
    path: 'data.html',
  });
});

test('whitespace alone does not provide renderable HTML or image-text content', () => {
  const whitespace = ' \t\n ';
  assert.throws(
    () => normalizeConfig({ ...config('html'), data: { html: whitespace, buttons: [] } }),
    { code: 'INVALID_HTML', path: 'data.html' },
  );
  assert.throws(
    () =>
      normalizeConfig({
        ...config('modal_image_text'),
        data: { title: whitespace, body: whitespace, buttons: [] },
      }),
    { code: 'INVALID_CONFIG', path: 'data' },
  );
});

test('normalization preserves custom styles and uses independent defaults', () => {
  const source = config('bottom_sheet_image_text');
  source.styles = createDefaultStyles('bottom_sheet_image_text');
  source.styles.container.maxWidth = 660;
  source.styles.buttons.primary.borderWidth = 0;
  source.styles.buttons.primary.paddingVertical = 0;
  source.styles.closeButton.backgroundOpacity = 0;
  const converted = normalizeConfig(source);
  assert.deepEqual(JSON.parse(JSON.stringify(converted.styles)), source.styles);
  converted.styles.container.maxWidth = 300;
  assert.equal(source.styles.container.maxWidth, 660);
  const partial = normalizeConfig({
    template: { id: 'modal_image', version: 1 },
    data: { image },
    styles: { container: { cornerRadius: 0 } },
  });
  assert.equal(partial.styles.container.cornerRadius, 0);
  assert.equal(partial.styles.container.maxWidth, 500);
  partial.styles.buttons.primary.textColor = '#123456';
  assert.equal(createDefaultStyles('modal_image').buttons.primary.textColor, '#FFFFFF');
});

test('image URLs copied as Markdown use the destination and preserve the query parameters', () => {
  const source = config('modal_image_text');
  const target = 'https://example.com/image.gif?size=large&format=gif';
  for (const url of [
    '  [图片](https://example.com/image.gif?size=large\\&format=gif)  ',
    `![图片](<${target}>)`,
    `\n${target}\t`,
  ]) {
    source.data.image = { ...image, url };
    assert.equal(normalizeConfig(source).data.image.url, target);
    assert.equal(source.data.image.url, url);
  }
});

test('invalid image URLs preserve the image slot without preserving a requestable URL', () => {
  for (const url of [
    'javascript:alert(1)',
    '[https://example.com](javascript:alert(1))',
    '[图片](/relative.png)',
    'https:example.com/image.png',
    '[图片](https:example.com/image.png)',
    'data:text/html,x',
  ]) {
    const broken = config();
    broken.data.image = { ...image, url };
    assert.equal(normalizeConfig(broken).data.image.url, '');
  }
});

test('web actions require the HTTP(S) scheme separator and a host', () => {
  const source = config();
  const action = { type: 'WEB_URL', target: '' };
  source.data.buttons = [{ id: 'primary', text: '打开', action }];
  for (const target of [
    'https:example.com',
    'https:/example.com',
    'https:///example.com',
    String.raw`https://\example.com`,
    'https://?q=example.com',
    'https://',
    '//example.com',
  ]) {
    action.target = target;
    assert.throws(
      () => normalizeConfig(source),
      { code: 'INVALID_URL', path: 'data.buttons.0.action.target' },
      target,
    );
  }
  for (const target of [
    'HTTP://example.com:8080/activity?filter=a%5Cb#details',
    'https://[::1]:8443/activity',
  ]) {
    action.target = target;
    assert.equal(normalizeConfig(source).data.buttons[0].action.target, target);
  }
});

test('unknown versions and malformed styles fail explicitly', () => {
  const source = config();
  source.template.version = 2;
  assert.throws(() => normalizeConfig(source), { code: 'UNSUPPORTED_VERSION' });
  for (const value of [NaN, Infinity, -1, '50']) {
    const broken = config();
    broken.styles = { container: { widthPercent: value } };
    assert.throws(() => normalizeConfig(broken), { path: 'styles.container.widthPercent' });
  }
});

test('button IDs remain stable and action validation does not rely on array order', () => {
  const source = config();
  source.data.buttons = [
    { id: 'secondary', text: '今日不再显示', action: { type: 'SUPPRESS_TODAY' } },
    { id: 'primary', text: '打开', action: { type: 'WEB_URL', target: 'https://example.com' } },
  ];
  const converted = normalizeConfig(source);
  assert.equal(converted.data.buttons[0].id, 'secondary');
  assert.equal(converted.data.buttons[1].action.dismiss, true);
  source.data.buttons[1].id = 'secondary';
  assert.throws(() => normalizeConfig(source), { path: 'data.buttons.1.id' });
  source.data.buttons = [
    { id: 'primary', text: '打开', action: { type: 'DEEP_LINK', target: 'intent://bad' } },
  ];
  assert.throws(() => normalizeConfig(source), { code: 'INVALID_URL' });
  source.data.buttons[0].action = { type: 'WEB_URL', target: '[查看](https://example.com)' };
  assert.throws(() => normalizeConfig(source), { code: 'INVALID_URL' });
});

function assertInvalidFields(fields) {
  for (const [path, values] of Object.entries(fields)) {
    for (const value of values) {
      const source = config('modal_image_text');
      source.data.buttons = [{ id: 'CustomA', text: 'Close', action: { type: 'DISMISS' } }];
      const segments = path.split('.');
      const field = segments.pop();
      const parent = segments.reduce((object, key) => (object[key] ??= {}), source);
      parent[field] = value;
      assert.throws(
        () => normalizeConfig(source),
        { code: 'INVALID_CONFIG', path },
        `${path} rejects ${JSON.stringify(value)}`,
      );
    }
  }
}

test('all style color fields reject short HEX and null', () => {
  const colorPaths = [
    'container.backgroundColor',
    'title.color',
    'body.color',
    'buttons.primary.textColor',
    'buttons.primary.backgroundColor',
    'buttons.primary.borderColor',
    'buttons.secondary.textColor',
    'buttons.secondary.backgroundColor',
    'buttons.secondary.borderColor',
    'closeButton.color',
    'closeButton.backgroundColor',
    'overlay.color',
  ];
  assertInvalidFields(
    Object.fromEntries(colorPaths.map((path) => [`styles.${path}`, ['#FFF', null]])),
  );
  assertInvalidFields({
    'styles.container.backgroundColor': [
      '#11223344',
      'rgb(1,2,3)',
      'transparent',
      '#GG0000',
      '123456',
      ' #123456 ',
      '',
      123,
      true,
      [],
      {},
    ],
  });
});

test('style and behavior groups reject non-object values', () => {
  const groups = [
    'behavior',
    'styles.container',
    'styles.image',
    'styles.bottomSheet',
    'styles.title',
    'styles.body',
    'styles.buttonGroup',
    'styles.buttons',
    'styles.buttons.primary',
    'styles.buttons.secondary',
    'styles.closeButton',
    'styles.overlay',
  ];
  assertInvalidFields({
    styles: [null, [], 1, 'invalid', true],
    ...Object.fromEntries(groups.map((path) => [path, [null, []]])),
  });
});

test('numeric style fields and auto-close reject values beyond each boundary', () => {
  const buttonRanges = {
    borderWidth: [-1, 21],
    cornerRadius: [-1, 101],
    fontSize: [7, 73],
    paddingVertical: [-1, 101],
  };
  const buttonFields = ['primary', 'secondary'].flatMap((id) =>
    Object.entries(buttonRanges).map(([field, values]) => [
      `styles.buttons.${id}.${field}`,
      values,
    ]),
  );
  assertInvalidFields({
    'styles.container.cornerRadius': [-1, 101],
    'styles.container.widthPercent': [0, 101],
    'styles.container.landscapeWidthPercent': [0, 101],
    'styles.container.maxWidth': [99, 1201, null, '1', true, [], {}],
    'styles.title.fontSize': [7, 73],
    'styles.body.fontSize': [7, 73],
    'styles.closeButton.backgroundOpacity': [-1, 2],
    'styles.overlay.opacity': [-1, 2],
    'behavior.autoCloseSeconds': [-1, 61, 1.5],
    ...Object.fromEntries(buttonFields),
  });
});

test('style enums, behavior booleans, and custom-button overrides are strict', () => {
  const wrongBooleans = ['false', 0, 1, null, [], {}];
  assertInvalidFields({
    'behavior.showCloseButton': wrongBooleans,
    'behavior.closeOnOverlayClick': wrongBooleans,
    'styles.image.aspectRatio': ['unsupported', null, 0, true, [], {}],
    'styles.image.fit': ['unsupported'],
    'styles.title.align': ['unsupported'],
    'styles.body.align': ['unsupported'],
    'styles.buttonGroup.direction': ['unsupported'],
    'styles.bottomSheet.desktopPosition': ['unsupported'],
    'styles.buttons.CustomA.textColor': ['#FFF'],
    'styles.buttons.CustomA.backgroundColor': [null],
    'styles.buttons.CustomA.borderColor': ['red'],
    'styles.buttons.CustomA.borderWidth': [21],
    'styles.buttons.CustomA.cornerRadius': [-1],
    'styles.buttons.CustomA.fontSize': [73],
    'styles.buttons.CustomA.paddingVertical': ['1'],
  });
});

test('structured message content and button text reject invalid types', () => {
  const wrongText = [null, 0, true, [], {}];
  assertInvalidFields({
    'data.image': [null, 1, true, [], 'invalid'],
    'data.title': wrongText,
    'data.body': wrongText,
    'data.buttons.0.text': wrongText,
  });
});
