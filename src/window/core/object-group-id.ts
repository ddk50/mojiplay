// ObjectGroupId — オブジェクトグループ (data.groups の各段) の識別子 (fabric / DOM 非依存)。
//
// 形式: `grp_` + 単調増加 ULID (例: grp_01JFQ8Z6X3K9M2T4V7W1Y5B8C1)。ObjectId (`obj_…`) と
// 人間がひと目で区別できるよう接頭辞を付ける。区切りが `_` なのはダブルクリックで
// ID 全体が選択されるため。
//
// ID は等値比較にしか使わない (形式を parse しない)。旧形式 (`g-<時刻>-<乱数>`、
// 旧 data.groupId) もそのまま ObjectGroupId として扱える。

import { newUlid } from './ulid';

export type ObjectGroupId = string & { readonly __brand: 'ObjectGroupId' };

export const OBJECT_GROUP_ID_PREFIX = 'grp_';

/** 新しい ObjectGroupId を発行する。 */
export function newObjectGroupId(): ObjectGroupId {
  return `${OBJECT_GROUP_ID_PREFIX}${newUlid()}` as ObjectGroupId;
}
