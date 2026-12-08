// ToolCursor (tool が宣言するカーソル指定) → CSS cursor 値。
//
// svg は data URL 化して `url("...") hotX hotY, default` にする。fallback の default は
// 画像を読めなかったときの保険 (CSS 仕様上、url() の後ろに keyword が必須)。

import type { ToolCursor } from '../usecases/tools/tool-interface';

export function toCssCursor(cursor: ToolCursor): string {
  if (cursor.kind === 'keyword') return cursor.value;
  const url = `data:image/svg+xml,${encodeURIComponent(cursor.svg)}`;
  return `url("${url}") ${cursor.hotX} ${cursor.hotY}, default`;
}
