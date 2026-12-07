// FavoriteFontsInteractorImpl: お気に入りフォントの Set を保持し、変更のたびに
// PreferencesRepository へ保存する stateful Use Case (fabric / DOM 不知)。
//
// - 保存は直列化 (前の保存が終わってから次)。連打しても最後の状態が必ず書かれる
// - 読み込み完了前の ★ 操作では保存しない (まだ読んでいないファイルを上書きして消すため)。
//   読み込み後にマージして保存する
// - 設定ファイルが壊れていて読めなかった場合は保存しない (ユーザーの手書き修正や
//   将来版のファイルを空の状態で上書きして消さないため)。メモリ上の ★ は効く

import type { PreferencesRepository } from '../repository/preferences-interface';
import type { UIPort } from './ui-port-interface';
import type {
  FavoriteFontsChange,
  FavoriteFontsInteractor,
} from './favorite-fonts-interactor-interface';

export class FavoriteFontsInteractorImpl implements FavoriteFontsInteractor {
  private readonly favorites = new Set<string>();
  private readonly listeners = new Set<(reason: FavoriteFontsChange) => void>();
  private loaded = false;
  private dirtyBeforeLoad = false;
  private saveBlocked = false;
  private saveChain: Promise<void> = Promise.resolve();
  private savePending = false;

  constructor(
    private readonly repo: PreferencesRepository,
    private readonly ui: UIPort,
  ) {}

  async load(): Promise<void> {
    const r = await this.repo.load();
    if (!r.ok) {
      this.saveBlocked = true;
      this.ui.showToast(
        `設定ファイルを読み込めませんでした。お気に入りは保存されません: ${r.message}`,
        true,
      );
      return;
    }
    // load 前に付けられた ★ (起動直後の操作) も残す
    for (const f of r.prefs.favoriteFonts) this.favorites.add(f);
    this.loaded = true;
    this.notify('load');
    if (this.dirtyBeforeLoad) this.scheduleSave();
  }

  isFavorite(family: string): boolean {
    return this.favorites.has(family);
  }

  count(): number {
    return this.favorites.size;
  }

  toggle(family: string): void {
    if (this.favorites.has(family)) this.favorites.delete(family);
    else this.favorites.add(family);
    this.notify('toggle');
    this.scheduleSave();
  }

  onChange(cb: (reason: FavoriteFontsChange) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** 実行中の保存があればその後に 1 回だけ。保存時点の最新の Set を書く。 */
  private scheduleSave(): void {
    if (!this.loaded) {
      this.dirtyBeforeLoad = true;
      return;
    }
    if (this.saveBlocked || this.savePending) return;
    this.savePending = true;
    this.saveChain = this.saveChain.then(async () => {
      this.savePending = false;
      const r = await this.repo.save({ favoriteFonts: [...this.favorites] });
      if (!r.ok) {
        this.ui.showToast(`お気に入りを保存できませんでした: ${r.message}`, true);
      }
    });
  }

  private notify(reason: FavoriteFontsChange): void {
    for (const cb of this.listeners) cb(reason);
  }
}
