// family → 対応言語 の索引 (解析結果の器)。fabric / DOM / fontkit 非依存。
//
// 解析 (presenter/font-language-scanner.ts) は全フォントを読むので時間がかかり、
// その間もフォントビューワーは開ける。進捗と途中結果を購読できる stateful な器として
// class にしている (FontCatalog と同じ流儀で、Web API への接触は持たない)。

import type { LanguageId } from './font-language';

export interface ScanProgress {
  readonly done: number;
  readonly total: number;
}

/** 同じ family の中から言語解析に使う代表 1 書体を選ぶための最小情報。 */
export interface FaceEntry {
  readonly family: string;
  readonly style: string;
  readonly postscriptName: string;
}

export class FontLanguageIndex {
  private readonly byFamily = new Map<string, ReadonlyArray<LanguageId>>();
  private progress: ScanProgress = { done: 0, total: 0 };
  private readonly listeners = new Set<() => void>();

  /** 解析前 / 解析中で未到達の family は undefined。 */
  languagesOf(family: string): ReadonlyArray<LanguageId> | undefined {
    return this.byFamily.get(family);
  }

  getProgress(): ScanProgress {
    return this.progress;
  }

  isComplete(): boolean {
    return this.progress.total > 0 && this.progress.done >= this.progress.total;
  }

  begin(total: number): void {
    this.progress = { done: 0, total };
    this.notify();
  }

  set(family: string, languages: ReadonlyArray<LanguageId>): void {
    this.byFamily.set(family, languages);
    this.progress = { done: this.progress.done + 1, total: this.progress.total };
    this.notify();
  }

  /** 更新通知。返値は unsubscribe。 */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }
}

const REGULAR_STYLE = /^(regular|normal|book|roman|標準)$/i;

/**
 * family ごとに代表書体 1 つを選ぶ。Regular を優先し、無ければ italic でない最初のもの、
 * それも無ければ先頭。対応言語は同じ family なら書体間でほぼ同じなので 1 つ読めば足りる。
 */
export function pickRepresentativeFaces<T extends FaceEntry>(
  faces: ReadonlyArray<T>,
): Map<string, T> {
  const groups = new Map<string, T[]>();
  for (const f of faces) {
    let g = groups.get(f.family);
    if (!g) {
      g = [];
      groups.set(f.family, g);
    }
    g.push(f);
  }
  const out = new Map<string, T>();
  for (const [family, g] of groups) {
    const pick =
      g.find((f) => REGULAR_STYLE.test(f.style.trim())) ??
      g.find((f) => !/italic|oblique/i.test(f.style)) ??
      g[0];
    out.set(family, pick);
  }
  return out;
}
