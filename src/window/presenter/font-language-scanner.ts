// システムフォントの対応言語をバックグラウンドで解析して FontLanguageIndex に詰める。
//
// 各 family の代表書体 1 つ (pickRepresentativeFaces) を Local Font Access の blob →
// fontkit で parse し、core/font-language.ts の detectLanguages で判定する。
// 和文フォントは 1 ファイル 10〜20MB あり全部読むと数十秒かかるので:
//   - 結果は localStorage に postscriptName 単位でキャッシュ (2 回目以降の起動は即時)
//   - 1 書体ずつ順番に読み、間に setTimeout(0) を挟んで UI を止めない
//
// Web API + fontkit の接触面なので presenter/ 配置。判定ロジック自体は core 側。

import {
  cjkCodePagesFromRange,
  detectLanguages,
  LANGUAGES,
  type LanguageId,
} from '../core/font-language';
import { FontLanguageIndex, pickRepresentativeFaces } from '../core/font-language-index';
import { createFontkitFont } from './font-provider-fontkit';
import { logger } from './logger';

// 判定規則 (core/font-language.ts の probe / コードページ条件) を変えたら version を上げてキャッシュを捨てる
const CACHE_KEY = 'mojiplay.fontLanguages.v1';
const SAVE_EVERY = 10;

type Cache = Record<string, LanguageId[]>;

const KNOWN_IDS = new Set<string>(LANGUAGES.map((l) => l.id));

function loadCache(storage: Storage | null): Cache {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Cache = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((x): x is LanguageId => typeof x === 'string' && KNOWN_IDS.has(x));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCache(storage: Storage | null, cache: Cache): void {
  if (!storage) return;
  try {
    storage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch (err) {
    logger.warn(`[fonts] language cache save failed: ${String(err)}`);
  }
}

const yieldToUi = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** 全 family を解析する。キャッシュ済みは即座に index へ、残りを順番に読む。 */
export async function scanFontLanguages(
  index: FontLanguageIndex,
  fonts: ReadonlyArray<FontData>,
  storage: Storage | null = window.localStorage ?? null,
): Promise<void> {
  const reps = pickRepresentativeFaces(fonts);
  const cache = loadCache(storage);
  index.begin(reps.size);

  const pending: Array<[string, FontData]> = [];
  for (const [family, face] of reps) {
    const hit = cache[face.postscriptName];
    if (hit) index.set(family, hit);
    else pending.push([family, face]);
  }
  if (pending.length === 0) return;
  logger.debug(`[fonts] language scan: ${pending.length} / ${reps.size} families to parse`);

  let sinceSave = 0;
  for (const [family, face] of pending) {
    let langs: LanguageId[] = [];
    try {
      const font = await createFontkitFont(await face.blob(), face.postscriptName);
      let codePages = null;
      try {
        codePages = cjkCodePagesFromRange(font['OS/2']?.codePageRange);
      } catch {
        // OS/2 テーブルが壊れている → グリフだけで判定
      }
      langs = detectLanguages((cp) => font.hasGlyphForCodePoint(cp), codePages);
    } catch (err) {
      // 解析できないフォントは「対応言語なし」として記録 (毎回読み直さない)
      logger.warn(`[fonts] language scan failed for ${family}: ${String(err)}`);
    }
    cache[face.postscriptName] = langs;
    index.set(family, langs);
    if (++sinceSave >= SAVE_EVERY) {
      saveCache(storage, cache);
      sinceSave = 0;
    }
    await yieldToUi();
  }
  saveCache(storage, cache);
}
