// 自分で入れたフォント (ユーザー単位でインストールしたもの) の名前を調べる (main process)。
//
// Local Font Access API はファイルの場所を教えてくれないので、Windows がユーザー単位の
// インストール先に使うフォルダを読み、フォントの name テーブルから名前を取り出して renderer に
// 渡す (renderer 側で FontData と突き合わせる)。ファイル全体は読まない (和文は 1 本 10〜20MB)。
//
// 「すべてのユーザーに対してインストール」したものは C:\Windows\Fonts に入り、Windows 標準や
// アプリが入れたものと混ざるため、ここでは対象外。
//
// electron を import しない (jest から本物の fs でテストできる)。

import * as fs from 'fs';
import * as path from 'path';

/** ユーザー単位のフォントフォルダ。Windows 以外は null (区別できない)。 */
export function userFontDir(
  platform: NodeJS.Platform,
  localAppData: string | undefined,
): string | null {
  if (platform !== 'win32' || !localAppData) return null;
  return path.join(localAppData, 'Microsoft', 'Windows', 'Fonts');
}

/** フォルダ内の全フォントの family 名と PostScript 名。壊れたファイルは onError に渡して飛ばす。 */
export async function listFontNames(
  dir: string,
  onError: (file: string, err: Error) => void = () => {},
): Promise<string[]> {
  const names = new Set<string>();
  let files: string[];
  try {
    files = await fs.promises.readdir(dir);
  } catch (err) {
    // 1 つも入れたことが無ければフォルダ自体が無い
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  for (const file of files) {
    if (!/\.(ttf|otf|ttc|otc)$/i.test(file)) continue;
    try {
      for (const n of await readFontNames(path.join(dir, file))) names.add(n);
    } catch (err) {
      onError(file, err as Error);
    }
  }
  return [...names];
}

// name テーブルの ID: 1 = family、6 = PostScript 名、16 = typographic family
const NAME_IDS = new Set([1, 6, 16]);

async function readFontNames(file: string): Promise<Set<string>> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const read = async (pos: number, len: number): Promise<Buffer> => {
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(len), 0, len, pos);
      if (bytesRead < len) throw new Error('ファイルが途中で切れています');
      return buffer;
    };

    // ttc は先頭にフォントごとの開始位置が並ぶ
    const head = await read(0, 12);
    let offsets = [0];
    if (head.toString('latin1', 0, 4) === 'ttcf') {
      const count = Math.min(head.readUInt32BE(8), 256);
      const table = await read(12, count * 4);
      offsets = Array.from({ length: count }, (_, i) => table.readUInt32BE(i * 4));
    }

    const names = new Set<string>();
    for (const offset of offsets) {
      const numTables = (await read(offset, 12)).readUInt16BE(4);
      const dir = await read(offset + 12, numTables * 16);
      for (let p = 0; p < dir.length; p += 16) {
        if (dir.toString('latin1', p, p + 4) !== 'name') continue;
        // 長さは壊れたファイルで巨大になり得るので抑える
        const length = Math.min(dir.readUInt32BE(p + 12), 1024 * 1024);
        for (const n of parseNameTable(await read(dir.readUInt32BE(p + 8), length))) names.add(n);
      }
    }
    return names;
  } finally {
    await fh.close();
  }
}

function parseNameTable(b: Buffer): string[] {
  const out: string[] = [];
  const count = b.readUInt16BE(2);
  const strings = b.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 12;
    if (!NAME_IDS.has(b.readUInt16BE(p + 6))) continue;
    const start = strings + b.readUInt16BE(p + 10);
    const raw = b.subarray(start, start + b.readUInt16BE(p + 8));
    const platform = b.readUInt16BE(p);
    if (platform === 0 || platform === 3) {
      if (raw.length % 2 === 0) out.push(Buffer.from(raw).swap16().toString('utf16le'));
    } else if (platform === 1 && b.readUInt16BE(p + 2) === 0) {
      out.push(raw.toString('latin1'));
    }
  }
  return out.filter((n) => n !== '');
}
