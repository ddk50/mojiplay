// FontViewer: フォントを見比べて選ぶモーダル (#drawing-font-viewer)。Google Fonts 風レイアウト。
//
//   左: プレビュー文字 / サイズ / 組み方向 (横書き・縦書き) + フィルタ (お気に入り / 自分で入れたか / 言語 / スタイル) (Google Fonts 風のトグルチップ。言語チップはクリックで
//       指定なし → ✓ 対応 → ✕ 除外 と回る。プリセット / お気に入りのみ も同じチップ)
//   右: 検索 + 適用中フィルタの chip + 件数 + 一覧 (各フォントで実際に描画したプレビュー)
//
// 各行の ☆ でお気に入り (★) を付け外しできる。★ 付きは検索 / フィルタ結果の先頭に並ぶ
// (付け外しした瞬間には並べ替えない: 押した行がカーソルの下から逃げないように。次に
// 検索 / フィルタを変えたとき or 開き直したときに反映)。★ の保持と保存は
// FavoriteFontsInteractor (保存先は exe と同じフォルダの mojiplay-preferences.json)。
//
// スタイル (太さ / イタリック) で絞ったときは、プレビューもその書体で描き、選んだときは
// onPick に書体 (weight / italic) も渡す (サイドバーのスタイルを一番近い書体に合わせる)。
//
// 各行のチェックは zip 書き出し (バックアップ) の対象選び。検索 / フィルタを変えても残るので、
// 絞り込みながら足していける。書き出しは usecases/export-fonts-as-zip.ts、結果はトーストでは
// なく下端のバーに出す (トーストは modal dialog の裏に隠れるため)。
//
// 一覧の行クリックで onPick(family) を呼んで閉じる。onPick の先 (サイドバーの family 反映 +
// 選択中 object への適用) は Composition Root が SidebarController.selectFontFamily に配線する。
//
// sidebar-chrome.ts と同じく「業務状態を持たない DOM ウィジェット」なので、ビューワー内部の
// 入力 (検索 / フィルタ / プレビュー設定) は自分で購読して自分で描き直す (Controller と
// Presenter に割らない)。フィルタ判定は core/font-language.ts の pure function、対応言語は
// FontLanguageIndex (解析はバックグラウンドの font-language-scanner.ts) から読む。

import type { FontCatalog } from '../core/font-catalog';
import type { FontLanguageIndex } from '../core/font-language-index';
import {
  EMPTY_FILTER,
  FILTER_PRESETS,
  LANGUAGES,
  matchesFontFilter,
  nextConstraint,
  sampleTextFor,
  type FontFilter,
  type LanguageConstraint,
  type LanguageId,
} from '../core/font-language';
import { orderFavoritesFirst } from '../core/favorite-fonts';
import type { WritingMode } from '../core/vertical-text';
import {
  matchesStyleFilter,
  previewStyleFor,
  STYLE_FEATURES,
  type StyleFeatureId,
} from '../core/font-style-filter';
import type {
  FavoriteFontsChange,
  FavoriteFontsInteractor,
} from '../usecases/favorite-fonts-interactor-interface';
import type { ExportFontsDeps, ExportFontsResult } from '../usecases/export-fonts-as-zip';
import type { FontViewerElements } from './font-viewer-elements-interface';

export interface FontViewerDeps {
  els: FontViewerElements;
  /** サイドバーの「フォントビューワーを開く」ボタン。 */
  openButton: HTMLButtonElement;
  catalog: FontCatalog;
  languageIndex: FontLanguageIndex;
  favorites: FavoriteFontsInteractor;
  /** サイドバーの「組み方向」。開くたびにプレビューの組み方向をこれに揃える
   *  (縦書きで入力しようとしているなら最初から縦書きで見比べられるように)。 */
  getTextWritingMode: () => WritingMode;
  /** 現在サイドバーで選ばれている family (一覧でハイライト + 初期スクロール)。 */
  getCurrentFamily: () => string;
  /** 一覧で family が選ばれた。style はスタイルで絞っているときの書体 (無ければ undefined)。 */
  onPick: (family: string, style?: { weight: number; italic: boolean }) => void;
  /** チェックした family を zip に書き出す。 */
  exportZip: (
    families: ReadonlySet<string>,
    opts: Pick<ExportFontsDeps, 'onProgress' | 'isCanceled'>,
  ) => Promise<ExportFontsResult>;
}

