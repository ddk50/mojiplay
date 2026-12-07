// core/path/smooth-handle (スムーズポイントの判定 / 反対側ハンドルの回転) の test。

import { isSmoothAt, rotateOppositeHandle } from '../src/window/core/path/smooth-handle';

const A = { x: 50, y: 50 };

describe('isSmoothAt', () => {
  test('アンカーを挟んで一直線 (反対向き) ならスムーズ。長さは違っていてよい', () => {
    expect(isSmoothAt(A, { x: 40, y: 50 }, { x: 70, y: 50 })).toBe(true);
    expect(isSmoothAt(A, { x: 40, y: 40 }, { x: 60, y: 60 })).toBe(true);
  });

  test('同じ向き / 角がある点はスムーズでない', () => {
    expect(isSmoothAt(A, { x: 40, y: 50 }, { x: 30, y: 50 })).toBe(false); // 同じ側
    expect(isSmoothAt(A, { x: 40, y: 50 }, { x: 50, y: 60 })).toBe(false); // 90°
    expect(isSmoothAt(A, { x: 40, y: 50 }, { x: 60, y: 55 })).toBe(false); // 約 26.6° のずれ
  });

  test('許容角度 (既定 2°) 以内のずれはスムーズ扱い', () => {
    const rad = (1.5 * Math.PI) / 180;
    const b = { x: 50 + 20 * Math.cos(rad), y: 50 + 20 * Math.sin(rad) };
    expect(isSmoothAt(A, { x: 40, y: 50 }, b)).toBe(true);
    const rad3 = (3 * Math.PI) / 180;
    const c = { x: 50 + 20 * Math.cos(rad3), y: 50 + 20 * Math.sin(rad3) };
    expect(isSmoothAt(A, { x: 40, y: 50 }, c)).toBe(false);
  });

  test('長さ 0 のハンドル (アンカーと重なっている) はスムーズでない', () => {
    expect(isSmoothAt(A, A, { x: 70, y: 50 })).toBe(false);
    expect(isSmoothAt(A, { x: 40, y: 50 }, A)).toBe(false);
  });
});

describe('rotateOppositeHandle', () => {
  test('掴んだハンドルの反対向きに回転し、長さは元のまま', () => {
    // 反対側の元の長さ 20、掴んだ側を真上へ
    const p = rotateOppositeHandle(A, { x: 50, y: 30 }, { x: 70, y: 50 });
    expect(p.x).toBeCloseTo(50);
    expect(p.y).toBeCloseTo(70);
  });

  test('斜め 45°', () => {
    const p = rotateOppositeHandle(A, { x: 40, y: 40 }, { x: 70, y: 50 });
    expect(p.x).toBeCloseTo(50 + 20 / Math.SQRT2);
    expect(p.y).toBeCloseTo(50 + 20 / Math.SQRT2);
  });

  test('掴んだハンドルをアンカーに重ねたら (向きが決まらない) 反対側は動かさない', () => {
    expect(rotateOppositeHandle(A, A, { x: 70, y: 50 })).toEqual({ x: 70, y: 50 });
  });
});
