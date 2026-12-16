// 黒矢印 (SelectObjectGroup) ツールの中核ロジック (純粋関数)。
//
// 「現在の選択を、同じ最外のオブジェクトグループに属する全オブジェクトに展開する」計算を、
// fabric.Object に依存しない形で行う。Tool 側は host から ObjectHandle 列を
// 受け取って本関数に渡し、結果を host.setActiveSelection で反映するだけ。
//
// 戻り値の alreadyExpanded は「現在の選択が既にオブジェクトグループ全体と一致しているか」。
// SelectObjectGroupTool は selection:created/updated 内で呼ぶため、再展開時に
// setActiveSelection が再帰発火してループに入るのを防ぐ no-op 判定に使う。
//
// CA 上は Entity / pure 計算層。入力 (PointerInput) を受けず、generic な T 配列
// から派生情報を計算するだけなので core/ に住む。path に依存しないので
// core/path/ ではなく core/ 直下。

export interface ObjectGroupExpansion<T> {
  readonly expanded: ReadonlyArray<T>;
  readonly alreadyExpanded: boolean;
}

export function expandToOutermostObjectGroups<T>(
  current: ReadonlyArray<T>,
  all: ReadonlyArray<T>,
  getOutermostObjectGroupId: (o: T) => string | undefined,
): ObjectGroupExpansion<T> {
  const gids = new Set<string>();
  for (const o of current) {
    const gid = getOutermostObjectGroupId(o);
    if (gid !== undefined) gids.add(gid);
  }

  // どのオブジェクトグループにも属さないオブジェクトのみ選択中なら
  // 展開対象が無いので no-op として扱う。
  if (gids.size === 0) {
    return { expanded: current, alreadyExpanded: true };
  }

  // オブジェクトグループに属さない object は選ばれていればそのまま残す (落とすと、オブジェクトグループと一緒に
  // Shift+クリックで足せなくなる)。順序は all (= 重なり順) に揃える。
  const expanded = all.filter((o) => {
    const gid = getOutermostObjectGroupId(o);
    return gid === undefined ? current.indexOf(o) >= 0 : gids.has(gid);
  });

  // 既に完全展開済みなら setActiveSelection を呼ばないために alreadyExpanded = true。
  // 順序は問わず、要素集合の一致だけ判定する。
  const alreadyExpanded =
    current.length === expanded.length && current.every((o) => expanded.indexOf(o) >= 0);

  return { expanded, alreadyExpanded };
}
