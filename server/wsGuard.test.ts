import { describe, expect, it } from 'vitest';
import { NET } from '../src/config/net';
import { ConnectionCounter, helloFrameOk } from './wsGuard';

describe('Security #10: before HELLO', () => {
  it('one address holds only so many connections, and gets its places back as they close', () => {
    const c = new ConnectionCounter(3);
    expect([c.take('a'), c.take('a'), c.take('a'), c.take('a')]).toEqual([true, true, true, false]);
    expect(c.take('b')).toBe(true);
    c.release('a');
    expect(c.take('a')).toBe(true);
    expect(c.take('a')).toBe(false);
  });

  it('a first frame bigger than any message, or a binary one, is never parsed', () => {
    expect(helloFrameOk('{"type":"HELLO"}')).toBe(true);
    expect(helloFrameOk('x'.repeat(NET.maxMessageBytes + 1))).toBe(false);
    expect(helloFrameOk(new ArrayBuffer(8))).toBe(false);
  });
});
