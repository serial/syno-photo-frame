import { describe, expect, it } from 'vitest';
import { buildOrder, PlaybackQueue } from '../shared/queue';
import type { MediaItem } from '../shared/types';

function items(n: number): MediaItem[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `s-${i + 1}`,
    sourceId: 's',
    type: 'image' as const,
    filename: `${i + 1}.jpg`,
    mediaUrl: `/api/media/s-${i + 1}`,
    takenAt: `2026-01-${String(i + 1).padStart(2, '0')}T12:00:00`,
  }));
}

/** Deterministic random generator for reproducible tests */
function seeded(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const opts = { order: 'shuffle' as const, repeat: true, avoidDuplicates: true };

describe('buildOrder', () => {
  it('sortiert nach Aufnahmedatum, ohne Datum ans Ende', () => {
    const list = items(3);
    list.push({ ...list[0], id: 's-x', takenAt: undefined });
    expect(buildOrder(list, 'newest')).toEqual(['s-3', 's-2', 's-1', 's-x']);
    expect(buildOrder(list, 'oldest')).toEqual(['s-1', 's-2', 's-3', 's-x']);
    expect(buildOrder(list, 'album')).toEqual(['s-1', 's-2', 's-3', 's-x']);
  });
});

describe('PlaybackQueue', () => {
  it('zeigt bei Zufall jedes Foto genau einmal pro Durchlauf', () => {
    const q = new PlaybackQueue(items(20), opts, seeded());
    for (let round = 0; round < 5; round++) {
      const seen = new Set<string>();
      for (let i = 0; i < 20; i++) seen.add(q.next()!.id);
      expect(seen.size).toBe(20);
    }
  });

  it('wiederholt das letzte Foto nicht direkt am Rundenanfang', () => {
    for (let seed = 1; seed < 50; seed++) {
      const q = new PlaybackQueue(items(3), opts, seeded(seed));
      let last = '';
      for (let i = 0; i < 30; i++) {
        const id = q.next()!.id;
        expect(id).not.toBe(last);
        last = id;
      }
    }
  });

  it('hält ohne Wiederholen am Ende an', () => {
    const q = new PlaybackQueue(items(3), { order: 'album', repeat: false, avoidDuplicates: true });
    expect([q.next()?.id, q.next()?.id, q.next()?.id, q.next()]).toEqual(['s-1', 's-2', 's-3', null]);
  });

  it('nimmt neue Fotos in den laufenden Durchlauf auf und entfernt gelöschte', () => {
    const list = items(5);
    const q = new PlaybackQueue(list, opts, seeded());
    const first = q.next()!.id;
    const updated = [...list.filter((i) => i.id !== 's-5' || first === 's-5'), ...items(7).slice(5)];
    q.update(updated);
    const rest = new Set<string>();
    for (let i = 0; i < q.size - 1; i++) rest.add(q.next()!.id);
    expect(rest.has(first)).toBe(false);
    expect(rest.has('s-6') && rest.has('s-7')).toBe(true);
    if (first !== 's-5') expect(rest.has('s-5')).toBe(false);
  });

  it('setzt nach Speichern und Laden an derselben Stelle fort', () => {
    const list = items(10);
    const q1 = new PlaybackQueue(list, opts, seeded(1));
    q1.next();
    q1.next();
    const third = q1.next()!.id;
    const snap = q1.snapshot();
    const expectedNext = q1.next()!.id;

    const q2 = new PlaybackQueue(list, opts, seeded(99), JSON.parse(JSON.stringify(snap)));
    expect(q2.currentId).toBe(third);
    expect(q2.currentIndex).toBe(2);
    expect(q2.next()!.id).toBe(expectedNext);
    expect(q2.currentIndex).toBe(3);
  });

  it('meldet vor dem ersten Foto die Position -1', () => {
    expect(new PlaybackQueue(items(3), opts, seeded(1)).currentIndex).toBe(-1);
  });

  it('ignoriert einen gespeicherten Stand mit anderer Reihenfolge', () => {
    const list = items(5);
    const q = new PlaybackQueue(list, { ...opts, order: 'album' }, Math.random, { order: 'shuffle', ids: ['s-3'], position: 0 });
    expect(q.next()!.id).toBe('s-1');
  });

  it('setzt bei Wechsel auf sortierte Reihenfolge hinter dem aktuellen Foto fort', () => {
    const q = new PlaybackQueue(items(5), { order: 'album', repeat: true, avoidDuplicates: true });
    q.next();
    q.next(); // s-2
    q.setOptions({ order: 'newest', repeat: true, avoidDuplicates: true });
    expect(q.next()!.id).toBe('s-1'); // newest: 5,4,3,2,1 → after s-2 comes s-1
  });

  it('kommt mit leerer Liste klar', () => {
    const q = new PlaybackQueue([], opts);
    expect(q.next()).toBeNull();
    q.update(items(2));
    expect(q.next()).not.toBeNull();
  });
});
