// お気に入りの「保存 → 次回起動で読み込み」を通しで検証する。
//
// renderer 側は本物 (FavoriteFontsInteractorImpl + FileSystemPreferencesRepository)、
// main 側も本物の読み書き (host/preferences-file) を一時フォルダに向ける。
// 差し替えているのは IPC の transport (window.electronIPC → ipcMain) だけ。

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  PREFERENCES_FILE,
  readPreferencesFile,
  writePreferencesFile,
} from '../src/host/preferences-file';
import { FileSystemPreferencesRepository } from '../src/window/repository/file-system-preferences';
import { FavoriteFontsInteractorImpl } from '../src/window/usecases/favorite-fonts-interactor';
import type { UIPort } from '../src/window/usecases/ui-port-interface';
import type { ElectronIPC } from '../src/electron-ipc';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mojiplay-roundtrip-'));
  file = path.join(dir, PREFERENCES_FILE);
  // preload の loadPreferences / savePreferences → host/ipc.ts の handler と同じ処理
  const ipc: Pick<ElectronIPC, 'loadPreferences' | 'savePreferences'> = {
    loadPreferences: async () => readPreferencesFile(file),
    savePreferences: async (json) => writePreferencesFile(file, json),
  };
  (globalThis as { window?: unknown }).window = { electronIPC: ipc };
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete (globalThis as { window?: unknown }).window;
});

function fakeUI(): UIPort & { toasts: string[] } {
  const toasts: string[] = [];
  return {
    toasts,
    showToast: (msg) => toasts.push(msg),
    confirmDiscard: async () => 'cancel',
    confirmYesNo: async () => false,
    setNativeDirty: () => undefined,
    copyImageToClipboard: async () => undefined,
  };
}

/** 1 回の「アプリ起動」: 新しい Repository + Interactor を作って読み込む。 */
async function launch(ui = fakeUI()) {
  const fav = new FavoriteFontsInteractorImpl(new FileSystemPreferencesRepository(), ui);
  await fav.load();
  return { fav, ui };
}

/** fire-and-forget の保存が終わるまで待つ。 */
const flush = () => new Promise((r) => setTimeout(r, 10));

describe('お気に入りの保存 → 読み込み (通し)', () => {
  test('初回起動 (ファイル無し) は空で、★ を付けるとファイルができる', async () => {
    const { fav, ui } = await launch();
    expect(fav.count()).toBe(0);
    expect(fs.existsSync(file)).toBe(false);

    fav.toggle('Yu Gothic');
    await flush();
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({
      format: 'mojiplay-preferences',
      version: 1,
      favoriteFonts: ['Yu Gothic'],
    });
    expect(ui.toasts).toEqual([]);
  });

  test('付けた ★ が次回起動で復元される (外したものは消えている)', async () => {
    const first = await launch();
    first.fav.toggle('游明朝');
    first.fav.toggle('Arial');
    first.fav.toggle('Impact');
    first.fav.toggle('Arial'); // 外す
    await flush();

    const second = await launch();
    expect(second.fav.isFavorite('游明朝')).toBe(true);
    expect(second.fav.isFavorite('Impact')).toBe(true);
    expect(second.fav.isFavorite('Arial')).toBe(false);
    expect(second.fav.count()).toBe(2);
  });

  test('将来の版が足した未知のキーは保存しても消えない', async () => {
    fs.writeFileSync(
      file,
      JSON.stringify({
        format: 'mojiplay-preferences',
        version: 1,
        favoriteFonts: ['A'],
        somethingNew: { keep: true },
      }),
    );
    const { fav } = await launch();
    fav.toggle('B');
    await flush();

    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({
      format: 'mojiplay-preferences',
      version: 1,
      favoriteFonts: ['A', 'B'],
      somethingNew: { keep: true },
    });
  });

  test('手で編集して壊れたファイルは上書きしない (★ はその回だけ効く)', async () => {
    const broken = '{ "format": "mojiplay-preferences", "favoriteFonts": [ "A", ';
    fs.writeFileSync(file, broken);

    const { fav, ui } = await launch();
    expect(ui.toasts).toHaveLength(1);
    fav.toggle('B');
    await flush();

    expect(fav.isFavorite('B')).toBe(true);
    expect(fs.readFileSync(file, 'utf-8')).toBe(broken);
  });

  test('保存先に書けないときはトーストで知らせる', async () => {
    const { fav, ui } = await launch();
    // 書き込み先をフォルダにして rename を失敗させる
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'x'), '');

    fav.toggle('A');
    await flush();
    expect(ui.toasts.at(-1)).toContain('お気に入りを保存できませんでした');
  });
});
