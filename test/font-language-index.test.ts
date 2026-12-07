// core/font-language-index (解析結果の器 / 代表書体の選択) の test。

import { FontLanguageIndex, pickRepresentativeFaces } from '../src/window/core/font-language-index';

describe('FontLanguageIndex', () => {
  test('set で languagesOf / 進捗が進み、onChange が呼ばれる', () => {
    const index = new FontLanguageIndex();
    const calls: number[] = [];
    const off = index.onChange(() => calls.push(index.getProgress().done));

    expect(index.languagesOf('Arial')).toBeUndefined();
    expect(index.isComplete()).toBe(false);

    index.begin(2);
    index.set('Arial', ['latin']);
    expect(index.languagesOf('Arial')).toEqual(['latin']);
    expect(index.isComplete()).toBe(false);
    index.set('Yu Gothic', ['ja', 'latin']);
    expect(index.isComplete()).toBe(true);
    expect(calls).toEqual([0, 1, 2]);

    off();
    index.set('X', []);
    expect(calls).toHaveLength(3);
  });
});

describe('pickRepresentativeFaces', () => {
  const face = (family: string, style: string) => ({
    family,
    style,
    postscriptName: `${family}-${style}`,
  });

  test('Regular を優先', () => {
    const m = pickRepresentativeFaces([
      face('A', 'Bold'),
      face('A', 'Regular'),
      face('A', 'Italic'),
    ]);
    expect(m.get('A')!.style).toBe('Regular');
  });

  test('Regular が無ければ italic でない最初のもの', () => {
    const m = pickRepresentativeFaces([
      face('A', 'Light Italic'),
      face('A', 'Light'),
      face('A', 'Bold'),
    ]);
    expect(m.get('A')!.style).toBe('Light');
  });

  test('全部 italic なら先頭 / family ごとに 1 つ', () => {
    const m = pickRepresentativeFaces([
      face('A', 'Italic'),
      face('B', 'Book'),
      face('A', 'Bold Italic'),
    ]);
    expect(m.get('A')!.style).toBe('Italic');
    expect(m.get('B')!.style).toBe('Book');
    expect(m.size).toBe(2);
  });
});
