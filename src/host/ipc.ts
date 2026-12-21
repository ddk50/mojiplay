// IPC 入口: renderer (preload 経由) からの ipcRenderer.invoke を受け取る
// ipcMain.handle ハンドラを 1 ファイルに集約。
//
// renderer 側の出口は src/preload.ts (ElectronIPC 契約の impl)、
// 契約 (channel 名 / 引数 / 戻り値の型) は src/electron-ipc.ts。
// この 3 ファイルが mojiplay の IPC 境界の全部。
//
// 設計メモ:
//  - close guard 用の dirty/allowClose 状態はここに閉じる (renderer は push 型で
//    'set-dirty' / 'app-close-response' を投げてくる、main.ts は isCloseBlocked()
//    だけを読む)。
//  - 副作用 (fs / dialog / clipboard) はメインプロセスでのみ実行可能。
//  - 戻り値は IpcSaveResult / IpcOpenResult / IpcDiscardChoice などの単純な
//    success/reason DTO で渡し、Use Case 層の domain 型への翻訳は
//    repository/file-system-document.ts が担う。

import { app, ipcMain, BrowserWindow, dialog, clipboard, nativeImage } from 'electron';
import * as fs from 'fs';
import log from 'electron-log';
import type {
  IpcSaveResult,
  IpcOpenResult,
  IpcDiscardChoice,
  IpcPreferencesLoadResult,
  IpcFontZipAddResult,
} from '../electron-ipc';
import { FontZipWriter } from './font-zip';
import { listFontNames, userFontDir } from './user-fonts';
import {
  readPreferencesFile,
  resolvePreferencesPath,
  writeFileAtomic,
  writePreferencesFile,
} from './preferences-file';

/** 設定ファイルのパス (置き場所の規則は preferences-file.ts の resolvePreferencesPath)。 */
function preferencesPath(): string {
  return resolvePreferencesPath({
    portableDir: process.env.PORTABLE_EXECUTABLE_DIR,
    isPackaged: app.isPackaged,
    exePath: app.getPath('exe'),
    userDataPath: app.getPath('userData'),
  });
}

// ── Close guard state ──
// 'set-dirty' で renderer から dirty 値を受け取り、'app-close-response' で
// 'destroy' (= 閉じてよし) を受けたら allowClose を立てる。main.ts の
// wireCloseGuard は isCloseBlocked() のみを参照する。
let isDirty = false;
let allowClose = false;

export function isCloseBlocked(): boolean {
  return !allowClose && isDirty;
}

// 書き出し中のフォント zip (同時に 1 つだけ)
let fontZip: FontZipWriter | null = null;

