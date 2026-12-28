import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createContentUI } from '../dist/td-content-ui.js';

let dom, ui;
const config = () => ({
  template: { id: 'modal_image_text', version: 1 },
  data: {
    title: '欢迎',
    body: '<script>not markup</script>',
    buttons: [{ id: 'primary', text: '关闭', action: { type: 'DISMISS' } }],
  },
});
beforeEach(() => {
  dom = new JSDOM(
    '<!doctype html><body style="overflow:scroll"><button id="launch">Launch</button><main id="content">Host</main></body>',
    { pretendToBeVisual: true, url: 'https://example.com' },
  );
  globalThis.document = dom.window.document;
  ui = createContentUI();
});
afterEach(() => {
  ui.destroy();
  dom.window.close();
  delete globalThis.document;
});
const root = () => document.querySelector('[data-td-content-ui]')?.shadowRoot;

test('show, action close and cleanup preserve host styles, focus and plain text', async () => {
  const launch = document.querySelector('#launch');
  launch.focus();
  const calls = [];
  const handle = ui.show(config(), {
    onShown: () => calls.push('shown'),
    onAction: () => calls.push('action'),
    onClose: (event) => calls.push(event.reason),
  });
  assert.equal((await handle.ready).status, 'shown');
  assert.equal(root().querySelector('.body').textContent, '<script>not markup</script>');
  assert.equal(root().querySelector('.body script'), null);
  assert.equal(document.body.style.overflow, 'hidden');
  root().querySelector('[data-ui-button="primary"]').click();
  handle.close();
  assert.deepEqual(calls, ['shown', 'action', 'action']);
  assert.equal(root(), undefined);
  assert.equal(document.body.style.overflow, 'scroll');
  assert.equal(document.activeElement, launch);
  assert.equal(document.querySelector('#content').inert, undefined);
});

test('structured button actions carry stable slots when standard IDs are in reverse order', async () => {
  const source = config();
  source.data.buttons.unshift({ id: 'secondary', text: '稍后再说', action: { type: 'DISMISS' } });
  const clicked = [];
  for (const id of ['secondary', 'primary']) {
    await ui.show(source, { onAction: (event) => clicked.push(event) }).ready;
    root().querySelector(`[data-ui-button="${id}"]`).click();
  }
  assert.deepEqual(
    clicked.map(({ source, elementId, buttonSlot }) => [source, elementId, buttonSlot]),
    [
      ['button', 'secondary', 2],
      ['button', 'primary', 1],
    ],
  );
});

test('a click before the paint confirmation reports shown once before the action', async () => {
  const frames = [];
  dom.window.requestAnimationFrame = (callback) => frames.push(callback);
  const calls = [];
  const source = config();
  source.data.buttons[0].action = {
    type: 'WEB_URL',
    target: 'https://example.com/activity',
    dismiss: false,
  };
  const handle = ui.show(source, {
    onShown: () => calls.push('shown'),
    onAction: () => calls.push('action'),
    actionHandlers: { navigate: () => calls.push('navigate') },
  });
  await delay(0);
  assert.equal(handle.state, 'visible');
  assert.deepEqual(calls, []);
  root().querySelector('[data-ui-button]').click();
  assert.deepEqual(calls, ['shown', 'action', 'navigate']);
  assert.deepEqual(await handle.ready, { status: 'shown' });
  frames.shift()(0);
  frames.shift()(0);
  await delay(0);
  assert.deepEqual(calls, ['shown', 'action', 'navigate']);
});

test('business actions await the host, reject duplicate clicks, and close on success', async () => {
  let complete;
  const wait = new Promise((resolve) => {
    complete = resolve;
  });
  const source = config();
  source.data.buttons[0].action = { type: 'SUPPRESS_TODAY' };
  let count = 0;
  const handle = ui.show(source, {
    actionHandlers: {
      suppressToday() {
        count++;
        return wait;
      },
    },
  });
  await handle.ready;
  const button = root().querySelector('[data-ui-button]');
  button.click();
  button.click();
  assert.equal(count, 1);
  assert.equal(handle.state, 'visible');
  assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.equal(button.getAttribute('aria-disabled'), 'true');
  assert.equal(root().querySelector('[data-ui-close]').getAttribute('aria-disabled'), null);
  complete();
  await delay(0);
  assert.equal(handle.state, 'closed');
});

