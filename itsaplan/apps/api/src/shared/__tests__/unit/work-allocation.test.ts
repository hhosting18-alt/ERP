import { describe, it, expect } from 'bun:test';
import { diffWorkers, reconcileWorkers, sameWorkers } from '../../work-allocation';

const none = { primaryUserId: null, workerUserIds: [] };

describe('reconcileWorkers', () => {
  it('starts empty and stays empty without a patch', () => {
    expect(reconcileWorkers(none, {})).toEqual(none);
  });

  it('a worker list sets the first as primary', () => {
    expect(reconcileWorkers(none, { workerUserIds: ['a', 'b'] })).toEqual({
      primaryUserId: 'a',
      workerUserIds: ['a', 'b'],
    });
  });

  it('a worker list keeps the current primary first when still listed', () => {
    const current = { primaryUserId: 'b', workerUserIds: ['b', 'a'] };
    expect(reconcileWorkers(current, { workerUserIds: ['a', 'b', 'c'] })).toEqual({
      primaryUserId: 'b',
      workerUserIds: ['b', 'a', 'c'],
    });
  });

  it('a worker list without the current primary moves the first listed up', () => {
    const current = { primaryUserId: 'b', workerUserIds: ['b', 'a'] };
    expect(reconcileWorkers(current, { workerUserIds: ['c', 'a'] })).toEqual({
      primaryUserId: 'c',
      workerUserIds: ['c', 'a'],
    });
  });

  it('an empty worker list clears the primary', () => {
    const current = { primaryUserId: 'b', workerUserIds: ['b', 'a'] };
    expect(reconcileWorkers(current, { workerUserIds: [] })).toEqual(none);
  });

  it('a legacy primary write adds the user first and keeps the others', () => {
    const current = { primaryUserId: 'a', workerUserIds: ['a', 'b'] };
    expect(reconcileWorkers(current, { primaryUserId: 'c' })).toEqual({
      primaryUserId: 'c',
      workerUserIds: ['c', 'a', 'b'],
    });
  });

  it('a legacy primary write naming an existing worker moves them first', () => {
    const current = { primaryUserId: 'a', workerUserIds: ['a', 'b'] };
    expect(reconcileWorkers(current, { primaryUserId: 'b' })).toEqual({
      primaryUserId: 'b',
      workerUserIds: ['b', 'a'],
    });
  });

  it('a null legacy write removes the primary and the next worker moves up', () => {
    const current = { primaryUserId: 'a', workerUserIds: ['a', 'b'] };
    expect(reconcileWorkers(current, { primaryUserId: null })).toEqual({
      primaryUserId: 'b',
      workerUserIds: ['b'],
    });
  });

  it('applies the list before the legacy field when both are present', () => {
    expect(reconcileWorkers(none, { workerUserIds: ['a', 'b'], primaryUserId: 'b' })).toEqual({
      primaryUserId: 'b',
      workerUserIds: ['b', 'a'],
    });
  });

  it('drops duplicates from the list', () => {
    expect(reconcileWorkers(none, { workerUserIds: ['a', 'a', 'b'] }).workerUserIds).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('diffWorkers / sameWorkers', () => {
  it('reports added and removed ids', () => {
    expect(diffWorkers(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] });
  });

  it('compares order as well as content', () => {
    expect(sameWorkers(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameWorkers(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameWorkers([], [])).toBe(true);
  });
});

describe('reconcileWorkers with an absent legacy field', () => {
  it('an undefined primary leaves a new list intact', () => {
    expect(
      reconcileWorkers(
        { primaryUserId: 'a', workerUserIds: ['a'] },
        { workerUserIds: ['a', 'b'], primaryUserId: undefined },
      ),
    ).toEqual({ primaryUserId: 'a', workerUserIds: ['a', 'b'] });
  });
});
