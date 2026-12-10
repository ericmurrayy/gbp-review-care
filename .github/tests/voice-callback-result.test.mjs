import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../voice-line.js', import.meta.url), 'utf8');
const request = { name: 'Fictional Tester', phone: '202-555-0117', callback_consent: 'yes' };

// Exercise the real callback handler without enabling the widget or contacting any service.
function setup({ submitThrows = false, defaultOnly = false } = {}) {
  const listeners = new Map();
  const attempts = [];
  const timers = [];
  const document = {
    addEventListener(type, listener) { listeners.set(type, listener); },
    body: { appendChild() {} },
    createElement(tag) {
      const node = { style: {}, children: [], appendChild(child) { this.children.push(child); }, remove() {} };
      if (tag === 'form') node.submit = () => {
        attempts.push(Object.fromEntries(node.children.map(field => [field.name, field.value])));
        if (submitThrows) throw new Error('Fictional form failure');
        // Like native form.submit(), this returns undefined, with no receipt.
      };
      return node;
    },
  };
  const config = {};
  const script = defaultOnly ? source : source.replace(/\}\)\(\);\s*$/, 'attachCallbackTool(callbackEvent);\n})();');
  runInNewContext(script, {
    document, location: { host: 'fixture.invalid', pathname: '/contact.html' },
    setTimeout: callback => timers.push(callback),
    callbackEvent: { detail: { config } },
  }, { filename: 'voice-line.js' });
  if (defaultOnly) {
    listeners.get('elevenlabs-convai:call')?.({ detail: { config } });
    return config;
  }
  return { save: config.clientTools.save_callback_request, attempts, timers };
}

test('the paused voice flag leaves the callback tool unregistered', () => {
  assert.equal(setup({ defaultOnly: true }).clientTools, undefined);
});

test('declining callback consent prevents a submission attempt', () => {
  const { save, attempts } = setup();
  assert.match(save({ ...request, callback_consent: 'no' }), /^Not saved:/);
  assert.equal(attempts.length, 0);
});

test('missing phone prevents a submission attempt even with consent', () => {
  const { save, attempts } = setup();
  assert.match(save({ ...request, phone: '' }), /^Not saved:/);
  assert.equal(attempts.length, 0);
});

test('a synchronous submit exception reports that the request was not saved', () => {
  const { save, attempts } = setup({ submitThrows: true });
  assert.match(save(request), /^Not saved: .*Fictional form failure/);
  assert.equal(attempts.length, 1);
});

test('a single attempt with no receipt reports uncertainty without a promise or retry', () => {
  const { save, attempts, timers } = setup();
  const result = save(request);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].phone, request.phone);
  assert.equal(attempts[0].callback_consent, 'yes - agreed in conversation');
  for (const callback of timers.splice(0)) callback();
  assert.equal(attempts.length, 1, 'scheduled cleanup must not resubmit');
  assert.equal(timers.length, 0, 'must not schedule more work after cleanup');
  assert.equal(result, "I tried to send your callback request, but I can't confirm it was received.");
});