test('navigation stays open for dismiss=false and rejected handlers keep the UI usable', async () => {
  const source = config();
  source.data.buttons[0].action = {
    type: 'WEB_URL',
    target: 'https://example.com',
    dismiss: false,
  };
  const errors = [];
  let reject = false;
  const handle = ui.show(source, {
    actionHandlers: {
      async navigate() {
        if (reject) throw new Error('host failed');
      },
    },
    onError: (error) => errors.push(error.message),
  });
  await handle.ready;
  root().querySelector('[data-ui-button]').click();
  await delay(0);
  assert.equal(handle.state, 'visible');
  reject = true;
  root().querySelector('[data-ui-button]').click();
  await delay(0);
  assert.deepEqual(errors, ['host failed']);
  assert.equal(handle.state, 'visible');
  assert.equal(root().querySelector('[data-ui-button]').hasAttribute('aria-busy'), false);
  assert.equal(root().querySelector('[data-ui-button]').hasAttribute('aria-disabled'), false);
});

test('suppression without a persistence handler reports an error and keeps the popup open', async () => {
  const source = config();
  source.data.buttons[0].action = { type: 'SUPPRESS_TODAY' };
  const errors = [];
  const handle = ui.show(source, { onError: (error) => errors.push(error.code) });
  await handle.ready;
  root().querySelector('[data-ui-button]').click();
  assert.deepEqual(errors, ['ACTION_HANDLER_REQUIRED']);
  assert.equal(handle.state, 'visible');
});

test('configured suppression waits for persistence and reports the click separately', async () => {
  const source = config();
  source.data.buttons[0].action = { type: 'SUPPRESS_TODAY' };
  let save;
  const calls = [];
  const handle = ui.show(source, {
    actionHandlers: {
      suppressToday() {
        calls.push('save');
        return new Promise((resolve) => {
          save = resolve;
        });
      },
    },
    onAction(event) {
      calls.push(event.action.type);
      return new Promise(() => {});
    },
    onClose: () => calls.push('closed'),
  });
  await handle.ready;
  const button = root().querySelector('[data-ui-button]');
  button.click();
  button.click();
  assert.deepEqual(calls, ['SUPPRESS_TODAY', 'save']);
  assert.equal(handle.state, 'visible');
  save();
  await delay(0);
  assert.deepEqual(calls, ['SUPPRESS_TODAY', 'save', 'closed']);
});

test('default app launches require user activation when the browser exposes it', async () => {
  Object.defineProperty(dom.window.navigator, 'userActivation', { value: { isActive: false } });
  const source = config();
  source.data.buttons[0].action = { type: 'DEEP_LINK', target: 'sample://activity' };
  const calls = [];
  const handle = ui.show(source, {
    onAction: (event) => calls.push(event.action.type),
    onError: (error) => calls.push(error.code),
  });
  await handle.ready;
  root().querySelector('[data-ui-button]').click();
  assert.deepEqual(calls, ['DEEP_LINK', 'USER_ACTIVATION_REQUIRED']);
  assert.equal(handle.state, 'visible');
});

test('single mode coordinates instances and destroy cancels pending work', async () => {
  const closed = [];
  const first = ui.show(config());
  await first.ready;
  const other = createContentUI();
  const skipped = other.show(config(), { onClose: ({ reason }) => closed.push(reason) });
  assert.deepEqual(await skipped.ready, { status: 'closed' });
  assert.equal(first.state, 'visible');
  assert.deepEqual(closed, ['skipped']);
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 1);
  ui.destroy();
  const second = other.show(config());
  await second.ready;
  assert.equal(second.state, 'visible');
  other.destroy();
  const fresh = createContentUI(),
    pending = fresh.show(config());
  fresh.destroy();
  assert.deepEqual(await pending.ready, { status: 'closed' });
  await delay(40);
  assert.equal(root(), undefined);
  assert.throws(() => fresh.show(config()), { code: 'DESTROYED' });
});

test('single mode reserves the first request while it prepares and skips subsequent requests', async () => {
  const events = [];
  const first = ui.show(config(), { onShown: () => events.push('shown') });
  const skipped = ui.show(config(), { onClose: ({ reason }) => events.push(reason) });
  assert.equal(first.state, 'preparing');
  assert.deepEqual(await skipped.ready, { status: 'closed' });
  assert.deepEqual(await first.ready, { status: 'shown' });
  assert.deepEqual(events, ['skipped', 'shown']);
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 1);
});

