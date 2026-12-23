// queryFontViewerElements: フォントビューワー配下の DOM 要素を 1 回だけ引いて束ねる factory。
// querySidebarElements と同じく、ID を変えたら mount 時点で落とす (fail-fast)。

import type { FontViewerElements } from './font-viewer-elements-interface';

function req<T extends HTMLElement>(root: ParentNode, id: string): T {
  const el = root.querySelector<T>(`#${id}`);
  if (!el) throw new Error(`queryFontViewerElements: #${id} not found`);
  return el;
}

export function queryFontViewerElements(root: ParentNode): FontViewerElements {
  return {
    dialog: req<HTMLDialogElement>(root, 'drawing-font-viewer'),
    close: req<HTMLButtonElement>(root, 'drawing-fv-close'),
    reset: req<HTMLButtonElement>(root, 'drawing-fv-reset'),
    previewText: req<HTMLTextAreaElement>(root, 'drawing-fv-preview-text'),
    size: req<HTMLInputElement>(root, 'drawing-fv-size'),
    sizeLabel: req(root, 'drawing-fv-size-label'),
    previewMode: req(root, 'drawing-fv-preview-mode'),
    presets: req(root, 'drawing-fv-presets'),
    languages: req(root, 'drawing-fv-languages'),
    scanStatus: req(root, 'drawing-fv-scan-status'),
    styles: req(root, 'drawing-fv-styles'),
    favoritesOnly: req<HTMLButtonElement>(root, 'drawing-fv-favorites-only'),
    favoritesCount: req(root, 'drawing-fv-favorites-count'),
    userFontsGroup: req(root, 'drawing-fv-user-fonts-group'),
    userFonts: req<HTMLButtonElement>(root, 'drawing-fv-user-fonts'),
    userFontsCount: req(root, 'drawing-fv-user-fonts-count'),
    search: req<HTMLInputElement>(root, 'drawing-fv-search'),
    chips: req(root, 'drawing-fv-chips'),
    clear: req<HTMLButtonElement>(root, 'drawing-fv-clear'),
    count: req(root, 'drawing-fv-count'),
    list: req(root, 'drawing-fv-list'),
    checkAll: req<HTMLButtonElement>(root, 'drawing-fv-check-all'),
    exportBar: req(root, 'drawing-fv-export-bar'),
    exportStatus: req(root, 'drawing-fv-export-status'),
    uncheckAll: req<HTMLButtonElement>(root, 'drawing-fv-uncheck-all'),
    exportZip: req<HTMLButtonElement>(root, 'drawing-fv-export-zip'),
  };
}
