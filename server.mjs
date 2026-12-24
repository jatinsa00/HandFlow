// Local server for the gesture presenter: serves the page and turns a spoken
// topic into diagram JSON by calling the local Ollama API.
// Start it with ./go on Mac and Linux, or with "node server.mjs" on Windows.
// Needs Node 16 or newer. No npm install: only Node's own modules are used.

import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 4817;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
let OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen3.5:2b';
// Small local models can take longer on CPU, so allow up to two minutes.
const CALL_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS) || 120000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
};

const SYSTEM_PROMPT = `You turn a spoken topic into a small flow diagram for a video explainer.
Output ONLY one JSON object. No prose, no code fences.
Shape: {"title": string, "boxes": [{"id": "b1", "label": string, "detail": string}], "links": [{"from": "b1", "to": "b2"}]}
Rules:
- title: at most 5 words.
- 4 to 7 boxes, listed in the order the process flows. ids are b1, b2, b3 and so on.
- Every label is 1, 2 or 3 words. NEVER 4 or more words. Plain words a viewer knows, Title Case.
  Good: "Compressor", "Token Splitting", "Next Token Guess". Bad: "Hot Refrigerant Releases Heat".
- Every detail is one short plain sentence (6 to 12 words) explaining what that step does.
- 3 to 8 links, each from and to an existing id, no link from a box to itself.
- Prefer a simple chain, plus at most two extra links where they really help.`;

/** Checks the model output at the system boundary. Returns an error string or null. */
function validate(d) {
  if (!d || typeof d !== 'object') return 'not an object';
  if (typeof d.title !== 'string') return 'missing title';
  if (!Array.isArray(d.boxes) || d.boxes.length < 4 || d.boxes.length > 7) return 'need 4 to 7 boxes';
  const ids = new Set();
  for (const b of d.boxes) {
    if (!b || typeof b.id !== 'string' || typeof b.label !== 'string') return 'box without id or label';
    const words = b.label.trim().split(/\s+/).filter(Boolean).length;
    if (words < 1 || words > 3) return `label "${b.label}" is not 1 to 3 words`;
    if (b.label.length > 32) return `label "${b.label}" is too long`;
    if (ids.has(b.id)) return `duplicate id ${b.id}`;
    ids.add(b.id);
  }
  if (!Array.isArray(d.links) || d.links.length < 1 || d.links.length > 12) return 'need 1 to 12 links';
  for (const l of d.links) {
    if (!l || !ids.has(l.from) || !ids.has(l.to)) return 'link to an unknown box';
    if (l.from === l.to) return 'self link';
  }
  return null;
}

/** Strips anything around the outermost JSON object, removes trailing commas, and parses it. */
function parseLoose(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no JSON object in model output');
  let raw = text.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.parse(raw);
  } catch {
    // Small models occasionally omit a comma between adjacent objects in an array.
    raw = raw.replace(/}\s*{/g, '},{');
    return JSON.parse(raw);
  }
}

const DIAGRAM_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    boxes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          detail: { type: 'string' },
        },
        required: ['id', 'label'],
      },
    },
    links: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
        },
        required: ['from', 'to'],
      },
    },
  },
  required: ['title', 'boxes', 'links'],
};

/** Gently repairs small formatting slips so the server avoids an extra slow model retry. */
function normalizeDiagram(d) {
  if (!d || typeof d !== 'object') return d;
  const title = typeof d.title === 'string'
    ? d.title.trim().split(/\s+/).filter(Boolean).slice(0, 5).join(' ')
    : d.title;
  if (!Array.isArray(d.boxes)) return { ...d, title };
  const boxes = d.boxes.slice(0, 7).map((b, i) => {
    if (!b || typeof b !== 'object') return b;
    const id = typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `b${i + 1}`;
    const label = typeof b.label === 'string'
      ? b.label.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ').slice(0, 32)
      : b.label;
    const detail = typeof b.detail === 'string' ? b.detail.trim().slice(0, 140) : '';
    return { ...b, id, label, detail };
  });
  const ids = new Set(boxes.filter((b) => b && typeof b.id === 'string').map((b) => b.id));
  const rawLinks = Array.isArray(d.links) ? d.links : [];
  const links = rawLinks.filter((l) => l && ids.has(l.from) && ids.has(l.to) && l.from !== l.to).slice(0, 12);
  return { ...d, title, boxes, links };
}

