// フォントの対応言語 (= 書記体系) の判定とフィルタ条件の評価。fabric / DOM / fontkit 非依存。
//
// 判定は 2 段:
//   1. 「その言語の代表文字のグリフを全部持っているか」(cmap coverage)
//   2. CJK は OS/2 ulCodePageRange の宣言 (JIS / GB / Big5 / 韓国) で絞る
// 2 が要るのは、中国語フォント (Microsoft YaHei / SimSun 等) や韓国語フォント
// (Malgun Gothic) も仮名グリフを持っていて 1 だけだと「日本語対応」になってしまうため。
// 漢字の字形は中国 / 韓国式なので、和文フォントを探す用途では誤判定になる。
// コードページ bit を 1 つも宣言していないフォント (一部のフリーフォント) は 1 だけで判定する。
//
// グリフ有無 (hasGlyph) とコードページは caller (presenter/font-language-scanner.ts) が
// fontkit で供給する。
//
// 代表文字の選び方:
//   - 日本語: かな + 常用漢字。中国語フォントは仮名を持たないことが多いので区別できる
//   - 中国語 (簡体字): 簡体字にしか無い字形 (这 们 说 过)。JIS には無いので和文フォントは落ちる
//   - 中国語 (繁体字): 注音符号 (ㄅㄆㄇ) + 繁体字。和文フォントは注音符号を持たない
//   - 欧文系はアルファベット / 数字

export type LanguageId = 'latin' | 'ja' | 'zh-Hans' | 'zh-Hant' | 'ko' | 'cyrillic' | 'greek';

export interface LanguageDef {
  readonly id: LanguageId;
  /** UI 表示名 (日本語)。一覧のバッジ / 適用中フィルタの chip で使う。 */
  readonly label: string;
  /** フィルタのトグルチップ (2 列グリッド) に収まる短い表示名。 */
  readonly shortLabel: string;
  /** 全部のグリフを持っていれば「対応」とみなす代表文字。 */
  readonly probe: string;
  /** フォントの対応言語に合わせたプレビュー例文。 */
  readonly sample: string;
}

/** 表示順 = プレビュー例文の優先順 (先に該当したものを使う)。 */
export const LANGUAGES: ReadonlyArray<LanguageDef> = [
  {
    id: 'ja',
    label: '日本語',
    shortLabel: '日本語',
    probe: 'あいうえおんアイウエオン日本語漢字',
    sample: 'あのイーハトーヴォの永い文字 Aa',
  },
  {
    id: 'latin',
    label: '英文 (ラテン文字)',
    shortLabel: '英文',
    probe: 'ABCXYZabcxyz0123456789',
    sample: 'The quick brown fox jumps',
  },
  {
    id: 'zh-Hans',
    label: '中国語 (簡体字)',
    shortLabel: '簡体字',
    probe: '这们说过',
    sample: '天地玄黄 这是汉字',
  },
  {
    id: 'zh-Hant',
    label: '中国語 (繁体字)',
    shortLabel: '繁体字',
    probe: 'ㄅㄆㄇ這說們',
    sample: '天地玄黃 這是漢字',
  },
  {
    id: 'ko',
    label: '韓国語',
    shortLabel: '韓国語',
    probe: '가나다라한글',
    sample: '다람쥐 헌 쳇바퀴에 타고파',
  },
  {
    id: 'cyrillic',
    label: 'キリル文字',
    shortLabel: 'キリル',
    probe: 'АБВЖЯабвжя',
    sample: 'Съешь же ещё этих булок',
  },
  {
    id: 'greek',
    label: 'ギリシャ文字',
    shortLabel: 'ギリシャ',
    probe: 'ΑΒΓΩαβγω',
    sample: 'Ζαφείρι δέξου πάγκαλο',
  },
];

/** 言語が判定できていない (解析前 / 解析失敗) フォント用の例文。 */
export const FALLBACK_SAMPLE = 'あア永 Aa';

/** OS/2 ulCodePageRange のうち CJK 判定に使う宣言。 */
export interface CjkCodePages {
  readonly ja: boolean;
  readonly zhHans: boolean;
  readonly zhHant: boolean;
  readonly ko: boolean;
}

/**
 * OS/2 ulCodePageRange ([ulCodePageRange1, ulCodePageRange2]) から CJK の宣言を取り出す。
 * bit 17 = JIS/Japan, 18 = GB2312, 19 = Korean Wansung, 20 = Big5, 21 = Korean Johab。
 * 不正な値 / OS/2 version 0 (= フィールド無し) は null。
 */
