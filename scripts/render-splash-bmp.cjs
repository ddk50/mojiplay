// public/splash.html を描画して build/splash.bmp (24bit BMP) を作る。
// portable exe が起動のたびにアプリを一時フォルダへ展開している間 (= アプリのコードが
// まだ動いていない間) は、electron-builder の portable.splashImage (BMP のみ) しか出せない。
// その後に出す Electron 側のスプラッシュ (host/main.ts) と同じ見た目にするため、同じ HTML から作る。
//
// 使い方: npm run splash:bmp  (electron で実行する。生成物は git に入れる)

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const WIDTH = 480;
const HEIGHT = 270;
const root = path.join(__dirname, '..');
const outPath = path.join(root, 'build', 'splash.bmp');

/** BGRA (top-down) → 24bit BMP (bottom-up、行は 4 byte 境界)。 */
function toBmp(bgra, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const buf = Buffer.alloc(54 + pixelBytes);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(54 + pixelBytes, 2);
  buf.writeUInt32LE(54, 10); // pixel data offset
  buf.writeUInt32LE(40, 14); // BITMAPINFOHEADER
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // 正 = bottom-up
  buf.writeUInt16LE(1, 26); // planes
  buf.writeUInt16LE(24, 28); // bpp
  buf.writeUInt32LE(pixelBytes, 34);
  for (let y = 0; y < height; y++) {
    const src = y * width * 4;
    const dst = 54 + (height - 1 - y) * rowSize;
    for (let x = 0; x < width; x++) {
      buf[dst + x * 3] = bgra[src + x * 4]; // B
      buf[dst + x * 3 + 1] = bgra[src + x * 4 + 1]; // G
      buf[dst + x * 3 + 2] = bgra[src + x * 4 + 2]; // R
    }
  }
  return buf;
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  win.webContents.setZoomFactor(1);
  await win.loadFile(path.join(root, 'public', 'splash.html'));
  // フォント読み込み + アニメーションの初期フレームを待つ
  await new Promise((r) => setTimeout(r, 600));
  const image = (await win.webContents.capturePage()).resize({ width: WIDTH, height: HEIGHT });
  const { width, height } = image.getSize();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, toBmp(image.toBitmap(), width, height));
  console.log(`wrote ${path.relative(root, outPath)} (${width}x${height})`);
  app.quit();
});
