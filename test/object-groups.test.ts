// core/object-groups.ts (オブジェクトグループの作成 / 解除の規則) の pure test。

import {
  objectGroupPathOf,
  outermostObjectGroupOf,
  withObjectGroupPath,
  planMakeObjectGroup,
  planReleaseObjectGroup,
  type ObjectGroupMember,
  type ObjectGroupPath,
} from '../src/window/core/object-groups';
import type { ObjectGroupId } from '../src/window/core/object-group-id';

/** テストではオブジェクトグループの ID を読みやすい短い文字列で書く ('W1' 等)。 */
const ids = (...xs: string[]): ObjectGroupId[] => xs as ObjectGroupId[];
const N = 'N' as ObjectGroupId;

/** 'a:g1/g2' 形式で fixture を作る (外側 → 内側)。 */
function objs(...specs: string[]): ObjectGroupMember<string>[] {
  return specs.map((s) => {
    const [key, path = ''] = s.split(':');
    return { key, groups: path ? ids(...path.split('/')) : [] };
  });
}

function changesOf(changes: ReadonlyMap<string, ObjectGroupPath>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, p] of changes) out[k] = p.join('/');
  return out;
}

describe('objectGroupPathOf / outermostObjectGroupOf / withObjectGroupPath', () => {
  test('groups を読む。旧 groupId は [groupId] とみなす。無ければ空', () => {
    expect(objectGroupPathOf({ groups: ids('a', 'b') })).toEqual(['a', 'b']);
    expect(objectGroupPathOf({ groupId: 'g' })).toEqual(['g']);
    expect(objectGroupPathOf({ groups: [], groupId: 'g' })).toEqual([]);
    expect(objectGroupPathOf({})).toEqual([]);
    expect(objectGroupPathOf(undefined)).toEqual([]);
    expect(outermostObjectGroupOf({ groups: ids('a', 'b') })).toBe('a');
    expect(outermostObjectGroupOf({})).toBeUndefined();
  });

  test('withObjectGroupPath は groups を書き、旧 groupId を落とす。空なら groups も落とす', () => {
    expect(withObjectGroupPath({ groupId: 'g', charIndex: 1 }, ids('x'))).toEqual({
      groups: ['x'],
      charIndex: 1,
    });
    expect(withObjectGroupPath({ groups: ids('x'), charIndex: 1 }, [])).toEqual({ charIndex: 1 });
  });
});

describe('planMakeObjectGroup', () => {
  test('オブジェクトグループに属さない 2 個をまとめる', () => {
    const plan = planMakeObjectGroup(['a', 'b'], objs('a', 'b', 'c'), N);
    expect(plan.kind).toBe('ok');
    if (plan.kind !== 'ok') return;
    expect(changesOf(plan.changes)).toEqual({ a: 'N', b: 'N' });
  });

  test('丸ごと選んだ既存のオブジェクトグループは、新しいオブジェクトグループの内側に入れ子で残る', () => {
    // 単語 W1 (a,b) と単語 W2 (c) をまとめる
    const plan = planMakeObjectGroup(['a', 'b', 'c'], objs('a:W1', 'b:W1', 'c:W2'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'N/W1', b: 'N/W1', c: 'N/W2' });
  });

  test('同じオブジェクトグループ内の一部をまとめると、その中に入れ子になる', () => {
    const plan = planMakeObjectGroup(['a', 'b'], objs('a:W', 'b:W', 'c:W'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'W/N', b: 'W/N' });
  });

  test('一部だけ選ばれたオブジェクトグループからは抜き出す (木構造を保つ)', () => {
    // a は W (a, b) の一部、x は単独
    const plan = planMakeObjectGroup(['a', 'x'], objs('a:W', 'b:W', 'x'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'N', x: 'N' });
  });

  test('1 個以下は too-few', () => {
    expect(planMakeObjectGroup(['a'], objs('a', 'b'), N).kind).toBe('too-few');
    expect(planMakeObjectGroup([], objs('a'), N).kind).toBe('too-few');
  });

  test('選択がちょうど 1 つのオブジェクトグループそのものなら already-grouped', () => {
    expect(planMakeObjectGroup(['a', 'b'], objs('a:W', 'b:W', 'c'), N).kind).toBe(
      'already-grouped',
    );
    // 入れ子の内側のオブジェクトグループ丸ごとでも同じ
    expect(planMakeObjectGroup(['a', 'b'], objs('a:O/W', 'b:O/W', 'c:O'), N).kind).toBe(
      'already-grouped',
    );
  });
});

describe('planReleaseObjectGroup', () => {
  test('選択に丸ごと含まれる最外のオブジェクトグループを 1 段だけ解除 (内側は残る)', () => {
    const plan = planReleaseObjectGroup(['a', 'b', 'c'], objs('a:N/W1', 'b:N/W1', 'c:N/W2', 'd'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'W1', b: 'W1', c: 'W2' });
    expect(plan.dissolved).toBe(1);
  });

  test('繰り返し解除すると最後はどのオブジェクトグループにも属さないオブジェクトになる', () => {
    const plan = planReleaseObjectGroup(['a', 'b'], objs('a:W', 'b:W'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: '', b: '' });
  });

  test('複数のオブジェクトグループを同時に選んでいれば全部解除', () => {
    const plan = planReleaseObjectGroup(['a', 'b', 'c', 'd'], objs('a:W1', 'b:W1', 'c:W2', 'd:W2'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(plan.dissolved).toBe(2);
    expect(changesOf(plan.changes)).toEqual({ a: '', b: '', c: '', d: '' });
  });

  test('一部だけ選ばれたオブジェクトグループは解除しない (丸ごとの内側のオブジェクトグループがあればそれを解除)', () => {
    // O (a,b,c) のうち W (a,b) だけ選択 → W を解除、O は残る
    const plan = planReleaseObjectGroup(['a', 'b'], objs('a:O/W', 'b:O/W', 'c:O'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'O', b: 'O' });
  });

  test('解除できるオブジェクトグループが無ければ no-group', () => {
    expect(planReleaseObjectGroup(['a'], objs('a:W', 'b:W')).kind).toBe('no-group');
    expect(planReleaseObjectGroup(['a', 'b'], objs('a', 'b')).kind).toBe('no-group');
  });
});
