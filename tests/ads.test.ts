import { describe, expect, it } from 'vitest';
import { AD_DESIGNS, assignAds } from '../src/scene/ads';

/** Deterministic RNG for reproducible shuffles. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

describe('carriage advertisements', () => {
  it('has exactly 30 unique fictional designs with full copy, 10 ortho-themed', () => {
    expect(AD_DESIGNS).toHaveLength(30);
    expect(new Set(AD_DESIGNS.map((d) => d.id)).size).toBe(30);
    expect(new Set(AD_DESIGNS.map((d) => d.category)).size).toBe(30);
    expect(AD_DESIGNS.filter((d) => d.ortho)).toHaveLength(10);
    for (const d of AD_DESIGNS) {
      expect(d.brand.length).toBeGreaterThan(0);
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.sub.length).toBeGreaterThan(0);
      expect(d.badge.length).toBeGreaterThan(0);
    }
  });

  it('assigns 14 slots with no duplicates and no adjacent repeats', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const a = assignAds(14, [], seeded(seed * 7919));
      expect(a).toHaveLength(14);
      expect(new Set(a).size).toBe(14);
      for (let i = 1; i < a.length; i++) expect(a[i]).not.toBe(a[i - 1]);
      for (const i of a) {
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(30);
      }
    }
  });

  it('reshuffle changes every slot vs the previous station', () => {
    let prev = assignAds(14, [], seeded(42));
    for (let round = 0; round < 30; round++) {
      const next = assignAds(14, prev, seeded(1000 + round * 131));
      for (let s = 0; s < 14; s++) expect(next[s]).not.toBe(prev[s]);
      expect(new Set(next).size).toBe(14);
      prev = next;
    }
  });

  it('covers all 30 designs over repeated reshuffles', () => {
    const seen = new Set<number>();
    let prev: number[] = [];
    for (let round = 0; round < 20; round++) {
      prev = assignAds(14, prev, seeded(round * 104729 + 7));
      prev.forEach((i) => seen.add(i));
    }
    expect(seen.size).toBe(30);
  });

  it('handles more slots than designs without adjacent repeats', () => {
    const a = assignAds(45, [], seeded(99));
    expect(a).toHaveLength(45);
    for (let i = 1; i < a.length; i++) expect(a[i]).not.toBe(a[i - 1]);
  });
});

describe('ortho ad weighting', () => {
  it('about a third of the 14 slots are ortho designs each station', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const a = assignAds(14, [], seeded(seed * 31337));
      const orthoCount = a.filter((i) => AD_DESIGNS[i].ortho).length;
      expect(orthoCount).toBe(5); // round(14/3)
      expect(new Set(a).size).toBe(14);
    }
  });
});
