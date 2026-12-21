// host/font-zip (フォントの zip 書き出し) の test。本物の fs で OS の一時フォルダに書く。

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { FontZipWriter } from '../src/host/font-zip';

let dir: string;
let zipPath: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mojiplay-zip-'));
  zipPath = path.join(dir, 'fonts.zip');
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const bytes = (s: string): Uint8Array => new Uint8Array(Buffer.from(s));

/** central directory をたどって 名前 → 中身 を取り出す最小の reader。 */
function readZip(file: string): Record<string, string> {
  const b = fs.readFileSync(file);
  const eocd = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const data = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    out[name] = zlib.inflateRawSync(b.subarray(data, data + size)).toString();
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

test('追加したファイルが全部入り、tmp は残らない', async () => {
  const w = new FontZipWriter(zipPath);
  expect(await w.add('A.ttf', bytes('aaa'))).toBe(true);
  expect(await w.add('B.otf', bytes('b'.repeat(300_000)))).toBe(true);
  await w.finish();
  expect(readZip(zipPath)).toEqual({ 'A.ttf': 'aaa', 'B.otf': 'b'.repeat(300_000) });
  expect(fs.readdirSync(dir)).toEqual(['fonts.zip']);
});

test('同じ中身は 1 本にまとめる (ttc は書体の数だけ同じファイルが来る)', async () => {
  const w = new FontZipWriter(zipPath);
  await w.add('YuGothic-Regular.ttc', bytes('same'));
  expect(await w.add('YuGothic-Bold.ttc', bytes('same'))).toBe(false);
  await w.finish();
  expect(readZip(zipPath)).toEqual({ 'YuGothic-Regular.ttc': 'same' });
});

test('中身が違う同名ファイルは連番を付けて両方残す (大文字小文字は区別しない)', async () => {
  const w = new FontZipWriter(zipPath);
  await w.add('A.ttf', bytes('1'));
  await w.add('a.ttf', bytes('2'));
  await w.finish();
  expect(readZip(zipPath)).toEqual({ 'A.ttf': '1', 'a (2).ttf': '2' });
});

test('中止: tmp を消し、元からあった zip は残す', async () => {
  fs.writeFileSync(zipPath, 'old');
  const w = new FontZipWriter(zipPath);
  await w.add('A.ttf', bytes('aaa'));
  await w.abort();
  expect(fs.readdirSync(dir)).toEqual(['fonts.zip']);
  expect(fs.readFileSync(zipPath, 'utf8')).toBe('old');
});

test('書き込めない保存先: add が待ち続けずに失敗し、abort も終わる', async () => {
  const w = new FontZipWriter(path.join(dir, 'no-such-dir', 'fonts.zip'));
  await expect(
    (async () => {
      await w.add('A.ttf', bytes('aaa'));
      await w.finish();
    })(),
  ).rejects.toThrow(/ENOENT/);
  await w.abort();
});
