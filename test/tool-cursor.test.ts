// presenter/tool-cursor.ts (ToolCursor → CSS cursor 値) の test。

import { toCssCursor } from '../src/window/presenter/tool-cursor';

describe('toCssCursor', () => {
  test('keyword はそのまま', () => {
    expect(toCssCursor({ kind: 'keyword', value: 'text' })).toBe('text');
  });

  test('svg は data URL + hotspot + default fallback', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M0 0"/></svg>';
    const css = toCssCursor({ kind: 'svg', svg, hotX: 5, hotY: 22 });
    expect(css).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\) 5 22, default$/);
    // " や # を含んでも url("...") を壊さないよう encode されている
    const encoded = css.slice('url("data:image/svg+xml,'.length, css.indexOf('")'));
    expect(encoded).not.toMatch(/["#<>\s]/);
    expect(decodeURIComponent(encoded)).toBe(svg);
  });
});