/** Calls the local Ollama chat API and returns the model's JSON text. */
async function runOllama(userPrompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          stream: false,
          think: false,
          format: DIAGRAM_SCHEMA,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          keep_alive: '30m',
          options: {
            temperature: 0.2,
            num_predict: 700,
            num_ctx: 2048,
          },
        }),
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`Ollama took longer than ${Math.round(CALL_TIMEOUT_MS / 1000)} seconds. Try again.`);
      throw new Error(`Cannot reach Ollama at ${OLLAMA_URL}. Start Ollama, then try again.`);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data.error || `HTTP ${response.status}`;
      if (/model.*not found/i.test(detail)) {
        throw new Error(`Ollama model "${OLLAMA_MODEL}" is not installed. Run: ollama pull ${OLLAMA_MODEL}`);
      }
      throw new Error(`Ollama error: ${String(detail).slice(0, 180)}`);
    }
    const content = data?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('Ollama returned an empty response. Try asking again.');
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

/** Prompt for a top-level topic, or for one box inside it when path is given. */
function promptFor(topic, path) {
  if (!path.length) return `Topic: ${topic}`;
  const label = path[path.length - 1];
  return `Topic: ${label}\nContext: this is one part of a bigger diagram about "${topic}" (path: ${[topic, ...path].join(' > ')}).\n` +
    `Make a diagram that zooms into "${label}": its own inner steps or parts, in that context. Do not repeat the parent diagram.`;
}

/** Topic (and optional path) to validated diagram. One retry with the problem named, since small models sometimes overrun the word limit. */
async function makeDiagram(topic, path) {
  const base = promptFor(topic, path);
  let prompt = base;
  let problem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await runOllama(prompt);
    let d;
    try { d = normalizeDiagram(parseLoose(raw)); problem = validate(d); } catch (e) { problem = e.message; }
    if (!problem) return { diagram: d, attempts: attempt + 1 };
    prompt = `${base}\nYour previous answer was rejected: ${problem}. Fix it and follow every rule.`;
  }
  throw new Error(`model returned a bad diagram: ${problem}`);
}

// Background prefetches run at most MAX_PARALLEL at a time. A request the presenter
// is waiting for (priority) starts at once, and pulls its key out of the queue if
// a prefetch for it was still waiting there.
const MAX_PARALLEL = 1;
const cache = new Map();   // key -> promise of { diagram, ms, attempts }
const queue = [];          // jobs not started yet: { key, run }
let running = 0;

function pump() {
  while (running < MAX_PARALLEL && queue.length) queue.shift().run();
}

// A root topic the presenter asks again must really call the model again (an instant
// answer with a 0 s timer looks fake on camera), and its old sub-diagrams belong to the
// old answer. So a fresh root ask drops every cached entry of that topic, and fails any
// of its prefetches still waiting in the queue. A root call still running is reused.
function forgetTopic(topic) {
  const t = topic.toLowerCase();
  const ofTopic = (key) => JSON.parse(key)[0] === t;
  for (const key of [...cache.keys()]) if (ofTopic(key)) cache.delete(key);
  for (let i = queue.length - 1; i >= 0; i--) {
    if (ofTopic(queue[i].key)) queue.splice(i, 1)[0].reject(new Error('replaced by a new answer'));
  }
}

