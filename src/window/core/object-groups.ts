// オブジェクトグループの作成 / 解除の規則 (pure、fabric / DOM 非依存)。
//
// 用語 (CLAUDE.md「用語」): オブジェクトグループ = 複数のオブジェクトを束ねたもの。入れ子にできる。
// 複合パス (輪郭をまとめた 1 つのオブジェクト、core/path/compound.ts) とは別の概念。
//
// オブジェクトグループは fabric.Group を使わず、各オブジェクトの data.groups に
// 「所属するオブジェクトグループの ID の入れ子スタック (外側 → 内側)」として持つ。
//   - 最小単位 = オブジェクト (アウトライン化前の 1 文字 / 1 本の複合パス)。
//     オブジェクトグループを解除してもオブジェクトより細かくは分けない
//     (複合パスを分けるのは複合パスの解除)
//   - groups[0] = 最外 (= 黒矢印がクリックで選ぶ単位)
//   - 入れ子は木構造: 内側のオブジェクトグループのメンバーは必ず外側のメンバー
//
// 保存形式のキー名は data.groups のまま (ファイル互換のため変えない)。旧形式 data.groupId
// (IText 確定時の単語のオブジェクトグループ、入れ子無し) は [groupId] とみなし、書き込み時は
// groups に正規化して groupId を消す。

import type { ObjectGroupId } from './object-group-id';

/** 所属するオブジェクトグループの入れ子スタック (外側 → 内側)。空 = どこにも属さない。 */
export type ObjectGroupPath = ReadonlyArray<ObjectGroupId>;

/** data.groups / 旧 data.groupId を持ちうる data の shape。 */
export interface ObjectGroupData {
  groups?: ReadonlyArray<ObjectGroupId>;
  groupId?: string;
}

/** data から入れ子スタックを読む (旧 groupId 互換)。 */
export function objectGroupPathOf(data: ObjectGroupData | undefined): ObjectGroupPath {
  if (!data) return [];
  if (Array.isArray(data.groups)) return data.groups;
  // 旧形式の groupId (`g-<時刻>-<乱数>`) も等値比較にしか使わないのでそのまま ObjectGroupId 扱い
  return data.groupId ? [data.groupId as ObjectGroupId] : [];
}

/** 最外のオブジェクトグループの ID (= 黒矢印の選択単位)。属していなければ undefined。 */
export function outermostObjectGroupOf(
  data: ObjectGroupData | undefined,
): ObjectGroupId | undefined {
  return objectGroupPathOf(data)[0];
}

/**
 * data の groups を書き換えた新しい data を返す (旧 groupId は落とす、空なら groups も落とす)。
 */
export function withObjectGroupPath<D extends ObjectGroupData>(
  data: D,
  groups: ObjectGroupPath,
): D {
  const { groups: _g, groupId: _gid, ...rest } = data;
  return (groups.length > 0 ? { ...rest, groups: [...groups] } : rest) as D;
}

/** 計画の入力: オブジェクト 1 個 (key は呼び手が識別に使う任意の値)。 */
export interface ObjectGroupMember<K> {
  readonly key: K;
  readonly groups: ObjectGroupPath;
}

/** 書き換えが要るオブジェクトだけを key → 新しい ObjectGroupPath で返す。 */
export type ObjectGroupChanges<K> = ReadonlyMap<K, ObjectGroupPath>;

export type MakeObjectGroupPlan<K> =
  | { readonly kind: 'ok'; readonly changes: ObjectGroupChanges<K> }
  | { readonly kind: 'too-few' } // 選択が 1 単位以下 (= 束ねるものが無い)
  | { readonly kind: 'already-grouped' }; // 選択がちょうど 1 つのオブジェクトグループそのもの

export type ReleaseObjectGroupPlan<K> =
  | { readonly kind: 'ok'; readonly changes: ObjectGroupChanges<K>; readonly dissolved: number }
  | { readonly kind: 'no-group' }; // 選択に丸ごと含まれるオブジェクトグループが無い

function membersByObjectGroup<K>(
  all: ReadonlyArray<ObjectGroupMember<K>>,
): Map<ObjectGroupId, Set<K>> {
  const m = new Map<ObjectGroupId, Set<K>>();
  for (const o of all) {
    for (const g of o.groups) {
      let s = m.get(g);
      if (!s) m.set(g, (s = new Set()));
      s.add(o.key);
    }
  }
  return m;
}

