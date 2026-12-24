# HandFlow Privacy Policy

**Effective Date:** December 2026  
**Founder / Publisher:** Jatin Saini

HandFlow is designed to be **local-first and private by default**.

## What Stays on Your Device
- **Webcam video & hand tracking:** Processed locally using bundled Google MediaPipe WASM files. Video is never recorded or uploaded by HandFlow.
- **Microphone (clap detection):** Analyzed locally on-device using Web Audio API (`clap-worklet.js`).
- **AI diagrams & chat:** Generated locally through your own Ollama instance at `http://127.0.0.1:11434`.
- **Profile, notes, library & workspace:** Saved locally on your computer (`userData` / `localStorage`).

## Optional Network Activity
- **First-run AI setup:** Downloading Ollama or models (`qwen3.5:2b`, etc.) connects directly to Ollama's official servers.
- **Voice dictation (Space / Mic button):** Uses Chromium's built-in Speech Recognition service when you press Speak. Typing (`T`) works completely offline.

## Removing Your Data
Use **Settings → Privacy & Trust → Clear Saved Local Data** inside HandFlow, or delete `%APPDATA%\HandFlow` on Windows.
