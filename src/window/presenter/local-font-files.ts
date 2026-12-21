// FontFiles port の Local Font Access API (window.queryLocalFonts) 実装。

import type { FontFace, FontFiles } from '../usecases/font-files-interface';

export class LocalFontFiles implements FontFiles {
  async facesOf(families: ReadonlySet<string>): Promise<ReadonlyArray<FontFace>> {
    if (typeof window.queryLocalFonts !== 'function') {
      throw new Error('システムフォントを取得できません');
    }
    const fonts = await window.queryLocalFonts();
    return fonts
      .filter((f) => families.has(f.family))
      .map((f) => ({
        family: f.family,
        postscriptName: f.postscriptName,
        read: async () => new Uint8Array(await (await f.blob()).arrayBuffer()),
      }));
  }
}
