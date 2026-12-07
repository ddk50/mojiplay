// core/font-language (対応言語の判定 / フィルタ) の test。

import {
  cjkCodePagesFromRange,
  detectLanguages,
  EMPTY_FILTER,
  FALLBACK_SAMPLE,
  FILTER_PRESETS,
  LANGUAGES,
  matchesFontFilter,
  nextConstraint,
  sampleTextFor,
  type FontFilter,
  type LanguageId,
} from '../src/window/core/font-language';

/** 文字列に含まれる文字のグリフだけを持つ fake フォント。 */
function glyphs(...chunks: string[]): (cp: number) => boolean {
  const set = new Set(chunks.flatMap((c) => Array.from(c)).map((ch) => ch.codePointAt(0)));
  return (cp) => set.has(cp);
}
const probe = (id: LanguageId): string => LANGUAGES.find((l) => l.id === id)!.probe;

describe('detectLanguages', () => {
  test('代表文字を全部持つ言語だけを LANGUAGES 順で返す', () => {
    expect(detectLanguages(glyphs(probe('latin'), probe('ja')))).toEqual(['ja', 'latin']);
  });

  test('代表文字が 1 つでも欠けたら非対応', () => {
    expect(detectLanguages(glyphs(probe('latin').slice(1)))).toEqual([]);
  });

  test('コードページ宣言なし (null) ならグリフだけで判定', () => {
    const all = glyphs(probe('ja'), probe('zh-Hans'), probe('ko'));
    expect(detectLanguages(all, null)).toEqual(['ja', 'zh-Hans', 'ko']);
  });

  test('CJK のコードページを宣言しているフォントは宣言していない CJK 言語を落とす', () => {
    // 中国語フォント (例: Microsoft YaHei) は仮名も持つが JIS を宣言しない
    const yahei = glyphs(probe('ja'), probe('zh-Hans'), probe('latin'));
    expect(detectLanguages(yahei, { ja: false, zhHans: true, zhHant: false, ko: false })).toEqual([
      'latin',
      'zh-Hans',
    ]);
  });

  test('CJK のコードページが全部 false ならグリフだけで判定 (宣言なし扱い)', () => {
    const f = glyphs(probe('ja'));
    expect(detectLanguages(f, { ja: false, zhHans: false, zhHant: false, ko: false })).toEqual([
      'ja',
    ]);
  });
});

describe('cjkCodePagesFromRange', () => {
  test('bit 17/18/19/20/21 を読む', () => {
    expect(cjkCodePagesFromRange([1 << 17, 0])).toEqual({
      ja: true,
      zhHans: false,
      zhHant: false,
      ko: false,
    });
    expect(cjkCodePagesFromRange([(1 << 18) | (1 << 20), 0])).toMatchObject({
      zhHans: true,
      zhHant: true,
    });
    expect(cjkCodePagesFromRange([1 << 21, 0])).toMatchObject({ ko: true });
  });

  test('実フォントの値: Yu Mincho = JIS のみ / Microsoft YaHei = GB のみ', () => {
    expect(cjkCodePagesFromRange([537002143, 0])).toEqual({
      ja: true,
      zhHans: false,
      zhHant: false,
      ko: false,
    });
    expect(cjkCodePagesFromRange([262175, 0])).toEqual({
      ja: false,
      zhHans: true,
      zhHant: false,
      ko: false,
    });
  });

  test('bit 31 が立っていても (負数扱いにならず) 読める', () => {
    expect(cjkCodePagesFromRange([(1 << 31) | (1 << 17), 0])).toMatchObject({ ja: true });
  });

  test('配列でない / 空なら null', () => {
    expect(cjkCodePagesFromRange(undefined)).toBeNull();
    expect(cjkCodePagesFromRange([])).toBeNull();
    expect(cjkCodePagesFromRange({ a: 1 })).toBeNull();
  });
});

describe('sampleTextFor', () => {
  test('日本語対応なら日本語の例文を優先', () => {
    expect(sampleTextFor(['latin', 'ja'])).toBe(LANGUAGES.find((l) => l.id === 'ja')!.sample);
  });
  test('欧文のみなら欧文の例文', () => {
    expect(sampleTextFor(['latin', 'greek'])).toBe(LANGUAGES.find((l) => l.id === 'latin')!.sample);
  });
  test('未解析 / 対応言語なしは FALLBACK', () => {
    expect(sampleTextFor(undefined)).toBe(FALLBACK_SAMPLE);
    expect(sampleTextFor([])).toBe(FALLBACK_SAMPLE);
  });
});

describe('matchesFontFilter', () => {
  const latinOnly: LanguageId[] = ['latin', 'cyrillic', 'greek'];
  const jaLatin: LanguageId[] = ['ja', 'latin'];
  const preset = (id: string): FontFilter => ({
    query: '',
    languages: FILTER_PRESETS.find((p) => p.id === id)!.languages,
  });

  test('空フィルタは全件 (未解析も含む)', () => {
    expect(matchesFontFilter('Arial', latinOnly, EMPTY_FILTER)).toBe(true);
    expect(matchesFontFilter('Arial', undefined, EMPTY_FILTER)).toBe(true);
  });

  test('検索は family の部分一致 (大文字小文字無視)', () => {
    const f: FontFilter = { query: ' gothic ', languages: {} };
    expect(matchesFontFilter('Yu Gothic', jaLatin, f)).toBe(true);
    expect(matchesFontFilter('Arial', latinOnly, f)).toBe(false);
  });

  test('require / exclude', () => {
    const f: FontFilter = { query: '', languages: { ja: 'require', ko: 'exclude' } };
    expect(matchesFontFilter('Yu Gothic', jaLatin, f)).toBe(true);
    expect(matchesFontFilter('Arial', latinOnly, f)).toBe(false);
    expect(matchesFontFilter('X', ['ja', 'ko'], f)).toBe(false);
  });

  test("'any' は条件なし扱い", () => {
    const f: FontFilter = { query: '', languages: { ja: 'any' } };
    expect(matchesFontFilter('Arial', undefined, f)).toBe(true);
  });

  test('言語条件があるとき未解析フォントは出さない', () => {
    expect(matchesFontFilter('Arial', undefined, preset('latin-only'))).toBe(false);
  });

  test('プリセット「英文のみ」: キリル / ギリシャ持ちの欧文フォントは残し、和文は落とす', () => {
    expect(matchesFontFilter('Arial', latinOnly, preset('latin-only'))).toBe(true);
    expect(matchesFontFilter('Yu Gothic', jaLatin, preset('latin-only'))).toBe(false);
  });

  test('プリセット「日本語+英文」', () => {
    expect(matchesFontFilter('Yu Gothic', jaLatin, preset('ja-latin'))).toBe(true);
    expect(matchesFontFilter('Arial', latinOnly, preset('ja-latin'))).toBe(false);
  });
});

describe('nextConstraint (トグルチップのクリック順)', () => {
  test('指定なし → 対応 → 除外 → 指定なし', () => {
    expect(nextConstraint(undefined)).toBe('require');
    expect(nextConstraint('any')).toBe('require');
    expect(nextConstraint('require')).toBe('exclude');
    expect(nextConstraint('exclude')).toBe('any');
  });
});

describe('LANGUAGES', () => {
  test('チップ用の短い表示名は 2 列グリッドに収まる長さ (4 文字以内)', () => {
    for (const l of LANGUAGES) expect(Array.from(l.shortLabel).length).toBeLessThanOrEqual(4);
  });
});
