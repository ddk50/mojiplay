# CLAUDE.md

このファイルは、Claude Code がこのリポジトリのコードを扱う際のガイドラインを提供します。

## このプロジェクトの最終目標

- パスを生成 (ベジェ曲線) してフォントの形を少しいじったりしてロゴにしたい
- フォトショやイラストレータの「アウトライン作成」相当: テキストをアウトライン化してパスにしてから形をいじる

## コマンド

- `npm start` — ビルド + Electron 起動
- `npm run build` — main + renderer ビルド (起動なし)
- `npm test` — Jest (ts-jest 経由)
- `npm run lint` / `format` / `format:check` — ESLint / Prettier
- `npm run dist:win` / `pack` — Windows portable / unpacked

### push 前のチェック (必須)

`git push` する前に**必ず以下 4 コマンドが全て pass**:

```
npm run build && npm test && npm run lint && npm run format:check
```

1 工程パスしたから次もパスではない。前工程の修正で後工程が落ちる場合あり。最終的に 4 つを連続で通すこと。

## ディレクトリ構成 (process / context × CA 階層)

top-level は **runtime context (どの process / world で動くか)** で 3 分割:

- `host/` — main process (Node、OS 特権)
- `preload.ts` — renderer process / isolated world (Chromium-side bridge)
- `window/` — renderer process / main world (アプリ本体、CA レイヤ全部入り)

`electron-ipc.ts` と `globals/` は pure type で runtime context 不知 (共有契約)。

```
src/
├── host/                        # MAIN PROCESS (Node)
│   ├── main.ts                  # entry: BrowserWindow / app lifecycle / close guard
│   ├── ipc.ts                   # ipcMain.handle x23 を集約 (IPC 入口)
│   ├── font-zip.ts              # フォントの zip 書き出し (逐次書き込み + 重複除去 + tmp → rename)
│   ├── user-fonts.ts            # 自分で入れたフォントの名前一覧 (ユーザー単位のフォントフォルダ)
│   └── preferences-file.ts      # mojiplay-preferences.json の保存先解決 + atomic 読み書き
├── preload.ts                   # RENDERER / isolated world (contextBridge + ipcRenderer.invoke = IPC 出口)
├── window/                      # RENDERER / main world (アプリ本体)
│   ├── renderer.ts              # entry / Composition Root (DI のみ)
│   ├── core/                    # Entities: path/ history/ document/ state-interface.ts / object-id.ts / font-catalog.ts
│   ├── usecases/                # Use Case (Interactor + Port): tools/ menu/ document-interactor.ts / ui-port-interface.ts / host-shell-interface.ts / canvas-port-interface.ts
│   ├── repository/              # Gateway: document-interface.ts + file-system-document.ts
│   ├── controllers/             # Input Adapter (外→内): canvas-input / keyboard / menu / toolbar / sidebar / view
│   ├── presenter/               # Presenter + Frameworks 接触面 (内→外、fabric/DOM 癒着レイヤ)
│   └── menu-action-registry.ts  # Composition Wiring: id → use case dispatch table
├── electron-ipc.ts              # IPC 契約 (ElectronIPC interface + Ipc* result types)
└── globals/                     # ambient .d.ts (Window 拡張、fabric/fontkit 補完)
```

| dir / file            | runtime context             | CA 用語                          |
| --------------------- | --------------------------- | -------------------------------- |
| `host/`               | main (Node)                 | Frameworks & Drivers             |
| `preload.ts`          | renderer / isolated world   | Frameworks & Drivers (bridge)    |
| `window/core/`        | renderer / main world       | Entities                         |
| `window/usecases/`    | renderer / main world       | Use Case (Interactor + Port)     |
| `window/repository/`  | renderer / main world       | Interface Adapter (Gateway)      |
| `window/controllers/` | renderer / main world       | Interface Adapter (Input、外→内) |
| `window/presenter/`   | renderer / main world       | Presenter + 接触面 (内→外)       |
| `window/renderer.ts`  | renderer / main world       | Composition Root                 |
| `electron-ipc.ts`     | (型のみ、両 process が共有) | shared contract                  |

**用語衝突回避**: Electron の "renderer process" は Chromium で動くプロセス全体 (preload + window/)。CA の "Presenter" は `window/presenter/`。両者を区別するために CA Presenter を旧 `src/renderer/` から `window/presenter/` にリネーム。

**依存方向**: 内側 → 外側を禁止。Controller (外→内) と Presenter (内→外) は方向が逆な別概念。

### 命名規約

