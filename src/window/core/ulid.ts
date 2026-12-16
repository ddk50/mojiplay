// ID 発行の共通部品: 単調増加 ULID (26 文字 Crockford base32)。
//
// ObjectId / ObjectGroupId はどちらもこれに種類の接頭辞 (obj_ / grp_) を付けて作る。
// 同じ ms 内に複数発行されても (複製 / 文字分割 / drag finalize) 順序が崩れないよう、
// ulid パッケージの monotonicFactory を 1 個だけ共有する。

import { monotonicFactory } from 'ulid';

export const newUlid: () => string = monotonicFactory();
