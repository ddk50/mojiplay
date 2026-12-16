// グリッドスナップ: fabric の object:moving (オブジェクトのドラッグ移動) で、
// left / top を等間隔グリッドに吸着させる。白矢印 (SelectCharTool) と黒矢印
// (SelectObjectGroupTool) が同じインスタンスを共有する (サイドバーの設定は 1 か所)。
//
// 設定 (有効 / ピッチ / 閾値) を保持する stateful な部品なので class。設定の流し込みは
// SidebarController、適用は各 Tool の onObjectMoving。fabric / DOM 不知 (MovingTarget 経由)。
//
// 黒矢印で単語ごと動かすときは target が複数文字の選択 (ActiveSelection) になり、
// その外接矩形の左上がグリッドに揃う。

import type { MovingTarget } from './tool-interface';

export interface SnapConfig {
  readonly enabled: boolean;
  readonly pitch: number;
  readonly threshold: number;
}

/** サイドバーの初期値 (index.html の drawing-snap-*) と一致させる。 */
export const DEFAULT_SNAP_CONFIG: SnapConfig = { enabled: true, pitch: 8, threshold: 5 };

export class GridSnap {
  private config: SnapConfig = DEFAULT_SNAP_CONFIG;

  setConfig(cfg: SnapConfig): void {
    this.config = cfg;
  }

  getConfig(): SnapConfig {
    return this.config;
  }

  /**
   * 移動中の target を吸着させる。各軸、最寄りのグリッド線との距離が閾値未満なら吸着。
   * Alt 押下中は一時バイパス (Illustrator / Photoshop の慣例)。
   */
  apply(target: MovingTarget, e: { altKey: boolean }): void {
    const { enabled, pitch, threshold } = this.config;
    if (!enabled || e.altKey) return;

    const freeX = target.getLeft();
    const nearestX = Math.round(freeX / pitch) * pitch;
    if (Math.abs(freeX - nearestX) < threshold) target.setLeft(nearestX);

    const freeY = target.getTop();
    const nearestY = Math.round(freeY / pitch) * pitch;
    if (Math.abs(freeY - nearestY) < threshold) target.setTop(nearestY);
  }
}