test('queue advances in request order, supports cancellation and continues after a render failure', async () => {
  const first = ui.show(config());
  const cancelled = ui.show(config(), {}, { strategy: 'queue' });
  const failed = ui.show(
    { template: { id: 'html', version: 1 }, data: { html: '<iframe></iframe>' } },
    {},
    { strategy: 'queue' },
  );
  const next = ui.show(config(), {}, { strategy: 'queue' });
  const last = ui.show(config(), {}, { strategy: 'queue' });
  assert.equal(cancelled.state, 'queued');
  assert.equal(next.state, 'queued');
  cancelled.close();
  assert.deepEqual(await cancelled.ready, { status: 'closed' });
  await first.ready;
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 1);
  first.close();
  assert.equal((await failed.ready).status, 'failed');
  assert.deepEqual(await next.ready, { status: 'shown' });
  assert.equal(last.state, 'queued');
  next.close();
  assert.deepEqual(await last.ready, { status: 'shown' });
});

test('the shared queue rejects the eleventh waiter and reuses cancelled capacity in order', async () => {
  const other = createContentUI();
  const active = ui.show(config());
  const shown = [];
  const queue = (instance, index) =>
    instance.show(config(), { onShown: () => shown.push(index) }, { strategy: 'queue' });
  const waiting = Array.from({ length: 10 }, (_, index) => queue(other, index));
  const reasons = [];
  const overflow = ui.show(
    config(),
    { onClose: ({ reason }) => reasons.push(reason), onShown: () => reasons.push('shown') },
    { strategy: 'queue' },
  );
  assert.deepEqual(await overflow.ready, { status: 'closed' });
  assert.deepEqual(reasons, ['queue_full']);
  assert.ok(waiting.every((handle) => handle.state === 'queued'));

  waiting[4].close();
  const replacement = queue(ui, 10);
  assert.equal(replacement.state, 'queued');
  active.close();
  for (const handle of [...waiting.filter((_, index) => index !== 4), replacement]) {
    assert.deepEqual(await handle.ready, { status: 'shown' });
    handle.close();
  }
  assert.deepEqual(shown, [0, 1, 2, 3, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(reasons, ['queue_full']);
  other.destroy();
});

test(
  'replacing body closes a detached popup and advances the existing queue',
  { timeout: 2000 },
  async () => {
    const oldBody = document.body;
    const closeReasons = [];
    const first = ui.show(config(), { onClose: ({ reason }) => closeReasons.push(reason) });
    await first.ready;
    const next = ui.show(config(), {}, { strategy: 'queue' });
    assert.equal(next.state, 'queued');

    const newBody = document.createElement('body');
    newBody.innerHTML = '<main>New page</main>';
    newBody.style.overflow = 'auto';
    document.body = newBody;
    assert.deepEqual(await next.ready, { status: 'shown' });
    assert.equal(first.state, 'closed');
    assert.deepEqual(closeReasons, ['programmatic']);
    assert.equal(oldBody.querySelector('[data-td-content-ui]'), null);
    assert.equal(oldBody.style.overflow, 'scroll');
    assert.equal(newBody.style.overflow, 'hidden');
    next.close();
    assert.equal(newBody.style.overflow, 'auto');
    assert.equal(newBody.querySelector('main').inert, undefined);
  },
);

test('a single request in the same turn as body replacement ignores the detached popup', async () => {
  const first = ui.show(config());
  await first.ready;
  document.body = document.createElement('body');
  const next = ui.show(config());
  assert.equal(first.state, 'closed');
  assert.deepEqual(await next.ready, { status: 'shown' });
});

test('stack prioritizes the upper layer and pauses the underlying auto-close timer', async () => {
  const launch = document.querySelector('#launch');
  launch.focus();
  const source = config();
  source.behavior = { autoCloseSeconds: 1 };
  let baseShown = 0;
  const base = ui.show(source, { onShown: () => baseShown++ }, { strategy: 'stack' });
  await base.ready;
  const other = createContentUI({ zIndex: 5 });
  const top = other.show(config(), {}, { strategy: 'stack' });
  await top.ready;
  const baseHost = document.querySelector(`[data-td-content-ui="${base.id}"]`);
  const topHost = document.querySelector(`[data-td-content-ui="${top.id}"]`);
  assert.equal(baseHost.inert, true);
  assert.equal(topHost.inert, false);
  assert.ok(Number(topHost.style.zIndex) > Number(baseHost.style.zIndex));
  baseHost.shadowRoot.querySelector('[data-ui-button]').click();
  assert.equal(base.state, 'visible');
  await delay(1050);
  assert.equal(base.state, 'visible');
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(top.state, 'closed');
  assert.equal(baseHost.inert, false);
  assert.equal(document.body.style.overflow, 'hidden');
  await delay(1050);
  assert.equal(base.state, 'closed');
  assert.equal(baseShown, 1);
  assert.equal(document.activeElement, launch);
  assert.equal(document.body.style.overflow, 'scroll');
  other.destroy();
});

test('a stacked display covered before its first paint reports once after reaching the front', async () => {
  const shown = [];
  const base = ui.show(config(), { onShown: () => shown.push('base') }, { strategy: 'stack' });
  const top = ui.show(config(), { onShown: () => shown.push('top') }, { strategy: 'stack' });
  await top.ready;
  assert.deepEqual(shown, ['top']);
  top.close();
  await base.ready;
  assert.deepEqual(shown, ['top', 'base']);
});

test('the shared stack counts preparing layers and admits a new one after closing', async () => {
  const other = createContentUI();
  const base = ui.show(config());
  const stack = Array.from({ length: 4 }, () => other.show(config(), {}, { strategy: 'stack' }));
  assert.ok([base, ...stack].every((handle) => handle.state === 'preparing'));
  const reasons = [];
  const overflow = ui.show(
    config(),
    { onClose: ({ reason }) => reasons.push(reason), onShown: () => reasons.push('shown') },
    { strategy: 'stack' },
  );
  assert.deepEqual(await overflow.ready, { status: 'closed' });
  assert.deepEqual(reasons, ['skipped']);
  assert.deepEqual(await stack[3].ready, { status: 'shown' });
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 5);

  stack[3].close();
  const replacement = ui.show(config(), {}, { strategy: 'stack' });
  assert.deepEqual(await replacement.ready, { status: 'shown' });
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 5);
  assert.deepEqual(reasons, ['skipped']);
  other.destroy();
});

