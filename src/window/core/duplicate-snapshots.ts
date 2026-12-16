// 複製の規則 (pure)。旧 State.duplicateActiveObjects から fabric 非依存部分を抽出。
//
// 入力は世界座標の ObjectSnapshot 列、出力は「canvas に足せば複製になる」snapshot 列。
//   - objectId は全て新規発行 (type が変わらないので objectCreated として扱える)
//   - オブジェクトグループの ID (data.groups の各段) は再マップ: 同じ元 ID は同じ新 ID を共有
//     (= オブジェクトグループの構造を保つ)。属していなければ新しい側も無し。旧 groupId は groups に正規化
//   - charIndex / sourceText / outlined 等の custom field はそのまま引き継ぐ
//   - left / top を offset ぶんずらす
//
// ID 発行は副作用なので注入する (テストで決定論的にするため)。

import type { ObjectId, ObjectType } from './object-id';
import type { ObjectSnapshot } from './history/types';
import type { ObjectGroupId } from './object-group-id';
import { objectGroupPathOf, withObjectGroupPath } from './object-groups';

export interface DuplicateIdSource {
  newObjectId(): ObjectId;
  newObjectGroupId(): ObjectGroupId;
}

export function duplicateSnapshots(
  sources: ReadonlyArray<ObjectSnapshot>,
  offset: { readonly x: number; readonly y: number },
  ids: DuplicateIdSource,
): ObjectSnapshot[] {
  const objectGroupIdRemap = new Map<ObjectGroupId, ObjectGroupId>();
  const remapObjectGroupId = (oldGid: ObjectGroupId): ObjectGroupId => {
    let mapped = objectGroupIdRemap.get(oldGid);
    if (!mapped) {
      mapped = ids.newObjectGroupId();
      objectGroupIdRemap.set(oldGid, mapped);
    }
    return mapped;
  };

  return sources.map((src) => ({
    ...src,
    left: ((src.left as number | undefined) ?? 0) + offset.x,
    top: ((src.top as number | undefined) ?? 0) + offset.y,
    data: withObjectGroupPath(
      {
        ...src.data,
        objectId: ids.newObjectId(),
        type: src.data.type ?? fallbackObjectType(src),
      },
      objectGroupPathOf(src.data).map(remapObjectGroupId),
    ),
  }));
}

// data.type が無い旧データ用の推定 (旧 duplicateActiveObjects と同じ規則)。
function fallbackObjectType(src: ObjectSnapshot): ObjectType {
  return src.type === 'path' ? 'path' : 'text';
}