function getDiagram(topic, path, priority, fresh) {
  const key = JSON.stringify([topic.toLowerCase(), ...path]);
  if (fresh && !path.length && !(cache.has(key) && cache.get(key).pending)) forgetTopic(topic);
  const queued = queue.findIndex((j) => j.key === key);
  if (queued >= 0 && priority) queue.splice(queued, 1)[0].run();
  if (cache.has(key)) return cache.get(key);
  let run, fail;
  const promise = new Promise((resolve, reject) => {
    fail = reject;
    run = () => {
      running++;
      const t0 = performance.now();
      makeDiagram(topic, path)
        .then((r) => {
          r.ms = Math.round(performance.now() - t0);
          console.log(`${priority ? 'diagram' : 'prefetch'} ${key} ${r.ms} ms, ${r.attempts} attempt(s)`);
          promise.pending = false;
          resolve(r);
        })
        .catch((e) => {
          promise.pending = false;
          // A failure is not cached, so a later request tries again. Only this call's own
          // entry: a fresh root ask may have replaced it with a newer call meanwhile.
          if (cache.get(key) === promise) cache.delete(key);
          console.log(`failed ${key}: ${e.message}`);
          reject(e);
        })
        .finally(() => { running--; pump(); });
    };
  });
  promise.pending = true;
  cache.set(key, promise);
  if (priority) run();
  else { queue.push({ key, run, reject: fail }); pump(); }
  return promise;
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function handleDiagram(req, res) {
  let body = '';
  for await (const c of req) {
    body += c;
    if (body.length > 4000) return sendJson(res, 413, { error: 'request too large' });
  }
  let topic, path, prefetch, fresh;
  try {
    const j = JSON.parse(body);
    topic = String(j.topic || '').trim();
    path = Array.isArray(j.path) ? j.path.map((p) => String(p).trim()).filter(Boolean) : [];
    prefetch = j.prefetch === true;
    fresh = j.fresh === true;
  } catch { return sendJson(res, 400, { error: 'bad request JSON' }); }
  if (!topic || topic.length > 300) return sendJson(res, 400, { error: 'topic must be 1 to 300 characters' });
  if (path.length > 6 || path.some((p) => p.length > 40)) return sendJson(res, 400, { error: 'path too deep or too long' });
  const t0 = performance.now();
  try {
    const r = await getDiagram(topic, path, !prefetch, fresh);
    sendJson(res, 200, { diagram: r.diagram, model: OLLAMA_MODEL, ms: r.ms, attempts: r.attempts, waitedMs: Math.round(performance.now() - t0) });
  } catch (e) {
    sendJson(res, 502, { error: e.message });
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/public/index.html';
  else if (p === '/admin' || p === '/admin/') p = '/admin/index.html';
  const file = path.normalize(path.join(ROOT, p));
  // Only the page, the admin dashboard, and the vendored MediaPipe files are served.
  const allowed = [
    path.join(ROOT, 'public') + path.sep,
    path.join(ROOT, 'admin') + path.sep,
    path.join(ROOT, 'vendor') + path.sep,
  ];
  if (!allowed.some((dir) => file.startsWith(dir))) { res.writeHead(404); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
}

async function checkOllamaHealth() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: controller.signal });
    if (!res.ok) return { reachable: false, url: OLLAMA_URL, model: OLLAMA_MODEL, installed: false, error: `HTTP ${res.status}` };
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data.models) ? data.models.map((m) => m.name || '') : [];
    const base = OLLAMA_MODEL.includes(':') ? OLLAMA_MODEL : `${OLLAMA_MODEL}:latest`;
    const installed = models.some((n) => n === OLLAMA_MODEL || n === base);
    return { reachable: true, url: OLLAMA_URL, model: OLLAMA_MODEL, installed, models };
  } catch {
    return { reachable: false, url: OLLAMA_URL, model: OLLAMA_MODEL, installed: false, error: 'Ollama is not running' };
  } finally {
    clearTimeout(timer);
  }
}

function getModel() {
  return OLLAMA_MODEL;
}

function setModel(name) {
  const clean = String(name || '').trim();
  if (!clean || clean.length > 64) return OLLAMA_MODEL;
  if (clean === OLLAMA_MODEL) return OLLAMA_MODEL;
  OLLAMA_MODEL = clean;
  cache.clear();
  while (queue.length) queue.shift().reject(new Error('model changed'));
  console.log(`Switched Ollama model to ${OLLAMA_MODEL}.`);
  warmOllama();
  return OLLAMA_MODEL;
}

async function handleModelChange(req, res) {
  let body = '';
  for await (const c of req) {
    body += c;
    if (body.length > 1000) return sendJson(res, 413, { error: 'request too large' });
  }
  try {
    const j = JSON.parse(body);
    const next = setModel(j.model);
    return sendJson(res, 200, { ok: true, model: next });
  } catch {
    return sendJson(res, 400, { error: 'bad request JSON' });
  }
}

// Local Admin Dashboard store (persisted as JSON in data dir or app root).
const ADMIN_DIR = process.env.HANDFLOW_DATA_DIR || ROOT;
const ADMIN_FILE = path.join(ADMIN_DIR, 'admin-data.json');
const APP_VERSION = '1.0.0';
const STARTED_AT = Date.now();

