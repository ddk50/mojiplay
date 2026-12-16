// キャンバスの右クリックメニュー (#drawing-context-menu) の表示部品 (DOM のみ)。
//
// 項目は index.html に `button[data-action]` で並べる (メニューバーと同じ action id、
// validateMenuActionWiring の検査対象)。何を出すか / いつ開くか / 押されたら何をするかは
// 知らない: 開くのは ContextMenuController、項目の有効 / 無効は open() の引数で受ける。
//
// できない操作の項目は消さずに disabled で表示する (押せない、見た目はグレー)。
// 外側クリック / Esc / ウィンドウのフォーカス喪失 / リサイズ / スクロールで閉じる。

export class ContextMenuView {
  private readonly buttons: HTMLButtonElement[];
  private onPick: (actionId: string) => void = () => {};

  constructor(private readonly el: HTMLElement) {
    this.buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button[data-action]'));
  }

  /** 有効な項目が押された時に action id を受け取る callback (Controller が設定)。 */
  setOnPick(cb: (actionId: string) => void): void {
    this.onPick = cb;
  }

  /**
   * client 座標 (x, y) に開く。画面からはみ出す場合は内側へ寄せる。
   * @param isEnabled action id ごとの有効判定 (開く瞬間に 1 回だけ評価)
   */
  open(clientX: number, clientY: number, isEnabled: (actionId: string) => boolean): void {
    for (const b of this.buttons) b.disabled = !isEnabled(b.dataset.action ?? '');

    this.el.hidden = false;
    const { width, height } = this.el.getBoundingClientRect();
    const x = Math.min(clientX, window.innerWidth - width - 4);
    const y = Math.min(clientY, window.innerHeight - height - 4);
    this.el.style.left = `${Math.max(0, x)}px`;
    this.el.style.top = `${Math.max(0, y)}px`;
  }

  close(): void {
    this.el.hidden = true;
  }

  isOpen(): boolean {
    return !this.el.hidden;
  }

  attach(): void {
    this.el.addEventListener('click', this.onClick);
    // メニュー内の mousedown は外側扱いしない (閉じてから click が来ないように)
    this.el.addEventListener('mousedown', this.stop);
    this.el.addEventListener('contextmenu', this.preventDefault);
    document.addEventListener('mousedown', this.onOutside);
    document.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('blur', this.onDismiss);
    window.addEventListener('resize', this.onDismiss);
    window.addEventListener('wheel', this.onDismiss, { passive: true });
  }

  detach(): void {
    this.el.removeEventListener('click', this.onClick);
    this.el.removeEventListener('mousedown', this.stop);
    this.el.removeEventListener('contextmenu', this.preventDefault);
    document.removeEventListener('mousedown', this.onOutside);
    document.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('blur', this.onDismiss);
    window.removeEventListener('resize', this.onDismiss);
    window.removeEventListener('wheel', this.onDismiss);
  }

  private readonly onClick = (e: MouseEvent): void => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (!btn || btn.disabled) return;
    this.close();
    this.onPick(btn.dataset.action ?? '');
  };

  private readonly onOutside = (): void => {
    if (this.isOpen()) this.close();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isOpen() || e.key !== 'Escape') return;
    e.stopPropagation();
    this.close();
  };

  private readonly onDismiss = (): void => {
    if (this.isOpen()) this.close();
  };

  private readonly stop = (e: Event): void => e.stopPropagation();
  private readonly preventDefault = (e: Event): void => e.preventDefault();
}
