// exportFontsAsZip (use case) と core/font-file-name の test。

import { defaultFontZipName, fontFileName } from '../src/window/core/font-file-name';
import { exportFontsAsZip } from '../src/window/usecases/export-fonts-as-zip';
import type { FontFace } from '../src/window/usecases/font-files-interface';

const TTF = [0, 1, 0, 0];
const chars = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

function face(family: string, postscriptName: string, data: number[] | Error): FontFace {
  return {
    family,
    postscriptName,
    read: async () => {
      if (data instanceof Error) throw data;
      return new Uint8Array(data);
    },
  };
}

function setup(faces: FontFace[], opts: { reason?: string; addError?: Error } = {}) {
  const added: string[] = [];
  const calls: string[] = [];
  const log = { debug() {}, info() {}, warn() {}, error() {} };
  const deps = {
    fontFiles: {
      facesOf: async (fams: ReadonlySet<string>) => faces.filter((f) => fams.has(f.family)),
    },
    host: {
      log,
      createFontZip: async () => {
        calls.push('create');
        if (opts.reason) return { ok: false as const, reason: opts.reason };
        return {
          ok: true as const,
          zip: {
            add: async (name: string) => {
              if (opts.addError) throw opts.addError;
              added.push(name);
              return true;
            },
            finish: async () => (calls.push('finish'), '/out.zip'),
            abort: async () => void calls.push('abort'),
          },
        };
      },
    },
  };
  return { deps, added, calls };
}

test('選んだ family の全書体だけを書き出す', async () => {
  const { deps, added } = setup([
    face('A', 'A-Regular', TTF),
    face('A', 'A-Bold', chars('OTTO')),
    face('B', 'B-Regular', TTF),
  ]);
  const progress: string[] = [];
  const r = await exportFontsAsZip(new Set(['A']), {
    ...deps,
    onProgress: (d, t) => progress.push(`${d}/${t}`),
  });
  expect(added).toEqual(['A-Regular.ttf', 'A-Bold.otf']);
  expect(r).toEqual({ kind: 'saved', filePath: '/out.zip', fileCount: 2, failedFamilies: [] });
  expect(progress).toEqual(['0/2', '1/2', '2/2']);
});

test('読めない / 見つからないフォントがあっても続け、結果で知らせる', async () => {
  const { deps, added } = setup([
    face('A', 'A', TTF),
    face('Broken', 'Broken', new Error('x')),
    face('Odd', 'Odd', chars('????')),
  ]);
  const r = await exportFontsAsZip(new Set(['A', 'Broken', 'Odd', 'Gone']), deps);
  expect(added).toEqual(['A.ttf']);
  expect(r).toMatchObject({ kind: 'saved', failedFamilies: ['Gone', 'Broken', 'Odd'] });
});

test('1 つも読めなければ空の zip を残さない', async () => {
  const { deps, calls } = setup([face('A', 'A', new Error('x'))]);
  expect((await exportFontsAsZip(new Set(['A']), deps)).kind).toBe('error');
  expect(calls).toEqual(['create', 'abort']);
});

test('保存ダイアログのキャンセル', async () => {
  const { deps } = setup([face('A', 'A', TTF)], { reason: 'canceled' });
  expect(await exportFontsAsZip(new Set(['A']), deps)).toEqual({ kind: 'canceled' });
});

test('途中で中止', async () => {
  const { deps, added, calls } = setup([face('A', 'A1', TTF), face('A', 'A2', TTF)]);
  const r = await exportFontsAsZip(new Set(['A']), {
    ...deps,
    isCanceled: () => added.length === 1,
  });
  expect(r).toEqual({ kind: 'canceled' });
  expect(calls).toEqual(['create', 'abort']);
});

test('zip への書き込み失敗は中止してエラー', async () => {
  const { deps, calls } = setup([face('A', 'A', TTF)], { addError: new Error('ENOSPC') });
  const r = await exportFontsAsZip(new Set(['A']), deps);
  expect(r).toEqual({ kind: 'error', message: 'ENOSPC' });
  expect(calls).toEqual(['create', 'abort']);
});

test('ファイル名: 形式の判定と、使えない文字の置き換え', () => {
  expect(fontFileName('YuGothic-Regular', new Uint8Array(chars('ttcf')))).toBe(
    'YuGothic-Regular.ttc',
  );
  expect(fontFileName('../a:b', new Uint8Array(TTF))).toBe('.._a_b.ttf');
  expect(fontFileName('x', new Uint8Array())).toBeNull();
  expect(defaultFontZipName(new Date(2026, 0, 5))).toBe('fonts-20260105.zip');
});
