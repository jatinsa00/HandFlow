# Desktop app and desktop control

The same interface, now as an installable app (Electron), with a mode where your hand
drives the real mouse on your computer.

## One-step install and run
1. **Windows**: run `powershell -ExecutionPolicy Bypass -File install.ps1` (or `npm run setup`).
   **macOS / Linux**: run `chmod +x install.sh && ./install.sh` (or `npm run setup`).
   This installs Node dependencies (`npm install`), installs **Ollama** if missing, starts the Ollama service, downloads the free local model (`qwen3.5:2b`), and runs verification tests.
2. Launch the desktop app: `npm start`.
3. Build an installer: `npm run dist` (dmg, exe or AppImage in `dist/`).

On first launch, the desktop app also automatically checks Ollama and pulls `qwen3.5:2b` in the background if missing (progress appears in the bottom caption bar).

## Desktop control
Press **E** (or **Ctrl/Cmd+Shift+E** from any app). The window shrinks to a small camera view in
the bottom right corner and stays on top. Press the same keys to stop. Always stop with the
shortcut if the pointer ever misbehaves.

| Gesture | Action |
|---|---|
| Move right hand (index knuckle) | move the pointer across the whole screen |
| Thumb + index pinch | left click; hold and move to drag |
| Thumb + middle pinch | right click |
| Other hand: pinch and move up/down | scroll (up = page down) |
| Hand leaves the camera | any held button is released |

The dashed box in the small view is the area of the camera picture that maps to your whole screen.

## Per system
- **Windows**: works out of the box (a PowerShell helper).
- **macOS**: allow the app under Privacy and Security, Accessibility (it asks on first use).
- **Linux**: needs `xdotool` and an X11 session. Wayland blocks it.
- Primary display only.

## Not the same as the browser version
- Speaking a question (Space) does not work in the app: Electron has no Chrome speech service. Use T to type.
- S (share a window) shows a pop up menu of windows to pick from.
- Tested here: the gesture to mouse mapping (`npm test`). Not tested here: the Electron shell and the
  OS mouse helpers, since this build environment had no network, display or camera.
