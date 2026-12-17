import { describe, expect, it } from 'vitest';
import { shortcutFor } from '../shortcuts';

const k = (key: string, o: Partial<Parameters<typeof shortcutFor>[0]> = {}) =>
  shortcutFor({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, editable: false, ...o });

describe('shortcutFor', () => {
  it('search: / and Ctrl/⌘+K', () => {
    expect(k('/')).toEqual({ kind: 'search' });
    expect(k('k', { ctrlKey: true })).toEqual({ kind: 'search' });
    expect(k('k', { metaKey: true })).toEqual({ kind: 'search' });
  });
  it('escape, delete, undo, help', () => {
    expect(k('Escape')).toEqual({ kind: 'escape' });
    expect(k('Delete')).toEqual({ kind: 'delete' });
    expect(k('Backspace')).toEqual({ kind: 'delete' });
    expect(k('z', { ctrlKey: true })).toEqual({ kind: 'undo' });
    expect(k('z', { metaKey: true })).toEqual({ kind: 'undo' });
    expect(k('?', { shiftKey: true })).toEqual({ kind: 'help' });
  });
  it('redo, copy, paste', () => {
    expect(k('y', { ctrlKey: true })).toEqual({ kind: 'redo' });
    expect(k('Z', { ctrlKey: true, shiftKey: true })).toEqual({ kind: 'redo' });
    expect(k('z', { metaKey: true, shiftKey: true })).toEqual({ kind: 'redo' });
    expect(k('c', { ctrlKey: true })).toEqual({ kind: 'copy' });
    expect(k('v', { metaKey: true })).toEqual({ kind: 'paste' });
    expect(k('c', { ctrlKey: true, editable: true })).toBeNull();
  });
  it('digits pick a timeframe, Alt+digit a section', () => {
    expect(k('3')).toEqual({ kind: 'tf', index: 2 });
    expect(k('2', { altKey: true })).toEqual({ kind: 'tab', index: 1 });
    expect(k('0')).toBeNull();
  });
  it('Alt+letter picks a drawing tool, Alt+A sets an alert', () => {
    expect(k('h', { altKey: true })).toEqual({ kind: 'tool', tool: 'hline' });
    expect(k('T', { altKey: true })).toEqual({ kind: 'tool', tool: 'trend' });
    expect(k('f', { altKey: true })).toEqual({ kind: 'tool', tool: 'fib' });
    expect(k('e', { altKey: true })).toEqual({ kind: 'tool', tool: 'elliott' });
    expect(k('a', { altKey: true })).toEqual({ kind: 'alert' });
    expect(k('l', { altKey: true })).toEqual({ kind: 'tool', tool: 'long' });
    expect(k('s', { altKey: true })).toEqual({ kind: 'tool', tool: 'short' });
    expect(k('n', { altKey: true })).toEqual({ kind: 'tool', tool: 'text' });
    expect(k('p', { altKey: true })).toEqual({ kind: 'tool', tool: 'channel' });
    expect(k('b', { altKey: true })).toEqual({ kind: 'tool', tool: 'brush' });
    expect(k('h')).toBeNull();
    expect(k('j', { altKey: true })).toBeNull();
  });
  it('chart view: fit, full screen, snapshot', () => {
    expect(k('r', { altKey: true, shiftKey: false })).toEqual({ kind: 'tool', tool: 'rect' });
    expect(k('.', {})).toEqual({ kind: 'fit' });
    expect(k('F', { shiftKey: true })).toEqual({ kind: 'fullscreen' });
    expect(k('s', { ctrlKey: true, altKey: true })).toEqual({ kind: 'snapshot' });
  });
  it('nothing while typing in a field, except Escape', () => {
    expect(k('/', { editable: true })).toBeNull();
    expect(k('Backspace', { editable: true })).toBeNull();
    expect(k('3', { editable: true })).toBeNull();
    expect(k('Escape', { editable: true })).toEqual({ kind: 'escape' });
  });
  it('other keys and modified digits do nothing', () => {
    expect(k('a')).toBeNull();
    expect(k('3', { ctrlKey: true })).toBeNull();
  });
});
