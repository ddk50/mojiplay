// host/preferences-file (設定ファイルの置き場所 / atomic 読み書き) の test。
// 本物の fs で OS の一時フォルダに書く。

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  PREFERENCES_FILE,
  readPreferencesFile,
  resolvePreferencesPath,
  writePreferencesFile,
} from '../src/host/preferences-file';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mojiplay-prefs-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('resolvePreferencesPath', () => {
  const base = {
    portableDir: undefined,
    isPackaged: true,
    exePath: path.join('/apps', 'unpacked', 'mojiplay.exe'),
    userDataPath: path.join('/users', 'me', 'AppData', 'mojiplay'),
  };

  test('portable exe: 元 exe のフォルダ (PORTABLE_EXECUTABLE_DIR) を最優先', () => {
    expect(
      resolvePreferencesPath({
        ...base,
        portableDir: path.join('/tools', 'mojiplay'),
        // portable の exePath は一時展開先なので使わない
        exePath: path.join('/tmp', 'extract', 'mojiplay.exe'),
      }),
    ).toBe(path.join('/tools', 'mojiplay', PREFERENCES_FILE));
  });

  test('unpacked: exe のフォルダ', () => {
    expect(resolvePreferencesPath(base)).toBe(path.join('/apps', 'unpacked', PREFERENCES_FILE));
  });

  test('開発 (未パッケージ): userData', () => {
    expect(resolvePreferencesPath({ ...base, isPackaged: false })).toBe(
      path.join(base.userDataPath, PREFERENCES_FILE),
    );
  });

  test('portableDir が空文字なら無視', () => {
    expect(resolvePreferencesPath({ ...base, portableDir: '' })).toBe(
      path.join('/apps', 'unpacked', PREFERENCES_FILE),
    );
  });
});

describe('readPreferencesFile / writePreferencesFile', () => {
  const file = () => path.join(dir, PREFERENCES_FILE);

  test('ファイルが無ければ content: null (初回起動)', () => {
    expect(readPreferencesFile(file())).toEqual({ ok: true, filePath: file(), content: null });
  });

  test('書いた内容をそのまま読める', () => {
    expect(writePreferencesFile(file(), '{"a":1}\n')).toEqual({ success: true, filePath: file() });
    expect(readPreferencesFile(file())).toEqual({
      ok: true,
      filePath: file(),
      content: '{"a":1}\n',
    });
  });

  test('日本語を含む内容も UTF-8 で往復する', () => {
    writePreferencesFile(file(), '["游ゴシック"]');
    expect(readPreferencesFile(file())).toMatchObject({ content: '["游ゴシック"]' });
  });

  test('上書きしても tmp ファイルが残らない', () => {
    writePreferencesFile(file(), 'old');
    writePreferencesFile(file(), 'new');
    expect(fs.readFileSync(file(), 'utf-8')).toBe('new');
    expect(fs.readdirSync(dir)).toEqual([PREFERENCES_FILE]);
  });

  test('書き込み先フォルダが無いと失敗を返し、何も作らない', () => {
    const missing = path.join(dir, 'no-such-dir', PREFERENCES_FILE);
    const r = writePreferencesFile(missing, 'x');
    expect(r.success).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  test('rename に失敗したら tmp を片付け、既存の中身は壊さない', () => {
    // 書き込み先がファイルではなく中身のあるフォルダ → rename が失敗する
    const target = path.join(dir, 'target');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'keep.txt'), 'keep');

    const r = writePreferencesFile(target, 'x');
    expect(r.success).toBe(false);
    expect(fs.readdirSync(dir)).toEqual(['target']);
    expect(fs.readFileSync(path.join(target, 'keep.txt'), 'utf-8')).toBe('keep');
  });

  test('読めない (フォルダを指している) なら ok: false', () => {
    const r = readPreferencesFile(dir);
    expect(r.ok).toBe(false);
  });
});
