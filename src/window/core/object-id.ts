// ObjectId / ObjectType と ensureObjectId() — minimal infra。
//
// ObjectId は `obj_` + ULID (branded string、例: obj_01JFQ8Z6X3K9M2T4V7W1Y5B8C0)。
// 接頭辞は「オブジェクトの ID か、オブジェクトグループの ID (`grp_…`、core/object-group-id.ts) か」の区別で、
// 変わりうる情報ではない。type (text / path) は別フィールド (data.type) に置き、
// ID 文字列に混在させない。ID は等値比較にしか使わない (形式を parse しない) ので、
// 接頭辞の無い旧形式 (pure ULID) の ID もそのまま有効。
//
// 詳細は CLAUDE.md「Undo/Redo + 永続化に向けた State / Viewport 分離モデル」の
// 「ID と type の分離」節を参照。
//
// type は ID 確定時に同時に書き込み、以降 immutable として扱う (object lifecycle 中に
// 書き換えない)。type が変わる操作 (例: outline 化 = Text → Path) は「古い object を
// destroy + 新しい object を create」として扱い、新規 ID を発行する。
//
// monotonic ULID (core/ulid.ts) は drag finalize や複製操作で同一 ms に複数発行が起きても
// random 部を +1 で単調増加させるため必須。

import { newUlid } from './ulid';
import type { ObjectGroupId } from './object-group-id';

export const OBJECT_ID_PREFIX = 'obj_';

export type ObjectId = string & { readonly __brand: 'ObjectId' };

/**
 * canvas 上の object 1 個の種別タグ。fabric.Text か fabric.Path か。
 *
 * 注意: ここの 'path' は **canvas object の種別** (= fabric.Path クラス相当) を表す。
 * パスを構成する **形 (= PathCommand 列 / class Path)** とは別レイヤの概念。
 *
 *   ObjectType = 'path'   ← 「これは fabric.Path 種別の canvas object」
 *   PathCommand           ← その内部の M/L/C/Q/Z 命令 1 個
 *   class Path            ← PathCommand 列を持つ値オブジェクト (= 形全体)
 *
 * 1 個の Object (ObjectType='path') が 1 本の Path (= PathCommand[]) を持つ、という
 * 入れ子関係。同じ語が違う階層に流用されている点は今後も注意。
 *
 * 由来 (アウトライン化由来 vs freehand) は ObjectType では区別しない (= path は path)。
 * 既存の `data.outlined: boolean` 別フラグは現状残置 (legacy)。機能的には冗長で、
 * outlineActiveTexts / getActiveOutlinedPath の判定は obj.type === 'path' (= fabric の
 * 種別) で代替できる。整理は将来。
 */
export type ObjectType = 'text' | 'path';

export interface IdentifiableData {
  objectId?: ObjectId;
  type?: ObjectType;
}

/**
 * mojiplay が fabric.Object.data に載せる user data の shape。
 * 識別子 (IdentifiableData) + オブジェクトグループ / outline タグ等の custom field。
 * すべて optional (経路ごとに必要なフィールドだけ詰める)。
 */
export interface MojiplayObjectData extends IdentifiableData {
  /**
   * 所属するオブジェクトグループの入れ子スタック (外側 → 内側)。作成 / 解除で書き換わる。
   * IText 確定時は 1 単語 = 1 つのオブジェクトグループで生成。規則は core/object-groups.ts。
   * キー名は保存形式なので groups のまま (ファイル互換)。
   */
  groups?: ObjectGroupId[];
  /** @deprecated 旧形式 (入れ子無しの、単語のオブジェクトグループ)。読み込み互換のみ、
   *  読むときは core/object-groups.ts の objectGroupPathOf を使う。新規に書かない。 */
  groupId?: string;
  /** IText 内の文字インデックス。 */
  charIndex?: number;
  /** 元 IText の text 全体 (debug / 復元用)。 */
  sourceText?: string;
  /** アウトライン化済 path かどうか (fabric.Path のうちアウトライン由来のもの)。 */
  outlined?: boolean;
}

/** 新しい ObjectId を発行する (`obj_` + monotonic ULID)。object に書き込むのは呼び手の責務。 */
export function newObjectId(): ObjectId {
  return `${OBJECT_ID_PREFIX}${newUlid()}` as ObjectId;
}

export function ensureObjectId(obj: { data?: IdentifiableData }, type: ObjectType): ObjectId {
  const data = obj.data ?? (obj.data = {} as IdentifiableData);
  if (!data.objectId) {
    data.objectId = newObjectId();
    data.type = type;
  }
  return data.objectId;
}
