// FontFiles: インストール済みフォントのファイルの中身を読む port。
// 実装は presenter/local-font-files.ts (Local Font Access API)。

export interface FontFace {
  readonly family: string;
  readonly postscriptName: string;
  /** この書体が入っているフォントファイル全体 (ttc なら他の書体も含む)。 */
  read(): Promise<Uint8Array>;
}

export interface FontFiles {
  /** 指定した family の全書体。取得できなければ throw。 */
  facesOf(families: ReadonlySet<string>): Promise<ReadonlyArray<FontFace>>;
}
