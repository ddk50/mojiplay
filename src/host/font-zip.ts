// フォントファイルを 1 つずつ zip に書き足す writer (main process)。
//
// 和文フォントは 1 ファイル 10〜20MB あり、数百本選ばれることもあるので、全部をメモリに
// 溜めずに届いた順でディスクへ流す。書き込み中は tmp、finish で rename (atomic)。
//
// 同じ中身のファイルは 1 本にまとめる: Local Font Access API は書体ごとにファイル全体を返すため、
// ttc (1 ファイルに複数書体) や可変フォントでは同じファイルが書体の数だけ届く。
//
// electron を import しない (preferences-file.ts と同じく jest から本物の fs でテストできる)。

import { createHash } from 'crypto';
import { once } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { ZipFile } from 'yazl';

export class FontZipWriter {
  private readonly zip = new ZipFile();
  private readonly tmpPath: string;
  private readonly out: fs.WriteStream;
  private readonly aborter = new AbortController();
  /** 書き込み全体の完了。失敗 (disk full 等) / 中止で reject。 */
  private readonly done: Promise<void>;
  private readonly hashes = new Set<string>();
  private readonly names = new Set<string>();

  constructor(readonly filePath: string) {
    this.tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    this.out = fs.createWriteStream(this.tmpPath);
    this.done = pipeline(this.zip.outputStream, this.out, { signal: this.aborter.signal });
    // add / finish が await するまでの間に失敗しても unhandled rejection にしない
    this.done.catch(() => {});
    this.zip.on('error', (err) => this.aborter.abort(err));
  }

  /** 1 ファイル追加。同じ中身が追加済みなら何もせず false。 */
  async add(name: string, bytes: Uint8Array): Promise<boolean> {
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (this.hashes.has(hash)) return false;
    this.hashes.add(hash);

    const source = Readable.from([Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)]);
    const consumed = once(source, 'end');
    // 書き込みが失敗して source が破棄された場合は done 側の理由を投げる
    consumed.catch(() => {});
    this.zip.addReadStream(source, this.uniqueName(name), { size: bytes.byteLength });
    // 読み終わるまで待つ = 呼び側が次を送ってくるのを抑える
    await Promise.race([consumed, this.done]);
    return true;
  }

  async finish(): Promise<void> {
    try {
      this.zip.end();
      await this.done;
      fs.renameSync(this.tmpPath, this.filePath);
    } catch (err) {
      await this.abort();
      throw err;
    }
  }

  /** 中止して tmp を消す。保存先に元からあったファイルは触らない。 */
  async abort(): Promise<void> {
    this.aborter.abort();
    await this.done.catch(() => {});
    if (!this.out.closed) await once(this.out, 'close').catch(() => {});
    fs.rmSync(this.tmpPath, { force: true });
  }

  /** 中身が違うのに同名なら "Name (2).ttf"。Windows に合わせて大文字小文字は区別しない。 */
  private uniqueName(name: string): string {
    const { name: base, ext } = path.parse(name);
    let candidate = name;
    for (let i = 2; this.names.has(candidate.toLowerCase()); i++) {
      candidate = `${base} (${i})${ext}`;
    }
    this.names.add(candidate.toLowerCase());
    return candidate;
  }
}
