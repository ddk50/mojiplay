// フォントビューワーの「スタイル」フィルタ (太さ / イタリック)。fabric / DOM 非依存。
//
// family が持つ書体一覧 (FontCatalog.stylesOf) に対して判定する。チップを複数選んだら
// 「全部を持っている family」(AND)。例: 太字 + イタリック = 太字の書体とイタリックの書体を
// どちらも持つ family。
//
// 選んだスタイルはプレビューの描画 (previewStyleFor) と、フォントを選んだときの
// サイドバーのスタイル合わせ (font-catalog.ts の closestStyle) にも使う。

import type { StyleInfo } from './font-catalog';

export type StyleFeatureId = 'light' | 'regular' | 'medium' | 'bold' | 'black' | 'italic';

export interface StyleFeature {
  readonly id: StyleFeatureId;
  /** チップの表示名。 */
  readonly label: string;
  /** チップの説明 (title)。 */
  readonly title: string;
  readonly matches: (s: StyleInfo) => boolean;
  /** プレビュー / サイドバー合わせに使う代表 weight (italic は無し)。 */
  readonly weight?: number;
}

/** 表示順。weight の区切りは CSS font-weight の慣用名に合わせる。 */
export const STYLE_FEATURES: ReadonlyArray<StyleFeature> = [
  {
    id: 'light',
    label: '細字',
    title: 'Thin / Light (〜350)',
    matches: (s) => s.weight <= 350,
    weight: 300,
  },
  {
    id: 'regular',
    label: '標準',
    title: 'Regular (400)',
    matches: (s) => s.weight > 350 && s.weight < 450,
    weight: 400,
  },
  {
    id: 'medium',
    label: '中太',
    title: 'Medium (500)',
    matches: (s) => s.weight >= 450 && s.weight < 550,
    weight: 500,
  },
  {
    id: 'bold',
    label: '太字',
    title: 'SemiBold / Bold (600〜700)',
    matches: (s) => s.weight >= 550 && s.weight < 750,
    weight: 700,
  },
  {
    id: 'black',
    label: '極太',
    title: 'ExtraBold / Black (800〜)',
    matches: (s) => s.weight >= 750,
    weight: 900,
  },
  { id: 'italic', label: 'イタリック', title: 'Italic / Oblique', matches: (s) => s.italic },
];

const BY_ID = new Map(STYLE_FEATURES.map((f) => [f.id, f]));

/** family の書体一覧が、選ばれたスタイルを全部持っているか。何も選ばれていなければ true。 */
export function matchesStyleFilter(
  styles: ReadonlyArray<StyleInfo>,
  selected: ReadonlySet<StyleFeatureId>,
): boolean {
  for (const id of selected) {
    const f = BY_ID.get(id);
    if (f && !styles.some(f.matches)) return false;
  }
  return true;
}

/**
 * プレビューをどの書体で描くか。weight 系がちょうど 1 つ選ばれていればその weight、
 * それ以外 (0 個 / 複数) は 400。イタリックが選ばれていれば italic。
 */
export function previewStyleFor(selected: ReadonlySet<StyleFeatureId>): {
  weight: number;
  italic: boolean;
} {
  const weights = STYLE_FEATURES.filter((f) => f.weight !== undefined && selected.has(f.id));
  return {
    weight: weights.length === 1 ? weights[0].weight! : 400,
    italic: selected.has('italic'),
  };
}