export function registerIpcHandlers(): void {
  // ── 画像 / クリップボード系 ──

  // renderer から base64 PNG dataURL を受け取り、ファイルに書き出す
  ipcMain.handle('save-png', async (_event, base64Data: string): Promise<IpcSaveResult> => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export as PNG',
      defaultPath: 'layout.png',
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });

    if (canceled || !filePath) {
      return { success: false, reason: 'canceled' };
    }

    try {
      const base64 = base64Data.replace(/^data:image\/png;base64,/, '');
      fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
      return { success: true, filePath };
    } catch (err) {
      return { success: false, reason: (err as Error).message };
    }
  });

  // 透過 PNG dataURL → クリップボードに画像として書き込み。
  // clipboard / nativeImage はメインプロセスでのみ利用可能
  // (サンドボックス有効の preload では使えない)。
  ipcMain.handle('copy-image', (_event, dataUrl: string) => {
    const img = nativeImage.createFromDataURL(dataUrl);
    clipboard.writeImage(img);
    log.info('[copy-image] image written to clipboard');
  });

  // ── ログ ──
  ipcMain.handle('log', (_event, level: string, message: string) => {
    const fn = (log as unknown as Record<string, ((msg: string) => void) | undefined>)[level];
    fn?.(message);
  });

  // ── View 系 (HTML カスタムメニューから) ──
  ipcMain.handle('toggle-devtools', (event) => {
    event.sender.toggleDevTools();
  });
  ipcMain.handle('zoom-in', (event) => {
    const level = event.sender.getZoomLevel();
    event.sender.setZoomLevel(level + 0.5);
  });
  ipcMain.handle('zoom-out', (event) => {
    const level = event.sender.getZoomLevel();
    event.sender.setZoomLevel(level - 0.5);
  });
  ipcMain.handle('zoom-reset', (event) => {
    event.sender.setZoomLevel(0);
  });
  ipcMain.handle('toggle-fullscreen', () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) win.setFullScreen(!win.isFullScreen());
  });

  // Edit メニュー (undo/redo/paste): document.execCommand は deprecated なので
  // Electron の webContents メソッド経由に統一。内部呼び出しは同じだが
  // Web 標準の deprecation サイクルから外れる。
  ipcMain.handle('undo', (event) => {
    event.sender.undo();
  });
  ipcMain.handle('redo', (event) => {
    event.sender.redo();
  });
  ipcMain.handle('paste', (event) => {
    event.sender.paste();
  });

  // ── ドキュメント保存 / 読み込み ──

  // save-mply: 上書き保存は **必ず tmp + rename** で atomic に行う (writeFileAtomic)。
  ipcMain.handle(
    'save-mply',
    async (_event, json: string, currentPath: string | null): Promise<IpcSaveResult> => {
      let filePath = currentPath;
      if (!filePath) {
        const r = await dialog.showSaveDialog({
          title: '名前を付けて保存',
          defaultPath: '名称未設定.mply',
          filters: [{ name: 'mojiplay', extensions: ['mply'] }],
        });
        if (r.canceled || !r.filePath) return { success: false, reason: 'canceled' };
        filePath = r.filePath;
      }
      try {
        writeFileAtomic(filePath, json);
        log.info(`[save-mply] saved: ${filePath} (${json.length} bytes)`);
        return { success: true, filePath };
      } catch (err) {
        log.error(`[save-mply] failed: ${(err as Error).message}`);
        return { success: false, reason: (err as Error).message };
      }
    },
  );

  ipcMain.handle('open-mply', async (): Promise<IpcOpenResult> => {
    const r = await dialog.showOpenDialog({
      title: '開く',
      properties: ['openFile'],
      filters: [{ name: 'mojiplay', extensions: ['mply'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, reason: 'canceled' };
    const filePath = r.filePaths[0];
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      log.info(`[open-mply] loaded: ${filePath} (${content.length} bytes)`);
      return { ok: true, filePath, content };
    } catch (err) {
      log.error(`[open-mply] failed: ${(err as Error).message}`);
      return { ok: false, reason: (err as Error).message };
    }
  });

  ipcMain.handle('confirm-discard', async (_event, message: string): Promise<IpcDiscardChoice> => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      type: 'warning' as const,
      buttons: ['保存', '保存しない', 'キャンセル'],
      defaultId: 0,
      cancelId: 2,
      title: '確認',
      message,
    };
    const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    return (['save', 'discard', 'cancel'] as const)[r.response] ?? 'cancel';
  });

  // ── ユーザー設定 (お気に入りフォント等) ──

  ipcMain.handle('load-preferences', (): IpcPreferencesLoadResult => {
    const r = readPreferencesFile(preferencesPath());
    if (!r.ok) log.error(`[load-preferences] failed (${r.filePath}): ${r.reason}`);
    return r;
  });

  ipcMain.handle('save-preferences', (_event, json: string): IpcSaveResult => {
    const filePath = preferencesPath();
    const r = writePreferencesFile(filePath, json);
    if (!r.success) log.error(`[save-preferences] failed (${filePath}): ${r.reason}`);
    return r;
  });

  // 自分で入れたフォントの名前 (調べ方は user-fonts.ts)
  ipcMain.handle('list-user-font-names', async (): Promise<string[] | null> => {
    const dir = userFontDir(process.platform, process.env.LOCALAPPDATA);
    if (!dir) return null;
    try {
      const t = Date.now();
      const names = await listFontNames(dir, (file, err) =>
        log.warn(`[user-fonts] skipped ${file}: ${err.message}`),
      );
      log.info(`[user-fonts] ${names.length} names (${Date.now() - t}ms)`);
      return names;
    } catch (err) {
      log.error(`[user-fonts] failed: ${(err as Error).message}`);
      return null;
    }
  });

  // ── フォントの zip 書き出し (中身の書き方は font-zip.ts) ──

  ipcMain.handle('font-zip-begin', async (event, defaultName: string): Promise<IpcSaveResult> => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const opts = {
      title: 'フォントを zip で保存',
      defaultPath: defaultName,
      filters: [{ name: 'zip', extensions: ['zip'] }],
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { success: false, reason: 'canceled' };
    // renderer の再読み込みなどで前の書き出しが残っていたら片付ける
    await fontZip?.abort();
    fontZip = new FontZipWriter(r.filePath);
    return { success: true, filePath: r.filePath };
  });

  ipcMain.handle(
    'font-zip-add',
    async (_event, name: string, bytes: Uint8Array): Promise<IpcFontZipAddResult> => {
      if (!fontZip) return { ok: false, reason: 'zip の書き出しが始まっていません' };
      try {
        return { ok: true, added: await fontZip.add(name, bytes) };
      } catch (err) {
        log.error(`[font-zip] add failed (${name}): ${(err as Error).message}`);
        return { ok: false, reason: (err as Error).message };
      }
    },
  );

  ipcMain.handle('font-zip-finish', async (): Promise<IpcSaveResult> => {
    const zip = fontZip;
    fontZip = null;
    if (!zip) return { success: false, reason: 'zip の書き出しが始まっていません' };
    try {
      await zip.finish();
      log.info(`[font-zip] saved: ${zip.filePath}`);
      return { success: true, filePath: zip.filePath };
    } catch (err) {
      log.error(`[font-zip] finish failed: ${(err as Error).message}`);
      return { success: false, reason: (err as Error).message };
    }
  });

  ipcMain.handle('font-zip-abort', async () => {
    const zip = fontZip;
    fontZip = null;
    await zip?.abort();
  });

  // ── Close guard 制御 ──

  // dirty 状態を renderer から push 型で受け取る (= 1 mutation ごとに IPC が走るが、
  // IPC コストは無視できる程度。close 時の判定で main 側から直接読みたいので push 型を採用)。
  ipcMain.handle('set-dirty', (_event, d: boolean) => {
    isDirty = d;
  });

  ipcMain.handle('app-close-response', (event, decision: 'destroy' | 'cancel') => {
    if (decision !== 'destroy') return;
    allowClose = true;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.close();
  });
}