- interface 定義のみ → `*-interface.ts` (例: `state-interface.ts`)。実装 (class / factory) → ベース名 (例: `state.ts`)
- interface ファイルに class / factory を混ぜない (test double が object literal で interface を満たすため。class 型は private field の nominal typing で satisfies 不可)
- ディレクトリ名で role が自明なら suffix 省略 (例: `controllers/canvas-input.ts` であって `canvas-input-controller.ts` ではない)
- Tool = `*Tool` / Stateful Use Case = `*Interactor` / Stateless = free function / Controller = `*Controller` (controllers/ のみ)
- interface ↔ class ペア: `XxxController` (interface) + `XxxControllerImpl` (class)

## ビルド構成 (tsc + esbuild)

`npm run build` の 3 段階:

1. `tsc -p tsconfig.main.json` → host/ + preload + electron-ipc を `dist/host/{main,ipc,preferences-file}.js` / `dist/{preload,electron-ipc}.js` (CommonJS)
2. `tsc -p tsconfig.renderer.json` (noEmit) → `src/window/**` の typecheck (esnext / DOM lib / `types: ["fabric"]`)
3. `node esbuild.renderer.mjs` → `src/window/renderer.ts` entry で `dist/renderer/bundle.js` (IIFE)

`public/index.html` は 3 つの `<script>` のみ: `vendor/fabric.min.js` / `vendor/fontkit.js` / `dist/renderer/bundle.js`。fabric / fontkit は UMD グローバル、`allowUmdGlobalAccess: true` で import 無し参照可。

### tsconfig 4 種

- `tsconfig.main.json` — `build:main` 用。`src/host/`, `src/preload.ts`, `src/electron-ipc.ts` を CommonJS emit
- `tsconfig.renderer.json` — `build:typecheck` 用。`src/window/**` noEmit
- `tsconfig.test.json` — jest (ts-jest) 用。`test/` + globals
- `tsconfig.json` (root) — **IDE 専用**。`src/**` + `test/**` 広く include、`noEmit: true`。WebStorm / VS Code が globals を確実に読ませるため

`src/globals/*.d.ts` は全て module-mode (`declare global { ... } export {};`) で書く。script-mode の `interface Window {...}` や `declare namespace fontkit` は一部 IDE の TS service がファイル discovery タイミング次第で読み込み損なうため避ける。

## アーキテクチャ

### Electron 3 プロセス / IPC 境界

renderer 側コードは `window.electronIPC.X()` を呼ぶだけ。channel 名文字列は preload と host/ipc.ts でのみ言及。

| 役割                                             | 場所                  | runtime context           |
| ------------------------------------------------ | --------------------- | ------------------------- |
| **契約** (channel 名 / 引数 / 戻り値の型)        | `src/electron-ipc.ts` | (型のみ)                  |
| **出口** (renderer → main、`ipcRenderer.invoke`) | `src/preload.ts`      | renderer / isolated world |
| **入口** (main 側、`ipcMain.handle` x23)         | `src/host/ipc.ts`     | main (Node)               |

preload は `const api: ElectronIPC = {...}` で型強制 → 契約とずれたら即コンパイルエラー。`Ipc*` prefix は core/document の domain `SaveResult` と name conflict 回避用。

`host/ipc.ts` は close guard 用の `isDirty` / `allowClose` 状態も保持し、`isCloseBlocked()` で `host/main.ts` の `wireCloseGuard` に露出。

### UI 領域の用語 (Toolbar / Sidebar)

**混同しないこと**。旧 `#toolbar` (横並び 1 段) を Figma 風レイアウトに解体した名残で、
以前は sidebar を触るコードが `Toolbar*` と名乗っていた。現在は実体に揃えてある。

| 用語        | DOM                                           | 中身                                                   | 担当ファイル                                                                                           |
| ----------- | --------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **Toolbar** | `#drawing-toolbar` (画面下中央フローティング) | ツール (= mode) 選択ボタンのみ (`.mode-btn`)           | `presenter/toolbar.ts` (生成) / `controllers/toolbar.ts` (click → switchMode)                          |
| **Sidebar** | `#drawing-sidebar` (右パネル)                 | フォント / 変形 / スナップ / アクション / エクスポート | `presenter/sidebar.ts` (内→外) / `controllers/sidebar.ts` (外→内) / `presenter/sidebar-chrome.ts` (枠) |