test('revealing a covered stack does not reuse its previous paint wait', async () => {
  const frames = new Map();
  let sequence = 0;
  dom.window.requestAnimationFrame = (callback) => {
    frames.set(++sequence, callback);
    return sequence;
  };
  dom.window.cancelAnimationFrame = (id) => frames.delete(id);
  const paint = async () => {
    for (const [id, callback] of Array.from(frames)) {
      if (frames.delete(id)) callback(0);
    }
    await delay(0);
  };
  let shown = 0;
  const base = ui.show(config(), { onShown: () => shown++ }, { strategy: 'stack' });
  const top = ui.show(config(), {}, { strategy: 'stack' });
  await delay(0);
  await paint();
  top.close();
  await paint();
  assert.equal(shown, 0);
  await paint();
  assert.deepEqual(await base.ready, { status: 'shown' });
  assert.equal(shown, 1);
});

test('invalid config does not replace a valid popup and Escape closes it', async () => {
  const handle = ui.show(config());
  await handle.ready;
  assert.throws(() => ui.show({ template: { id: 'unknown', version: 1 }, data: {} }));
  assert.equal(handle.state, 'visible');
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(handle.state, 'closed');
});

test('the queue keeps its place through reentrant onClose callbacks and restores launch focus', async () => {
  const launch = document.querySelector('#launch');
  launch.focus();
  let nested;
  const first = ui.show(config(), {
    onClose: () => {
      nested = ui.show(config());
    },
  });
  await first.ready;
  const next = ui.show(config(), {}, { strategy: 'queue' });
  first.close();
  assert.deepEqual(await nested.ready, { status: 'closed' });
  assert.deepEqual(await next.ready, { status: 'shown' });
  assert.equal(document.querySelectorAll('[data-td-content-ui]').length, 1);
  next.close();
  assert.equal(document.activeElement, launch);
});

test('overlay clicks close only when enabled', async () => {
  const first = ui.show(config());
  await first.ready;
  root().querySelector('.stage').click();
  assert.equal(first.state, 'visible');
  const source = config();
  source.behavior = { closeOnOverlayClick: true };
  const second = ui.show(source);
  await second.ready;
  root().querySelector('.stage').click();
  assert.equal(second.state, 'closed');
});

