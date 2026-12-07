// core/font-style-filter (スタイルの絞り込み) と font-catalog の closestStyle の test。

import {
  matchesStyleFilter,
  previewStyleFor,
  type StyleFeatureId,
} from '../src/window/core/font-style-filter';
import { closestStyle, parseStyle, type StyleInfo } from '../src/window/core/font-catalog';

const s = (weight: number, italic = false): StyleInfo => ({ label: '', weight, italic });
const set = (...ids: StyleFeatureId[]) => new Set<StyleFeatureId>(ids);

// Yu Gothic 相当 (Light / Regular / Medium / Bold、イタリック無し)
const yuGothic = [s(300), s(400), s(500), s(700)];
// Arial 相当 (Regular / Bold + それぞれ Italic、Black)
const arial = [s(400), s(400, true), s(700), s(700, true), s(900)];

describe('matchesStyleFilter', () => {
  test('何も選ばなければ全部通す', () => {
    expect(matchesStyleFilter([s(400)], set())).toBe(true);
  });

  test('太さの区切り', () => {
    expect(matchesStyleFilter(yuGothic, set('light'))).toBe(true);
    expect(matchesStyleFilter(yuGothic, set('medium'))).toBe(true);
    expect(matchesStyleFilter(yuGothic, set('black'))).toBe(false);
    expect(matchesStyleFilter([s(600)], set('bold'))).toBe(true); // SemiBold も太字
    expect(matchesStyleFilter([s(350)], set('light'))).toBe(true); // SemiLight は細字
    expect(matchesStyleFilter([s(800)], set('black'))).toBe(true);
  });

  test('複数選択は AND', () => {
    expect(matchesStyleFilter(arial, set('bold', 'italic'))).toBe(true);
    expect(matchesStyleFilter(yuGothic, set('bold', 'italic'))).toBe(false);
  });
});

describe('previewStyleFor', () => {
  test('weight 系が 1 つならその weight / イタリックは italic', () => {
    expect(previewStyleFor(set('bold'))).toEqual({ weight: 700, italic: false });
    expect(previewStyleFor(set('light', 'italic'))).toEqual({ weight: 300, italic: true });
  });

  test('weight 系が 0 個 / 複数なら 400', () => {
    expect(previewStyleFor(set())).toEqual({ weight: 400, italic: false });
    expect(previewStyleFor(set('bold', 'black'))).toEqual({ weight: 400, italic: false });
  });
});

describe('closestStyle', () => {
  test('完全一致', () => {
    expect(closestStyle(arial, 700, true)).toMatchObject({ weight: 700, italic: true });
  });

  test('italic の一致を優先し、weight は近いもの', () => {
    expect(closestStyle(arial, 600, true)).toMatchObject({ weight: 700, italic: true });
    expect(closestStyle(yuGothic, 700, true)).toMatchObject({ weight: 700, italic: false });
  });

  test('同じ差なら太い方', () => {
    expect(closestStyle([s(400), s(600)], 500, false).weight).toBe(600);
  });

  test('空なら既定 (Regular)', () => {
    expect(closestStyle([], 700, false)).toMatchObject({ weight: 400 });
  });
});

describe('parseStyle (Windows の中間ウェイト)', () => {
  test('SemiLight / Semi Light は 350', () => {
    expect(parseStyle('SemiLight').weight).toBe(350);
    expect(parseStyle('Semi Light').weight).toBe(350);
  });
});