- Sidebar は **3 ファイルに分かれる**: 表示同期 (Presenter) / 入力 dispatch (Controller) / 枠の幅・折りたたみ・Tab hide (chrome helper)。「サイドバーのロジック」を探すときは chrome だけ見て終わらないこと
- 現状 Sidebar は **選択 (fabric selection イベント) にしか反応しない**。mode 変更は誰にも通知されないので、mode に応じた出し分けを足すには State 側に通知経路を足すのが先 (Controller から Presenter を蹴らない)
- `keyboard.ts` の `isTextFieldFocused()` は **領域を区別しない**「どこかの input/select/textarea に focus」判定 (旧名 `isToolbarInput` は誤称だった)

**フォーム部品の見た目** (サイドバー / フォントビューワー共通、Google Fonts 風):

- 色・角丸・高さは `public/style.css` の `:root` の `--ctl-*` / `--panel-bg` 変数を使う (色を直書きしない)
- ON/OFF や択一の選択は **トグルチップ `.ui-chip`** (`.ui-chip-grid` で 2 列)。チェックボックス / ラジオ / select を素のまま置かない
  - `label.ui-chip` + 中に `input[type=radio|checkbox]` → `:checked` で見た目が変わる (JS 不要、サイドバー)
  - `button.ui-chip` + `data-state` → JS が状態を付ける (フォントビューワーの 3 状態チップ)
- サイドバーの input / select / button は `#drawing-sidebar` スコープで上書きしている (メニューバー / 下のツールバーには効かせない)

**Sidebar の DOM 取得規約** (`window.electronIPC` の 5 ファイル規約と同型):

- サイドバー配下の DOM を引いてよいのは **`presenter/sidebar-elements.ts` の `querySidebarElements(root)` だけ**。mount 時に 1 回だけ実行し、全要素を fail-fast 検証 (`as HTMLInputElement` の裸キャストを新規に書かない)
- consumer (`controllers/sidebar.ts` / `presenter/sidebar.ts` / `presenter/font-current.ts` / `presenter/sidebar-font-list.ts`) は `SidebarElements` を **DI で受け取る**。自前で `getElementById` しない
- `SidebarElements` は section 別ネスト (`font` / `transform` / `snap` / `actions` / `export`)。各 section は container 要素 (`.section`) を持つので、Step 3 の「mode / 選択に応じた section 出し分け」はここに乗る
- **module-level で DOM を触らない** (import 時副作用禁止)。旧 `font-enumeration.ts` が module-level で `getElementById` + `populateFontList()` を実行しており、`testEnvironment: 'node'` の jest から import できない原因だった

**フォント一覧の 3 分割** (旧 `presenter/font-enumeration.ts` の解体先):

| ファイル                         | 責務                                                         | 依存           |
| -------------------------------- | ------------------------------------------------------------ | -------------- |
| `core/font-catalog.ts`           | `parseStyle` / `styleValue` / `FontCatalog` (family → style) | pure (test 済) |
| `presenter/font-list-loader.ts`  | `window.queryLocalFonts` を叩いて catalog に詰める           | Web API        |
| `presenter/sidebar-font-list.ts` | catalog の内容で family / style select を埋める              | DOM            |

`populateStyleList` を free function のまま置いてあるのは、**SidebarController (family change 時) と SidebarPresenter (選択同期時) の両方から呼ぶため**。Presenter のメソッドにすると Controller → Presenter を蹴る経路ができてしまう。

### 7 Controllers (`window/controllers/`)

| Controller              | 入力                                                  | dispatch 先                                     |
| ----------------------- | ----------------------------------------------------- | ----------------------------------------------- |
| `CanvasInputController` | DOM mousedown/move + fabric mouse/selection/object 系 | Tool, Alt+wheel zoom                            |
| `KeyboardController`    | document keydown                                      | MenuAction, Tool command, Enter で IText commit |
| `MenuController`        | HTML メニューバー click + `host.onCopyRequest`        | MenuAction                                      |
| `ToolbarController`     | mode button click                                     | `switchMode` + is-active class 追従             |
| `SidebarController`     | sidebar の input/button (font / 変形 / snap / action) | `applyPropsToSelection` (use case) / MenuAction |
| `ViewController`        | window resize / close guard / docStatus               | canvas resize / title bar / close guard         |
| `ContextMenuController` | upperCanvas の右クリック (contextmenu)                | MenuAction (項目は `presenter/context-menu.ts`) |

各 Controller は `xxx-interface.ts` + `xxx.ts` の 2 ファイル組。consumer は interface 側に依存。`attach()` / `detach()` は self-wiring。

**Controller の canvas アクセス規約** (`window.electronIPC` の 5 ファイル規約と同型):

