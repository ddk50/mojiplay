# mojiplay

[![CI](https://github.com/ddk50/mojiplay/actions/workflows/ci.yml/badge.svg)](https://github.com/ddk50/mojiplay/actions/workflows/ci.yml)

A desktop app for making logos and lettering out of type. Lay out text character by character, convert it to Bézier outlines, reshape the paths, and export the result as a transparent PNG.

![Editing the anchor points of an outlined letter in mojiplay](docs/screenshot.png)

Each character you type becomes its own object on the canvas, so you can move, rotate and scale it independently. Convert characters to outlines (like "Create Outlines" in Illustrator) and you can edit their anchor points and handles directly.

The app's interface is in Japanese.

## Download

Get the portable Windows build (x64) from the [Releases page](https://github.com/ddk50/mojiplay/releases/latest) and run it. There is no installer.

The app creates these next to the `.exe`:

- `mojiplay-preferences.json`: your favorite fonts
- `logs/`: log files

To run it on another platform, see [Development](#development).

## Basic workflow

1. Pick the **Text** tool, click an empty spot on the canvas and type. Press `Enter` to confirm. The text splits into one object per character, spaced as the font's kerning dictates.
2. Arrange the characters with the **Selection** tools, and set the font, size and color in the sidebar.
3. Press `Ctrl+Shift+O` to convert the selected characters to outlines.
4. Reshape the outlines with the **Direct Selection**, **Lasso** and **Pen** tools.
5. Press `Ctrl+C` to copy the selection as a transparent PNG, or use **PNG書き出し** in the sidebar to export the canvas to a file.

## Features

### Text and fonts

- Horizontal and vertical (縦書き) text. Vertical text is one column per entry, and its glyph forms are approximated
- Font, size and color changes apply to the current selection immediately
- Font viewer for comparing installed fonts with your own preview text, with filters for supported language, style and favorites (★)

![Font viewer showing installed fonts with a custom preview text](docs/font-viewer.png)

### Path editing

- Outlines are cubic Béziers with editable anchors and handles
- Select several anchors on a path by marquee, lasso or `Shift`+click, then move them together
- Handles of a smooth point stay aligned when you drag one of them
- Add and remove anchor points with the pen tools
- Compound paths: release a character into its separate parts (holes stay with their outer shape), or combine several outlined characters into one path

### Layout

- Nested object groups. The characters of one text entry start out as a group
- Grid snapping with adjustable pitch and threshold

### Documents and output

- Save and open `.mply` documents, with a warning before unsaved changes are lost
- Undo and redo, up to 100 steps
- Copy the selection as a PNG at 10× resolution, or export the canvas at 2×. Both have a transparent background

## Tools

The toolbar at the bottom of the canvas has these tools:

| Tool                           | What it does                                                       |
| ------------------------------ | ------------------------------------------------------------------ |
| Selection (black arrow)        | Selects and moves whole object groups                              |
| Direct Selection (white arrow) | Selects and moves single characters; edits anchors and handles     |
| Lasso                          | Selects anchors by drawing a loop around them (one path at a time) |
| Text                           | Creates text where you click                                       |
| Add Anchor Point (pen +)       | Click a segment to add an anchor; drag to shape its handles        |
| Delete Anchor Point (pen −)    | Click an anchor to remove it                                       |

## Shortcuts

| Keys                          | Action                                             |
| ----------------------------- | -------------------------------------------------- |
| `Ctrl+O`                      | Open                                               |
| `Ctrl+S` / `Ctrl+Shift+S`     | Save / Save as                                     |
| `Ctrl+Z` / `Ctrl+Shift+Z`     | Undo / Redo                                        |
| `Ctrl+C`                      | Copy the selection as a transparent PNG            |
| `Ctrl+D`                      | Duplicate                                          |
| `Delete` / `Backspace`        | Delete                                             |
| `Ctrl+Shift+O`                | Convert to outlines                                |
| `Ctrl+G` / `Ctrl+Shift+G`     | Make / release an object group                     |
| `Ctrl+8` / `Ctrl+Alt+Shift+8` | Make / release a compound path                     |
| Arrow keys                    | Move the selected anchors by 1 px (`Shift`: 10 px) |
| `Tab`                         | Show or hide the sidebar                           |
| `F12`                         | Toggle the developer tools                         |

With the mouse:

| Input                    | Action                                      |
| ------------------------ | ------------------------------------------- |
| `Alt` + wheel            | Zoom at the cursor                          |
| Middle-button drag       | Pan                                         |
| Right-click              | Menu for object groups and compound paths   |
| `Shift` + drag an anchor | Constrain to horizontal or vertical         |
| `Alt` + drag an object   | Turn off grid snapping for the moment       |
| `Alt` + drag a handle    | Move it without turning the opposite handle |

## Development

Requires Node.js 22.13 or later on the 22.x line, or 24 or later. CI uses Node.js 24.

```bash
git clone https://github.com/ddk50/mojiplay.git
cd mojiplay
npm install
npm start
```

| Command            | What it does                                             |
| ------------------ | -------------------------------------------------------- |
| `npm start`        | Build and launch the app                                 |
| `npm run build`    | Type-check and build without launching                   |
| `npm test`         | Run the unit tests                                       |
| `npm run lint`     | Run ESLint                                               |
| `npm run format`   | Format with Prettier (`format:check` only verifies)      |
| `npm run pack`     | Build an unpacked Windows app in `release/win-unpacked/` |
| `npm run dist:win` | Build the portable Windows `.exe` in `release/`          |

Before pushing, make sure all four checks pass:

```bash
npm run build && npm test && npm run lint && npm run format:check
```

The architecture and coding conventions are described in [`CLAUDE.md`](./CLAUDE.md) (in Japanese).

### Building for Windows on Linux or WSL2

`npm run dist:win` needs Wine to write the executable's metadata. On Ubuntu or Debian:

```bash
sudo apt update
sudo apt install -y wine64
```

The result is `release/mojiplay-<version>-portable-x64.exe`. For a quick check without Wine, use `npm run pack` and copy the whole `release/win-unpacked/` folder to a Windows PC.

To change the app icon or the startup splash image, see [`build/README.md`](./build/README.md) (in Japanese).

## Built with

- [Electron](https://www.electronjs.org/) 43
- [Fabric.js](https://fabricjs.com/) 5.5 for the canvas and object interaction
- [fontkit](https://github.com/foliojs/fontkit) 2 for reading glyph outlines
- TypeScript, bundled with [esbuild](https://esbuild.github.io/) and tested with [Jest](https://jestjs.io/)

## License

MIT
