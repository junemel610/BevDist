import test from 'node:test';
import assert from 'node:assert/strict';
import { printWebDocument } from '../src/components/documents/printWebDocument.js';

function fakeDocument(t, contentWindow) {
  const frame = { style: {}, setAttribute() {}, remove: t.mock.fn(), contentWindow };
  const document = { createElement: t.mock.fn(() => frame), body: { appendChild: t.mock.fn(() => frame.onload()) } };
  const previous = globalThis.document;
  globalThis.document = document;
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  return { frame, document };
}

test('web print only prints the isolated invoice and removes it after printing', async t => {
  let afterPrint;
  const target = { focus: t.mock.fn(), addEventListener: (name, fn) => { assert.equal(name, 'afterprint'); afterPrint = fn; }, print: t.mock.fn(() => afterPrint()) };
  const { frame, document } = fakeDocument(t, target);
  await printWebDocument('<html>Invoice only</html>');
  assert.equal(frame.srcdoc, '<html>Invoice only</html>');
  assert.equal(document.createElement.mock.calls[0].arguments[0], 'iframe');
  assert.equal(target.focus.mock.callCount(), 1);
  assert.equal(target.print.mock.callCount(), 1);
  assert.equal(frame.remove.mock.callCount(), 1);
});

test('unavailable browser printing rejects and removes the invoice frame', async t => {
  const { frame } = fakeDocument(t, null);
  await assert.rejects(printWebDocument('<html>Invoice only</html>'), /Printing is unavailable/);
  assert.equal(frame.remove.mock.callCount(), 1);
});
