// PreferencesRepository: ユーザー設定 (お気に入りフォント等) の永続化境界。
// DocumentRepository と同じく top-level repository/ に interface + 実装を併置。
// 実装は file-system-preferences.ts (保存先は exe と同じフォルダの mojiplay-preferences.json)。

import type { Preferences } from '../core/preferences';

export type PreferencesLoadResult =
  | { readonly ok: true; readonly prefs: Preferences; readonly filePath: string }
  | { readonly ok: false; readonly message: string; readonly filePath: string };

export type PreferencesSaveResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

export interface PreferencesRepository {
  /** ファイルが無ければ既定値で ok。壊れていれば ok: false (呼び側は上書きしないこと)。 */
  load(): Promise<PreferencesLoadResult>;
  save(prefs: Preferences): Promise<PreferencesSaveResult>;
}