function defaultAdminData() {
  return {
    appVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    updateUrl: '',
    releaseNotes: 'Initial HandFlow release with interactive diagrams, air-strings, desktop control, and local Ollama AI.',
    announcement: '',
    forceWelcome: false,
    maintenanceMode: false,
    defaultModel: OLLAMA_MODEL,
    downloads: [],
    logins: [],
  };
}

let adminData = defaultAdminData();

async function loadAdminData() {
  try {
    const raw = await readFile(ADMIN_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    adminData = {
      ...defaultAdminData(),
      ...parsed,
      downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
      logins: Array.isArray(parsed.logins) ? parsed.logins : [],
    };
  } catch {
    adminData = defaultAdminData();
  }
}

async function saveAdminData() {
  try {
    await mkdir(ADMIN_DIR, { recursive: true });
    await writeFile(ADMIN_FILE, JSON.stringify(adminData, null, 2), 'utf8');
  } catch {}
}

async function readJsonBody(req, limit = 8000) {
  let body = '';
  for await (const c of req) {
    body += c;
    if (body.length > limit) throw new Error('request too large');
  }
  return JSON.parse(body || '{}');
}

async function handleAdminOverview(res) {
  const ollama = await checkOllamaHealth();
  sendJson(res, 200, {
    app: 'HandFlow',
    founder: 'Jatin Saini',
    appVersion: APP_VERSION,
    latestVersion: adminData.latestVersion,
    updateUrl: adminData.updateUrl,
    releaseNotes: adminData.releaseNotes,
    announcement: adminData.announcement,
    forceWelcome: adminData.forceWelcome,
    maintenanceMode: adminData.maintenanceMode,
    defaultModel: adminData.defaultModel,
    activeModel: OLLAMA_MODEL,
    uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
    pid: process.pid,
    nodeVersion: process.version,
    ollama,
    totals: {
      downloads: adminData.downloads.length,
      logins: adminData.logins.length,
      accounts: adminData.logins.filter((l) => !l.isGuest).length,
      guests: adminData.logins.filter((l) => l.isGuest).length,
    },
    downloads: adminData.downloads.slice(0, 100),
    logins: adminData.logins.slice(0, 100),
  });
}

async function handleAdminSettings(req, res) {
  try {
    const j = await readJsonBody(req);
    if (typeof j.latestVersion === 'string') adminData.latestVersion = j.latestVersion.trim().slice(0, 24) || APP_VERSION;
    if (typeof j.updateUrl === 'string') adminData.updateUrl = j.updateUrl.trim().slice(0, 300);
    if (typeof j.releaseNotes === 'string') adminData.releaseNotes = j.releaseNotes.trim().slice(0, 600);
    if (typeof j.announcement === 'string') adminData.announcement = j.announcement.trim().slice(0, 240);
    if (typeof j.forceWelcome === 'boolean') adminData.forceWelcome = j.forceWelcome;
    if (typeof j.maintenanceMode === 'boolean') adminData.maintenanceMode = j.maintenanceMode;
    if (typeof j.defaultModel === 'string' && j.defaultModel.trim()) {
      adminData.defaultModel = setModel(j.defaultModel.trim());
    }
    await saveAdminData();
    return sendJson(res, 200, { ok: true, settings: adminData });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || 'bad request' });
  }
}

async function handleAdminLogins(req, res) {
  if (req.method === 'DELETE') {
    adminData.logins = [];
    await saveAdminData();
    return sendJson(res, 200, { ok: true });
  }
  try {
    const j = await readJsonBody(req);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: String(j.name || (j.isGuest ? 'Guest' : 'User')).trim().slice(0, 48),
      email: String(j.email || '').trim().slice(0, 80),
      isGuest: Boolean(j.isGuest),
      at: new Date().toISOString(),
    };
    adminData.logins.unshift(entry);
    adminData.logins = adminData.logins.slice(0, 500);
    await saveAdminData();
    return sendJson(res, 200, { ok: true, entry });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || 'bad request' });
  }
}

async function handleAdminDownloads(req, res) {
  if (req.method === 'DELETE') {
    adminData.downloads = [];
    await saveAdminData();
    return sendJson(res, 200, { ok: true });
  }
  try {
    const j = await readJsonBody(req);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      user: String(j.user || 'Direct Download').trim().slice(0, 48),
      version: String(j.version || adminData.latestVersion || APP_VERSION).trim().slice(0, 24),
      platform: String(j.platform || 'Windows (.exe)').trim().slice(0, 32),
      at: new Date().toISOString(),
    };
    adminData.downloads.unshift(entry);
    adminData.downloads = adminData.downloads.slice(0, 500);
    await saveAdminData();
    return sendJson(res, 200, { ok: true, entry });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || 'bad request' });
  }
}

