import { describe, expect, it } from 'vitest';
import { drawingAuthors, isSubspaceSort, sortSubspaces, type Ranked } from './ranking';

const row = (name: string, drawings: number, visits: number, online: number, modifiedAt = '2026-01-01T00:00:00Z') => ({ name, drawings, visits, online, modifiedAt }) satisfies Ranked & { name: string };

describe('subspace ranking', () => {
  const list = [row('a', 1, 50, 0), row('b', 7, 2, 1), row('c', 0, 9, 4), row('d', 7, 3, 0)];
  const names = (l: { name: string }[]) => l.map((r) => r.name).join('');

  it('orders by value (guests who drew), then visits', () => {
    expect(names(sortSubspaces(list, 'value'))).toBe('dbac');
  });

  it('orders by visits', () => {
    expect(names(sortSubspaces(list, 'visits'))).toBe('acdb');
  });

  it('orders by people inside now, then value', () => {
    expect(names(sortSubspaces(list, 'online'))).toBe('cbda');
  });

  it('breaks a full tie by the most recently changed', () => {
    expect(names(sortSubspaces([row('old', 1, 1, 0, '2026-01-01T00:00:00Z'), row('new', 1, 1, 0, '2026-05-01T00:00:00Z')], 'value'))).toBe('newold');
  });

  it('does not reorder the input', () => {
    sortSubspaces(list, 'online');
    expect(names(list)).toBe('abcd');
  });

  it('knows only its three orders', () => {
    expect(['value', 'visits', 'online'].every(isSubspaceSort)).toBe(true);
    expect(isSubspaceSort('name')).toBe(false);
    expect(isSubspaceSort('created')).toBe(false);
    expect(isSubspaceSort(null)).toBe(false);
  });
});

describe('guestbook worth', () => {
  const e = (authorId: string, drawing: string | null) => ({ authorId, drawing });

  it('counts each guest who drew once, text-only entries and the owner not at all', () => {
    const entries = [e('u1', 'x'), e('u1', 'y'), e('u2', null), e('u3', 'z'), e('owner', 'w'), e('u2', 'v')];
    expect(drawingAuthors(entries, 'owner')).toBe(3);
  });

  it('is zero for an empty book', () => {
    expect(drawingAuthors([], 'owner')).toBe(0);
  });
});
