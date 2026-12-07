// FavoriteFontsInteractor の public 契約。お気に入りフォント (★) の保持と永続化。
// Impl は ./favorite-fonts-interactor.ts。

export type FavoriteFontsChange = 'load' | 'toggle';

export interface FavoriteFontsInteractor {
  /** 起動時に 1 回。設定ファイルから読み込む (失敗時はトーストで知らせ、上書き保存を止める)。 */
  load(): Promise<void>;
  isFavorite(family: string): boolean;
  /** ★ を付け外しして保存する。 */
  toggle(family: string): void;
  count(): number;
  /** 変更通知。'load' = 読み込み完了 (並び順も変わりうる) / 'toggle' = 1 件の付け外し。 */
  onChange(cb: (reason: FavoriteFontsChange) => void): () => void;
}