test('auto-close counts visible time and a hidden page defers shown', async () => {
  let visibility = 'hidden';
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true });
  const source = config();
  source.behavior = { autoCloseSeconds: 1 };
  let shown = 0;
  const handle = ui.show(source, { onShown: () => shown++ });
  await delay(40);
  assert.equal(shown, 0);
  assert.equal(handle.state, 'preparing');
  visibility = 'visible';
  document.dispatchEvent(new dom.window.Event('visibilitychange'));
  await handle.ready;
  visibility = 'hidden';
  document.dispatchEvent(new dom.window.Event('visibilitychange'));
  await delay(1050);
  assert.equal(handle.state, 'visible');
  visibility = 'visible';
  document.dispatchEvent(new dom.window.Event('visibilitychange'));
  await delay(1050);
  assert.equal(handle.state, 'closed');
  assert.equal(shown, 1);
});

test('a failed image reports the resource error and shows the placeholder', async () => {
  dom.window.Image = function () {
    const image = document.createElement('img');
    Object.defineProperty(image, 'src', {
      set() {
        queueMicrotask(() => image.onerror?.(new dom.window.Event('error')));
      },
    });
    return image;
  };
  const events = [];
  const handle = ui.show(
    {
      template: { id: 'modal_image', version: 1 },
      data: { image: { url: 'https://example.com/fail.png' } },
    },
    {
      onShown: () => events.push('shown'),
      onError: (error) => events.push(error.code),
    },
  );
  assert.equal((await handle.ready).status, 'shown');
  assert.deepEqual(events, ['RESOURCE_ERROR', 'shown']);
  assert.equal(root().querySelector('[data-ui-image-fallback]').tagName, 'svg');
  handle.close();
  assert.equal(root(), undefined);
  assert.equal(document.body.style.overflow, 'scroll');
});

test('a caller mutation cannot change a queued render snapshot', async () => {
  const source = config();
  const handle = ui.show(source);
  source.data.title = 'Changed';
  source.data.buttons[0].action.type = 'SUPPRESS_TODAY';
  await handle.ready;
  assert.equal(root().querySelector('.title').textContent, '欢迎');
  root().querySelector('[data-ui-button]').click();
  assert.equal(handle.state, 'closed');
});

test('unsafe embedded documents fail without leaving DOM', async () => {
  const handle = ui.show({
    template: { id: 'html', version: 1 },
    data: { html: '<iframe src="https://example.com"></iframe>' },
  });
  const outcome = await handle.ready;
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.error.code, 'UNSAFE_HTML');
  assert.equal(root(), undefined);
});

test('throwing lifecycle callbacks do not prevent cleanup or leak unhandled rejections', async () => {
  const errors = [];
  const handle = ui.show(config(), {
    onShown: () => {
      throw new Error('shown callback');
    },
    onClose: () => {
      throw new Error('close callback');
    },
    onError: (error) => {
      errors.push(error.message);
      throw new Error('error callback');
    },
  });
  await handle.ready;
  handle.close();
  assert.deepEqual(errors, ['shown callback', 'close callback']);
  assert.equal(root(), undefined);
  assert.equal(document.body.style.overflow, 'scroll');
});

test('async error handlers cannot create unhandled rejections', async () => {
  const handle = ui.show(config(), {
    onShown: () => {
      throw new Error('trigger error handler');
    },
    onError: async () => {
      throw new Error('async error handler');
    },
  });
  await handle.ready;
  handle.close();
  assert.throws(() =>
    ui.show(
      {},
      {
        onError: async () => {
          throw new Error('validation handler');
        },
      },
    ),
  );
  await delay(0);
});

test('a host policy rejecting srcdoc fails cleanly before adding frame listeners', async () => {
  Object.defineProperty(dom.window.HTMLIFrameElement.prototype, 'srcdoc', {
    set() {
      throw new TypeError('TrustedHTML required');
    },
    configurable: true,
  });
  const handle = ui.show({
    template: { id: 'html', version: 1 },
    data: { html: '<p>Content</p>' },
  });
  const outcome = await handle.ready;
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.error.message, 'TrustedHTML required');
  assert.equal(root(), undefined);
  await delay(0);
});