- `fabric.Canvas` を持ってよい Controller は **`canvas-input` (イベント配線 + 座標変換) と `view` (リサイズ) のみ**。用途もその 2 つに限定
- 状態の読み取り・変更 (選択有無 / IText 編集中判定 / 編集確定など) は全 Controller が **State API 経由** (`getActiveObjects()` / `isEditingText()` / `exitTextEditing()` 等)。`canvas.getActiveObject()` の直接参照を新規に書かない
- **内→外 (表示同期) は Controller の仕事ではない**: `SidebarPresenter` / `AnchorOverlayPresenter` が fabric イベント (`selection:*` / `object:rotating` / `after:render`) を自分で購読する (Presenter self-wiring、canvas は constructor 注入)。Controller が Presenter を蹴る経路を新規に作らない

### 用語 (複合パス / オブジェクトグループ)

**「グループ」を単独で使わない** (コメント / UI 文字列 / 識別子すべて)。まとめ方が 2 種類あり、Illustrator と同じく別の概念:

| 用語                     | 定義                                                                                                                                                                                     | 操作                                                      | コード                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------- |
| **複合パス**             | 輪郭をまとめた **1 つのオブジェクト** (アウトライン化した文字 1 つ = 複合パス 1 本、輪郭 1 本でも)。内側の輪郭は穴になる。ペン / 白矢印 / 投げ縄で一度に編集できる範囲。入れ子にならない | 複合パスを作成 / 解除 (Ctrl+8 / Ctrl+Alt+Shift+8)         | `CompoundPath` (`core/path/compound.ts` / `usecases/menu/compound-path.ts`) |
| **オブジェクトグループ** | **複数のオブジェクト**を束ねたもの。入れ子にできる。黒矢印で一緒に選ばれ、一緒に動く。穴は開かない (各オブジェクトが自分の色で塗られる)                                                  | オブジェクトグループを作成 / 解除 (Ctrl+G / Ctrl+Shift+G) | `ObjectGroup` (`core/object-groups.ts` / `usecases/menu/object-group.ts`)   |

細かい単位:

| 用語             | 定義                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| **輪郭**         | M で始まる閉じた線 1 本 (SVG の「サブパス」と同じ)                                                   |
| **部品**         | 外側の輪郭 1 本 + その内側の穴。複合パスを解除したときの最小単位                                     |
| **オブジェクト** | キャンバス上の 1 つの物 (アウトライン化前の 1 文字 / 1 本の複合パス)。オブジェクトグループの最小単位 |

- 「パス」は形 (PathCommand 列 / `class Path`) の意味でだけ使う。canvas 上の path オブジェクトは「複合パス」と呼ぶ (`object-id.ts` の ObjectType 'path' と class Path の区別と同じ)
- 識別子は `ObjectGroup` / `CompoundPath` を名前に含めて区別する (例: `planMakeObjectGroup` / `makeCompoundPath`、menu action id は `object-group-make` / `compound-make`)
- 関係: 複合パスがオブジェクトグループの最小単位。オブジェクトグループを解除していくと複合パス 1 本 1 本になり、それより細かく分けるのは「複合パスを解除」

### 文字モデル (コードからは見えにくい)

ユーザーが `fabric.IText` 編集を完了すると、`State.handleTextEditingExited` (`text:editing:exited` hook) が **1 文字ごとの `fabric.Text` オブジェクト**に分割。各文字は `data: { groups: [gid], charIndex, sourceText }` を保持、同じ IText から生成された文字は同じオブジェクトグループ (初期状態で 1 単語 = 1 つのオブジェクトグループ)。文字間隔は fabric の `__charBounds` 内部測定でペアワイズカーニング保持。

### オブジェクトグループ (`core/object-groups.ts`)

- **fabric.Group は使わない**。各 object の `data.groups` = 所属するオブジェクトグループの ID の入れ子スタック (外側 → 内側) で表す。木構造 (内側のメンバーは外側のメンバー)。キー名 `groups` は保存形式なので変えない (ファイル互換)
- **最小単位 = オブジェクト** (1 文字 Text / 1 本の複合パス)。それより細かく分けるのはオブジェクトグループの解除ではなく下の「複合パスを解除」
- 作成 Ctrl+G / 解除 Ctrl+Shift+G (`usecases/menu/object-group.ts`、Illustrator 準拠で 1 段ずつ解除)。規則は pure な `planMakeObjectGroup` / `planReleaseObjectGroup`、State は `setObjectGroups` (世界座標 before/after を返す primitive) のみ
- 黒矢印は**最外のオブジェクトグループ** (`groups[0]`) で選択展開 (`core/object-group-selection.ts`)。どこにも属さないオブジェクトは選ばれていればそのまま残す
- 右クリックメニュー (`#drawing-context-menu`、項目は `data-action`) にもオブジェクトグループ / 複合パスの作成・解除。できない時は disabled 表示。有効判定は `menu-action-registry.ts` の `makeMenuAvailability` (未登録 action は常に有効)。右クリックした所の未選択 object を先に選ぶ (`State.selectObjectAtIfUnselected`)。右ボタンの mousedown はツールに渡さない
- 旧形式 `data.groupId` (入れ子無し) は読むとき `objectGroupPathOf` で `[groupId]` とみなす。書くときは `withObjectGroupPath` で `groups` に正規化。`data.groupId` / `data.groups` を直接読まないこと