/** メンバー全員が selected に入っているオブジェクトグループか。 */
function isFullySelected<K>(members: Set<K> | undefined, selected: ReadonlySet<K>): boolean {
  if (!members) return false;
  for (const k of members) if (!selected.has(k)) return false;
  return true;
}

/** 全員が共有する外側のオブジェクトグループ (入れ子スタックの共通 prefix)。 */
export function commonObjectGroupPath(paths: ReadonlyArray<ObjectGroupPath>): ObjectGroupId[] {
  if (paths.length === 0) return [];
  const out: ObjectGroupId[] = [];
  for (let i = 0; ; i++) {
    const g = paths[0][i];
    if (g === undefined || !paths.every((p) => p[i] === g)) return out;
    out.push(g);
  }
}

function samePath(a: ObjectGroupPath, b: ObjectGroupPath): boolean {
  return a.length === b.length && a.every((g, i) => g === b[i]);
}

/**
 * 選択を新しいオブジェクトグループ newObjectGroupId にまとめる計画 (Illustrator の「グループ」)。
 *
 *   - 選択全員が共有する外側のオブジェクトグループ (共通 prefix) の内側に新しく作る
 *     (= オブジェクトグループの一部を白矢印で選んでまとめると、その中に入れ子になる)
 *   - 選択に丸ごと含まれる内側のオブジェクトグループは、新しいものの中にそのまま残す
 *   - 一部だけ選ばれたオブジェクトグループからは、選ばれたオブジェクトを抜き出す (木構造を保つ)
 *
 * @param selected 選択中オブジェクトの key
 * @param all canvas 上の全オブジェクト (所属判定に使う。selected を含むこと)
 */
export function planMakeObjectGroup<K>(
  selected: ReadonlyArray<K>,
  all: ReadonlyArray<ObjectGroupMember<K>>,
  newObjectGroupId: ObjectGroupId,
): MakeObjectGroupPlan<K> {
  const sel = new Set(selected);
  const selectedMembers = all.filter((o) => sel.has(o.key));
  if (selectedMembers.length < 2) return { kind: 'too-few' };

  const members = membersByObjectGroup(all);
  const prefix = commonObjectGroupPath(selectedMembers.map((o) => o.groups));

  // 選択がちょうど 1 つのオブジェクトグループそのもの (共通 prefix の最内 = 選択) なら
  // 包んでも意味が無い。
  const innermostShared = prefix[prefix.length - 1];
  if (innermostShared !== undefined && members.get(innermostShared)?.size === sel.size) {
    return { kind: 'already-grouped' };
  }

  const changes = new Map<K, ObjectGroupPath>();
  for (const o of selectedMembers) {
    const rest = o.groups.slice(prefix.length);
    // 内側ほどメンバーが少ない (部分集合) ので、丸ごと選ばれたオブジェクトグループは rest の suffix。
    const firstFull = rest.findIndex((g) => isFullySelected(members.get(g), sel));
    const kept = firstFull < 0 ? [] : rest.slice(firstFull);
    const next = [...prefix, newObjectGroupId, ...kept];
    if (!samePath(next, o.groups)) changes.set(o.key, next);
  }
  return { kind: 'ok', changes };
}

/**
 * 選択に含まれるオブジェクトグループを 1 段だけ解除する計画 (Illustrator の「グループ解除」)。
 *
 * 解除対象 = 選択に丸ごと含まれるオブジェクトグループのうち、各オブジェクトから見て最も外側のもの。
 * その内側のものは残る (繰り返し解除すれば最後はどこにも属さないオブジェクトだけになる)。
 * 一部だけ選ばれたオブジェクトグループ (白矢印で 1 文字だけ選んだ等) は解除しない。
 */
export function planReleaseObjectGroup<K>(
  selected: ReadonlyArray<K>,
  all: ReadonlyArray<ObjectGroupMember<K>>,
): ReleaseObjectGroupPlan<K> {
  const sel = new Set(selected);
  const members = membersByObjectGroup(all);

  const dissolve = new Set<ObjectGroupId>();
  for (const o of all) {
    if (!sel.has(o.key)) continue;
    const g = o.groups.find((id) => isFullySelected(members.get(id), sel));
    if (g !== undefined) dissolve.add(g);
  }
  if (dissolve.size === 0) return { kind: 'no-group' };

  const changes = new Map<K, ObjectGroupPath>();
  for (const o of all) {
    if (!o.groups.some((g) => dissolve.has(g))) continue;
    changes.set(
      o.key,
      o.groups.filter((g) => !dissolve.has(g)),
    );
  }
  return { kind: 'ok', changes, dissolved: dissolve.size };
}
