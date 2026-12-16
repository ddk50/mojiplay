// core/object-groups.ts (グループ化 / 解除の規則) の pure test。

import {
  groupPathOf,
  outermostGroupOf,
  withGroupPath,
  planGroup,
  planUngroup,
  type GroupMember,
  type GroupPath,
} from '../src/window/core/object-groups';
import type { GroupId } from '../src/window/core/group-id';

/** テストではグループ ID を読みやすい短い文字列で書く ('W1' 等)。 */
const ids = (...xs: string[]): GroupId[] => xs as GroupId[];
const N = 'N' as GroupId;

/** 'a:g1/g2' 形式で fixture を作る (外側 → 内側)。 */
function objs(...specs: string[]): GroupMember<string>[] {
  return specs.map((s) => {
    const [key, path = ''] = s.split(':');
    return { key, groups: path ? ids(...path.split('/')) : [] };
  });
}

function changesOf(changes: ReadonlyMap<string, GroupPath>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, p] of changes) out[k] = p.join('/');
  return out;
}

describe('groupPathOf / outermostGroupOf / withGroupPath', () => {
  test('groups を読む。旧 groupId は [groupId] とみなす。無ければ空', () => {
    expect(groupPathOf({ groups: ids('a', 'b') })).toEqual(['a', 'b']);
    expect(groupPathOf({ groupId: 'g' })).toEqual(['g']);
    expect(groupPathOf({ groups: [], groupId: 'g' })).toEqual([]);
    expect(groupPathOf({})).toEqual([]);
    expect(groupPathOf(undefined)).toEqual([]);
    expect(outermostGroupOf({ groups: ids('a', 'b') })).toBe('a');
    expect(outermostGroupOf({})).toBeUndefined();
  });

  test('withGroupPath は groups を書き、旧 groupId を落とす。空なら groups も落とす', () => {
    expect(withGroupPath({ groupId: 'g', charIndex: 1 }, ids('x'))).toEqual({
      groups: ['x'],
      charIndex: 1,
    });
    expect(withGroupPath({ groups: ids('x'), charIndex: 1 }, [])).toEqual({ charIndex: 1 });
  });
});

describe('planGroup', () => {
  test('グループ無しの 2 個をまとめる', () => {
    const plan = planGroup(['a', 'b'], objs('a', 'b', 'c'), N);
    expect(plan.kind).toBe('ok');
    if (plan.kind !== 'ok') return;
    expect(changesOf(plan.changes)).toEqual({ a: 'N', b: 'N' });
  });

  test('丸ごと選んだ既存グループは新グループの内側に入れ子で残る', () => {
    // 単語 W1 (a,b) と単語 W2 (c) をまとめる
    const plan = planGroup(['a', 'b', 'c'], objs('a:W1', 'b:W1', 'c:W2'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'N/W1', b: 'N/W1', c: 'N/W2' });
  });

  test('同じグループ内の一部をまとめると、そのグループの中に入れ子になる', () => {
    const plan = planGroup(['a', 'b'], objs('a:W', 'b:W', 'c:W'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'W/N', b: 'W/N' });
  });

  test('一部だけ選ばれたグループからは抜き出す (木構造を保つ)', () => {
    // a は W (a, b) の一部、x は単独
    const plan = planGroup(['a', 'x'], objs('a:W', 'b:W', 'x'), N);
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'N', x: 'N' });
  });

  test('1 個以下は too-few', () => {
    expect(planGroup(['a'], objs('a', 'b'), N).kind).toBe('too-few');
    expect(planGroup([], objs('a'), N).kind).toBe('too-few');
  });

  test('選択がちょうど 1 グループそのものなら already-grouped', () => {
    expect(planGroup(['a', 'b'], objs('a:W', 'b:W', 'c'), N).kind).toBe('already-grouped');
    // 入れ子の内側グループ丸ごとでも同じ
    expect(planGroup(['a', 'b'], objs('a:O/W', 'b:O/W', 'c:O'), N).kind).toBe('already-grouped');
  });
});

describe('planUngroup', () => {
  test('選択に丸ごと含まれる最外グループを 1 段だけ解除 (内側は残る)', () => {
    const plan = planUngroup(['a', 'b', 'c'], objs('a:N/W1', 'b:N/W1', 'c:N/W2', 'd'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'W1', b: 'W1', c: 'W2' });
    expect(plan.dissolved).toBe(1);
  });

  test('繰り返し解除すると最後はアトム (グループ無し) になる', () => {
    const plan = planUngroup(['a', 'b'], objs('a:W', 'b:W'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: '', b: '' });
  });

  test('複数グループを同時に選んでいれば全部解除', () => {
    const plan = planUngroup(['a', 'b', 'c', 'd'], objs('a:W1', 'b:W1', 'c:W2', 'd:W2'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(plan.dissolved).toBe(2);
    expect(changesOf(plan.changes)).toEqual({ a: '', b: '', c: '', d: '' });
  });

  test('一部だけ選ばれたグループは解除しない (丸ごとの内側グループがあればそれを解除)', () => {
    // O (a,b,c) のうち W (a,b) だけ選択 → W を解除、O は残る
    const plan = planUngroup(['a', 'b'], objs('a:O/W', 'b:O/W', 'c:O'));
    if (plan.kind !== 'ok') throw new Error(plan.kind);
    expect(changesOf(plan.changes)).toEqual({ a: 'O', b: 'O' });
  });

  test('解除できるグループが無ければ no-group', () => {
    expect(planUngroup(['a'], objs('a:W', 'b:W')).kind).toBe('no-group');
    expect(planUngroup(['a', 'b'], objs('a', 'b')).kind).toBe('no-group');
  });
});