const DEFAULT_SIZE = 48;
const LABEL_BY_ID = new Map(LANGUAGES.map((l) => [l.id, l.label]));
const CONSTRAINT_LABEL: Record<Exclude<LanguageConstraint, 'any'>, string> = {
  require: '対応',
  exclude: '除外',
};
// 解析中の一覧再描画の間引き間隔
const RERENDER_THROTTLE_MS = 400;

export class FontViewer {
  private readonly els: FontViewerElements;
  private readonly deps: FontViewerDeps;
  private filter: FontFilter = EMPTY_FILTER;
  private favoritesOnly = false;
  /** 自分で入れたフォント: require = だけ / exclude = 以外 (Windows 標準 + アプリが入れたもの)。 */
  private userFonts: LanguageConstraint = 'any';
  private styleFilter = new Set<StyleFeatureId>();
  // 開くたび / すべてリセットでサイドバーの組み方向に揃える (開いている間は自由に切替)。
  // 縦書きは CSS writing-mode: vertical-rl で描く (フォント自身の縦書き字形 = vert が効く)。
  // 一覧は行ではなくカードのグリッドになる (.fv-list.is-vertical)
  private previewMode: WritingMode = 'horizontal';
  /** zip 書き出しの対象 (family)。 */
  private readonly checked = new Set<string>();
  /** 直近の renderList で表示した family (「表示中をすべてチェック」の対象)。 */
  private visibleFamilies: ReadonlyArray<string> = [];
  private exporting: { canceled: boolean } | null = null;
  private unsubscribeIndex: (() => void) | null = null;
  private unsubscribeFavorites: (() => void) | null = null;
  private rerenderTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: FontViewerDeps) {
    this.deps = deps;
    this.els = deps.els;
  }

  // ====================================================================
  //  Lifecycle (self-wiring)
  // ====================================================================

  attach(): void {
    const { els } = this;
    this.buildPresetButtons();
    this.buildLanguageControls();
    this.buildStyleControls();

    this.deps.openButton.addEventListener('click', this.open);
    els.close.addEventListener('click', this.close);
    els.reset.addEventListener('click', this.onResetAll);
    els.clear.addEventListener('click', this.onClearFilters);
    els.search.addEventListener('input', this.onSearchInput);
    els.previewText.addEventListener('input', this.onPreviewChange);
    els.size.addEventListener('input', this.onPreviewChange);
    els.previewMode.addEventListener('click', this.onPreviewModeClick);
    els.presets.addEventListener('click', this.onPresetClick);
    els.languages.addEventListener('click', this.onLanguageClick);
    els.chips.addEventListener('click', this.onChipClick);
    els.favoritesOnly.addEventListener('click', this.onFavoritesOnlyClick);
    els.userFonts.addEventListener('click', this.onUserFontsClick);
    els.styles.addEventListener('click', this.onStyleClick);
    els.list.addEventListener('click', this.onListClick);
    els.checkAll.addEventListener('click', this.onCheckAll);
    els.uncheckAll.addEventListener('click', this.onUncheckAll);
    els.exportZip.addEventListener('click', this.onExportZipClick);
    els.list.addEventListener('keydown', this.onListKeyDown);
    // 背景 (::backdrop) クリックで閉じる: dialog 自身が target のときだけ
    els.dialog.addEventListener('click', this.onDialogClick);

    this.unsubscribeIndex = this.deps.languageIndex.onChange(this.onIndexChange);
    this.unsubscribeFavorites = this.deps.favorites.onChange(this.onFavoritesChange);
  }

  detach(): void {
    const { els } = this;
    this.deps.openButton.removeEventListener('click', this.open);
    els.close.removeEventListener('click', this.close);
    els.reset.removeEventListener('click', this.onResetAll);
    els.clear.removeEventListener('click', this.onClearFilters);
    els.search.removeEventListener('input', this.onSearchInput);
    els.previewText.removeEventListener('input', this.onPreviewChange);
    els.size.removeEventListener('input', this.onPreviewChange);
    els.previewMode.removeEventListener('click', this.onPreviewModeClick);
    els.presets.removeEventListener('click', this.onPresetClick);
    els.languages.removeEventListener('click', this.onLanguageClick);
    els.chips.removeEventListener('click', this.onChipClick);
    els.favoritesOnly.removeEventListener('click', this.onFavoritesOnlyClick);
    els.userFonts.removeEventListener('click', this.onUserFontsClick);
    els.styles.removeEventListener('click', this.onStyleClick);
    els.list.removeEventListener('click', this.onListClick);
    els.checkAll.removeEventListener('click', this.onCheckAll);
    els.uncheckAll.removeEventListener('click', this.onUncheckAll);
    els.exportZip.removeEventListener('click', this.onExportZipClick);
    if (this.exporting) this.exporting.canceled = true;
    els.list.removeEventListener('keydown', this.onListKeyDown);
    els.dialog.removeEventListener('click', this.onDialogClick);
    this.unsubscribeIndex?.();
    this.unsubscribeIndex = null;
    this.unsubscribeFavorites?.();
    this.unsubscribeFavorites = null;
    if (this.rerenderTimer) clearTimeout(this.rerenderTimer);
    if (els.dialog.open) els.dialog.close();
  }

  // ====================================================================
  //  open / close
  // ====================================================================

  readonly open = (): void => {
    if (this.els.dialog.open) return;
    this.previewMode = this.deps.getTextWritingMode();
    this.renderAll();
    this.els.dialog.showModal();
    this.els.search.focus();
    // 現在のフォントを見える位置へ
    const current = this.els.list.querySelector<HTMLElement>('.fv-row.is-current');
    current?.scrollIntoView({ block: 'center' });
  };

  readonly close = (): void => {
    if (this.els.dialog.open) this.els.dialog.close();
  };

  // ====================================================================
  //  入力ハンドラ
  // ====================================================================

  private readonly onSearchInput = (): void => {
    this.filter = { ...this.filter, query: this.els.search.value };
    this.renderFilterUi();
    this.renderList();
  };

  private readonly onPreviewChange = (): void => {
    this.els.sizeLabel.textContent = `${this.els.size.value}px`;
    this.renderList();
  };

  private readonly onPreviewModeClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
    const mode = btn?.dataset.mode;
    if ((mode !== 'horizontal' && mode !== 'vertical') || mode === this.previewMode) return;
    this.previewMode = mode;
    this.renderPreviewMode();
    // 行 ↔ カードでスクロール位置の意味が変わるので先頭へ
    this.els.list.scrollTop = 0;
  };

  private readonly onResetAll = (): void => {
    this.filter = EMPTY_FILTER;
    this.previewMode = this.deps.getTextWritingMode();
    this.setFavoritesOnly(false);
    this.userFonts = 'any';
    this.styleFilter = new Set();
    this.els.search.value = '';
    this.els.previewText.value = '';
    this.els.size.value = String(DEFAULT_SIZE);
    this.renderAll();
  };

  private readonly onClearFilters = (): void => {
    this.filter = EMPTY_FILTER;
    this.setFavoritesOnly(false);
    this.userFonts = 'any';
    this.styleFilter = new Set();
    this.els.search.value = '';
    this.renderFilterUi();
    this.renderList();
  };

  private readonly onPresetClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preset]');
    const preset = FILTER_PRESETS.find((p) => p.id === btn?.dataset.preset);
    if (!preset) return;
    // 適用中のプリセットをもう一度押したら外す (トグル)
    const active = sameConstraints(preset.languages, this.filter.languages);
    this.filter = { ...this.filter, languages: active ? {} : { ...preset.languages } };
    this.renderFilterUi();
    this.renderList();
  };

  private readonly onLanguageClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-lang]');
    if (!btn) return;
    const id = btn.dataset.lang as LanguageId;
    this.setConstraint(id, nextConstraint(this.filter.languages[id]));
  };

  private readonly onStyleClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-style]');
    if (btn) this.toggleStyle(btn.dataset.style as StyleFeatureId);
  };

  private toggleStyle(id: StyleFeatureId): void {
    const next = new Set(this.styleFilter);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.styleFilter = next;
    this.renderFilterUi();
    this.renderList();
  }

  private readonly onChipClick = (e: MouseEvent): void => {
    const chip = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-chip]');
    if (!chip) return;
    if (chip.dataset.chip === 'favorites') {
      this.setFavoritesOnly(false);
      this.renderFilterUi();
      this.renderList();
    } else if (chip.dataset.chip === 'user-fonts') {
      this.setUserFonts('any');
    } else if (chip.dataset.style) {
      this.toggleStyle(chip.dataset.style as StyleFeatureId);
    } else if (chip.dataset.chip === 'query') {
      this.els.search.value = '';
      this.filter = { ...this.filter, query: '' };
      this.renderFilterUi();
      this.renderList();
    } else {
      this.setConstraint(chip.dataset.chip as LanguageId, 'any');
    }
  };

  private readonly onFavoritesOnlyClick = (): void => {
    this.setFavoritesOnly(!this.favoritesOnly);
    this.renderFilterUi();
    this.renderList();
  };

  private readonly onUserFontsClick = (): void => {
    this.setUserFonts(nextConstraint(this.userFonts));
  };

  private setUserFonts(c: LanguageConstraint): void {
    this.userFonts = c;
    this.renderFilterUi();
    this.renderList();
  }

  private readonly onListClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('.fv-row');
    if (!row?.dataset.family) return;
    // ☆ は付け外しだけ (フォントは選ばない)
    if (target.closest('.fv-star')) {
      this.deps.favorites.toggle(row.dataset.family);
      return;
    }
    const check = target.closest<HTMLButtonElement>('.fv-check');
    if (check) {
      const family = row.dataset.family;
      if (!this.checked.delete(family)) this.checked.add(family);
      applyCheck(check, this.checked.has(family));
      this.renderCheckedCount();
      return;
    }
    this.pick(row.dataset.family);
  };

  private readonly onCheckAll = (): void => {
    for (const f of this.visibleFamilies) this.checked.add(f);
    this.renderChecks();
  };

  private readonly onUncheckAll = (): void => {
    this.checked.clear();
    this.renderChecks();
  };

  /** 書き出し中に押したら中止。ビューワーを閉じても書き出しは続く。 */
  private readonly onExportZipClick = (): void => {
    if (this.exporting) this.exporting.canceled = true;
    else void this.runExport();
  };

  private async runExport(): Promise<void> {
    const job = { canceled: false };
    this.exporting = job;
    this.els.exportZip.textContent = '中止';
    this.showExportStatus('保存先を選んでください');
    let result: ExportFontsResult;
    try {
      result = await this.deps.exportZip(new Set(this.checked), {
        isCanceled: () => job.canceled,
        onProgress: (done, total) =>
          this.showExportStatus(`zip に書き出し中… ${done} / ${total} 書体`),
      });
    } catch (err) {
      result = { kind: 'error', message: String(err) };
    }
    this.exporting = null;
    this.els.exportZip.textContent = 'zip で保存';
    if (result.kind === 'canceled') {
      this.renderCheckedCount();
    } else if (result.kind === 'error') {
      this.showExportStatus(`保存できませんでした: ${result.message}`, true);
    } else {
      const { fileCount, filePath, failedFamilies: failed } = result;
      const saved = `${fileCount} ファイルを保存しました: ${filePath}`;
      if (failed.length === 0) this.showExportStatus(saved);
      else this.showExportStatus(`${saved} (入れられなかったフォント: ${failed.join('、')})`, true);
    }
  }

  /** 行に focus して Enter / Space で選択。☆ ボタン上の Enter / Space はボタン自身の click に任せる。 */
  private readonly onListKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target as HTMLElement;
    if (!row.classList.contains('fv-row') || !row.dataset.family) return;
    e.preventDefault();
    this.pick(row.dataset.family);
  };

  /** 'toggle' は ★ の表示と件数だけ更新 (並べ替えない)。'load' は並び順ごと描き直す。 */
  private readonly onFavoritesChange = (reason: FavoriteFontsChange): void => {
    if (!this.els.dialog.open) return;
    if (reason === 'load') {
      this.renderFilterUi();
      this.renderList();
      return;
    }
    const fav = this.deps.favorites;
    for (const row of this.els.list.querySelectorAll<HTMLElement>('.fv-row')) {
      const star = row.querySelector<HTMLButtonElement>('.fv-star');
      if (star && row.dataset.family) applyStar(star, fav.isFavorite(row.dataset.family));
    }
    this.renderFavoritesCount();
  };

  private setFavoritesOnly(v: boolean): void {
    this.favoritesOnly = v;
    this.els.favoritesOnly.setAttribute('aria-pressed', String(v));
  }

  private readonly onDialogClick = (e: MouseEvent): void => {
    if (e.target === this.els.dialog) this.close();
  };

  /** 解析の進捗。開いている間だけ間引いて描き直す (閉じていれば open 時に描く)。 */
  private readonly onIndexChange = (): void => {
    if (!this.els.dialog.open) return;
    this.renderScanStatus();
    if (this.rerenderTimer) return;
    this.rerenderTimer = setTimeout(() => {
      this.rerenderTimer = null;
      if (!this.els.dialog.open) return;
      this.renderFilterUi();
      this.renderList();
    }, RERENDER_THROTTLE_MS);
  };

  private setConstraint(id: LanguageId, c: LanguageConstraint): void {
    const languages = { ...this.filter.languages };
    if (c === 'any') delete languages[id];
    else languages[id] = c;
    this.filter = { ...this.filter, languages };
    this.renderFilterUi();
    this.renderList();
  }

  private pick(family: string): void {
    this.deps.onPick(
      family,
      this.styleFilter.size > 0 ? previewStyleFor(this.styleFilter) : undefined,
    );
    this.close();
  }

  // ====================================================================
  //  描画
  // ====================================================================

  private renderAll(): void {
    this.els.sizeLabel.textContent = `${this.els.size.value}px`;
    this.renderPreviewMode();
    this.renderFilterUi();
    this.renderScanStatus();
    this.renderList();
  }

  private buildPresetButtons(): void {
    this.els.presets.replaceChildren(
      ...FILTER_PRESETS.map((p) => {
        const b = makeToggle(p.label);
        b.dataset.preset = p.id;
        b.title = 'もう一度押すと解除';
        return b;
      }),
    );
  }

  /** スタイルのチップ。ラベル自体をその太さ / 傾きで描く (Google Fonts の Appearance 風)。 */
  private buildStyleControls(): void {
    this.els.styles.replaceChildren(
      ...STYLE_FEATURES.map((f) => {
        const b = makeToggle(f.label);
        b.dataset.style = f.id;
        b.title = f.title;
        if (f.weight !== undefined) b.style.fontWeight = String(f.weight);
        if (f.id === 'italic') b.style.fontStyle = 'italic';
        const count = document.createElement('span');
        count.className = 'ui-chip-count';
        count.dataset.styleCount = f.id;
        b.appendChild(count);
        return b;
      }),
    );
  }

  private buildLanguageControls(): void {
    this.els.languages.replaceChildren(
      ...LANGUAGES.map((lang) => {
        const b = makeToggle(lang.shortLabel);
        b.dataset.lang = lang.id;
        const count = document.createElement('span');
        count.className = 'ui-chip-count';
        count.dataset.countFor = lang.id;
        b.appendChild(count);
        return b;
      }),
    );
  }

  /** トグルチップの状態 / 件数 / プリセット / 適用中フィルタの chip を現在の filter に揃える。 */
  private renderFilterUi(): void {
    const { languages } = this.filter;
    const counts = this.countByLanguage();
    for (const b of this.els.languages.querySelectorAll<HTMLButtonElement>('button[data-lang]')) {
      const id = b.dataset.lang as LanguageId;
      const label = LABEL_BY_ID.get(id) ?? id;
      const c = languages[id] ?? 'any';
      setToggleState(b, c);
      b.title =
        c === 'require'
          ? `${label}: 対応しているフォントだけ (クリックで除外に)`
          : c === 'exclude'
            ? `${label}: 対応しているフォントを除く (クリックで解除)`
            : `${label} (クリックで対応しているフォントだけに)`;
      const count = b.querySelector<HTMLElement>('[data-count-for]');
      if (count) count.textContent = String(counts.get(id) ?? 0);
    }

    for (const b of this.els.presets.querySelectorAll<HTMLButtonElement>('button[data-preset]')) {
      const preset = FILTER_PRESETS.find((p) => p.id === b.dataset.preset);
      setToggleState(b, preset && sameConstraints(preset.languages, languages) ? 'require' : 'any');
    }

    setToggleState(this.els.favoritesOnly, this.favoritesOnly ? 'require' : 'any');

    const userFamilies = this.deps.catalog.getUserFamilies();
    this.els.userFontsGroup.hidden = userFamilies === null;
    this.els.userFontsCount.textContent = String(userFamilies?.size ?? 0);
    setToggleState(this.els.userFonts, this.userFonts);
    this.els.userFonts.title =
      this.userFonts === 'require'
        ? '自分で入れたフォントだけ (クリックで除外に)'
        : this.userFonts === 'exclude'
          ? 'Windows 標準やアプリが入れたフォントだけ (クリックで解除)'
          : 'クリックで自分で入れたフォントだけに (「すべてのユーザー」に入れたものは含まれません)';

    const styleCounts = this.countByStyle();
    for (const b of this.els.styles.querySelectorAll<HTMLButtonElement>('button[data-style]')) {
      const id = b.dataset.style as StyleFeatureId;
      setToggleState(b, this.styleFilter.has(id) ? 'require' : 'any');
      const count = b.querySelector<HTMLElement>('[data-style-count]');
      if (count) count.textContent = String(styleCounts.get(id) ?? 0);
    }

    this.renderFavoritesCount();

    const chips: HTMLButtonElement[] = [];
    if (this.favoritesOnly) chips.push(makeChip('favorites', '★ お気に入りのみ'));
    if (this.userFonts !== 'any') {
      chips.push(
        makeChip(
          'user-fonts',
          `自分で入れたフォント: ${this.userFonts === 'require' ? 'のみ' : '除外'}`,
        ),
      );
    }
    if (this.filter.query.trim()) {
      chips.push(makeChip('query', `検索: "${this.filter.query.trim()}"`));
    }
    for (const lang of LANGUAGES) {
      const c = languages[lang.id];
      if (c && c !== 'any') chips.push(makeChip(lang.id, `${lang.label}: ${CONSTRAINT_LABEL[c]}`));
    }
    for (const f of STYLE_FEATURES) {
      if (!this.styleFilter.has(f.id)) continue;
      const chip = makeChip(`style-${f.id}`, `スタイル: ${f.label}`);
      chip.dataset.style = f.id;
      chips.push(chip);
    }
    this.els.chips.replaceChildren(...chips);
    this.els.clear.hidden = chips.length === 0;
  }

  /** 組み方向トグルの押下状態と一覧のレイアウト (行 / カード) を揃える。 */
  private renderPreviewMode(): void {
    for (const b of this.els.previewMode.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
      setToggleState(b, b.dataset.mode === this.previewMode ? 'require' : 'any');
    }
    this.els.list.classList.toggle('is-vertical', this.previewMode === 'vertical');
  }

  private renderFavoritesCount(): void {
    this.els.favoritesCount.textContent = ` ${this.deps.favorites.count()}`;
  }

  /** 一覧のチェック表示を checked に揃える (スクロール位置を保つため作り直さない)。 */
  private renderChecks(): void {
    for (const row of this.els.list.querySelectorAll<HTMLElement>('.fv-row')) {
      const check = row.querySelector<HTMLButtonElement>('.fv-check');
      if (check && row.dataset.family) applyCheck(check, this.checked.has(row.dataset.family));
    }
    this.renderCheckedCount();
  }

  /** 書き出し中は進捗を上書きしない (対象は開始時点のチェックで固定済み)。 */
  private renderCheckedCount(): void {
    if (this.exporting) return;
    this.showExportStatus(`${this.checked.size} ファミリーをチェック中`);
    this.els.exportBar.hidden = this.checked.size === 0;
  }

  private showExportStatus(message: string, isError = false): void {
    this.els.exportBar.hidden = false;
    this.els.exportStatus.textContent = message;
    this.els.exportStatus.classList.toggle('is-error', isError);
  }

  private renderScanStatus(): void {
    const index = this.deps.languageIndex;
    const { done, total } = index.getProgress();
    const el = this.els.scanStatus;
    if (total === 0) {
      el.textContent = 'フォントの対応言語を準備中…';
    } else if (!index.isComplete()) {
      el.textContent = `対応言語を解析中… ${done} / ${total} (初回のみ時間がかかります)`;
    } else {
      el.textContent = '';
    }
  }

  private renderList(): void {
    const { catalog, languageIndex, favorites } = this.deps;
    const families = catalog.families();
    const userFamilies = catalog.getUserFamilies();
    const matched = orderFavoritesFirst(
      families.filter(
        (f) =>
          (this.userFonts === 'any' ||
            (userFamilies?.has(f) ?? false) === (this.userFonts === 'require')) &&
          matchesFontFilter(f, languageIndex.languagesOf(f), this.filter) &&
          matchesStyleFilter(catalog.stylesOf(f), this.styleFilter),
      ),
      (f) => favorites.isFavorite(f),
      this.favoritesOnly,
    );

    this.visibleFamilies = matched;

    this.els.count.textContent = `${matched.length} / ${families.length} ファミリー`;

    const custom = this.els.previewText.value;
    const size = `${parseInt(this.els.size.value, 10) || DEFAULT_SIZE}px`;
    const currentFamily = this.deps.getCurrentFamily();
    const face = previewStyleFor(this.styleFilter);

    const frag = document.createDocumentFragment();
    for (const family of matched) {
      const langs = languageIndex.languagesOf(family);
      frag.appendChild(
        buildRow(family, catalog.stylesOf(family).length, langs, {
          text: custom.trim() ? custom : sampleTextFor(langs),
          size,
          current: family === currentFamily,
          favorite: favorites.isFavorite(family),
          checked: this.checked.has(family),
          weight: face.weight,
          italic: face.italic,
        }),
      );
    }
    if (matched.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fv-empty';
      empty.textContent = catalog.isEmpty()
        ? 'システムフォントを取得できませんでした'
        : '条件に合うフォントがありません';
      frag.appendChild(empty);
    }

    // 解析中の再描画でスクロール位置が飛ばないように保持
    const scrollTop = this.els.list.scrollTop;
    this.els.list.replaceChildren(frag);
    this.els.list.scrollTop = scrollTop;
  }

  private countByStyle(): Map<StyleFeatureId, number> {
    const counts = new Map<StyleFeatureId, number>();
    for (const family of this.deps.catalog.families()) {
      const styles = this.deps.catalog.stylesOf(family);
      for (const f of STYLE_FEATURES) {
        if (styles.some(f.matches)) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
      }
    }
    return counts;
  }

  private countByLanguage(): Map<LanguageId, number> {
    const counts = new Map<LanguageId, number>();
    for (const family of this.deps.catalog.families()) {
      for (const id of this.deps.languageIndex.languagesOf(family) ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }
}

// ── DOM 部品 (stateless) ────────────────────────────────────────────────

function makeChip(key: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'fv-chip';
  b.dataset.chip = key;
  b.title = 'この条件を外す';
  b.textContent = `${label} ×`;
  return b;
}

function buildRow(
  family: string,
  styleCount: number,
  langs: ReadonlyArray<LanguageId> | undefined,
  preview: {
    text: string;
    size: string;
    current: boolean;
    favorite: boolean;
    checked: boolean;
    weight: number;
    italic: boolean;
  },
): HTMLElement {
  const row = document.createElement('div');
  row.className = preview.current ? 'fv-row is-current' : 'fv-row';
  row.dataset.family = family;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', String(preview.current));
  row.tabIndex = 0;

  const head = document.createElement('div');
  head.className = 'fv-row-head';
  const check = document.createElement('button');
  check.type = 'button';
  check.className = 'fv-check';
  check.setAttribute('role', 'checkbox');
  check.setAttribute('aria-label', `${family} を zip に入れる`);
  check.title = 'zip で保存するフォントに入れる';
  applyCheck(check, preview.checked);
  const star = document.createElement('button');
  star.type = 'button';
  star.className = 'fv-star';
  applyStar(star, preview.favorite);
  const name = document.createElement('span');
  name.className = 'fv-row-name';
  name.textContent = family;
  const meta = document.createElement('span');
  meta.className = 'fv-row-meta';
  meta.textContent = `${styleCount} スタイル`;
  const badges = document.createElement('span');
  badges.className = 'fv-badges';
  if (langs) {
    for (const id of langs) {
      const b = document.createElement('span');
      b.className = 'fv-badge';
      b.textContent = LABEL_BY_ID.get(id) ?? id;
      badges.appendChild(b);
    }
  } else {
    badges.textContent = '言語解析待ち';
  }
  head.append(check, star, name, meta, badges);

  const body = document.createElement('div');
  body.className = 'fv-row-preview';
  // style.fontFamily への代入は CSS としてパースされるので family 名をクォートしておく
  body.style.fontFamily = `"${family.replace(/["\\]/g, '\\$&')}"`;
  body.style.fontSize = preview.size;
  body.style.fontWeight = String(preview.weight);
  body.style.fontStyle = preview.italic ? 'italic' : 'normal';
  body.textContent = preview.text;

  row.append(head, body);
  return row;
}

/** Google Fonts 風のトグルチップ。状態は setToggleState で data-state / ✓✕ マークに反映。 */
function makeToggle(label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ui-chip';
  const mark = document.createElement('span');
  mark.className = 'ui-chip-mark';
  mark.setAttribute('aria-hidden', 'true');
  b.append(mark, label);
  setToggleState(b, 'any');
  return b;
}

function setToggleState(b: HTMLButtonElement, c: LanguageConstraint): void {
  b.dataset.state = c;
  b.setAttribute('aria-pressed', String(c !== 'any'));
  const mark = b.querySelector('.ui-chip-mark');
  if (mark) mark.textContent = c === 'require' ? '✓' : c === 'exclude' ? '✕' : '';
}

function applyCheck(check: HTMLButtonElement, checked: boolean): void {
  check.textContent = checked ? '✓' : '';
  check.setAttribute('aria-checked', String(checked));
}

function applyStar(star: HTMLButtonElement, favorite: boolean): void {
  star.textContent = favorite ? '★' : '☆';
  star.setAttribute('aria-pressed', String(favorite));
  star.title = favorite ? 'お気に入りから外す' : 'お気に入りに追加 (一覧の先頭に出ます)';
}

function sameConstraints(
  a: Readonly<Partial<Record<LanguageId, LanguageConstraint>>>,
  b: Readonly<Partial<Record<LanguageId, LanguageConstraint>>>,
): boolean {
  return LANGUAGES.every((l) => (a[l.id] ?? 'any') === (b[l.id] ?? 'any'));
}
