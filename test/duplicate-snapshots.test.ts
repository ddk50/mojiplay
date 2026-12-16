// core/duplicate-snapshots.ts (複製の規則) と core/history/compose.ts の pure test。

import { duplicateSnapshots } from '../src/window/core/duplicate-snapshots';
import { composeCommands } from '../src/window/core/history/compose';
import type { Command, ObjectSnapshot } from '../src/window/core/history/types';
import type { ObjectId } from '../src/window/core/object-id';
import type { ObjectGroupId } from '../src/window/core/object-group-id';

function seqIds(): { newObjectId: () => ObjectId; newObjectGroupId: () => ObjectGroupId } {
  let o = 0;
  let g = 0;
  return {
    newObjectId: () => `new-${++o}` as ObjectId,
    newObjectGroupId: () => `ng-${++g}` as ObjectGroupId,
  };
}

const snap = (
  id: string,
  extra: Partial<ObjectSnapshot['data']> = {},
  fields: Record<string, unknown> = {},
): ObjectSnapshot => ({
  type: 'text',
  text: 'A',
  left: 5,
  top: 7,
  ...fields,
  data: { objectId: id as ObjectId, type: 'text', ...extra },
});

describe('duplicateSnapshots', () => {
  test('objectId を新規発行し、left/top を offset ぶんずらす', () => {
    const [c] = duplicateSnapshots([snap('a')], { x: 10, y: 20 }, seqIds());
    expect(c.data.objectId).toBe('new-1');
    expect(c.left).toBe(15);
    expect(c.top).toBe(27);
  });

  test('入れ子のオブジェクトグループの各段を再マップ: 同じ元 ID は同じ新 ID、別 ID は別', () => {
    const out = duplicateSnapshots(
      [
        snap('a', { groups: ['g0', 'g1'] as ObjectGroupId[] }),
        snap('b', { groups: ['g0', 'g1'] as ObjectGroupId[] }),
        snap('c', { groups: ['g0', 'g2'] as ObjectGroupId[] }),
      ],
      { x: 0, y: 0 },
      seqIds(),
    );
    expect(out.map((s) => s.data.groups)).toEqual([
      ['ng-1', 'ng-2'],
      ['ng-1', 'ng-2'],
      ['ng-1', 'ng-3'],
    ]);
  });

  test('旧形式 groupId は groups に正規化して再マップ (groupId は消える)', () => {
    const out = duplicateSnapshots(
      [snap('a', { groupId: 'g1' }), snap('b', { groupId: 'g1' })],
      { x: 0, y: 0 },
      seqIds(),
    );
    expect(out.map((s) => s.data.groups)).toEqual([['ng-1'], ['ng-1']]);
    expect(out[0].data.groupId).toBeUndefined();
  });

  test('オブジェクトグループに属さなければ無しのまま (新規発行しない)', () => {
    const ids = seqIds();
    const spy = jest.spyOn(ids, 'newObjectGroupId');
    const [c] = duplicateSnapshots([snap('a')], { x: 0, y: 0 }, ids);
    expect(c.data.groups).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });

  test('custom field (charIndex / sourceText / outlined) と他の property は引き継ぐ', () => {
    const [c] = duplicateSnapshots(
      [snap('a', { charIndex: 2, sourceText: 'ABC', outlined: true }, { fill: '#f00' })],
      { x: 0, y: 0 },
      seqIds(),
    );
    expect(c.data).toMatchObject({ charIndex: 2, sourceText: 'ABC', outlined: true });
    expect(c.fill).toBe('#f00');
    expect(c.text).toBe('A');
  });

  test('入力 snapshot は変更しない', () => {
    const src = snap('a', { groupId: 'g1' });
    const before = JSON.stringify(src);
    duplicateSnapshots([src], { x: 1, y: 1 }, seqIds());
    expect(JSON.stringify(src)).toBe(before);
  });

  test('data.type が無い旧データは fabric の type から推定する', () => {
    const legacyPath = { type: 'path', data: { objectId: 'p' } } as unknown as ObjectSnapshot;
    const [c] = duplicateSnapshots([legacyPath], { x: 0, y: 0 }, seqIds());
    expect(c.data.type).toBe('path');
  });
});

describe('composeCommands', () => {
  const created = (id: string): Command => ({
    kind: 'objectCreated',
    objectId: id as ObjectId,
    after: snap(id),
  });

  test('0 個 → null', () => {
    expect(composeCommands([])).toBeNull();
  });
  test('1 個 → そのまま', () => {
    const c = created('a');
    expect(composeCommands([c])).toBe(c);
  });
  test('2 個以上 → compound', () => {
    expect(composeCommands([created('a'), created('b')])).toMatchObject({
      kind: 'compound',
      commands: [{ objectId: 'a' }, { objectId: 'b' }],
    });
  });
});
