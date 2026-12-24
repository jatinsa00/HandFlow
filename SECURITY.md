# HandFlow Security Policy

**Founder / Publisher:** Jatin Saini

## Built-In Protections
- **Electron isolation:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **Strict IPC bridge:** Renderer accesses only narrow, validated methods via `contextBridge` (`electron/preload.cjs`).
- **Origin verification:** Exact origin checks (`isSameOrigin`) guard IPC calls, media permissions, and navigation.
- **Local-only server:** The embedded Node HTTP server binds strictly to `127.0.0.1` and blocks directory traversal.
- **Content Security Policy:** Restricts script, style, media, and network origins to local resources.
- **Input validation:** OS mouse commands in Desktop Control are validated against a strict regex allowlist before execution.

## Windows SmartScreen / Code Signing
If you distribute HandFlow publicly, Windows may show **"Windows protected your PC"** until the `.exe` is signed with a trusted code-signing certificate (e.g., OV/EV certificate or Azure Trusted Signing).

To sign during build, set the environment variables `CSC_LINK` (path to `.pfx`) and `CSC_KEY_PASSWORD`, then run:

```powershell
npm run dist:win
```

## Reporting a Security Issue
Please report any security concern directly to the HandFlow maintainer (**Jatin Saini**) with reproduction steps and version number.
