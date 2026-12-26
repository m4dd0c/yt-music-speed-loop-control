# Practice Controls for YouTube Music

A browser extension that adds playback speed, pitch preservation and A-B looping to YouTube Music, for singers, rappers and musicians practising parts of a song.

## Features

### Playback speed

Open the gauge icon next to the repeat and shuffle buttons.

- 0.25× to 3×, in 0.05 steps
- Presets: 0.5×, 0.75×, 1×, 1.5×, 2×
- **Preserve pitch** keeps vocals sounding natural at other speeds

### A-B loop

- Press **A** at the start of a section and **B** at the end. The loop starts at once.
- **×** clears both points and stops the loop.
- Both points are flagged on the progress bar, and the looped section is highlighted in yellow.
- You can set the points while paused, or before pressing play for the first time.

### Progressive Mode

Makes each repeat of the loop faster, so you can start slow and build up.

- Step per repeat: +0.05×, +0.1× or +0.25×
- Stops at a target speed: 1×, 1.25×, 1.5×, 2× or 3×
- Available only while A and B are set. Clearing the loop turns it off.

## Install

- **Chrome / Edge / Brave:** open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select this folder.
- **Firefox (128+):** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `manifest.json`.

Reload any open YouTube Music tab afterwards.

## Good to know

- Speed and loop points reset when the song changes. A change of title or artist counts as a new song, so switching between Song and Video keeps them if both stay the same.
- During ads, speed and loop pause, and A and B are disabled.
- The pitch setting is remembered. Progressive Mode's step and target last until the page is reloaded.

## Development

No build step and no dependencies.

| File | Contents |
| --- | --- |
| `manifest.json` | Extension manifest (V3) |
| `src/content.js` | Playback control and UI |
| `src/content.css` | Styles |
| `test/` | Browser test against a mock player bar |

Run the test with Node 22+ and Chrome:

```sh
node test/run.mjs
```

The path to Chrome defaults to the macOS location; set `CHROME` to use another. The test does not exercise the real YouTube Music site, so check changes there too.

## License

See [LICENSE](LICENSE).
