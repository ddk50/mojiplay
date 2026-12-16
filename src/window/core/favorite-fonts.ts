// お気に入りフォント (★) による一覧の並べ替え。fabric / DOM 非依存の pure function。
// ★ の保持と永続化は usecases/favorite-fonts-interactor.ts。

/**
 * フィルタ済みの family 列をお気に入り優先に並べ替える (お気に入り / それ以外のそれぞれの中では元の順を保つ)。
 * favoritesOnly なら お気に入りだけを返す。
 */
export function orderFavoritesFirst(
  families: ReadonlyArray<string>,
  isFavorite: (family: string) => boolean,
  favoritesOnly = false,
): string[] {
  const fav = families.filter(isFavorite);
  if (favoritesOnly) return fav;
  return [...fav, ...families.filter((f) => !isFavorite(f))];
}
