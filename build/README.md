# build/

このディレクトリは electron-builder の `buildResources` です。

## アイコンの差し替え方

256×256 以上の `icon.ico` をこのディレクトリに置くだけで、
Windowsビルド時に自動でアプリ・実行ファイルのアイコンとして使われます。

```
build/icon.ico
```

ファイルが存在しない場合は Electron デフォルトのアイコンが使われます。

## 起動スプラッシュ (`splash.bmp`)

portable exe は起動のたびにアプリを一時フォルダへ展開します。その間 (アプリのコードがまだ動いていない間) に表示される画像です (`package.json` の `build.portable.splashImage`)。

`public/splash.html` (展開後に Electron が出すスプラッシュ) を描画して作るので、見た目を変えたら作り直してください。

```
npm run splash:bmp
```
