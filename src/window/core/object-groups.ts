// グループ化 / グループ解除の規則 (pure、fabric / DOM 非依存)。
//
// グループは fabric.Group を使わず、各オブジェクトの data.groups に
// 「所属グループ ID の入れ子スタック (外側 → 内側)」として持つ。
//   - アトム (最終単位) = canvas 上の 1 オブジェクト (1 文字の Text / 1 本の Path)。
//     グループ解除でアトムより細かくは分解しない (Path 内の複数輪郭はばらさない)
//   - groups[0] = 最外 (= 黒矢印がクリックで選ぶ単位)
//   - 入れ子は木構造: 内側グループのメンバーは必ず外側グループのメンバー
//
// 旧形式 data.groupId (IText 確定時の暗黙グループ、入れ子無し) は [groupId] とみなす。
// 書き込み時は groups に正規化して groupId を消す。

import type { GroupId } from './group-id';

/** 所属グループの入れ子スタック (外側 → 内側)。空 = どのグループにも属さない。 */
export type GroupPath = ReadonlyArray<GroupId>;

/** data.groups / 旧 data.groupId を持ちうる data の shape。 */
export interface GroupedData {
  groups?: ReadonlyArray<GroupId>;
  groupId?: string;
}

/** data から入れ子スタックを読む (旧 groupId 互換)。 */
export function groupPathOf(data: GroupedData | undefined): GroupPath {
  if (!data) return [];
  if (Array.isArray(data.groups)) return data.groups;
  // 旧形式の groupId (`g-<時刻>-<乱数>`) も等値比較にしか使わないのでそのまま GroupId 扱い
  return data.groupId ? [data.groupId as GroupId] : [];
}

/** 最外グループ ID (= 黒矢印の選択単位)。グループ無しなら undefined。 */
export function outermostGroupOf(data: GroupedData | undefined): GroupId | undefined {
  return groupPathOf(data)[0];
}

/**
 * data の groups を書き換えた新しい data を返す (旧 groupId は落とす、空なら groups も落とす)。
 */
export function withGroupPath<D extends GroupedData>(data: D, groups: GroupPath): D {
  const { groups: _g, groupId: _gid, ...rest } = data;
  return (groups.length > 0 ? { ...rest, groups: [...groups] } : rest) as D;
}

/** 計画の入力: オブジェクト 1 個 (key は呼び手が識別に使う任意の値)。 */
export interface GroupMember<K> {
  readonly key: K;
  readonly groups: GroupPath;
}

/** 書き換えが要るオブジェクトだけを key → 新しい GroupPath で返す。 */
export type GroupChanges<K> = ReadonlyMap<K, GroupPath>;

export type GroupPlan<K> =
  | { readonly kind: 'ok'; readonly changes: GroupChanges<K> }
  | { readonly kind: 'too-few' } // 選択が 1 単位以下 (= 束ねるものが無い)
  | { readonly kind: 'already-grouped' }; // 選択がちょうど 1 つのグループそのもの

export type UngroupPlan<K> =
  | { readonly kind: 'ok'; readonly changes: GroupChanges<K>; readonly dissolved: number }
  | { readonly kind: 'no-group' }; // 選択に丸ごと含まれるグループが無い

function membersByGroup<K>(all: ReadonlyArray<GroupMember<K>>): Map<GroupId, Set<K>> {
  const m = new Map<GroupId, Set<K>>();
  for (const o of all) {
    for (const g of o.groups) {
      let s = m.get(g);
      if (!s) m.set(g, (s = new Set()));
      s.add(o.key);
    }
  }
  return m;
}

/** メンバー全員が selected に入っているグループか。 */
function isFullySelected<K>(members: Set<K> | undefined, selected: ReadonlySet<K>): boolean {
  if (!members) return false;
  for (const k of members) if (!selected.has(k)) return false;
  return true;
}

