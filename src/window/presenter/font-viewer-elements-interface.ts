// フォントビューワー (#drawing-font-viewer) の DOM 要素束の型。
//
// サイドバーと同じ規約: 取得は font-viewer-elements.ts の queryFontViewerElements が
// mount 時に 1 回だけ fail-fast で行い、FontViewer に DI する。
//
// interface のみ (実装 = queryFontViewerElements は font-viewer-elements.ts)。

export interface FontViewerElements {
  readonly dialog: HTMLDialogElement;
  readonly close: HTMLButtonElement;
  readonly reset: HTMLButtonElement;
  readonly previewText: HTMLTextAreaElement;
  readonly size: HTMLInputElement;
  readonly sizeLabel: HTMLElement;
  /** プレビューの組み方向トグル (data-mode="horizontal" / "vertical" のボタン 2 つ)。 */
  readonly previewMode: HTMLElement;
  /** プリセットボタンの置き場 (FontViewer が生成)。 */
  readonly presets: HTMLElement;
  /** 言語ごとのトグルチップ (指定なし → 対応 → 除外) の置き場 (FontViewer が生成)。 */
  readonly languages: HTMLElement;
  readonly scanStatus: HTMLElement;
  /** スタイル (太さ / イタリック) のトグルチップの置き場 (FontViewer が生成)。 */
  readonly styles: HTMLElement;
  /** 「お気に入りのみ」トグルチップ (aria-pressed) と、お気に入り件数の表示先。 */
  readonly favoritesOnly: HTMLButtonElement;
  readonly favoritesCount: HTMLElement;
  /** 「自分で入れたフォント」のグループ (区別できない環境では隠す) とトグルチップ、件数。 */
  readonly userFontsGroup: HTMLElement;
  readonly userFonts: HTMLButtonElement;
  readonly userFontsCount: HTMLElement;
  readonly search: HTMLInputElement;
  readonly chips: HTMLElement;
  readonly clear: HTMLButtonElement;
  readonly count: HTMLElement;
  readonly list: HTMLElement;
  /** 「表示中をすべてチェック」。 */
  readonly checkAll: HTMLButtonElement;
  /** 下端の zip 書き出しバー (チェックがある / 結果を表示している間だけ見せる)。 */
  readonly exportBar: HTMLElement;
  readonly exportStatus: HTMLElement;
  readonly uncheckAll: HTMLButtonElement;
  /** 「zip で保存」。書き出し中は「中止」になる。 */
  readonly exportZip: HTMLButtonElement;
}
