import { describe, expect, it } from 'vitest';
import { loadEditorMode } from './editorMode';

describe('loadEditorMode', () => {
  it('starts simple when nothing is saved or storage is missing', () => {
    expect(loadEditorMode(null)).toBe('simple');
    expect(loadEditorMode({ getItem: () => null })).toBe('simple');
  });
  it('remembers the full mode', () => {
    expect(loadEditorMode({ getItem: () => 'full' })).toBe('full');
  });
  it('falls back to simple when storage throws', () => {
    expect(loadEditorMode({ getItem: () => { throw new Error('blocked'); } })).toBe('simple');
  });
});