### 複合パス (`core/path/compound.ts` / `usecases/menu/compound-path.ts`)

オブジェクトグループとは別の概念 (上の「用語」)。対象はアウトライン化した文字 (= 複合パス) だけ。

- **解除 (Ctrl+Alt+Shift+8)**: 部品 = **外側の輪郭 + その穴** ごとに別の複合パスへ (「ガ」→ カ + 濁点の点、「あ」「B」は穴ごと 1 部品で分かれない)。Illustrator と違い穴を塗りつぶさない。穴の判定は輪郭の向きの絶対値ではなく「包含関係 + nonzero の巻き数」(TrueType / CFF で向きの決まりが逆のため)。1 個目の部品は元の ID、残りは新 ID で元の重なり位置のすぐ手前。オブジェクトグループ / data は元のまま引き継ぐ
- **作成 (Ctrl+8)**: 選んだ複合パスを一番奥のものにまとめ (色・変形・ID を引き継ぐ)、残りは削除。輪郭の向きを入れ子の深さでそろえる (内側 = 穴 / 穴の中 = 塗り / 重なり = 合体)。オブジェクトグループは全員が共有していた外側のものだけ残る
- State の primitive は `replacePathCommands` / `addPathPieces` / `removeObjectsById`。どれも**各点の世界座標を保つ** (bbox 再計算で pathOffset が Δ 動いたら center を変換行列の線形部分·Δ だけ動かす、`setPathCommandsKeepingWorld`)。test の fabric stub は変換を持たないので、回転・拡大での正しさは stub では検証できない

### 6 モード (`state.getCurrentMode()`)

- `select-object-group` (黒矢印) — 1 文字クリックで同じ最外のオブジェクトグループ全体に展開 + グリッドスナップ (白矢印と `usecases/tools/grid-snap.ts` を共有、Alt で一時無効)
- `select-char` (白矢印) — 文字単位選択 + グリッドスナップ (Alt で一時無効) + アウトライン化済 path のアンカー / ハンドル編集。アンカーは Shift+クリック / 何も無い所 (どのオブジェクトの bbox にも入らない所) からのドラッグ (範囲選択) で複数選択し、まとめて移動。スムーズポイント (2 本のハンドルが一直線) のハンドルは反対側が角度だけ連動 (長さは独立、Illustrator 同様、`core/path/smooth-handle.ts`)。Alt+ドラッグで連動を切る
- `lasso` (投げ縄) — アウトライン化済 path のアンカーを自由曲線で囲って選択する**だけ** (移動は白矢印のドラッグか矢印キー)。Shift で追加。事前に path を選んでいなくてよく、囲んだアンカーを持つ path を自動で active にする。ただし**アンカー選択は 1 path 分だけ** (描き始めに選んでいた path を優先、無ければ囲んだアンカーが最多の path)。複数 path にまたがるアンカー選択は前提外 (要るなら AnchorSelection を path ごとに持つ作り直しになる)
- `text` — 空き領域クリックで IText 生成 (このモード中は既存 obj の selectable/evented を false に)
- `pen-add` / `pen-remove` — アウトライン化済 path のアンカー追加 / 削除

**アンカー選択は白矢印と投げ縄で共有** (`usecases/tools/anchor-selection.ts` の 1 インスタンスを両ツールに注入、GridSnap と同型)。ツールを持ち替えても残る。ペン + / − は入った時点でクリア (アンカー数が変わると index がずれるため)、active path が変わったら CanvasInputController がクリア。

**presenter / controller はモードもツールの種類も知らない**: ツールごとの違いは Tool interface のメソッドで答えさせる。presenter / controller にモード分岐や特定ツールの型を書かない (`test/tools-contract.test.ts` で各ツールの答えを固定)

