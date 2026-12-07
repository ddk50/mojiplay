// スムーズポイント (2 本のハンドルが一直線に並ぶアンカー) のハンドル連動。pure / fabric 非依存。
//
// Illustrator のダイレクト選択と同じ「角度だけ連動」:
//   - 片方のハンドルを動かすと、反対側は一直線を保つように回転する (長さは元のまま)
//   - Alt+ドラッグで連動を切る (= 片方だけ動いてコーナーポイントになる) のは呼び側の判断
//
// フォントのアウトラインには「スムーズ / コーナー」の印が無いので、ドラッグ開始時点で
// 2 本のハンドルがほぼ一直線 (アンカーを挟んで反対向き) かどうかで判定する。
// 角のある点 (一直線でない) やハンドルの長さが 0 の点は連動させない。

import type { Point } from './types';

/** スムーズとみなす角度のずれの上限 (度)。フォントの曲線は数値誤差程度しかずれない。 */
export const SMOOTH_TOLERANCE_DEG = 2;

// 長さ 0 とみなすハンドル (アンカーと重なっている = 直線との接続点など)
const EPS = 1e-6;

/**
 * anchor を挟んで a と b が一直線 (反対向き) に並んでいるか。
 * どちらかの長さが 0 なら false (向きが無いので連動させない)。
 */
export function isSmoothAt(
  anchor: Point,
  a: Point,
  b: Point,
  toleranceDeg: number = SMOOTH_TOLERANCE_DEG,
): boolean {
  const ax = a.x - anchor.x;
  const ay = a.y - anchor.y;
  const bx = b.x - anchor.x;
  const by = b.y - anchor.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < EPS || lb < EPS) return false;
  // a と「b の反対向き」のなす角の cos
  const cos = -(ax * bx + ay * by) / (la * lb);
  return cos >= Math.cos((toleranceDeg * Math.PI) / 180);
}

/**
 * 掴んだハンドルが newDragged に動いたときの、反対側ハンドルの新しい位置。
 * 向きは newDragged の反対、長さは oppositeOld のまま。
 * newDragged がアンカーに重なった (向きが決まらない) ときは oppositeOld を返す。
 */
export function rotateOppositeHandle(anchor: Point, newDragged: Point, oppositeOld: Point): Point {
  const dx = newDragged.x - anchor.x;
  const dy = newDragged.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len < EPS) return oppositeOld;
  const oppLen = Math.hypot(oppositeOld.x - anchor.x, oppositeOld.y - anchor.y);
  return { x: anchor.x - (dx / len) * oppLen, y: anchor.y - (dy / len) * oppLen };
}
