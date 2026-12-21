// フォントファイルの中身と PostScript 名から、書き出し用のファイル名を決める。
// Local Font Access API は元のファイル名を教えてくれないため。

/** 先頭 4 バイトから拡張子を判定。フォントとして知らない形式なら null。 */
export function fontExtensionOf(bytes: Uint8Array): 'ttf' | 'otf' | 'ttc' | null {
  switch (String.fromCharCode(...bytes.subarray(0, 4))) {
    case '\x00\x01\x00\x00':
    case 'true':
      return 'ttf';
    case 'OTTO':
      return 'otf';
    case 'ttcf':
      return 'ttc';
    default:
      return null;
  }
}

/** "NotoSansJP-Bold.otf"。ファイル名に使えない文字は _ に置き換える。 */
export function fontFileName(postscriptName: string, bytes: Uint8Array): string | null {
  const ext = fontExtensionOf(bytes);
  if (!ext) return null;
  // eslint-disable-next-line no-control-regex
  const base = postscriptName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();
  return `${base || 'font'}.${ext}`;
}

/** 保存ダイアログの初期ファイル名 "fonts-20261221.zip"。 */
export function defaultFontZipName(now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `fonts-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.zip`;
}