- アンカーの重ね描き (`presenter/anchor-overlay.ts`): 現在のツールの `getAnchorOverlay()` が返す ViewModel (選択中アンカー / 範囲選択の輪郭、`null` = 描かない) を描くだけ
- 矢印キー (`controllers/keyboard.ts`): 現在のツールの `nudge(dx, dy)` に渡すだけ。動かしたら true で preventDefault。白矢印 / 投げ縄は選択中アンカーを動かす (`usecases/tools/move-selected-anchors.ts` を共有)
- アンカー選択のクリア (`controllers/canvas-input.ts`): 白矢印ではなく共有の `AnchorSelection` を直接クリア

手のひら (`usecases/tools/hand-tool.ts`) は **Mode ではない**: CanvasInputController が中ボタン mousedown を現行モードに関係なくこのツールへ routing する一時ツール (toolbar ボタンも無い)。

`state.setMode()` は全 obj の selectable/evented を切り替える。

### 重要な振る舞い

- **Enter 確定フロー**: KeyboardController capture phase で IText 編集中 Enter を `exitEditing()` に。実 commit は `text:editing:exited` (Esc / 枠外クリックでも発火) 経由で 1 か所処理。コミットロジックを keydown ハンドラに書かないこと
- **アウトライン化 (Cmd+Shift+O)**: fontkit でグリフパス取得 → SVG `d` → `fabric.Path`、`data.outlined: true` を付けオブジェクトグループ (`data.groups`) を引き継ぎ
- **アンカー編集**: `data.outlined === true` のパス選択時に `contextTop` にマーカー描画。DOM capture phase の mousedown で fabric より先にアンカーヒットテスト、ヒット時 `stopImmediatePropagation` でパス全体 drag 抑止
- **DPI**: `contextTop` 描画時は `canvas.getRetinaScaling()` で setTransform
- **クリップボードコピー**: 選択 obj を 10 倍解像度 PNG → IPC `copy-image` → main の `clipboard.writeImage`
- **`toCanvasElement` 落とし穴**: object-level は `{ multiplier: 10 }` オブジェクトで呼ぶ (canvas-level の `(10)` と signature 違う)

## State / Viewport 分離 (Undo/Redo + 永続化の基盤)

- **State (ドキュメント層)** = 全 object の `commands` / 位置 / scale / 回転 / fill / fontFamily 等。**履歴 / 永続化対象**
- **Camera 層** = viewportTransform / selection / tool mode / IText 編集中。**履歴 / 永続化対象外** (ephemeral)

### state-jump semantic

undo/redo は `ObjectSnapshot` (= `fabric.Object.toObject(['data'])`) を canvas に丸ごと書き戻すだけ。差分計算 / 位置補正のような fabric 座標モデル依存の数学を持たない。`pathOffset` / `width` / `height` は `commands` から `_setPositionDimensions` で決定論的に再算出。

### Command ADT (`core/history/types.ts`)

`objectChanged` / `objectCreated` / `objectDeleted` / `compound`。すべて `state.pushCommand` の単一経路。

### 設計の落とし穴

- **state-jump 一貫採用**: 差分 / 位置補正ロジックを持たない
- **`ObjectSnapshot` = `toObject(['data'])`**: 永続化フォーマットと自動一致 (format 変換不要)
- **`History` は fabric 不知**: pure data 責務。fabric への反映は `CanvasPort` (`usecases/canvas-port-interface.ts`、不透明 snapshot の canvas 読み書き口) 経由で `presenter/fabric-canvas-port.ts` が担う
- **`presenter/state.ts` は Presenter ではなく canvas Gateway**: presenter/ 配下だが役割は fabric 接触面 (双方向)。業務判断は触るたびに usecase 側 (pure function / port 経由) へくり抜いていく方針
  - くり抜き済み: 複製 / 削除 / プロパティ一括適用 (`usecases/apply-props-to-selection.ts`) / オブジェクトグループ / 複合パス。くり抜きの型 (複製 = `usecases/menu/duplicate-selection.ts` が見本): 規則は core の pure function (snapshot → snapshot、ID 発行は注入)、State は世界座標 snapshot の取得 / 構築・追加 / 選択の primitive だけ、手順の組み立てと `pushCommand` は usecase。Command の束ね (0 / 1 / compound) は `core/history/compose.ts` の `composeCommands`
