// State の business method (setMode / clearAll / commit
// 経由の IText splitting) の単体テスト。
//
// 検証方針: real `class State` (renderer/state.ts) に fabric stub を渡し、
// state の public API (toSnapshot / linearizeHistory / getCurrentMode 等) で結果を観測する。

import { installFabricStub, FakeFabricCanvas } from './fabric-stub';

installFabricStub();

import { State } from '../src/window/presenter/state';
import { NullFontProvider } from './fakes';
import type { Mode } from '../src/window/core/state-interface';

function setupWithText(): { state: State; canvas: FakeFabricCanvas } {
  const canvas = new FakeFabricCanvas();
  const state = new State(canvas as never, new NullFontProvider());
  return { state, canvas };
}

async function loadFixture(state: State, objects: Record<string, unknown>[]): Promise<void> {
  await state.applySnapshot({
    format: 'mojiplay',
    version: 1,
    canvas: { objects } as unknown,
  });
}

describe('State.setMode / getCurrentMode', () => {
  test('setMode で getCurrentMode が更新される', () => {
    const { state } = setupWithText();
    expect(state.getCurrentMode()).toBe('select-object-group');
    state.setMode('text');
    expect(state.getCurrentMode()).toBe('text');
    state.setMode('select-char');
    expect(state.getCurrentMode()).toBe('select-char');
  });

  test('select-object-group mode では全 object が selectable=true', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      {
        type: 'text',
        text: 'A',
        selectable: false,
        evented: false,
        data: { objectId: 'id1', type: 'text' },
      },
    ]);
    state.setMode('select-object-group');
    const obj = (canvas.getObjects() as any)[0];
    expect(obj.selectable).toBe(true);
    expect(obj.evented).toBe(true);
  });

  test('text mode では全 object が selectable=false', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      {
        type: 'text',
        text: 'A',
        selectable: true,
        evented: true,
        data: { objectId: 'id1', type: 'text' },
      },
    ]);
    state.setMode('text');
    const obj = (canvas.getObjects() as any)[0];
    expect(obj.selectable).toBe(false);
    expect(obj.evented).toBe(false);
  });

  test('text モードに切り替えると active object を破棄する', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      { type: 'text', text: 'A', data: { objectId: 'id1', type: 'text' } },
    ]);
    canvas.setActiveObject((canvas.getObjects() as any)[0]);
    state.setMode('text');
    expect(canvas.getActiveObject()).toBeNull();
  });

  test('pen-add モード切替では選択中パスを維持する (discardActiveObject しない)', async () => {
    const { state, canvas } = setupWithText();
    await loadFixture(state, [
      {
        type: 'path',
        path: [
          ['M', 0, 0],
          ['L', 10, 10],
        ],
        data: { objectId: 'id1', type: 'path', outlined: true },
      },
    ]);
    canvas.setActiveObject((canvas.getObjects() as any)[0]);
    state.setMode('pen-add');
    expect(canvas.getActiveObject()).not.toBeNull();
  });
});

describe('State.clearAll', () => {
  test('全 object を消去する', async () => {
    const { state } = setupWithText();
    await loadFixture(state, [
      { type: 'text', text: 'A', data: { objectId: 'id1', type: 'text' } },
      { type: 'text', text: 'B', data: { objectId: 'id2', type: 'text' } },
    ]);
    expect(state.getAllObjects()).toHaveLength(2);
    state.clearAll();
    expect(state.getAllObjects()).toHaveLength(0);
  });
});

describe('State.handleTextEditingExited (IText splitting)', () => {
  test('IText を 1 文字ずつの fabric.Text に分割し、compound を push', () => {
    const { state, canvas } = setupWithText();
    const fabricNS = (globalThis as any).fabric;

    // ユーザが IText を編集して "AB" を入力した状態を simulate
    const it = new fabricNS.IText('AB', {
      left: 0,
      top: 0,
      fontFamily: 'Arial',
      fontSize: 72,
      fontWeight: 400,
      fontStyle: 'normal',
      fill: '#000',
    });
    // production の initDimensions が populate するフィールドを test 側で事前にセット
    it._textLines = [['A', 'B']];
    it.__charBounds = [
      [
        { left: 0, width: 50 },
        { left: 50, width: 50 },
      ],
    ];
    canvas.add(it);
    canvas.setActiveObject(it);

    const tokenBefore = state.getHistoryToken();

    // text:editing:exited を発火 → State の private hook が分割する
    canvas.fire('text:editing:exited', { target: it });

    // IText 自体は消え、各文字が fabric.Text として残る
    const objs = state.getAllObjects();
    expect(objs).toHaveLength(2);
    const snap = state.toSnapshot() as { canvas: { objects: any[] } };
    expect(snap.canvas.objects[0]).toMatchObject({ type: 'text', text: 'A', left: 0 });
    expect(snap.canvas.objects[1]).toMatchObject({ type: 'text', text: 'B', left: 50 });

    // history に compound として push されている
    expect(state.getHistoryToken()).toBeGreaterThan(tokenBefore);
    const cmds = state.linearizeHistory();
    expect(cmds).toHaveLength(1);
    expect(cmds[0]).toMatchObject({ kind: 'compound' });
    expect((cmds[0] as any).commands).toHaveLength(2);
  });

  test('text モード中の commit では新しい char の selectable=false に', () => {
    const { state, canvas } = setupWithText();
    state.setMode('text');
    const fabricNS = (globalThis as any).fabric;

    const it = new fabricNS.IText('A', {
      left: 0,
      top: 0,
      fontFamily: 'Arial',
      fontSize: 72,
    });
    it._textLines = [['A']];
    it.__charBounds = [[{ left: 0, width: 50 }]];
    canvas.add(it);

    canvas.fire('text:editing:exited', { target: it });

    const obj = (canvas.getObjects() as any).find((o: any) => o.type === 'text');
    expect(obj.selectable).toBe(false);
    expect(obj.evented).toBe(false);
  });

  test('空文字 commit では何も生成せず IText だけ消える', () => {
    const { state, canvas } = setupWithText();
    const fabricNS = (globalThis as any).fabric;
    const it = new fabricNS.IText('   ', { left: 0, top: 0 });
    it._textLines = [[' ', ' ', ' ']];
    it.__charBounds = [
      [
        { left: 0, width: 10 },
        { left: 10, width: 10 },
        { left: 20, width: 10 },
      ],
    ];
    canvas.add(it);
    canvas.fire('text:editing:exited', { target: it });

    expect(state.getAllObjects()).toHaveLength(0);
    expect(state.linearizeHistory()).toHaveLength(0);
  });
});

