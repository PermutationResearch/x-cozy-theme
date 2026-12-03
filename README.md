# X Cozy Theme

Chrome extension that turns x.com into floating glass panels over your own backdrop (image, GIF or video), with a live customizer, the **Studio**, built into the page.

## Install

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick this folder
4. Open x.com and click the purple tab on the right edge (or press **Alt+Shift+T**)

After editing any file here, click the reload arrow on the extension card, then refresh x.com.

## What you can change

| Studio tab | Controls |
|---|---|
| Look | 6 themes, **Match colors** (builds a light and a dark theme from your backdrop), panel / text / subtext / accent colors, opacity, frosted glass |
| Backdrop | Library of backdrops (add several, drag and drop files onto the Studio), rotation: one / shuffle per visit / day & night by time, darken, blur, fill or fit, motion: still / slow drift / parallax |
| Layout | Left nav as icon pill (like the reference), pill with labels, or X's classic nav; classic bird logo; corner radius, floating gap, shadow depth; wide feed (timeline grows to the right, with a width slider); typeface (Nunito, Quicksand, Lexend, Fredoka, system, X default) |
| Ambience | Rain, snow, fireflies, petals, stars, drawn behind the panels, with an amount slider |
| Focus | Hide Grok, Premium upsells, Trending, Who to follow, view counts, or the whole right column |
| Share | Theme code to copy or paste (backdrops stay local), custom CSS, show/hide the Studio button, reset |

Undo (button or ⌘Z) steps back through changes. **Alt+Shift+X** turns the theme on or off.

## How it works

X currently serves two web apps. Logged-out pages use the new app (`x-web`); logged-in pages, including Chat, use the older react-native-web app. The theme handles both:

- **Older app** (`legacy.js`): reads X's stylesheets at runtime, finds every rule using one of X's palette colors (Light, Dim, Lights out) and overrides it with the theme's colors. Page backgrounds turn see-through and the columns get glass panels; Chat's side-by-side panes are found by size and tagged `data-xc="col"`.
- **New app**: described below.


X's 2026 web app (`x-web`) is built on design tokens: `--x-bg-*`, `--x-fg-*`, `--x-btn-*` plus shadcn-style `--background` / `--foreground` HSL triplets. `theme.css` overrides those tokens on `<html>`, so it works in X's Light and Dark modes.

`content.js` finds the left rail, nav, logo, compose button and account button by their link targets (`/home`, `/compose/post`, …) and tags them with `data-xc="…"`, so the CSS doesn't depend on X's generated class names.

Backdrops are stored in `chrome.storage.local` and shown through `blob:` URLs, which X's content security policy allows. Fonts are loaded through the `FontFace` API from the bundled `fonts/` folder (SIL Open Font License).

## Files

- `shared.js`: presets, defaults, color math, storage, backdrop library, share codes
- `content.js`: backdrop layer, applies settings, layout tagging, fonts, shortcuts
- `legacy.js`: color mapping and column detection for X's older app
- `paint.js`: repaints by computed color (X black/white/dim surfaces and text grays), for parts like Chat that bypass both other mechanisms; also reaches into shadow DOM. The scripts also run inside x.com frames (Chat may load in one) in a recolor-only mode
- `studio.js` + `studio.css`: the in-page Studio (shadow DOM)
- `effects.js`: ambient particles
- `palette.js`: color extraction for **Match colors**
- `theme.css`: token overrides, glass panels, nav, focus mode
- `background.js`: reads the extension's own files (fonts, Studio CSS) for the content scripts, since x.com's security policy blocks fetching them from the page
- `popup.*`: toolbar popup (on/off, quick themes, backdrops, open Studio)

## Status

Tested on public pages of both apps, in Light and Dark modes, plus mock logged-in layouts (nav and Chat). Not yet confirmed on a real logged-in session. If something sits wrong, Studio → Share → Copy layout report gives a text-free outline of the page to debug with.

## Safari

Run `xcrun safari-web-extension-converter .` to generate an Xcode project. Building it needs Xcode and enabling unsigned extensions in Safari. Untested.
