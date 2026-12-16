// core/preferences (mojiplay-preferences.json の形式) と core/favorite-fonts の test。

import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  serializePreferences,
} from '../src/window/core/preferences';
import { orderFavoritesFirst } from '../src/window/core/favorite-fonts';

describe('parsePreferences', () => {
  test('ファイル無し (null) / 空は既定値', () => {
    expect(parsePreferences(null)).toEqual({ ok: true, prefs: DEFAULT_PREFERENCES, raw: {} });
    expect(parsePreferences('  ')).toMatchObject({ ok: true, prefs: DEFAULT_PREFERENCES });
  });

  test('favoriteFonts を読む (文字列以外は捨て、重複は畳む)', () => {
    const r = parsePreferences(
      JSON.stringify({
        format: 'mojiplay-preferences',
        version: 1,
        favoriteFonts: ['Yu Gothic', 3, 'Arial', 'Yu Gothic'],
      }),
    );
    expect(r).toMatchObject({ ok: true, prefs: { favoriteFonts: ['Yu Gothic', 'Arial'] } });
  });

  test('壊れた JSON / 別形式 / 新しすぎる version は ok: false', () => {
    expect(parsePreferences('{').ok).toBe(false);
    expect(parsePreferences('[]').ok).toBe(false);
    expect(parsePreferences(JSON.stringify({ format: 'other', version: 1 })).ok).toBe(false);
    expect(
      parsePreferences(JSON.stringify({ format: 'mojiplay-preferences', version: 2 })).ok,
    ).toBe(false);
  });
});

describe('serializePreferences', () => {
  test('format / version を付けて整形 JSON に', () => {
    const json = serializePreferences({ favoriteFonts: ['Arial'] });
    expect(JSON.parse(json)).toEqual({
      format: 'mojiplay-preferences',
      version: 1,
      favoriteFonts: ['Arial'],
    });
    expect(json).toContain('\n  "favoriteFonts"');
  });

  test('読み込み時の未知キーは残す / favoriteFonts は上書き', () => {
    const r = parsePreferences(
      JSON.stringify({
        format: 'mojiplay-preferences',
        version: 1,
        favoriteFonts: ['A'],
        futureKey: { x: 1 },
      }),
    );
    if (!r.ok) throw new Error('parse failed');
    const out = JSON.parse(serializePreferences({ favoriteFonts: ['B'] }, r.raw));
    expect(out).toMatchObject({ futureKey: { x: 1 }, favoriteFonts: ['B'] });
  });
});

describe('orderFavoritesFirst', () => {
  const fav = new Set(['C', 'A']);
  const isFav = (f: string) => fav.has(f);

  test('お気に入りを先頭に (お気に入り / それ以外のそれぞれの中では元の順を保つ)', () => {
    expect(orderFavoritesFirst(['A', 'B', 'C', 'D'], isFav)).toEqual(['A', 'C', 'B', 'D']);
  });

  test('favoritesOnly ならお気に入りだけ', () => {
    expect(orderFavoritesFirst(['A', 'B', 'C', 'D'], isFav, true)).toEqual(['A', 'C']);
  });
});
