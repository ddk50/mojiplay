// ユーザー設定ファイル (mojiplay-preferences.json) の置き場所決定と読み書き (main process)。
//
// electron を import しない (= jest から本物の fs + 一時フォルダでテストできる)。
// electron 由来の値 (env / app.isPackaged / app.getPath) は ipc.ts が引数で渡す。

import * as fs from 'fs';
import * as path from 'path';
import type { IpcPreferencesLoadResult, IpcSaveResult } from '../electron-ipc';

export const PREFERENCES_FILE = 'mojiplay-preferences.json';

export interface PreferencesLocationInput {
  /** electron-builder portable が渡す元 exe のフォルダ (process.env.PORTABLE_EXECUTABLE_DIR)。 */
  readonly portableDir: string | undefined;
  readonly isPackaged: boolean;
  /** app.getPath('exe') */
  readonly exePath: string;
  /** app.getPath('userData') */
  readonly userDataPath: string;
}

/**
 * 設定ファイルのパス。バックアップしやすいよう exe と同じフォルダに置く
 * (%APPDATA% は隠しフォルダでバックアップから漏れやすいため)。
 *   - portable exe: 一時フォルダに展開して起動するので exePath は展開先。元 exe の場所は portableDir
 *   - unpacked (npm run pack): exe のあるフォルダ
 *   - 開発 (npm start): exe は node_modules の electron なので userData に逃がす
 */
export function resolvePreferencesPath(input: PreferencesLocationInput): string {
  const dir =
    input.portableDir || (input.isPackaged ? path.dirname(input.exePath) : input.userDataPath);
  return path.join(dir, PREFERENCES_FILE);
}

/**
 * tmp + rename による atomic 書き込み。直接 writeFile は書き込み中のクラッシュ /
 * 電源断 / disk full で旧ファイルが半端な状態で破壊されるリスクがあるため禁止。
 * POSIX rename(2) / Windows MoveFileEx は同一ファイルシステム内で atomic = 旧ファイルか
 * 新ファイルのいずれかしか観測されない。tmp 名は pid + Date.now() で同時保存衝突を回避。
 * 失敗時は tmp を片付けて例外を投げ直す。
 */
export function writeFileAtomic(filePath: string, content: string): void {
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // rename 前なら tmp が残る、rename 後なら tmp は無い
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      /* tmp が無ければ無視 */
    }
    throw err;
  }
}

/** 読み込み。ファイルが無ければ content: null (初回)。 */
export function readPreferencesFile(filePath: string): IpcPreferencesLoadResult {
  try {
    if (!fs.existsSync(filePath)) return { ok: true, filePath, content: null };
    return { ok: true, filePath, content: fs.readFileSync(filePath, 'utf-8') };
  } catch (err) {
    return { ok: false, filePath, reason: (err as Error).message };
  }
}

/** atomic 上書き。 */
export function writePreferencesFile(filePath: string, json: string): IpcSaveResult {
  try {
    writeFileAtomic(filePath, json);
    return { success: true, filePath };
  } catch (err) {
    return { success: false, reason: (err as Error).message };
  }
}
