// FavoriteFontsInteractorImpl の test (fake PreferencesRepository + fake UIPort)。

import { FavoriteFontsInteractorImpl } from '../src/window/usecases/favorite-fonts-interactor';
import type {
  PreferencesLoadResult,
  PreferencesRepository,
  PreferencesSaveResult,
} from '../src/window/repository/preferences-interface';
import type { Preferences } from '../src/window/core/preferences';
import type { UIPort } from '../src/window/usecases/ui-port-interface';

class FakeRepo implements PreferencesRepository {
  loadResult: PreferencesLoadResult = {
    ok: true,
    prefs: { favoriteFonts: [] },
    filePath: '/x/mojiplay-preferences.json',
  };
  saveResult: PreferencesSaveResult = { ok: true };
  saved: Preferences[] = [];
  /** save を手動で resolve するための待ち行列 (直列化の検証用)。 */
  gate: Array<() => void> | null = null;

  async load(): Promise<PreferencesLoadResult> {
    return this.loadResult;
  }
  async save(prefs: Preferences): Promise<PreferencesSaveResult> {
    if (this.gate) await new Promise<void>((r) => this.gate!.push(r));
    this.saved.push({ favoriteFonts: [...prefs.favoriteFonts] });
    return this.saveResult;
  }
}

function fakeUI(): UIPort & { toasts: Array<{ msg: string; err?: boolean }> } {
  const toasts: Array<{ msg: string; err?: boolean }> = [];
  return {
    toasts,
    showToast: (msg, err) => toasts.push({ msg, err }),
    confirmDiscard: async () => 'cancel',
    confirmYesNo: async () => false,
    setNativeDirty: () => undefined,
    copyImageToClipboard: async () => undefined,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('FavoriteFontsInteractorImpl', () => {
  test('load で読み込み、onChange("load") を通知', async () => {
    const repo = new FakeRepo();
    repo.loadResult = { ok: true, prefs: { favoriteFonts: ['Arial'] }, filePath: '' };
    const fav = new FavoriteFontsInteractorImpl(repo, fakeUI());
    const reasons: string[] = [];
    fav.onChange((r) => reasons.push(r));

    await fav.load();
    expect(fav.isFavorite('Arial')).toBe(true);
    expect(fav.count()).toBe(1);
    expect(reasons).toEqual(['load']);
  });

  test('toggle で付け外しして保存', async () => {
    const repo = new FakeRepo();
    const fav = new FavoriteFontsInteractorImpl(repo, fakeUI());
    await fav.load();

    fav.toggle('Yu Gothic');
    await flush();
    expect(fav.isFavorite('Yu Gothic')).toBe(true);
    expect(repo.saved.at(-1)).toEqual({ favoriteFonts: ['Yu Gothic'] });

    fav.toggle('Yu Gothic');
    await flush();
    expect(fav.isFavorite('Yu Gothic')).toBe(false);
    expect(repo.saved.at(-1)).toEqual({ favoriteFonts: [] });
  });

  test('保存中の連打は直列化され、最後の状態が必ず書かれる', async () => {
    const repo = new FakeRepo();
    repo.gate = [];
    const fav = new FavoriteFontsInteractorImpl(repo, fakeUI());
    await fav.load();

    fav.toggle('A'); // 1 回目の保存が gate で止まる
    await flush();
    fav.toggle('B');
    fav.toggle('C'); // 2 回目以降は 1 回にまとまる
    while (repo.gate.length) {
      repo.gate.shift()!();
      await flush();
    }
    expect(repo.saved).toEqual([{ favoriteFonts: ['A'] }, { favoriteFonts: ['A', 'B', 'C'] }]);
  });

  test('読み込み失敗時は保存しない (壊れたファイルを上書きしない) + トースト', async () => {
    const repo = new FakeRepo();
    repo.loadResult = { ok: false, message: 'JSON として読めません', filePath: '' };
    const ui = fakeUI();
    const fav = new FavoriteFontsInteractorImpl(repo, ui);
    await fav.load();

    fav.toggle('A');
    await flush();
    expect(fav.isFavorite('A')).toBe(true); // メモリ上は効く
    expect(repo.saved).toEqual([]);
    expect(ui.toasts[0]).toMatchObject({ err: true });
  });

  test('保存失敗はトーストで知らせる', async () => {
    const repo = new FakeRepo();
    repo.saveResult = { ok: false, message: 'EACCES' };
    const ui = fakeUI();
    const fav = new FavoriteFontsInteractorImpl(repo, ui);
    await fav.load();

    fav.toggle('A');
    await flush();
    expect(ui.toasts.at(-1)?.msg).toContain('EACCES');
  });

  test('load 前の ★ は保存せず (未読のファイルを上書きしない)、load 後にマージして保存', async () => {
    const repo = new FakeRepo();
    repo.loadResult = { ok: true, prefs: { favoriteFonts: ['B'] }, filePath: '' };
    const fav = new FavoriteFontsInteractorImpl(repo, fakeUI());
    fav.toggle('A');
    await flush();
    expect(repo.saved).toEqual([]);

    await fav.load();
    await flush();
    expect(fav.isFavorite('A')).toBe(true);
    expect(fav.isFavorite('B')).toBe(true);
    expect(repo.saved).toEqual([{ favoriteFonts: ['A', 'B'] }]);
  });
});
