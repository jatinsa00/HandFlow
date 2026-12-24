# AI interactive interface

Control floating diagrams with your hands through your webcam, and play strings in the air.
Ask a question out loud and your local Ollama model draws the answer as a diagram you can grab, throw and pull open.

A rough demo from the video, provided as is.

New here? Open `GUIDE.pdf` in this folder first: a one page visual guide to starting it and the main gestures.

## What you need

- Google Chrome, or another Chromium browser (Edge, Brave, Arc).
- A webcam. A microphone helps (claps and speech), but the keyboard works without one.
- Node.js 18 or newer. The code needs at least Node 16; it was tested on Node 25.
  Get it from https://nodejs.org. Nothing else to install: there is no `npm install` step.
- Only for asking your own questions: Ollama running locally, with the `qwen3.5:2b` model downloaded.
  Music mode and the built in diagrams work without it.
  Diagram generation runs locally through Ollama; no Claude Code sign-in is needed.
- Speaking a question uses Chrome's speech recognition, which needs the internet.
  Hand tracking runs fully on your computer.

## Install Ollama (for your own questions)

1. Install and open Ollama from https://ollama.com.
2. In PowerShell or a terminal, download the model: `ollama pull qwen3.5:2b`.
3. Check it is available: `ollama list`.

The app connects to Ollama at `http://127.0.0.1:11434` by default. You can change the model with `OLLAMA_MODEL` or the server address with `OLLAMA_URL`.

## Install and start

### Mac

1. Unzip the file you downloaded. You get a folder called `ai-interactive-interface`.
2. Open Terminal and go into the folder: type `cd ` (with a space), drag the folder into the Terminal window, press Enter.
3. Run `./go`
4. Chrome opens at http://localhost:4817

If macOS says the file cannot be opened, run `chmod +x go` once, then `./go` again.

### Linux

1. Unzip the file you downloaded.
2. In a terminal: `cd ai-interactive-interface`
3. Run `./go` (it needs `curl`, which most systems have).
4. Chrome or Chromium opens at http://localhost:4817. If nothing opens, open that address yourself.

### Windows

1. Unzip the file you downloaded.
2. Open PowerShell or Command Prompt in the `ai-interactive-interface` folder.
3. Run `node server.mjs`
4. Open http://localhost:4817 in Chrome yourself. Keep the window open while you use the app.

Windows support is written into the code but was not tested on a Windows machine.

### Stopping it

Mac and Linux: `./go stop`. Windows: press Ctrl+C in the window where it runs.

Port 4817 taken? Mac and Linux: `PORT=4818 ./go`. Windows PowerShell: `$env:PORT=4818; node server.mjs`. Then use that port in the address.

## Allow camera and microphone

The first time, Chrome asks for the camera. Click Allow. The microphone is asked for
on your first key press or click (it listens for claps). Click Allow there too.

If you clicked Block by accident: click the icon left of the address bar, set Camera
and Microphone to Allow, and reload the page.

The status line at the bottom of the key legend says `camera on, hands tracking` when it works.

## Try this first

1. Clap once with both hands in view. Music mode turns on (you see MUSIC). Pressing K does the same.
2. Pinch thumb and index finger with both hands, pull them apart, and let go. That is a string. Shorter strings play higher.
3. Swipe one fingertip across the string to pluck it. Press 5 for the heavy metal voice and pluck again.
4. Press K to go back to diagrams.
5. Press W. The built in "How this works" diagram appears. Pinch a pane with both hands and pull your hands apart to open it.
6. Hold Space, ask something like "how does a heat pump work", and let go. Or press T, type it, and press Enter. A diagram arrives in a few seconds.
7. Pinch one pane and move it. Let go while moving to throw it. Swipe an open hand sideways to clear everything.
8. Press Shift+S and pick a window to share. Then make an L with thumb and index finger on both hands, like framing a photo, and hold it for a moment. The live window appears inside your frame.

## Gestures

Diagram mode:

- **Pinch on a pane**: grab and move it. Let go while moving to throw it.
- **Both hands pinch one pane, pull apart**: open it into its own diagram.
- **Two pinches on empty space, pushed together**: back. **Pulled apart**: forward.
- **Open hand swiped sideways across the frame**: clear everything.
- **Both hands pinch the live window, then move apart or together**: resize it. Throw it out of the frame to hide it.
- **Two L shapes (thumb and index) held for about half a second**: show the window you armed with Shift+S inside that frame.
- **Step by step reveal (R on)**: hold a still pinch until the ring fills to show the next pane. A quick pinch on empty space also works.
- **Clap**: music mode on or off. Works from the camera or the microphone.

Music mode:

- **Two pinches on empty space, pulled apart, released**: a new string. Its length sets the note.
- **Fingertip across a string**: pluck. Leave the finger resting on the string after a pluck to hold the note.
- **Pinch on a string**: move it, or throw it.
- **Open hand swiped sideways**: all strings fly away.
- **Clap**: back to diagram mode.

The mouse works too: pressing the left button is a pinch.

## Keys

| Key | What it does |
|---|---|
| Space (hold) | speak a question, release to send (diagram mode) |
| T | type a question, Enter to send, Esc to close |
| D | demo diagram (how an LLM works) |
| W | built in "How this works" diagram |
| C | clear the diagrams (music mode: clear the strings) |
| B or Backspace | back |
| F | forward |
| S | share a window as a live screen, again to stop |
| Shift+S | arm a window for the frame gesture, again to end it |
| S (after Shift+S) | show or hide the armed window |
| R | step by step reveal on or off |
| Right arrow or Enter | next step in reveal |
| Left arrow | hide the last step |
| O | flow pulses on the arrows on or off |
| U | look: glass or clean |
| G | glass blur on or off |
| I | explain layer (labels on hands and gestures) |
| H | hand skeletons and a debug readout |
| L | hide or show the key legend |
| X | record mode: mirrors the stage, for flipping a recording in the edit |
| K | music mode on or off |
| P | music mode: a set of eight tuned harp strings |
| 1 to 7 | music mode: string voice (clean guitar, singing lead, analog synth, doom, metal, lead, dark synth) |
| V | next string voice |
| A | music mode: phrase on or off for this voice |
| Y | string sound: trippy or dry |
| J | drone on or off |
| Z | music look: fire, arc, spectrum |
| N | next interface sound set |
| M | sound off or on |

## Troubleshooting

- **Camera not found** (status says `camera unavailable`): close other apps that use the camera (Zoom, FaceTime, OBS), check the camera permission in Chrome, reload. On a Mac also check System Settings, Privacy and Security, Camera, and allow Chrome.
- **Nothing happens on a clap**: press any key once so the microphone starts, and allow it. Keep both hands in view and clap clearly. K always works.
- **Speech does not work**: press T and type instead. Speech needs Chrome and the internet.
- **Questions fail**: make sure the Ollama app is running, then run `ollama list` and confirm `qwen3.5:2b` is listed. If needed, run `ollama pull qwen3.5:2b`. The server terminal displays connection and model errors.
- **It lags**: close other apps and browser tabs, press G to turn the glass blur off, or U for the clean look.
- **Page does not load**: check that the terminal says the app is running, and that you use the same port in the address.

## Good to know

- Everything runs on your computer. The server only listens on your own machine.
- The hand tracking library (Google MediaPipe) may send anonymous usage stats to Google when you are online. Hand tracking itself works offline.
- See `LICENSE.txt` for the license and the third party notice.
