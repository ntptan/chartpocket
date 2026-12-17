import { describe, expect, it } from 'vitest';
import { mergeLook } from '../toolLook';

describe('mergeLook', () => {
  it('keeps style fields, drops ones set back to default, ignores the rest', () => {
    const a = mergeLook(undefined, { color: '#f00', dash: 'dashed', text: 'x' });
    expect(a).toEqual({ color: '#f00', dash: 'dashed' });
    expect(mergeLook(a, { dash: undefined, levels: [0, 1] })).toEqual({ color: '#f00', levels: [0, 1] });
    expect(mergeLook({ width: 3 }, { width: undefined })).toBeUndefined();
    expect(mergeLook(a, { text: 'y' })).toBe(a);
  });
});
