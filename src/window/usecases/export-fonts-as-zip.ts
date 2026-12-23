// 選んだ family のフォントファイルを 1 つの zip に書き出す (バックアップ用)。
//
// 1 書体ずつ読んで渡す (全部を同時にメモリへ載せない)。読めないフォントがあっても残りは続け、
// 何が入らなかったかを結果で返す (バックアップなので黙って欠けさせない)。
// 同じファイルの重複除去 (ttc / 可変フォント) は書き込み側 (host/font-zip.ts) が行う。

import { defaultFontZipName, fontFileName } from '../core/font-file-name';
import type { FontFace, FontFiles } from './font-files-interface';
import type { HostShell } from './host-shell-interface';

export type ExportFontsResult =
  | { readonly kind: 'canceled' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'saved';
      readonly filePath: string;
      readonly fileCount: number;
      /** 1 書体でも入れられなかった family。 */
      readonly failedFamilies: ReadonlyArray<string>;
    };

export interface ExportFontsDeps {
  readonly fontFiles: FontFiles;
  readonly host: Pick<HostShell, 'createFontZip' | 'log'>;
  readonly onProgress?: (done: number, total: number) => void;
  /** true を返すと次の書体の手前で中止する。 */
  readonly isCanceled?: () => boolean;
}

export async function exportFontsAsZip(
  families: ReadonlySet<string>,
  { fontFiles, host, onProgress, isCanceled }: ExportFontsDeps,
): Promise<ExportFontsResult> {
  let faces: ReadonlyArray<FontFace>;
  try {
    faces = await fontFiles.facesOf(families);
  } catch (err) {
    return { kind: 'error', message: messageOf(err) };
  }
  const found = new Set(faces.map((f) => f.family));
  const failed = new Set([...families].filter((f) => !found.has(f)));
  if (faces.length === 0) {
    return { kind: 'error', message: '選んだフォントが見つかりませんでした' };
  }

  const created = await host.createFontZip(defaultFontZipName(new Date()));
  if (!created.ok) {
    return created.reason === 'canceled'
      ? { kind: 'canceled' }
      : { kind: 'error', message: created.reason };
  }
  const { zip } = created;

  try {
    let fileCount = 0;
    onProgress?.(0, faces.length);
    for (const [i, face] of faces.entries()) {
      if (isCanceled?.()) {
        await zip.abort();
        return { kind: 'canceled' };
      }
      const file = await readFace(face, host);
      if (!file) failed.add(face.family);
      else if (await zip.add(file.name, file.bytes)) fileCount++;
      onProgress?.(i + 1, faces.length);
    }
    if (fileCount === 0) {
      await zip.abort();
      return { kind: 'error', message: 'フォントファイルを読み込めませんでした' };
    }
    const filePath = await zip.finish();
    return { kind: 'saved', filePath, fileCount, failedFamilies: [...failed] };
  } catch (err) {
    // zip への書き込み失敗 (容量不足など)。途中のファイルは残さない
    await zip.abort().catch(() => {});
    return { kind: 'error', message: messageOf(err) };
  }
}

async function readFace(
  face: FontFace,
  host: ExportFontsDeps['host'],
): Promise<{ name: string; bytes: Uint8Array } | null> {
  try {
    const bytes = await face.read();
    const name = fontFileName(face.postscriptName, bytes);
    if (name) return { name, bytes };
    host.log.warn(`[font-zip] unknown font format: ${face.postscriptName}`);
  } catch (err) {
    host.log.warn(`[font-zip] read failed: ${face.postscriptName}: ${messageOf(err)}`);
  }
  return null;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
