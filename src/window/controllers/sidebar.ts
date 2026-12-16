// SidebarController: 右サイドバー上の入力 (font / size / color / rotation / snap /
// 各種ボタン) を State / MenuAction に dispatch する Input Adapter (外→内)。
//
// サイドバー入力は HTML メニューバー (= MenuController) よりも property-style な
// 変更が多いので別 Controller として分離している。
//
// 内→外 (選択 → 表示同期) は presenter/sidebar.ts の SidebarPresenter が
// fabric イベントを自分で購読して行う。ここからは蹴らない。
//
// DOM は SidebarElements を constructor で受け取る (自前の getElementById は持たない)。

import type { State, SelectionProps } from '../core/state-interface';
import type { FontCatalog } from '../core/font-catalog';
import { closestStyle, styleValue } from '../core/font-catalog';
import type { GridSnap } from '../usecases/tools/grid-snap';
import type { MenuActions } from '../menu-action-registry';
import type { SidebarController, SidebarControllerDeps } from './sidebar-interface';
import type { SidebarElements } from '../presenter/sidebar-elements-interface';
import { populateStyleList } from '../presenter/sidebar-font-list';
import { currentFontStyle } from '../presenter/font-current';
import { applyPropsToSelection } from '../usecases/apply-props-to-selection';

export class SidebarControllerImpl implements SidebarController {
  private readonly state: State;
  private readonly gridSnap: GridSnap;
  private readonly menuActions: MenuActions;
  private readonly els: SidebarElements;
  private readonly catalog: FontCatalog;

  constructor(deps: SidebarControllerDeps) {
    this.state = deps.state;
    this.gridSnap = deps.gridSnap;
    this.menuActions = deps.menuActions;
    this.els = deps.els;
    this.catalog = deps.catalog;

    this.syncSnapConfig();
  }

  // ====================================================================
  //  Public event handlers (= Controller の contract)
  // ====================================================================

  // ── font props ──────────────────────────────────────────────────────────

  /** font-family select の change。
   *  style 一覧を先に作り直してから読む (順序必須: 逆だと前 family の style が残る)。 */
  readonly onFontFamilyChange = (): void => {
    const family = this.els.font.family.value;
    populateStyleList(this.els, this.catalog, family);
    const props: SelectionProps = {
      fontFamily: family,
      ...currentFontStyle(this.els),
    };
    applyPropsToSelection(this.state, props);
  };

  /** フォントビューワーで family が選ばれた。select に無い family (列挙前など) は無視。 */
  readonly selectFontFamily = (
    family: string,
    style?: { weight: number; italic: boolean },
  ): void => {
    const sel = this.els.font.family;
    if (!Array.from(sel.options).some((o) => o.value === family)) return;
    sel.value = family;
    // 順序は onFontFamilyChange と同じ: style 一覧を作り直してから読む
    populateStyleList(this.els, this.catalog, family);
    if (style) {
      // ビューワーでスタイルを絞って選んだ → 一番近い書体に合わせる (例: 太字 → Bold)
      const pick = closestStyle(this.catalog.stylesOf(family), style.weight, style.italic);
      this.els.font.style.value = styleValue(pick.weight, pick.italic);
    }
    applyPropsToSelection(this.state, { fontFamily: family, ...currentFontStyle(this.els) });
  };

  /** font-style select の change (= weight | italic 統合 select)。 */
  readonly onFontStyleChange = (): void => {
    applyPropsToSelection(this.state, currentFontStyle(this.els));
  };

  /** font-size input の change。 */
  readonly onFontSizeChange = (): void => {
    applyPropsToSelection(this.state, {
      fontSize: parseInt(this.els.font.size.value, 10) || 72,
    });
  };

  /** font-color input の input。 */
  readonly onFontColorChange = (): void => {
    applyPropsToSelection(this.state, { fill: this.els.font.color.value });
  };

  /** 変形→回転の適用ボタン click。 */
  readonly onApplyRotation = (): void => {
    const angle = parseFloat(this.els.transform.rotation.value) || 0;
    applyPropsToSelection(this.state, { angle });
  };

  // ── ボタン ───────────────────────────────────────────────────────────

  /** アクション→全選択 click。 */
  readonly onSelectAllClick = (): void => {
    void this.menuActions['select-all']();
  };

  /** アクション→クリア click。 */
  readonly onClearClick = (): void => {
    void this.menuActions['clear-all']();
  };

  /** エクスポート→PNG書き出し click。 */
  readonly onExportClick = (): void => {
    void this.menuActions['export-canvas-png']();
  };

  /** アクション→アウトライン化 click。 */
  readonly onOutlineClick = (): void => {
    void this.menuActions.outline();
  };

  // ── snap config ─────────────────────────────────────────────────────

  /** snap 関連 input (enabled/pitch/threshold) の change。
   *  どれが変わっても DOM 全部読み直して tool に push する (= 状態を controller に
   *  持たない、DOM が source of truth)。 */
  readonly onSnapConfigChange = (): void => {
    this.syncSnapConfig();
  };

  // ====================================================================
  //  Lifecycle (self-wiring convenience)
  // ====================================================================

  attach(): void {
    const { font, transform, snap, actions, export: exp } = this.els;
    font.family.addEventListener('change', this.onFontFamilyChange);
    font.style.addEventListener('change', this.onFontStyleChange);
    font.size.addEventListener('change', this.onFontSizeChange);
    font.color.addEventListener('input', this.onFontColorChange);
    transform.apply.addEventListener('click', this.onApplyRotation);
    actions.selectAll.addEventListener('click', this.onSelectAllClick);
    actions.clear.addEventListener('click', this.onClearClick);
    actions.outline.addEventListener('click', this.onOutlineClick);
    exp.png.addEventListener('click', this.onExportClick);
    snap.enabled.addEventListener('change', this.onSnapConfigChange);
    snap.pitch.addEventListener('input', this.onSnapConfigChange);
    snap.threshold.addEventListener('input', this.onSnapConfigChange);
  }

  detach(): void {
    const { font, transform, snap, actions, export: exp } = this.els;
    font.family.removeEventListener('change', this.onFontFamilyChange);
    font.style.removeEventListener('change', this.onFontStyleChange);
    font.size.removeEventListener('change', this.onFontSizeChange);
    font.color.removeEventListener('input', this.onFontColorChange);
    transform.apply.removeEventListener('click', this.onApplyRotation);
    actions.selectAll.removeEventListener('click', this.onSelectAllClick);
    actions.clear.removeEventListener('click', this.onClearClick);
    actions.outline.removeEventListener('click', this.onOutlineClick);
    exp.png.removeEventListener('click', this.onExportClick);
    snap.enabled.removeEventListener('change', this.onSnapConfigChange);
    snap.pitch.removeEventListener('input', this.onSnapConfigChange);
    snap.threshold.removeEventListener('input', this.onSnapConfigChange);
  }

  // ====================================================================
  //  内部 helper
  // ====================================================================

  private syncSnapConfig(): void {
    const { snap } = this.els;
    this.gridSnap.setConfig({
      enabled: snap.enabled.checked,
      pitch: Math.max(1, parseInt(snap.pitch.value, 10) || 8),
      threshold: Math.max(1, parseInt(snap.threshold.value, 10) || 5),
    });
  }
}