describe('State.handleTextEditingExited (縦書き)', () => {
  test('縦書き Textbox は 1 行 = 1 文字として列中央・1em 送りで配置、長音は 90° 回転', () => {
    const { state, canvas } = setupWithText();
    state.createTextAt(100, 50, {
      fontFamily: 'Arial',
      fontSize: 100,
      fontWeight: 400,
      fontStyle: 'normal',
      fill: '#000',
      writingMode: 'vertical',
    });
    const tb = canvas.getActiveObject() as any;
    expect(tb.type).toBe('textbox');

    // production の forceOneGraphemePerLine + initDimensions 後の状態を simulate
    tb.text = 'あiー';
    tb.width = 100;
    tb.lineHeight = 1 / 1.13; // createVerticalDraft の設定値 (stub の field 初期化で潰れるため再設定)
    tb._textLines = [['あ'], ['i'], ['ー']];
    tb.__charBounds = [
      [{ left: 0, width: 100 }],
      [{ left: 0, width: 30 }],
      [{ left: 0, width: 100 }],
    ];

    canvas.fire('text:editing:exited', { target: tb });

    const snap = state.toSnapshot() as { canvas: { objects: any[] } };
    const [a, i, bar] = snap.canvas.objects;
    expect(snap.canvas.objects).toHaveLength(3);
    // 行送り = fontSize (1em)、列中央揃え
    expect(a).toMatchObject({ text: 'あ', angle: 0 });
    expect(a.left).toBeCloseTo(100);
    expect(a.top).toBeCloseTo(50);
    expect(i).toMatchObject({ text: 'i', angle: 0 });
    expect(i.left).toBeCloseTo(100 + (100 - 30) / 2);
    expect(i.top).toBeCloseTo(150);
    // 長音は字面中心 (150, 250 + 50) 周りに 90° 回転
    expect(bar).toMatchObject({ text: 'ー', angle: 90 });
    expect(bar.left).toBeCloseTo(150 + 50);
    expect(bar.top).toBeCloseTo(250 + 50 - 50);
    // 1 単語 = 1 つのオブジェクトグループ (共通)、charIndex は通し
    const groups = snap.canvas.objects.map((o) => JSON.stringify(o.data.groups));
    expect(new Set(groups).size).toBe(1);
    expect(snap.canvas.objects[0].data.groups).toHaveLength(1);
    expect(snap.canvas.objects.map((o) => o.data.charIndex)).toEqual([0, 1, 2]);
  });

  test('isEditingText / exitTextEditing は縦書き Textbox も対象', () => {
    const { state, canvas } = setupWithText();
    state.createTextAt(0, 0, {
      fontFamily: 'Arial',
      fontSize: 72,
      fontWeight: 400,
      fontStyle: 'normal',
      fill: '#000',
      writingMode: 'vertical',
    });
    expect(state.isEditingText()).toBe(true);
    state.exitTextEditing();
    expect((canvas.getActiveObject() as any)?.isEditing).toBe(false);
  });
});

describe('State.clearOverlay', () => {
  test('clearOverlay は contextTop を取れない場合でもエラーにならない', () => {
    const { state } = setupWithText();
    // FakeFabricCanvas には contextTop が無いので clearOverlay は no-op
    expect(() => state.clearOverlay()).not.toThrow();
  });
});

describe('State.panBy', () => {
  test('viewportTransform の平行移動成分が screen px delta 分だけ動く', () => {
    const { state } = setupWithText();
    state.panBy(30, -10);
    state.panBy(5, 5);
    const m = state.getViewportMatrix();
    expect(m[4]).toBe(35);
    expect(m[5]).toBe(-5);
  });

  test('camera 層操作なので history には乗らない (dirty にならない)', () => {
    const { state } = setupWithText();
    const before = state.getHistoryToken();
    state.panBy(100, 100);
    expect(state.getHistoryToken()).toBe(before);
    expect(state.canUndo()).toBe(false);
  });
});

const ALL_MODES: Mode[] = ['select-object-group', 'select-char', 'text', 'pen-add', 'pen-remove'];

describe('Mode 列挙', () => {
  test('すべての Mode で setMode が動作する (sanity check)', () => {
    const { state } = setupWithText();
    for (const m of ALL_MODES) {
      state.setMode(m);
      expect(state.getCurrentMode()).toBe(m);
    }
  });
});