- **History / dirty token / 永続化の所有者は `usecases/document-interactor.ts`** (fabric 不知、CanvasPort 経由)。State の history 系 API は DocumentInteractor への委譲 + log のみ
- **type が変わる操作は新規 ID 発行**: outline 化 (Text→Path) は `objectDeleted`+`objectCreated` の compound
- **snapshot は世界座標で撮る**: 複数選択 (ActiveSelection) 中の子の `toObject()` は left/top/angle/scale が選択 (群) からの相対値。State の `captureObjectSnapshot` は fabric が `toJSON` で使う internal (`fabric-internals.ts` の `withObjectInWorldCoords`) で常に世界座標に直して撮る (相対値で撮ると、取り消しで別の位置に戻る / 群ごと動かしても前後が同じで移動が記録されない)。逆に snapshot を書き戻す undo / redo は先に複数選択を外す。object を書き換える primitive も `withWorldCoords` / `releaseMultiSelection` で選択を外してから触る
- **`e.action` の有無で fabric-driven / tool-driven を区別**: `object:modified` の二重 push 防止
- **path 書き戻しの `path` 配列は `set()` 経由ではなく直接代入**: fabric 内部正規化を回避
- **before/after no-op skip**: `JSON.stringify` 同値なら push しない
- **canonical handle**: 同じ `fabric.Object` には同じ `ObjectHandle` instance (WeakMap)。`SelectObjectGroupTool` の `alreadyExpanded` は identity (`===`) に依存
- **IText 編集中**: 編集 commit → N×`objectCreated` を 1 個の compound として push。編集中の文字単位 undo は無い
- **ID 形式 = 種類の接頭辞 + ULID**: `ObjectId` = `obj_01JF…`、`ObjectGroupId` = `grp_01JF…` (別 brand、取り違えはコンパイルエラー)。人間がひと目で区別するための接頭辞で、区切りの `_` はダブルクリックで全体選択できるため。ULID は `core/ulid.ts` の `monotonicFactory` 1 個を共有 (同 ms 内に複数発行されるため必須)。type (text / path) は ID に入れず `data.type` に分離
- **ID は等値比較にしか使わない (形式を parse しない)**: 旧形式 (接頭辞無しの ObjectId、`g-<時刻>-<乱数>` の ObjectGroupId) も変換せずそのまま有効。新規発行分だけが新形式
- **`History` データ構造**: 固定長 ring buffer + 論理 cursor、上限 100

## ユーザー設定 (mojiplay-preferences.json)

お気に入りフォント (フォントビューワーの ★) など、**.mply とは独立したユーザーの好み**。`.mply` を開き直しても保持される (ドキュメントに入れない)。

- 保存先: **portable exe と同じフォルダ** (`PORTABLE_EXECUTABLE_DIR`)。`%APPDATA%` は隠しフォルダでバックアップから漏れやすいため。unpacked は exe のフォルダ、`npm start` は userData
- 経路: `core/preferences.ts` (形式・未知キー保持) → `repository/file-system-preferences.ts` → IPC `load-preferences` / `save-preferences` (`host/ipc.ts`、tmp + rename の atomic 書き込み)
- `usecases/favorite-fonts-interactor.ts` が ★ を保持。**読み込み完了前 / 読み込み失敗時は保存しない** (未読・壊れたファイルを上書きして消さない)

フォントビューワー (`presenter/font-viewer.ts`) の対応言語判定は `core/font-language.ts` (グリフ有無 + OS/2 コードページ)、解析結果は localStorage キャッシュ (`presenter/font-language-scanner.ts`、作り直せるデータなので localStorage で可)。

### 自分で入れたフォントの判定

`queryLocalFonts` はファイルの場所を返さないので、`host/user-fonts.ts` が `%LOCALAPPDATA%\Microsoft\Windows\Fonts` (ユーザー単位のインストール先) の各ファイルの name テーブルだけを読み、`core/font-catalog.ts` の `userInstalledFamilies` で突き合わせる。「すべてのユーザー」に入れたフォントは Windows 標準と同じ場所に入るため含まれない。Windows 以外は `null` でチップごと隠す。

### フォントの zip 書き出し (バックアップ)

フォントビューワーの各行のチェック → 下端のバーの「zip で保存」。チェックは検索 / フィルタを変えても残る (設定ファイルには保存しない)。

- 経路: `usecases/export-fonts-as-zip.ts` → `FontFiles` port (`presenter/local-font-files.ts`、`queryLocalFonts` の blob) + `HostShell.createFontZip` → IPC `font-zip-begin` / `add` / `finish` / `abort` → `host/font-zip.ts` (yazl)
- **1 ファイルずつ渡す** (和文は 1 ファイル 10〜20MB。まとめて IPC に載せない)
- `blob()` は**書体ごとにファイル全体**を返す (ttc / 可変フォントは同じ中身が何度も来る) → 中身のハッシュで 1 本にまとめる
- 元のファイル名は取れないので `postscriptName` + 先頭 4 バイトから付ける (`core/font-file-name.ts`)
- **トーストは modal dialog の裏に隠れる**ので、ビューワー内の結果表示は下端のバーに出す

