// active path 上のアンカー選択 (index 集合)。白矢印 (SelectCharTool) と投げ縄 (LassoTool)
// で共有する (GridSnap と同じく 1 インスタンスを両ツールに注入)。
//
// 選択は camera 層 (history / 永続化対象外)。index は active path の anchors() 順なので、
// アンカー数が変わる編集 (ペン + / −) の前にはクリアすること (古い index が別の
// アンカーを指してしまう)。active path が変わったときのクリアは CanvasInputController。

export class AnchorSelection {
  private selected = new Set<number>();

  values(): ReadonlySet<number> {
    return this.selected;
  }

  get size(): number {
    return this.selected.size;
  }

  has(index: number): boolean {
    return this.selected.has(index);
  }

  add(index: number): void {
    this.selected.add(index);
  }

  delete(index: number): void {
    this.selected.delete(index);
  }

  clear(): void {
    this.selected.clear();
  }

  /** 選択を丸ごと置き換える (範囲選択 / 投げ縄のドラッグ中の更新用)。 */
  replace(indices: Iterable<number>): void {
    this.selected = new Set(indices);
  }
}
