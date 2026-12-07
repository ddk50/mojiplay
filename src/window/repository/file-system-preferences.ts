// FileSystemPreferencesRepository: PreferencesRepository の Electron / fs 実装。
//
// IPC (load-preferences / save-preferences) と JSON 形式の解釈 (core/preferences.ts) を
// 繋ぐ。読み込んだファイルの未知キーは保持して、保存時に書き戻す (将来の版との互換)。

import type {
  PreferencesLoadResult,
  PreferencesRepository,
  PreferencesSaveResult,
} from './preferences-interface';
import {
  parsePreferences,
  serializePreferences,
  type Preferences,
  type RawPreferences,
} from '../core/preferences';

export class FileSystemPreferencesRepository implements PreferencesRepository {
  private raw: RawPreferences = {};

  async load(): Promise<PreferencesLoadResult> {
    if (!window.electronIPC?.loadPreferences) {
      return { ok: false, message: 'electronIPC.loadPreferences が未配線', filePath: '' };
    }
    const r = await window.electronIPC.loadPreferences();
    if (!r.ok) return { ok: false, message: r.reason, filePath: r.filePath };
    const parsed = parsePreferences(r.content);
    if (!parsed.ok) return { ok: false, message: parsed.message, filePath: r.filePath };
    this.raw = parsed.raw;
    return { ok: true, prefs: parsed.prefs, filePath: r.filePath };
  }

  async save(prefs: Preferences): Promise<PreferencesSaveResult> {
    if (!window.electronIPC?.savePreferences) {
      return { ok: false, message: 'electronIPC.savePreferences が未配線' };
    }
    const r = await window.electronIPC.savePreferences(serializePreferences(prefs, this.raw));
    return r.success ? { ok: true } : { ok: false, message: r.reason };
  }
}