## 永続化 (.mply)

形式: `{ "format": "mojiplay", "version": 1, "canvas": canvas.toJSON(['data']) }`

`State.toSnapshot()` / `State.applySnapshot(s)`。`applySnapshot` は `canvas.clear()` → `loadFromJSON` (async) → viewport reset → `clearHistory()` の順 (必ず await)。

### 落とし穴

- **`savedToken` capture timing**: IPC `await` の **前** に capture (sync block 内で固定)。await 中の編集を dirty として残すため
- **atomic write**: `save-mply` IPC handler は **必ず tmp + rename**。直接 `writeFileSync(filePath, ...)` は禁止 (書き込み中のクラッシュで旧ファイル破壊)
- **close guard**: `win.on('close')` は同期で `preventDefault()` 必須なため 2 段階 IPC: main 側 dirty 保持 → close 時 renderer に `app-close-request` → renderer 決断 (`destroy`/`cancel`) を `respondAppClose` で返す
- **dirty tracking**: opaque token (`State.getHistoryToken()`, `pushCommand` 等で increment)。FileIOInteractor が `savedToken` を保持、`state.getHistoryToken() !== savedToken` で dirty 判定

## テスト

Jest + ts-jest、`test/` 配下。

- **Pure data** (core/ + Adapter) は fabric / DOM 抜きで unit test
- **Tool / Interactor / State business method** は **real `class State` + fabric 最小 stub** (`test/fabric-stub.ts`、`installFabricStub()`) で test。fixture 投入は `state.applySnapshot()` 経由、assertion は State の public API のみ (stub の internal field は peek しない)
  - stub の複数選択 (`ActiveSelection`) は production と同じく**子の left/top を選択中心からの相対値にする** (外れると世界座標に戻る、`canvas.toJSON` は世界座標で書き出す)。複数選択のまま snapshot を撮る不具合はこれで検出できる。位置の assertion は `state.toSnapshot()` 経由で読む
- **Controller は基本 test しない** (DOM event simulation コスト見合わず)
- **module-level の `document.getElementById` は src 全体でゼロ** (Step 2 で解消)。テスト側の `jest.mock` による DOM stub は不要

## 新規コード ガイドライン

- 新しい tool / use case に fabric / DOM / Electron を直接 import しない (= State / Port 経由)
  - `core/` / `usecases/` での `fabric` / `fontkit` / `window` / `document` 参照 (型位置の `fabric.Xxx` 含む) は **ESLint でエラー** (`eslint.config.mjs`)。UMD グローバルなので tsc では防げない
- `window/controllers/` では fabric/DOM 直接 OK だが business logic は書かず State / Use Case に dispatch
- `window.electronIPC` 直叩きを新規に書かない (= HostShell port 経由)。`window.electronIPC` を触っていいのは `presenter/electron-host-shell.ts` / `presenter/ui-port-impl.ts` / `presenter/logger.ts` / `repository/file-system-document.ts` / `repository/file-system-preferences.ts` の 5 ファイルのみ
- 移動 / 選択 / スナップは `fabric.Text` 特有フィールドではなく汎用プロパティ (`target.left/top/angle`) に対して書く
- `data` にテキスト専用フィールドを足さない
- UX 慣習は Illustrator / Photoshop / Figma に倣う (Alt で一時制約解除、Cmd+Shift+O でアウトライン化など)
- `active.type === 'activeSelection'` 等の fabric 文字列タグ依存を新規に書かない (= `state.getActiveObjects().length` で判定)

## UI 言語

ツールバーラベル / ツールチップ / トーストは**日本語**。新規ユーザー向け文字列も日本語維持。

## 外部リソース

mojiplay の Trello Wiki カードは **https://trello.com/c/lQu6eVB3** (これ 1 つだけ)。「Trello 更新して」「Wiki 書き直して」の依頼は必ずこのカードを編集。

- `mcp__claude_ai_Trello_Discussion_Log__list_recent_discussions` で `mojiplay:` で始まる他カードが見つかっても **Wiki と勘違いしない**こと (過去議論ログ snapshot)
- Trello MCP に archive / delete API は無い。誤って書き換え / 新規作成した場合は **ユーザに Trello UI 上で archive を依頼する**
