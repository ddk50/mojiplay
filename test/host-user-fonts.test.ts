// host/user-fonts (自分で入れたフォントの名前一覧) と、family への突き合わせの test。

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { listFontNames, userFontDir } from '../src/host/user-fonts';
import { userInstalledFamilies } from '../src/window/core/font-catalog';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mojiplay-fonts-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

type NameRecord = { platform: number; id: number; text: string };

function nameTable(records: NameRecord[]): Buffer {
  const head = Buffer.alloc(6 + records.length * 12);
  head.writeUInt16BE(records.length, 2);
  head.writeUInt16BE(head.length, 4);
  const texts: Buffer[] = [];
  let offset = 0;
  records.forEach((r, i) => {
    const t =
      r.platform === 1 ? Buffer.from(r.text, 'latin1') : Buffer.from(r.text, 'utf16le').swap16();
    const p = 6 + i * 12;
    head.writeUInt16BE(r.platform, p);
    head.writeUInt16BE(r.id, p + 6);
    head.writeUInt16BE(t.length, p + 8);
    head.writeUInt16BE(offset, p + 10);
    offset += t.length;
    texts.push(t);
  });
  return Buffer.concat([head, ...texts]);
}

/** name テーブルだけを持つフォント。base = ファイル内での開始位置 (ttc 用)。 */
function font(records: NameRecord[], base = 0): Buffer {
  const name = nameTable(records);
  const head = Buffer.alloc(28);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(1, 4);
  head.write('name', 12, 'latin1');
  head.writeUInt32BE(base + 28, 20);
  head.writeUInt32BE(name.length, 24);
  return Buffer.concat([head, name]);
}

test('family 名 (各言語) と PostScript 名だけを集める', async () => {
  fs.writeFileSync(
    path.join(dir, 'a.TTF'),
    font([
      { platform: 1, id: 1, text: 'HuiFont' },
      { platform: 3, id: 1, text: 'ふい字' },
      { platform: 3, id: 0, text: 'Copyright' },
      { platform: 3, id: 6, text: 'HuiFont-Regular' },
    ]),
  );
  expect((await listFontNames(dir)).sort()).toEqual(['HuiFont', 'HuiFont-Regular', 'ふい字']);
});

test('ttc は中の全フォントを読む', async () => {
  const head = Buffer.alloc(20);
  head.write('ttcf', 0, 'latin1');
  head.writeUInt32BE(2, 8);
  const first = font([{ platform: 3, id: 6, text: 'A' }], 20);
  const second = font([{ platform: 3, id: 6, text: 'B' }], 20 + first.length);
  head.writeUInt32BE(20, 12);
  head.writeUInt32BE(20 + first.length, 16);
  fs.writeFileSync(path.join(dir, 'c.ttc'), Buffer.concat([head, first, second]));
  expect(await listFontNames(dir)).toEqual(['A', 'B']);
});

test('壊れたファイルは飛ばして続け、フォント以外とフォルダは無視する', async () => {
  fs.writeFileSync(path.join(dir, 'a-broken.ttf'), 'xx');
  fs.writeFileSync(path.join(dir, 'b.otf'), font([{ platform: 3, id: 6, text: 'B' }]));
  fs.writeFileSync(path.join(dir, 'desktop.ini'), 'xx');
  fs.mkdirSync(path.join(dir, 'Deleted'));
  const errors: string[] = [];
  expect(await listFontNames(dir, (f) => errors.push(f))).toEqual(['B']);
  expect(errors).toEqual(['a-broken.ttf']);
});

test('フォルダが無ければ空 / Windows 以外は区別できない', async () => {
  expect(await listFontNames(path.join(dir, 'none'))).toEqual([]);
  expect(userFontDir('linux', '/x')).toBeNull();
  expect(userFontDir('win32', undefined)).toBeNull();
});

test('userInstalledFamilies: PostScript 名か family 名のどちらかが合う family', () => {
  const faces = [
    { family: 'Cica', postscriptName: 'Cica-Regular' },
    { family: 'Archivo', postscriptName: 'Archivo-Variable_Bold' },
    { family: 'Arial', postscriptName: 'ArialMT' },
  ];
  expect([...userInstalledFamilies(faces, new Set(['Cica-Regular', 'Archivo']))]).toEqual([
    'Cica',
    'Archivo',
  ]);
});
