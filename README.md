# Druid

Simple Excalidraw-like drawing app built with Vue 3 and a custom WebGPU renderer.

## Run

```bash
npm install
npm run dev
```

Requires a browser with **WebGPU** (preferred) or **WebGL2** (fallback).

## Tools

| Shortcut | Tool |
|----------|------|
| V | Select |
| R | Rectangle |
| O | Ellipse |
| L | Line |
| A | Arrow |
| T | Text |

Space+drag to pan, scroll to zoom, Delete to remove selection, Esc to clear.

## Text

- Click with **T** to create an auto-width label; drag horizontally to create a wrapping text box.
- Drag left/right handles to change the wrapping width. Corner handles scale text proportionally.
- Double-click text to place the caret; **Enter** on a selected label selects its text for editing.
- **Enter** inserts a newline, **Tab / Shift+Tab** indents/outdents lines, and **Esc / Ctrl/Cmd+Enter** finishes editing.
- New scenes use **Shantell Sans**, a locally bundled handwriting font. Choose **Handwritten** or **Sans serif** under **Style → Font**; existing text keeps its saved font.
- The Style panel provides alignment and **Auto width** to remove the width constraint.
- Plain text is supported; rich-text formatting is not implemented yet.

Text layout is shared by the editor, GPU atlas, bounds, and PNG/SVG exports. Older scenes default to auto-width text and are remeasured when loaded.

## Tests

```bash
npm test                       # Node 22.6+; geometry and text-editing helpers
npx playwright install chromium # Once, for browser tests
npm run test:browser            # Starts an isolated dev server on port 5174
npm run build
```

Browser tests cover text layout, wrapping, scaling, alignment, caret placement, IME guards, creation gestures, undo/redo, persistence, and exports.

## License

Druid is released under the [MIT License](LICENSE).

The bundled Excalifont and Virgil fonts in `src/assets/fonts/` are third-party works licensed separately under the [SIL Open Font License 1.1](src/assets/fonts/OFL.txt).