export function cjkCodePagesFromRange(range: unknown): CjkCodePages | null {
  if (!Array.isArray(range) || typeof range[0] !== 'number') return null;
  const r1 = range[0] >>> 0;
  const bit = (n: number): boolean => (r1 & (1 << n)) !== 0;
  return { ja: bit(17), zhHans: bit(18), zhHant: bit(20), ko: bit(19) || bit(21) };
}

const CJK_CODE_PAGE: Partial<Record<LanguageId, keyof CjkCodePages>> = {
  ja: 'ja',
  'zh-Hans': 'zhHans',
  'zh-Hant': 'zhHant',
  ko: 'ko',
};

/**
 * 対応言語を判定する。LANGUAGES の順で返す。
 * codePages が CJK の宣言を 1 つでも持つなら、CJK 言語はグリフに加えて宣言も必須。
 */
export function detectLanguages(
  hasGlyph: (codePoint: number) => boolean,
  codePages: CjkCodePages | null = null,
): LanguageId[] {
  const declaresCjk =
    !!codePages && (codePages.ja || codePages.zhHans || codePages.zhHant || codePages.ko);
  return LANGUAGES.filter((lang) => {
    if (!Array.from(lang.probe).every((ch) => hasGlyph(ch.codePointAt(0)!))) return false;
    const cp = CJK_CODE_PAGE[lang.id];
    return !(cp && declaresCjk && !codePages![cp]);
  }).map((lang) => lang.id);
}

/** プレビュー例文: 対応言語のうち LANGUAGES 順で最初のもの。未判定 / 該当なしは FALLBACK。 */
export function sampleTextFor(languages: ReadonlyArray<LanguageId> | undefined): string {
  if (!languages) return FALLBACK_SAMPLE;
  const hit = LANGUAGES.find((l) => languages.includes(l.id));
  return hit ? hit.sample : FALLBACK_SAMPLE;
}

// ── フィルタ ─────────────────────────────────────────────────────────────

/** 言語ごとの条件。'any' = 問わない / 'require' = 対応必須 / 'exclude' = 非対応必須。 */
export type LanguageConstraint = 'any' | 'require' | 'exclude';

export interface FontFilter {
  /** family 名の部分一致 (大文字小文字無視)。空なら全件。 */
  readonly query: string;
  readonly languages: Readonly<Partial<Record<LanguageId, LanguageConstraint>>>;
}

export const EMPTY_FILTER: FontFilter = { query: '', languages: {} };

/** トグルチップのクリックで回す順: 指定なし → 対応 (✓) → 除外 (✕) → 指定なし。 */
export function nextConstraint(c: LanguageConstraint | undefined): LanguageConstraint {
  if (c === 'require') return 'exclude';
  if (c === 'exclude') return 'any';
  return 'require';
}

/** 言語条件が 1 つでも有効か ('any' 以外があるか)。 */
export function hasLanguageConstraint(filter: FontFilter): boolean {
  return Object.values(filter.languages).some((c) => c !== undefined && c !== 'any');
}

/**
 * フィルタ判定。languages が undefined (= まだ解析していない) のフォントは、
 * 言語条件が有効な間は除外する (判定できないものを「対応」と見せない)。
 */
export function matchesFontFilter(
  family: string,
  languages: ReadonlyArray<LanguageId> | undefined,
  filter: FontFilter,
): boolean {
  const q = filter.query.trim().toLowerCase();
  if (q && !family.toLowerCase().includes(q)) return false;
  if (!hasLanguageConstraint(filter)) return true;
  if (!languages) return false;
  for (const [id, c] of Object.entries(filter.languages) as [LanguageId, LanguageConstraint][]) {
    if (c === 'require' && !languages.includes(id)) return false;
    if (c === 'exclude' && languages.includes(id)) return false;
  }
  return true;
}

/** プリセット。ユーザーの典型ユースケース (欧文フォントだけ / 和欧両対応) を 1 クリックで。 */
export interface FilterPreset {
  readonly id: string;
  readonly label: string;
  readonly languages: Readonly<Partial<Record<LanguageId, LanguageConstraint>>>;
}

export const FILTER_PRESETS: ReadonlyArray<FilterPreset> = [
  {
    id: 'latin-only',
    label: '英文のみ',
    // CJK 系を持たない欧文フォント (キリル / ギリシャの有無は問わない)
    languages: {
      latin: 'require',
      ja: 'exclude',
      'zh-Hans': 'exclude',
      'zh-Hant': 'exclude',
      ko: 'exclude',
    },
  },
  { id: 'ja-latin', label: '日本語+英文', languages: { ja: 'require', latin: 'require' } },
];
