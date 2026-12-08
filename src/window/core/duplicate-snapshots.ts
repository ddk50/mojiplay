// 複製の規則 (pure)。旧 State.duplicateActiveObjects から fabric 非依存部分を抽出。
//
// 入力は世界座標の ObjectSnapshot 列、出力は「canvas に足せば複製になる」snapshot 列。
//   - objectId は全て新規発行 (type が変わらないので objectCreated として扱える)
//   - groupId は再マップ: 同じ元 groupId を持つ object 群は同じ新 groupId を共有
//     (= 単語性を保つ)。元 groupId が無ければ新しい側も無し
//   - charIndex / sourceText / outlined 等の custom field はそのまま引き継ぐ
//   - left / top を offset ぶんずらす
//
// ID 発行は副作用なので注入する (テストで決定論的にするため)。

import type { ObjectId, ObjectType } from './object-id';
import type { ObjectSnapshot } from './history/types';

export interface DuplicateIdSource {
  newObjectId(): ObjectId;
  newGroupId(): string;
}

export function duplicateSnapshots(
  sources: ReadonlyArray<ObjectSnapshot>,
  offset: { readonly x: number; readonly y: number },
  ids: DuplicateIdSource,
): ObjectSnapshot[] {
  const groupIdRemap = new Map<string, string>();
  const remapGroupId = (oldGid: string | undefined): string | undefined => {
    if (!oldGid) return undefined;
    let mapped = groupIdRemap.get(oldGid);
    if (!mapped) {
      mapped = ids.newGroupId();
      groupIdRemap.set(oldGid, mapped);
    }
    return mapped;
  };

  return sources.map((src) => ({
    ...src,
    left: ((src.left as number | undefined) ?? 0) + offset.x,
    top: ((src.top as number | undefined) ?? 0) + offset.y,
    data: {
      ...src.data,
      objectId: ids.newObjectId(),
      type: src.data.type ?? fallbackObjectType(src),
      groupId: remapGroupId(src.data.groupId),
    },
  }));
}

// data.type が無い旧データ用の推定 (旧 duplicateActiveObjects と同じ規則)。
function fallbackObjectType(src: ObjectSnapshot): ObjectType {
  return src.type === 'path' ? 'path' : 'text';
}