async function handleChat(req, res) {
  let body;
  try { body = await readJsonBody(req, 12000); } catch { return sendJson(res, 400, { error: 'bad request JSON' }); }
  const messages = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const system = String(body.system || 'You are HandFlow AI, a friendly, concise visual assistant created by Jatin Saini.').slice(0, 500);
  if (!messages.length) return sendJson(res, 400, { error: 'missing messages' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);
  try {
    const response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        think: false,
        messages: [
          { role: 'system', content: system },
          ...messages.map((m) => ({
            role: m && m.role === 'assistant' ? 'assistant' : 'user',
            content: String((m && m.content) || '').slice(0, 1200),
          })),
        ],
        keep_alive: '30m',
        options: { temperature: 0.5, num_predict: 260, num_ctx: 2048 },
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return sendJson(res, 502, { error: data.error || `HTTP ${response.status}` });
    const reply = data?.message?.content?.trim();
    if (!reply) return sendJson(res, 502, { error: 'Empty response from Ollama.' });
    return sendJson(res, 200, { reply, model: OLLAMA_MODEL });
  } catch (e) {
    return sendJson(res, 502, { error: e.name === 'AbortError' ? 'Ollama timed out.' : `Cannot reach Ollama at ${OLLAMA_URL}.` });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://x').pathname;
  if (pathname === '/api/ping') return sendJson(res, 200, { app: 'gesture-presenter', pid: process.pid, model: OLLAMA_MODEL, version: APP_VERSION });
  if (pathname === '/api/version') {
    return sendJson(res, 200, {
      appVersion: APP_VERSION,
      latestVersion: adminData.latestVersion,
      updateAvailable: adminData.latestVersion !== APP_VERSION,
      updateUrl: adminData.updateUrl,
      releaseNotes: adminData.releaseNotes,
      announcement: adminData.announcement,
    });
  }
  if (pathname === '/api/health') {
    checkOllamaHealth().then((ollama) => sendJson(res, 200, { ok: ollama.reachable && ollama.installed, ollama }));
    return;
  }
  if (pathname === '/api/model' && req.method === 'POST') return handleModelChange(req, res);
  if (pathname === '/api/chat' && req.method === 'POST') return handleChat(req, res);
  if (pathname === '/api/diagram' && req.method === 'POST') return handleDiagram(req, res);
  if (pathname === '/api/admin/overview' && req.method === 'GET') return handleAdminOverview(res);
  if (pathname === '/api/admin/settings' && req.method === 'POST') return handleAdminSettings(req, res);
  if (pathname === '/api/admin/logins' && (req.method === 'POST' || req.method === 'DELETE')) return handleAdminLogins(req, res);
  if (pathname === '/api/admin/downloads' && (req.method === 'POST' || req.method === 'DELETE')) return handleAdminDownloads(req, res);
  if (pathname === '/api/admin/export' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="handflow-admin-backup.json"',
      'Cache-Control': 'no-store',
    });
    return res.end(JSON.stringify(adminData, null, 2));
  }
  if (req.method === 'GET') return serveStatic(req, res);
  res.writeHead(405);
  res.end();
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Close the other copy of the app, or start with another PORT.` : e.message);
  if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(1);
});

/** Pre-loads the model into memory so the first search does not wait for model loading. */
function warmOllama() {
  fetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: OLLAMA_MODEL, prompt: '', keep_alive: '30m', stream: false }),
  }).catch(() => {});
}

export const ready = loadAdminData().then(() => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', () => {
    server.removeListener('error', reject);
    console.log(`HandFlow is running. Open http://localhost:${PORT}`);
    console.log(`Admin Dashboard: http://localhost:${PORT}/admin`);
    console.log(`Diagram generation uses Ollama at ${OLLAMA_URL} with model ${OLLAMA_MODEL}.`);
    warmOllama();
    resolve({ port: PORT, url: `http://localhost:${PORT}`, model: OLLAMA_MODEL });
  });
}));

export { server, checkOllamaHealth, getModel, setModel };
