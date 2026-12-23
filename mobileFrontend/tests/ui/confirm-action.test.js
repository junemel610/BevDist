import { Alert, Platform } from 'react-native';
import { confirmAction } from '../../src/utils/confirmAction';

let requests;
const originalWindow = global.window;
const originalCustomEvent = global.CustomEvent;
beforeEach(() => {
  requests = [];
  global.CustomEvent = class MockCustomEvent {
    constructor(type, options) { this.type = type; this.detail = options.detail; }
  };
  global.window = { dispatchEvent: event => { requests.push(event); return true; } };
});
afterEach(() => {
  jest.restoreAllMocks();
  global.window = originalWindow;
  global.CustomEvent = originalCustomEvent;
});

test('native destructive actions run only when the confirmation button is chosen', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const onConfirm = jest.fn();
  confirmAction({ title: 'Delete?', message: 'Archive product', destructive: true, onConfirm });
  const buttons = alert.mock.calls[0][2];
  expect(buttons[0]).toEqual({ text: 'Go back', style: 'cancel' });
  expect(buttons[1].style).toBe('destructive');
  expect(onConfirm).not.toHaveBeenCalled();
  await buttons[1].onPress();
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

test('native save failures display the safe API error', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  confirmAction({ title: 'Save?', message: '', onConfirm: async () => { throw { response: { data: { error: 'Stock changed. Refresh records.' } } }; } });
  await alert.mock.calls[0][2][1].onPress();
  expect(alert).toHaveBeenLastCalledWith('Could not save', 'Stock changed. Refresh records.');
});

test('web cancellation never submits a change and uses the app dialog event', () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const onConfirm = jest.fn();
  confirmAction({ title: 'Save?', message: '', onConfirm });
  const request = requests[0].detail;
  expect(request.title).toBe('Save?');
  request.resolve(false);
  expect(onConfirm).not.toHaveBeenCalled();
});

test('web confirmation runs once and rejected saves use the app dialog event', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const onConfirm = jest.fn().mockRejectedValue(new Error('Offline'));
  confirmAction({ title: 'Save?', message: '', onConfirm });
  requests[0].detail.resolve(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(requests[1].detail).toMatchObject({ type: 'alert', title: 'Could not save', message: 'Offline' });
});
