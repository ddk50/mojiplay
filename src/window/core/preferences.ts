// ユーザー設定 (mojiplay-preferences.json) の形式と解釈。fabric / DOM / Electron 非依存。
//
// ドキュメント (.mply) とは独立した「ユーザーの好み」。.mply を開き直しても保持される。
// 保存先の決定 / 読み書きは host/ipc.ts + repository/file-system-preferences.ts。
//
// 形式: { "format": "mojiplay-preferences", "version": 1, "favoriteFonts": [family, ...] }
// 将来の版が足したキーを旧版が消さないよう、未知のキーは raw に残して書き戻す。

export const PREFERENCES_FORMAT = 'mojiplay-preferences';
export const PREFERENCES_VERSION = 1;

export interface Preferences {
  /** お気に入りフォントの family 名 (重複なし)。 */
  readonly favoriteFonts: ReadonlyArray<string>;
}

export const DEFAULT_PREFERENCES: Preferences = { favoriteFonts: [] };

/** 読み込んだ JSON オブジェクト全体 (未知キー保持用)。 */
export type RawPreferences = Readonly<Record<string, unknown>>;

export type ParsePreferencesResult =
  | { readonly ok: true; readonly prefs: Preferences; readonly raw: RawPreferences }
  | { readonly ok: false; readonly message: string };

/** ファイル内容を解釈する。content === null (ファイル無し) は既定値。 */
export function parsePreferences(content: string | null): ParsePreferencesResult {
  if (content === null || content.trim() === '') {
    return { ok: true, prefs: DEFAULT_PREFERENCES, raw: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    return { ok: false, message: `JSON として読めません: ${(err as Error).message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: 'オブジェクトではありません' };
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.format !== PREFERENCES_FORMAT) {
    return { ok: false, message: `format が ${PREFERENCES_FORMAT} ではありません` };
  }
  if (typeof raw.version !== 'number' || raw.version > PREFERENCES_VERSION) {
    return { ok: false, message: `未対応の version です: ${String(raw.version)}` };
  }
  const favs = Array.isArray(raw.favoriteFonts)
    ? Array.from(new Set(raw.favoriteFonts.filter((x): x is string => typeof x === 'string')))
    : [];
  return { ok: true, prefs: { favoriteFonts: favs }, raw };
}

/** 書き出し用 JSON。raw の未知キーは残す。人が読めるよう整形する。 */
export function serializePreferences(prefs: Preferences, raw: RawPreferences = {}): string {
  return (
    JSON.stringify(
      {
        ...raw,
        format: PREFERENCES_FORMAT,
        version: PREFERENCES_VERSION,
        favoriteFonts: [...prefs.favoriteFonts],
      },
      null,
      2,
    ) + '\n'
  );
}