/** 全員が共有する外側グループ (入れ子スタックの共通 prefix)。 */
export function commonGroupPath(paths: ReadonlyArray<GroupPath>): GroupId[] {
  if (paths.length === 0) return [];
  const out: GroupId[] = [];
  for (let i = 0; ; i++) {
    const g = paths[0][i];
    if (g === undefined || !paths.every((p) => p[i] === g)) return out;
    out.push(g);
  }
}

function samePath(a: GroupPath, b: GroupPath): boolean {
  return a.length === b.length && a.every((g, i) => g === b[i]);
}

/**
 * 選択を新しいグループ newGroupId にまとめる計画 (Illustrator の「グループ」)。
 *
 *   - 選択全員が共有する外側グループ (共通 prefix) の内側に新グループを作る
 *     (= グループ内の一部を白矢印で選んでまとめると、そのグループの中に入れ子になる)
 *   - 選択に丸ごと含まれる内側グループは新グループの中にそのまま残す
 *   - 一部だけ選ばれたグループからは、選ばれたオブジェクトを抜き出す (木構造を保つ)
 *
 * @param selected 選択中オブジェクトの key
 * @param all canvas 上の全オブジェクト (所属判定に使う。selected を含むこと)
 */
export function planGroup<K>(
  selected: ReadonlyArray<K>,
  all: ReadonlyArray<GroupMember<K>>,
  newGroupId: GroupId,
): GroupPlan<K> {
  const sel = new Set(selected);
  const selectedMembers = all.filter((o) => sel.has(o.key));
  if (selectedMembers.length < 2) return { kind: 'too-few' };

  const members = membersByGroup(all);
  const prefix = commonGroupPath(selectedMembers.map((o) => o.groups));

  // 選択がちょうど 1 グループそのもの (共通 prefix の最内グループ = 選択) なら
  // 包んでも意味が無い。
  const innermostShared = prefix[prefix.length - 1];
  if (innermostShared !== undefined && members.get(innermostShared)?.size === sel.size) {
    return { kind: 'already-grouped' };
  }

  const changes = new Map<K, GroupPath>();
  for (const o of selectedMembers) {
    const rest = o.groups.slice(prefix.length);
    // 内側ほどメンバーが少ない (部分集合) ので、丸ごと選ばれたグループは rest の suffix。
    const firstFull = rest.findIndex((g) => isFullySelected(members.get(g), sel));
    const kept = firstFull < 0 ? [] : rest.slice(firstFull);
    const next = [...prefix, newGroupId, ...kept];
    if (!samePath(next, o.groups)) changes.set(o.key, next);
  }
  return { kind: 'ok', changes };
}

/**
 * 選択に含まれるグループを 1 段だけ解除する計画 (Illustrator の「グループ解除」)。
 *
 * 解除対象 = 選択に丸ごと含まれるグループのうち、各オブジェクトから見て最も外側のもの。
 * その内側のグループは残る (繰り返し解除すれば最後はアトムだけになる)。
 * 一部だけ選ばれたグループ (白矢印で 1 文字だけ選んだ等) は解除しない。
 */
export function planUngroup<K>(
  selected: ReadonlyArray<K>,
  all: ReadonlyArray<GroupMember<K>>,
): UngroupPlan<K> {
  const sel = new Set(selected);
  const members = membersByGroup(all);

  const dissolve = new Set<GroupId>();
  for (const o of all) {
    if (!sel.has(o.key)) continue;
    const g = o.groups.find((id) => isFullySelected(members.get(id), sel));
    if (g !== undefined) dissolve.add(g);
  }
  if (dissolve.size === 0) return { kind: 'no-group' };

  const changes = new Map<K, GroupPath>();
  for (const o of all) {
    if (!o.groups.some((g) => dissolve.has(g))) continue;
    changes.set(
      o.key,
      o.groups.filter((g) => !dissolve.has(g)),
    );
  }
  return { kind: 'ok', changes, dissolved: dissolve.size };
}
