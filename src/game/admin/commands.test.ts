import { describe, expect, it } from 'vitest';
import { parseCommand } from './commands';

describe('admin commands', () => {
  it('leaves ordinary chat alone', () => {
    expect(parseCommand('привет')).toBeNull();
    expect(parseCommand('  а /fly тут в середине')).toBeNull();
  });

  it('reads the modes and help', () => {
    expect(parseCommand('/help')).toEqual({ kind: 'help' });
    expect(parseCommand(' /FLY ')).toEqual({ kind: 'mode', mode: 'fly' });
    expect(parseCommand('/noclip')).toEqual({ kind: 'mode', mode: 'noclip' });
    expect(parseCommand('/moon')).toEqual({ kind: 'mode', mode: 'moon' });
    expect(parseCommand('/tp')).toEqual({ kind: 'mode', mode: 'tp' });
    expect(parseCommand('/fly high')).toEqual({ kind: 'usage', name: 'fly' });
  });

  it('reads the size, reset included', () => {
    expect(parseCommand('/size 2')).toEqual({ kind: 'size', scale: 2 });
    expect(parseCommand('/size 0,5')).toEqual({ kind: 'size', scale: 0.5 });
    expect(parseCommand('/size')).toEqual({ kind: 'size', scale: 1 });
    expect(parseCommand('/size 10')).toEqual({ kind: 'usage', name: 'size' });
    expect(parseCommand('/size big')).toEqual({ kind: 'usage', name: 'size' });
  });

  it('reads who to go to or pull, with or without @', () => {
    expect(parseCommand('/goto @Somebody')).toEqual({ kind: 'goto', username: 'somebody' });
    expect(parseCommand('/pull somebody')).toEqual({ kind: 'pull', username: 'somebody' });
    expect(parseCommand('/goto')).toEqual({ kind: 'usage', name: 'goto' });
    expect(parseCommand('/pull a b')).toEqual({ kind: 'usage', name: 'pull' });
  });

  it('reads a badge given or taken', () => {
    expect(parseCommand('/badge give @Somebody cereteel')).toEqual({ kind: 'badge', on: true, username: 'somebody', id: 'cereteel' });
    expect(parseCommand('/badge take somebody first-room')).toEqual({ kind: 'badge', on: false, username: 'somebody', id: 'first-room' });
    expect(parseCommand('/badge give @somebody')).toEqual({ kind: 'usage', name: 'badge' });
    expect(parseCommand('/badge throw @somebody cereteel')).toEqual({ kind: 'usage', name: 'badge' });
    expect(parseCommand('/badge give @somebody Bad_Id')).toEqual({ kind: 'usage', name: 'badge' });
  });

  it('reads announcements for the room and for everyone', () => {
    expect(parseCommand('/say сервер перезапустится')).toEqual({ kind: 'say', text: 'сервер перезапустится', all: false });
    expect(parseCommand('/sayall привет всем')).toEqual({ kind: 'say', text: 'привет всем', all: true });
    expect(parseCommand('/say')).toEqual({ kind: 'usage', name: 'say' });
  });

  it('names what it does not know', () => {
    expect(parseCommand('/kill all')).toEqual({ kind: 'unknown', name: 'kill' });
  });
});
