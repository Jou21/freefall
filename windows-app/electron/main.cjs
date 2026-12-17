const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  clipboard,
  globalShortcut,
  screen,
  safeStorage,
  shell,
  nativeImage,
  session,
  desktopCapturer,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const { execFile, spawn } = require("node:child_process");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(os.homedir(), ".freefall");
const CONFIG_PATH = path.join(DATA_DIR, "config.json");
const KEYS_PATH = path.join(DATA_DIR, "keys.enc.json");
const MEMORY_PATH = path.join(DATA_DIR, "memory.json");
const NOTES_PATH = path.join(DATA_DIR, "app_notes.json");
const LOG_PATH = path.join(DATA_DIR, "last_session.log");
const DIST_INDEX = path.join(__dirname, "..", "dist", "index.html");
const ICON_128 = path.join(__dirname, "..", "src-tauri", "icons", "128x128.png");
const ICON_32 = path.join(__dirname, "..", "src-tauri", "icons", "32x32.png");

const PROVIDERS = [
  { name: "OpenRouter", vendor: "openrouter", keyAccount: "OPENROUTER_API_KEY", defaultModel: "google/gemini-3-flash-preview", company: "OpenRouter", scripted: false },
  { name: "OpenAI", vendor: "openai", keyAccount: "OPENAI_API_KEY", defaultModel: "gpt-6-luna", company: "OpenAI", scripted: false },
  { name: "Anthropic", vendor: "anthropic", keyAccount: "ANTHROPIC_API_KEY", defaultModel: "claude-haiku-5-5", company: "Anthropic", scripted: false },
  { name: "Gemini", vendor: "gemini", keyAccount: "GEMINI_API_KEY", defaultModel: "gemini-3.1-flash-lite", company: "Google", scripted: false },
  { name: "DeepSeek", vendor: "deepseek", keyAccount: "DEEPSEEK_API_KEY", defaultModel: "deepseek-flash", company: "DeepSeek", scripted: false },
  { name: "Local", vendor: "ollama", keyAccount: null, defaultModel: "qwen2.5vl:7b", company: null, scripted: false },
  { name: "ChatGPT plan", vendor: "chatgpt", keyAccount: null, defaultModel: "default", company: "OpenAI", scripted: false },
  { name: "Demo", vendor: "fake", keyAccount: null, defaultModel: "demo", company: null, scripted: true },
];

const ALL_KEY_ACCOUNTS = [
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "DEEPSEEK_API_KEY",
];

const DEFAULT_CONFIG = {
  onboarded: false,
  onboardingResumeStep: null,
  provider: "Gemini",
  model: "gemini-3.1-flash-lite",
  brainUrl: "ws://127.0.0.1:8765/v1/session",
  autoStartBrain: true,
  useChatgptPlan: false,
  mode: "dry-run",
  speed: 0.5,
  showBuddy: true,
  followCursor: true,
  drawingOn: true,
  drawingsVisible: true,
  cursorSpeed: "normal",
  confirmRisky: false,
  countdownS: 5,
  driveConsent: true,
  pointerTolerance: "normal",
  captureMode: "screen",
  privateApp: "",
  letModelSeeFreefall: false,
  acceptedRecipients: [],
  legacyDisclosureAccepted: false,
  shortcuts: {
    talk: "Ctrl+Space",
    open: "Ctrl+Shift+Space",
    stop: null,
  },
  microphoneId: null,
  voiceLocal: false,
  voiceLanguage: "en",
  speechModel: "",
  voiceOn: false,
  voiceEngine: "system",
  voiceName: "",
  voiceRate: 0.5,
  memoryEnabled: true,
  updateDaily: true,
  liveProvider: "gemini-live:gemini-2.5-flash-native-audio-preview-12-2025",
  localBaseUrl: null,
};

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function logSession(msg) {
  try {
    ensureDir();
    fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] ${msg}\n`, "utf8");
  } catch {}
}

function redactCmdForLog(line) {
  const s = String(line || "").trim();
  const m = s.match(/^type(?:\s+#\d+)?\s+(.*)$/i);
  if (m) {
    return `type <${m[1].length} chars>`;
  }
  return s;
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDir();
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function readKeysMap() {
  return readJson(KEYS_PATH, {});
}

function saveKeyEncrypted(account, value) {
  const map = readKeysMap();
  if (safeStorage.isEncryptionAvailable()) {
    map[account] = { enc: safeStorage.encryptString(value).toString("base64") };
  } else {
    map[account] = { b64: Buffer.from(value, "utf8").toString("base64") };
  }
  writeJson(KEYS_PATH, map);
  try {
    fs.chmodSync(KEYS_PATH, 0o600);
  } catch {}
}

function readKeyEncrypted(account) {
  const entry = readKeysMap()[account];
  if (!entry) return null;
  try {
    if (entry.enc && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(entry.enc, "base64"));
    }
    if (entry.b64) {
      return Buffer.from(entry.b64, "base64").toString("utf8");
    }
  } catch {
    return null;
  }
  return null;
}

function deleteKeyEncrypted(account) {
  const map = readKeysMap();
  delete map[account];
  writeJson(KEYS_PATH, map);
}

function listSavedKeys() {
  return Object.keys(readKeysMap());
}

const initialConfig = { ...DEFAULT_CONFIG, ...readJson(CONFIG_PATH, {}) };

const runtime = {
  config: initialConfig,
  permissions: {
    microphone: true,
    screen: true,
    accessibility: true,
    microphoneDetail: null,
  },
  status: "off",
  brainNote: null,
  live: false,
  liveDetail: null,
  listening: false,
  chatgptSignIn: "unchecked",
  launchAtLogin: false,
  currentTask: null,
  allTasks: [],
  answer: null,
  answerIsProblem: false,
  demo: {
    running: false,
    instant: false,
    plannedSteps: 0,
    summary: "",
    error: null,
  },
  overlay: {
    visible: Boolean(initialConfig.showBuddy),
    buddyState: "idle",
    label: "",
    x: 960,
    y: 540,
    micLevel: 0,
    listening: false,
    transcript: null,
    bubble: null,
    confirm: null,
    answerCard: null,
    ink: [],
  },
  updateNote: null,
};

const windows = new Map();
let tray = null;
let overlayInteractiveRects = [];
let overlayMouseIgnored = true;
let overlayHitTimer = null;

// Real brain + WebSocket session state
let brainProc = null;
let brainPort = null;
let brainSignature = null;
let wsConn = null;
let wsSessionId = null;
let connectPromise = null;
let connectSignature = null;
let wsStartedAtMs = Date.now();
let wsEventCounter = 0;
let mediaSeq = 0;
let frameTimer = null;
let confirmTimer = null;
let idleResetTimer = null;
let bubbleTimer = null;
let demoPending = false;
let pendingFramePromise = null;
let lastTalkShortcutAt = 0;
const frameMappings = new Map();
let latestFrameMapping = null;
let holdDropUntil = 0;
let lastSentJpeg = null;
let lastSentMini = null;
let x11ActInProgress = false;
let batchTaskDoneResolve = null;

function startListening() {
  stopSpeaking();
  if (runtime.live || runtime.listening) return;
  runtime.listening = true;
  runtime.overlay.listening = true;
  runtime.overlay.bubble = null;
  runtime.overlay.buddyState = "listening";
  runtime.overlay.label = "Listening";
  runtime.overlay.transcript = "";
  ensureBrainConnected().catch(() => {});
  broadcastState();
}

function stopListening() {
  if (!runtime.listening || runtime.live) return;
  runtime.listening = false;
  runtime.overlay.listening = false;
  runtime.overlay.transcript = null;
  if (runtime.overlay.buddyState === "listening") {
    runtime.overlay.buddyState = "idle";
    runtime.overlay.label = "";
  }
  broadcastState();
}

function currentProviderObj() {
  return PROVIDERS.find((x) => x.name === runtime.config.provider) || PROVIDERS[3];
}

function providerSpec() {
  const p = currentProviderObj();
  const model = (runtime.config.model || "").trim() || p.defaultModel;
  return `${p.vendor}:${model}`;
}

function deciderSpec() {
  const p = currentProviderObj();
  if (p.scripted || p.vendor === "chatgpt" || p.vendor === "ollama") return "local";
  if (p.keyAccount && !readKeyEncrypted(p.keyAccount)) return "local";
  const spec = providerSpec();
  if (p.vendor === "openrouter" && spec.includes("lite")) {
    return "structured:openrouter:google/gemini-3-flash-preview";
  }
  return `structured:${spec}`;
}

function effectiveMode() {
  const p = currentProviderObj();
  if (p.scripted) return runtime.config.mode === "guide" ? "guide" : "dry-run";
  if (runtime.config.mode === "drive" && !runtime.config.driveConsent) return "background";
  return runtime.config.mode;
}

function computeDisclosure() {
  const p = currentProviderObj();
  const saved = listSavedKeys();
  const recs = [];
  if (p.company && !p.scripted) recs.push(p.company);
  if (saved.includes("OPENAI_API_KEY") && !runtime.config.voiceLocal && !p.scripted) {
    if (!recs.includes("OpenAI")) recs.push("OpenAI");
  }
  const listStr =
    recs.length <= 1
      ? recs[0] || ""
      : recs.length === 2
      ? `${recs[0]} and ${recs[1]}`
      : `${recs.slice(0, -1).join(", ")}, and ${recs[recs.length - 1]}`;
  const scope =
    runtime.config.captureMode === "app"
      ? `only ${runtime.config.privateApp || "your chosen app"}'s windows, your voice and its text`
      : "your screen, your voice and the text of the app you are using";
  const disclosureText = recs.length
    ? `Freefall sends ${scope} to ${listStr}, while it is running.`
    : `Freefall keeps ${scope} on this PC. Nothing is sent over the network.`;
  const sendingText = recs.length
    ? `${runtime.config.captureMode === "app" ? `Sending ${runtime.config.privateApp || "app"}` : "Sending whole screen"} to ${listStr}`
    : "Keeping data on this PC only";
  const disclosureAccepted =
    runtime.config.legacyDisclosureAccepted &&
    recs.every((r) => runtime.config.acceptedRecipients.includes(r));
  const added = recs.filter((r) => !runtime.config.acceptedRecipients.includes(r));
  const disclosureNewLine =
    added.length && runtime.config.acceptedRecipients.length
      ? `You switched to ${added.join(", ")}, which was not in your previous agreement.`
      : null;

  return {
    recipients: recs,
    disclosureText,
    sendingText,
    disclosureAccepted,
    disclosureNewLine,
  };
}

function getSnapshot() {
  const d = computeDisclosure();
  return {
    version: "0.2.0",
    config: runtime.config,
    permissions: runtime.permissions,
    status: runtime.status,
    brainNote: runtime.brainNote,
    live: runtime.live,
    liveDetail: runtime.liveDetail,
    listening: runtime.listening,
    savedKeys: listSavedKeys(),
    disclosureAccepted: d.disclosureAccepted,
    disclosureText: d.disclosureText,
    disclosureNewLine: d.disclosureNewLine,
    sendingText: d.sendingText,
    recipients: d.recipients,
    chatgptSignIn: runtime.chatgptSignIn,
    launchAtLogin: runtime.launchAtLogin,
    currentTask: runtime.currentTask,
    recentTasks: runtime.allTasks.slice(0, 4),
    allTasks: runtime.allTasks,
    answer: runtime.answer,
    answerIsProblem: runtime.answerIsProblem,
    demo: runtime.demo,
    overlay: runtime.overlay,
    updateNote: runtime.updateNote,
  };
}

function broadcastState() {
  const snap = getSnapshot();
  for (const win of windows.values()) {
    if (!win.isDestroyed()) {
      win.webContents.send("state:changed", snap);
    }
  }
  syncOverlayInteractivity();
}

function syncOverlayInteractivity() {
  const ov = windows.get("overlay");
  if (!ov || ov.isDestroyed()) return;
  if (overlayInteractiveRects.length === 0 && !overlayMouseIgnored) {
    overlayMouseIgnored = true;
    ov.setIgnoreMouseEvents(true, { forward: true });
  }
}

function stopSpeaking() {
  const ov = windows.get("overlay");
  if (ov && !ov.isDestroyed()) {
    ov.webContents.send("speech:stop");
  }
}

function showBubbleAndMaybeSpeak(txt, forceSpeak = false) {
  const clean = (txt || "").trim();
  if (!clean) return;
  runtime.overlay.transcript = null;
  runtime.overlay.bubble = clean;
  if (bubbleTimer) clearTimeout(bubbleTimer);
  const ttl = Math.max(6000, Math.min(14000, clean.length * 70));
  bubbleTimer = setTimeout(() => {
    bubbleTimer = null;
    if (runtime.overlay.bubble === clean) {
      runtime.overlay.bubble = null;
      broadcastState();
    }
  }, ttl);

  if (forceSpeak || runtime.config.voiceOn) {
    const ov = windows.get("overlay");
    if (ov && !ov.isDestroyed()) {
      const rate = 0.75 + Number(runtime.config.voiceRate ?? 0.5) * 0.75;
      ov.webContents.send("speech:speak", {
        text: clean,
        rate,
        lang: runtime.config.voiceLanguage || "",
        voiceName: runtime.config.voiceName || "",
      });
    }
  }
}

function updateOverlayCursorPassThrough() {
  const ov = windows.get("overlay");
  if (!ov || ov.isDestroyed()) return;
  if (x11ActInProgress) {
    if (!overlayMouseIgnored) {
      overlayMouseIgnored = true;
      ov.setIgnoreMouseEvents(true, { forward: true });
    }
    return;
  }
  const pt = screen.getCursorScreenPoint();
  const b = ov.getBounds();
  const lx = pt.x - b.x;
  const ly = pt.y - b.y;

  if (
    runtime.overlay.visible &&
    runtime.config.followCursor &&
    Date.now() >= holdDropUntil &&
    !runtime.currentTask &&
    !runtime.overlay.confirm &&
    runtime.overlay.buddyState !== "working" &&
    runtime.overlay.buddyState !== "waiting"
  ) {
    const nx = Math.round(Math.max(16, Math.min(b.width - 64, lx + 24)));
    const ny = Math.round(Math.max(16, Math.min(b.height - 64, ly + 20)));
    if (Math.hypot(nx - runtime.overlay.x, ny - runtime.overlay.y) >= 2) {
      runtime.overlay.x = nx;
      runtime.overlay.y = ny;
      ov.webContents.send("state:changed", getSnapshot());
    }
  }

  if (overlayInteractiveRects.length === 0) {
    if (!overlayMouseIgnored) {
      overlayMouseIgnored = true;
      ov.setIgnoreMouseEvents(true, { forward: true });
    }
    return;
  }
  const inside = overlayInteractiveRects.some(
    (r) => lx >= r.x && lx <= r.x + r.width && ly >= r.y && ly <= r.y + r.height
  );
  const shouldIgnore = !inside;
  if (shouldIgnore !== overlayMouseIgnored) {
    overlayMouseIgnored = shouldIgnore;
    ov.setIgnoreMouseEvents(shouldIgnore, { forward: true });
  }
}

// ------------------------------------------------------------------ Brain & WebSocket Client

function findBrainPython() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(REPO_ROOT, ".venv", "Scripts", "python.exe"),
          path.join(REPO_ROOT, "brain", "python", "python.exe"),
        ]
      : [
          path.join(REPO_ROOT, ".venv", "bin", "python"),
          path.join(REPO_ROOT, ".venv", "bin", "python3"),
        ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: "127.0.0.1", port });
    sock.setTimeout(300);
    sock.on("connect", () => {
      sock.destroy();
      resolve(true);
    });
    sock.on("timeout", () => {
      sock.destroy();
      resolve(false);
    });
    sock.on("error", () => {
      sock.destroy();
      resolve(false);
    });
  });
}

async function pickFreePort(preferred = 8765) {
  for (let p = preferred; p < preferred + 20; p++) {
    if (!(await isPortOpen(p))) return p;
  }
  return preferred;
}

function stopManagedBrain() {
  lastSentJpeg = null;
  lastSentMini = null;
  connectPromise = null;
  connectSignature = null;
  if (frameTimer) {
    clearInterval(frameTimer);
    frameTimer = null;
  }
  if (wsConn) {
    try {
      wsConn.close();
    } catch {}
    wsConn = null;
    wsSessionId = null;
  }
  if (brainProc) {
    try {
      brainProc.stdin?.end();
      brainProc.kill();
    } catch {}
    brainProc = null;
    brainPort = null;
    brainSignature = null;
  }
}

function fitSize(width, height, maxEdge = 1440) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const long = Math.max(w, h);
  if (long <= maxEdge) return { width: w, height: h };
  const s = maxEdge / long;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function getFrameMapping(frameSeq) {
  return (frameSeq != null && frameMappings.get(frameSeq)) || latestFrameMapping;
}

function mapFramePoint(px, py, frameSeq) {
  const m = getFrameMapping(frameSeq);
  if (!m) return { x: Number(px), y: Number(py) };
  const cx = Math.min(Math.max(Number(px), 0), m.shotW - 1);
  const cy = Math.min(Math.max(Number(py), 0), m.shotH - 1);
  return {
    x: Math.round((m.originX + (cx + 0.5) * (m.widthPt / m.shotW)) * 10) / 10,
    y: Math.round((m.originY + (cy + 0.5) * (m.heightPt / m.shotH)) * 10) / 10,
  };
}

function mapFrameSize(w, h, frameSeq) {
  const m = getFrameMapping(frameSeq);
  if (!m) return { width: Number(w), height: Number(h) };
  return {
    width: Math.round(Number(w) * (m.widthPt / m.shotW) * 10) / 10,
    height: Math.round(Number(h) * (m.heightPt / m.shotH) * 10) / 10,
  };
}

function toOverlayLocal(gx, gy) {
  const ov = windows.get("overlay");
  if (!ov || ov.isDestroyed()) return { x: gx, y: gy };
  const b = ov.getBounds();
  return { x: gx - b.x, y: gy - b.y };
}

function runX11Command(line, frameSeq) {
  return new Promise((resolve) => {
    const py = findBrainPython() || "python3";
    const script = path.join(__dirname, "x11_act.py");
    const m = getFrameMapping(frameSeq);
    const sf = m?.scaleFactor || 1;
    const payload = JSON.stringify({
      line,
      shot_w: m?.shotW || 1440,
      shot_h: m?.shotH || 810,
      origin_x: (m?.originX || 0) * sf,
      origin_y: (m?.originY || 0) * sf,
      width_px: (m?.widthPt || 1440) * sf,
      height_px: (m?.heightPt || 810) * sf,
    });
    const child = spawn(py, [script], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d.toString("utf8"); });
    child.stderr.on("data", (d) => { err += d.toString("utf8"); });
    child.on("close", (code) => {
      try {
        const parsed = JSON.parse(out.trim() || "{}");
        if (typeof parsed.ok === "boolean") {
          resolve(parsed);
          return;
        }
      } catch {}
      resolve({ ok: code === 0, error: err.trim() || (code === 0 ? null : `Exit ${code}`) });
    });
    child.stdin.write(payload);
    child.stdin.end();
  });
}

function computeBrainSignature() {
  const keysSig = ALL_KEY_ACCOUNTS.map((a) => `${a}:${Boolean(readKeyEncrypted(a))}`).join(",");
  return `${providerSpec()}|${deciderSpec()}|${runtime.config.voiceLocal}|${runtime.config.voiceLanguage}|${runtime.config.speechModel}|${Boolean(runtime.config.driveConsent)}|${Boolean(runtime.config.confirmRisky)}|${keysSig}`;
}

async function ensureBrainConnected() {
  const sig = computeBrainSignature();
  if (wsConn && wsConn.readyState === 1 && wsSessionId && brainSignature === sig) {
    return;
  }
  if (connectPromise && connectSignature === sig) {
    return connectPromise;
  }
  if (brainSignature && brainSignature !== sig) {
    stopManagedBrain();
  }

  const run = (async () => {
    runtime.status = "connecting";
    runtime.brainNote = "Starting Freefall brain...";
    broadcastState();

    if (!brainProc) {
      const py = findBrainPython();
      if (!py) {
        runtime.status = "unreachable";
        runtime.brainNote = "Python brain (.venv) not found. Run `make venv` in the repo root.";
        broadcastState();
        throw new Error(runtime.brainNote);
      }

      const port = await pickFreePort(8765);
      const args = [
        "-u",
        "-I",
        "-B",
        "-m",
        "freefall.cli",
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--provider",
        providerSpec(),
        "--decider",
        deciderSpec(),
      ];
      if (runtime.config.voiceLanguage) {
        args.push("--stt-language", runtime.config.voiceLanguage);
      }
      if (runtime.config.speechModel) {
        args.push("--stt", runtime.config.speechModel);
      } else if (runtime.config.voiceLocal) {
        args.push("--stt", "whisper-local");
      } else if (readKeyEncrypted("GEMINI_API_KEY") && currentProviderObj().vendor === "gemini") {
        args.push("--stt", "gemini:gemini-2.5-flash");
      } else if (readKeyEncrypted("OPENAI_API_KEY")) {
        args.push("--stt", "openai:gpt-4o-mini-transcribe");
      } else if (readKeyEncrypted("DEEPSEEK_API_KEY") && currentProviderObj().vendor === "deepseek") {
        args.push("--stt", "deepseek:asr");
      }

      const childEnv = {
        ...process.env,
        FREEFALL_EXIT_WITH_APP: "1",
        FREEFALL_CONFIRMATIONS: runtime.config.confirmRisky ? "1" : "0",
        PYTHONPATH: path.join(REPO_ROOT, "src"),
      };
      if (runtime.config.driveConsent) {
        childEnv.FREEFALL_DRIVE_ALLOWED = "1";
      }
      delete childEnv.FREEFALL_OWNER_TOKEN;
      for (const acc of ALL_KEY_ACCOUNTS) {
        const val = readKeyEncrypted(acc);
        if (val) childEnv[acc] = val;
      }

      const logs = [];
      const child = spawn(py, args, {
        cwd: REPO_ROOT,
        env: childEnv,
        stdio: ["pipe", "pipe", "pipe"],
      });
      brainProc = child;
      brainPort = port;
      brainSignature = sig;

      const handleLog = (chunk) => {
        for (const raw of chunk.toString("utf8").split("\n")) {
          const line = raw.trim();
          if (!line) continue;
          logs.push(line);
          if (logs.length > 60) logs.shift();
          if (/step_done|decide|refused|No visible|error|failed|stuck|unverified|early|repeat|not done|blocked/i.test(line)) {
            logSession(`brain: ${line.slice(0, 220)}`);
          }
        }
      };
      child.stdout.on("data", handleLog);
      child.stderr.on("data", handleLog);
      child.on("exit", (code) => {
        if (brainProc === child) {
          brainProc = null;
          brainPort = null;
          brainSignature = null;
          wsConn = null;
          wsSessionId = null;
          runtime.status = "unreachable";
          runtime.brainNote = logs.length
            ? `Brain exited (${code}): ${logs.slice(-2).join(" | ")}`
            : `Brain exited (${code}).`;
          broadcastState();
        }
      });

      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline) {
        if (!brainProc) {
          throw new Error(runtime.brainNote || "Brain exited before listening.");
        }
        if (await isPortOpen(port)) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      if (!(await isPortOpen(port))) {
        stopManagedBrain();
        runtime.status = "unreachable";
        runtime.brainNote = "Brain did not listen in time.";
        broadcastState();
        throw new Error(runtime.brainNote);
      }
    }

    await openWsSession(`ws://127.0.0.1:${brainPort}/v1/session`);
  })();
  connectPromise = run;
  connectSignature = sig;
  try {
    return await run;
  } finally {
    if (connectPromise === run) {
      connectPromise = null;
      connectSignature = null;
    }
  }
}

function sendWire(type, data) {
  if (!wsConn || wsConn.readyState !== 1) return;
  wsEventCounter += 1;
  const ts = (Date.now() - wsStartedAtMs) / 1000;
  const env = {
    type,
    id: `evt_${wsEventCounter.toString(16).padStart(16, "0")}`,
    session: wsSessionId,
    ts,
    data,
  };
  wsConn.send(JSON.stringify(env));
}

function sendMediaFrame(kind, payloadBuf) {
  if (!wsConn || wsConn.readyState !== 1) return 0;
  mediaSeq += 1;
  const seq = mediaSeq;
  const ts = (Date.now() - wsStartedAtMs) / 1000;
  const header = Buffer.alloc(13);
  header.writeUInt8(kind, 0);
  header.writeDoubleBE(ts, 1);
  header.writeUInt32BE(seq, 9);
  wsConn.send(Buffer.concat([header, payloadBuf]));
  return seq;
}

const INPUT_VERBS = new Set([
  "move",
  "click",
  "double",
  "drag",
  "scroll",
  "type",
  "press",
  "hold",
  "release",
  "wait",
  "open",
]);

function isInputVerb(line) {
  const tok = String(line || "").trim().split(/\s+/)[0]?.toLowerCase() || "";
  return INPUT_VERBS.has(tok);
}

function sizeDiffPct(a, b) {
  if (!a || !b) return 1;
  return Math.abs(a.length - b.length) / Math.max(1, a.length);
}

function changedPixels(a, b) {
  if (!a || !b || a.length !== b.length) return 999999;
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d =
      Math.abs(a[i] - b[i]) +
      Math.abs(a[i + 1] - b[i + 1]) +
      Math.abs(a[i + 2] - b[i + 2]);
    if (d > 28) diff += 1;
  }
  return diff;
}

async function grabScreenJpeg() {
  const primary = screen.getPrimaryDisplay();
  const targetSize = fitSize(primary.size.width, primary.size.height, 1440);
  const sources = await Promise.race([
    desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: targetSize,
    }),
    new Promise((resolve) => setTimeout(() => resolve([]), 2500)),
  ]);
  const src = sources[0];
  if (!src) return null;
  const capturedTs = (Date.now() - wsStartedAtMs) / 1000;
  const size = src.thumbnail.getSize();
  const jpeg = src.thumbnail.toJPEG(75);
  if (!jpeg || jpeg.length === 0) return null;
  const mini = src.thumbnail.resize({ width: 120, height: 68 }).toBitmap();
  return { jpeg, mini, size, primary, capturedTs };
}

function sendCapturedFrame(cap) {
  if (!cap || !wsConn || wsConn.readyState !== 1) return false;
  const diffPx = lastSentMini && cap.mini ? changedPixels(lastSentMini, cap.mini) : 999999;
  let payloadJpeg;
  if (lastSentJpeg && diffPx <= 18) {
    payloadJpeg = lastSentJpeg;
  } else {
    payloadJpeg = cap.jpeg;
    lastSentJpeg = cap.jpeg;
    lastSentMini = cap.mini || null;
  }
  const seq = sendMediaFrame(1, payloadJpeg);
  const mapping = {
    shotW: cap.size.width,
    shotH: cap.size.height,
    originX: cap.primary.bounds.x || 0,
    originY: cap.primary.bounds.y || 0,
    widthPt: cap.primary.size.width,
    heightPt: cap.primary.size.height,
    scaleFactor: cap.primary.scaleFactor || 1,
  };
  frameMappings.set(seq, mapping);
  if (frameMappings.size > 64) {
    const oldest = frameMappings.keys().next().value;
    frameMappings.delete(oldest);
  }
  latestFrameMapping = mapping;

  sendWire("media.frame.meta", {
    seq,
    width: cap.size.width,
    height: cap.size.height,
    display: 1,
    scale: cap.primary.scaleFactor || 1,
    captured: cap.capturedTs,
  });
  return true;
}

async function captureAndSendFrame(force = false) {
  if (!wsConn || wsConn.readyState !== 1) return false;
  if (pendingFramePromise) {
    if (!force) return false;
    await pendingFramePromise.catch(() => {});
    if (!wsConn || wsConn.readyState !== 1) return false;
  }
  const run = (async () => {
    try {
      const cap = await grabScreenJpeg();
      if (!cap) return false;
      if (!force && lastSentJpeg && cap.jpeg.equals(lastSentJpeg)) return false;
      return sendCapturedFrame(cap);
    } catch (err) {
      console.error("captureAndSendFrame failed:", err);
      return false;
    }
  })();
  pendingFramePromise = run;
  try {
    return await run;
  } finally {
    if (pendingFramePromise === run) pendingFramePromise = null;
  }
}

function openWsSession(url) {
  if (wsConn) {
    try {
      wsConn.close();
    } catch {}
    wsConn = null;
    wsSessionId = null;
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    wsConn = ws;
    wsStartedAtMs = Date.now();
    wsSessionId = null;

    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for session.created"));
    }, 8000);

    ws.onopen = () => {
      if (wsConn !== ws) return;
      const primary = screen.getPrimaryDisplay();
      const mode = effectiveMode();
      const plat =
        process.platform === "win32"
          ? "windows"
          : process.platform === "darwin"
          ? "macos"
          : "linux";
      sendWire("session.create", {
        client: `freefall-${plat}/0.2`,
        displays: [
          {
            id: 1,
            width_pt: primary.size.width,
            height_pt: primary.size.height,
            scale: primary.scaleFactor || 1,
            origin: [primary.bounds.x || 0, primary.bounds.y || 0],
          },
        ],
        modes: ["dry-run", "guide", "background", "drive"],
        mode,
        input_backend: mode === "dry-run" || mode === "guide" ? "dry-run" : "desktop",
        capture: runtime.config.captureMode,
        target_app: runtime.config.captureMode === "app" ? runtime.config.privateApp || null : null,
        drive_consent: mode === "drive" ? runtime.config.driveConsent : undefined,
        platform: plat,
        capabilities: [],
      });
    };

    ws.onmessage = (ev) => {
      if (wsConn !== ws) return;
      if (typeof ev.data !== "string") return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const d = msg.data || {};
      switch (msg.type) {
        case "session.created": {
          clearTimeout(timeout);
          wsSessionId = d.session;
          runtime.status = "connected";
          runtime.brainNote = null;
          logSession(`session.created provider=${d.provider || ""} decider=${d.decider || ""}`);
          if (frameTimer) clearInterval(frameTimer);
          frameTimer = setInterval(() => {
            if (runtime.live && !runtime.currentTask) void captureAndSendFrame();
          }, 900);
          broadcastState();
          resolve();
          break;
        }
        case "computer.label.updated": {
          const rawLabel = d.label || "";
          const micOpen = Boolean(runtime.listening || runtime.live);
          const label = !micOpen && rawLabel === "Listening" ? "Idle" : rawLabel;
          const map = {
            Listening: "listening",
            Thinking: "thinking",
            Working: "working",
            Paused: "paused",
            "Waiting for you": "waiting",
          };
          runtime.overlay.buddyState = map[label] || "idle";
          runtime.overlay.label = label === "Idle" ? "" : label;
          broadcastState();
          break;
        }
        case "live.transcript": {
          if (d.role === "user") {
            runtime.overlay.transcript = d.text || "";
          } else if (d.text) {
            runtime.answer = d.text;
            runtime.answerIsProblem = false;
            showBubbleAndMaybeSpeak(d.text);
          }
          broadcastState();
          break;
        }
        case "say": {
          const txt = d.text || "";
          runtime.answer = txt;
          runtime.answerIsProblem = false;
          showBubbleAndMaybeSpeak(txt);
          if (txt.length > 90 || txt.includes("\n")) {
            runtime.overlay.answerCard = txt;
          }
          if (demoPending) {
            runtime.demo = {
              running: false,
              instant: false,
              plannedSteps: Math.max(1, runtime.currentTask?.steps?.length || 1),
              summary: txt,
              error: null,
            };
            demoPending = false;
          }
          broadcastState();
          break;
        }
        case "ink.draw": {
          if (d.shape === "clear") {
            runtime.overlay.ink = [];
          } else if (d.params) {
            const p = d.params;
            const g = mapFramePoint(Number(p.x ?? 100), Number(p.y ?? 100), d.frame_seq);
            const local = toOverlayLocal(g.x, g.y);
            const sz = mapFrameSize(
              Number(p.w ?? p.width ?? (p.r != null ? Number(p.r) * 2 : 44)),
              Number(p.h ?? p.height ?? (p.r != null ? Number(p.r) * 2 : 44)),
              d.frame_seq
            );
            let endLocal = { x: null, y: null };
            if (p.x2 != null && p.y2 != null) {
              const g2 = mapFramePoint(Number(p.x2), Number(p.y2), d.frame_seq);
              endLocal = toOverlayLocal(g2.x, g2.y);
            }
            const inkId = `ink_${Date.now()}_${Math.random()}`;
            runtime.overlay.ink.push({
              id: inkId,
              shape: d.shape === "circle" ? "circle" : "rect",
              x: local.x,
              y: local.y,
              width: sz.width,
              height: sz.height,
              endX: endLocal.x,
              endY: endLocal.y,
              color: d.color || "#FF6233",
              text: p.text || null,
              stepNum: null,
            });
            const ttlMs = Number(d.ttl_ms) > 0 ? Number(d.ttl_ms) : 2500;
            setTimeout(() => {
              const prevLen = runtime.overlay.ink.length;
              runtime.overlay.ink = runtime.overlay.ink.filter((i) => i.id !== inkId);
              if (runtime.overlay.ink.length !== prevLen) broadcastState();
            }, ttlMs);
          }
          broadcastState();
          break;
        }
        case "confirm.request": {
          if (!runtime.config.confirmRisky) {
            sendWire("confirm.reply", { confirm_id: d.confirm_id, approved: true });
            break;
          }
          if (confirmTimer) clearInterval(confirmTimer);
          runtime.overlay.transcript = null;
          const cap = Math.max(1, Number(runtime.config.countdownS || 5));
          const asked = Number(d.countdown_s);
          const total = Number.isFinite(asked) && asked > 0 ? Math.min(asked, cap) : cap;
          const shownAt = Date.now();
          runtime.overlay.confirm = {
            id: d.confirm_id,
            summary: d.summary || "Confirm action",
            totalS: total,
            remainingS: total,
            shownAtMs: shownAt,
          };
          runtime.overlay.buddyState = "waiting";
          runtime.overlay.label = "Waiting for you";
          confirmTimer = setInterval(() => {
            if (!runtime.overlay.confirm) {
              clearInterval(confirmTimer);
              confirmTimer = null;
              return;
            }
            const rem = Math.max(0, total - (Date.now() - shownAt) / 1000);
            runtime.overlay.confirm.remainingS = rem;
            if (rem <= 0) {
              const cid = runtime.overlay.confirm.id;
              runtime.overlay.confirm = null;
              clearInterval(confirmTimer);
              confirmTimer = null;
              sendWire("confirm.reply", { confirm_id: cid, approved: false });
            }
            broadcastState();
          }, 250);
          broadcastState();
          break;
        }
        case "computer.commands": {
          void handleComputerCommands(d);
          break;
        }
        case "task.updated": {
          if (d.state === "active") {
            if (!runtime.currentTask) {
              runtime.currentTask = {
                id: String(d.task_id),
                title: d.title || "Task",
                mode: effectiveMode(),
                state: "active",
                landed: false,
                startedMs: Date.now(),
                durationS: 0,
                notes: [],
                steps: [],
              };
            } else {
              runtime.currentTask.id = String(d.task_id);
              runtime.currentTask.title = d.title || runtime.currentTask.title;
            }
          } else if (d.state === "done" || d.state === "stopped") {
            const notes = Array.isArray(d.notes) ? d.notes : d.notes ? [String(d.notes)] : [];
            logSession(`task.updated state=${d.state} title=${JSON.stringify(d.title || "")} notes=${JSON.stringify(notes)}`);
            const prev = runtime.currentTask;
            const finished = {
              id: String(d.task_id),
              title: d.title || prev?.title || "Task",
              mode: prev?.mode || effectiveMode(),
              state: d.state,
              landed: d.state === "done",
              startedMs: prev?.startedMs || Date.now(),
              durationS: prev ? (Date.now() - prev.startedMs) / 1000 : 0.5,
              notes,
              steps: prev?.steps || [],
            };
            runtime.currentTask = null;
            runtime.allTasks = [finished, ...runtime.allTasks];
            runtime.overlay.ink = [];
            runtime.overlay.buddyState = d.state === "done" ? "done" : "error";
            runtime.overlay.label = d.state === "done" ? "Done" : "Stopped";
            if (notes.length > 0 && !runtime.overlay.bubble) {
              runtime.answer = notes.join(" ");
              runtime.answerIsProblem = d.state === "stopped";
              showBubbleAndMaybeSpeak(notes[0]);
            } else {
              runtime.overlay.transcript = null;
            }
            if (demoPending) {
              runtime.demo = {
                running: false,
                instant: false,
                plannedSteps: finished.steps.length,
                summary:
                  notes[0] ||
                  `Planned ${finished.steps.length} step${finished.steps.length === 1 ? "" : "s"}. Nothing was clicked.`,
                error: d.state === "stopped" ? notes[0] || "Stopped" : null,
              };
              demoPending = false;
            }
            if (idleResetTimer) clearTimeout(idleResetTimer);
            idleResetTimer = setTimeout(() => {
              if (!runtime.currentTask) {
                if (runtime.live || runtime.listening) {
                  runtime.overlay.buddyState = "listening";
                  runtime.overlay.label = "Listening";
                } else {
                  runtime.overlay.buddyState = "idle";
                  runtime.overlay.label = "";
                }
                broadcastState();
              }
            }, 3500);
            if (batchTaskDoneResolve) {
              const resolveBatch = batchTaskDoneResolve;
              batchTaskDoneResolve = null;
              resolveBatch(finished);
            }
          }
          broadcastState();
          break;
        }
        case "error": {
          const text = d.message || d.code || "Brain error";
          logSession(`error code=${d.code || ""} message=${text}`);
          runtime.answer = text;
          runtime.answerIsProblem = true;
          runtime.overlay.buddyState = "error";
          runtime.overlay.label = text.slice(0, 40);
          if (demoPending) {
            runtime.demo = {
              running: false,
              instant: false,
              plannedSteps: 0,
              summary: "",
              error: text,
            };
            demoPending = false;
          }
          broadcastState();
          break;
        }
      }
    };

    ws.onerror = () => {
      clearTimeout(timeout);
      if (wsConn === ws) {
        runtime.status = "unreachable";
        runtime.brainNote = "Could not connect to Freefall brain WebSocket.";
        broadcastState();
      }
      reject(new Error("WebSocket connection failed"));
    };

    ws.onclose = () => {
      if (wsConn === ws) {
        wsConn = null;
        wsSessionId = null;
        if (runtime.status === "connected") {
          runtime.status = "off";
          broadcastState();
        }
      }
    };
  });
}

async function handleComputerCommands(d) {
  runtime.overlay.transcript = null;
  const cmds = d.cmds || [];
  const results = [];
  const beforeJpeg = lastSentJpeg;
  const beforeMini = lastSentMini;
  let ranDrive = false;
  for (const cmd of cmds) {
    const fSeq = cmd.frame_seq ?? cmd.seq ?? d.frame_seq;
    const circleId = `cmd_${cmd.cmd_id}`;
    logSession(`cmd id=${cmd.cmd_id} mode=${cmd.mode} line=${redactCmdForLog(cmd.line)} target=${JSON.stringify(cmd.target || null)}`);
    if (cmd.target && typeof cmd.target.x === "number" && typeof cmd.target.y === "number") {
      const g = mapFramePoint(cmd.target.x, cmd.target.y, fSeq);
      const local = toOverlayLocal(g.x, g.y);
      runtime.overlay.x = local.x;
      runtime.overlay.y = local.y;
      holdDropUntil = Date.now() + 2500;
      runtime.overlay.ink.push({
        id: circleId,
        shape: "circle",
        x: local.x - 18,
        y: local.y - 18,
        width: 36,
        height: 36,
        endX: null,
        endY: null,
        color: "#FF6233",
        text: null,
        stepNum: null,
      });
    }

    let ok = true;
    let error = null;
    let via = "dry-run";
    if (
      isInputVerb(cmd.line) &&
      cmd.mode === "drive" &&
      effectiveMode() === "drive" &&
      runtime.config.driveConsent &&
      process.platform === "linux"
    ) {
      ranDrive = true;
      const ov = windows.get("overlay");
      x11ActInProgress = true;
      try {
        if (ov && !ov.isDestroyed()) {
          overlayMouseIgnored = true;
          ov.setIgnoreMouseEvents(true, { forward: true });
        }
        await new Promise((r) => setTimeout(r, 15));
        const res = await runX11Command(cmd.line, fSeq);
        ok = Boolean(res.ok);
        error = res.error || null;
        via = "x11-xtest";
      } finally {
        x11ActInProgress = false;
        updateOverlayCursorPassThrough();
      }
      logSession(`cmd_done id=${cmd.cmd_id} ok=${ok} error=${error || "none"}`);
      setTimeout(() => {
        const prevLen = runtime.overlay.ink.length;
        runtime.overlay.ink = runtime.overlay.ink.filter((i) => i.id !== circleId);
        if (runtime.overlay.ink.length !== prevLen) broadcastState();
      }, 900);
    }

    const postedAt = (Date.now() - wsStartedAtMs) / 1000;
    if (runtime.currentTask) {
      runtime.currentTask.steps.push({
        id: cmd.cmd_id,
        line: cmd.line,
        text: cmd.line,
        status: ok ? "done" : "failed",
        ok,
        totalMs: 120,
        seeMs: 20,
        sendMs: 20,
        thinkMs: 60,
        actMs: 10,
        appMs: 5,
        checkMs: 5,
        waitedMs: null,
      });
    }
    const item = {
      cmd_id: cmd.cmd_id,
      ok,
      at: postedAt,
      observed: via === "dry-run" ? { via, planned: [cmd.line] } : { via },
    };
    if (!ok && error) item.error = error;
    results.push(item);
  }

  if (ranDrive) {
    const isNavOrSubmit = cmds.some((c) => {
      const line = String(c.line || "").toLowerCase();
      return (
        line.startsWith("click") ||
        line.startsWith("double") ||
        line.startsWith("open ") ||
        (line.startsWith("type ") && line.includes("\\n")) ||
        (line.startsWith("press ") && (line.includes("return") || line.includes("enter")))
      );
    });
    if (isNavOrSubmit) {
      if (pendingFramePromise) await pendingFramePromise.catch(() => {});
      await new Promise((r) => setTimeout(r, 600));
      const cap1 = await grabScreenJpeg().catch(() => null);
      await new Promise((r) => setTimeout(r, 550));
      const cap2 = await grabScreenJpeg().catch(() => null);
      let finalCap = cap2 || cap1;
      const d12 = cap1 && cap2 ? sizeDiffPct(cap1.jpeg, cap2.jpeg) : 0;
      const dBefore = beforeJpeg && cap2 ? sizeDiffPct(beforeJpeg, cap2.jpeg) : 1;
      if ((cap1 && cap2 && d12 > 0.015) || (beforeJpeg && cap2 && dBefore < 0.02) || (finalCap && finalCap.jpeg.length < 55000)) {
        await new Promise((r) => setTimeout(r, 900));
        const cap3 = await grabScreenJpeg().catch(() => null);
        if (cap3) finalCap = cap3;
      }
      if (finalCap && (finalCap.jpeg.length < 55000 || (cap2 && sizeDiffPct(cap2.jpeg, finalCap.jpeg) > 0.03))) {
        await new Promise((r) => setTimeout(r, 900));
        const cap4 = await grabScreenJpeg().catch(() => null);
        if (cap4) finalCap = cap4;
      }
      if (finalCap) {
        const dFinal = beforeJpeg ? sizeDiffPct(beforeJpeg, finalCap.jpeg) : 1;
        const diffPx = beforeMini && finalCap.mini ? changedPixels(beforeMini, finalCap.mini) : -1;
        logSession(`settle_nav d12=${d12.toFixed(4)} dFinal=${dFinal.toFixed(4)} diffPx=${diffPx} bytes=${finalCap.jpeg.length}`);
        sendCapturedFrame(finalCap);
      }
    } else {
      await new Promise((r) => setTimeout(r, 200));
      await captureAndSendFrame(true);
    }
  }

  sendWire("computer.command.results", { results });
  broadcastState();
}

// ------------------------------------------------------------------ Audio & STT

function pcm16ToWavBase64(pcmBuf, sampleRate) {
  const wavHeader = Buffer.alloc(44);
  const dataSize = pcmBuf.length;
  wavHeader.write("RIFF", 0);
  wavHeader.writeUInt32LE(36 + dataSize, 4);
  wavHeader.write("WAVE", 8);
  wavHeader.write("fmt ", 12);
  wavHeader.writeUInt32LE(16, 16); // PCM chunk size
  wavHeader.writeUInt16LE(1, 20); // PCM format
  wavHeader.writeUInt16LE(1, 22); // mono
  wavHeader.writeUInt32LE(sampleRate, 24);
  wavHeader.writeUInt32LE(sampleRate * 2, 28); // byte rate
  wavHeader.writeUInt16LE(2, 32); // block align
  wavHeader.writeUInt16LE(16, 34); // bits per sample
  wavHeader.write("data", 36);
  wavHeader.writeUInt32LE(dataSize, 40);
  return Buffer.concat([wavHeader, pcmBuf]).toString("base64");
}

async function transcribeWithOpenRouter(wavBase64) {
  const key = readKeyEncrypted("OPENROUTER_API_KEY");
  if (!key) throw new Error("OPENROUTER_API_KEY not saved");
  const configured = runtime.config.model || "";
  const sttModel =
    currentProviderObj().vendor === "openrouter" && configured.includes("gemini")
      ? configured
      : "google/gemini-2.5-flash";
  const lang = runtime.config.voiceLanguage || "";
  const prompt = lang
    ? `Transcribe this spoken user command verbatim (${lang}). Return only the exact words spoken, or an empty string if there is no speech.`
    : "Transcribe this spoken user command verbatim. Return only the exact words spoken, or an empty string if there is no speech.";

  const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: sttModel,
      temperature: 0,
      max_tokens: 200,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "input_audio", input_audio: { data: wavBase64, format: "wav" } },
          ],
        },
      ],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(`OpenRouter STT HTTP ${resp.status}: ${errText.slice(0, 140)}`);
  }
  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content;
  return (typeof content === "string" ? content : "").trim();
}

async function submitTextToBrain(text) {
  const d = computeDisclosure();
  if (!d.disclosureAccepted) {
    runtime.answer = "Accept What Freefall sends before running tasks.";
    runtime.answerIsProblem = true;
    broadcastState();
    return;
  }
  stopSpeaking();
  runtime.overlay.bubble = null;
  runtime.overlay.ink = runtime.overlay.ink.filter((i) => !String(i.id).startsWith("cmd_"));
  runtime.overlay.buddyState = "thinking";
  runtime.overlay.label = "Thinking";
  runtime.currentTask = {
    id: `task_${Date.now()}`,
    title: text,
    mode: effectiveMode(),
    state: "active",
    landed: false,
    startedMs: Date.now(),
    durationS: 0,
    notes: [],
    steps: [],
  };
  broadcastState();

  await ensureBrainConnected();
  await captureAndSendFrame(true);
  sendWire("input.text.append", { text });
}

async function handleAudioUtterance(pcmBase64, sampleRate) {
  const pcmBuf = Buffer.from(pcmBase64, "base64");
  if (pcmBuf.length < 2400) return;

  const d = computeDisclosure();
  if (!d.disclosureAccepted) {
    runtime.answer = "Accept What Freefall sends before speaking.";
    runtime.answerIsProblem = true;
    broadcastState();
    return;
  }

  stopSpeaking();
  runtime.overlay.bubble = null;
  runtime.overlay.ink = runtime.overlay.ink.filter((i) => !String(i.id).startsWith("cmd_"));
  runtime.overlay.buddyState = "thinking";
  runtime.overlay.label = "Transcribing...";
  broadcastState();

  try {
    const hasDirectStt =
      runtime.config.voiceLocal ||
      Boolean(runtime.config.speechModel) ||
      Boolean(readKeyEncrypted("OPENAI_API_KEY")) ||
      (currentProviderObj().vendor === "gemini" && Boolean(readKeyEncrypted("GEMINI_API_KEY"))) ||
      (currentProviderObj().vendor === "deepseek" && Boolean(readKeyEncrypted("DEEPSEEK_API_KEY")));

    if (hasDirectStt) {
      await ensureBrainConnected();
      await captureAndSendFrame(true);
      // Stream 24 kHz PCM16 chunks over binary MediaKind.AudioIn = 2
      const chunkBytes = 1920; // 40 ms @ 24 kHz mono
      for (let off = 0; off < pcmBuf.length; off += chunkBytes) {
        sendMediaFrame(2, pcmBuf.subarray(off, Math.min(pcmBuf.length, off + chunkBytes)));
      }
      sendWire("input.audio.end", {});
      return;
    }

    if (readKeyEncrypted("OPENROUTER_API_KEY")) {
      const wavB64 = pcm16ToWavBase64(pcmBuf, sampleRate || 24_000);
      const text = await transcribeWithOpenRouter(wavB64);
      if (!text) {
        runtime.overlay.buddyState = runtime.live ? "listening" : "idle";
        runtime.overlay.label = runtime.live ? "Listening" : "";
        runtime.overlay.transcript = null;
        broadcastState();
        return;
      }
      runtime.overlay.transcript = text;
      broadcastState();
      await submitTextToBrain(text);
      return;
    }

    throw new Error("Add an API key in Settings > Models so Freefall can transcribe your voice.");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    runtime.answer = msg;
    runtime.answerIsProblem = true;
    runtime.overlay.buddyState = "error";
    runtime.overlay.label = msg.slice(0, 40);
    broadcastState();
  }
}

// ------------------------------------------------------------------ Windows & Tray

function loadWindowUrl(win, kind) {
  win.loadFile(DIST_INDEX, { query: { window: kind } });
}

function openNamedWindow(kind) {
  const existing = windows.get(kind);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return existing;
  }

  const basePreload = path.join(__dirname, "preload.cjs");
  let opts;
  if (kind === "onboarding") {
    opts = {
      width: 540,
      height: 470,
      frame: false,
      transparent: true,
      resizable: false,
      center: true,
      icon: ICON_128,
      title: "Freefall Setup",
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else if (kind === "popover") {
    const area = screen.getPrimaryDisplay().workArea;
    opts = {
      width: 360,
      height: 560,
      x: Math.max(area.x + 16, area.x + area.width - 376),
      y: Math.max(area.y + 16, area.y + area.height - 580),
      frame: false,
      transparent: true,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      icon: ICON_128,
      title: "Freefall",
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else if (kind === "settings") {
    opts = {
      width: 700,
      height: 520,
      resizable: false,
      center: true,
      backgroundColor: "#1b1d23",
      autoHideMenuBar: true,
      icon: ICON_128,
      title: "Freefall Settings",
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else if (kind === "history") {
    opts = {
      width: 780,
      height: 520,
      resizable: false,
      center: true,
      backgroundColor: "#1b1d23",
      autoHideMenuBar: true,
      icon: ICON_128,
      title: "Freefall History",
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else if (kind === "disclosure") {
    opts = {
      width: 480,
      height: 260,
      resizable: false,
      center: true,
      backgroundColor: "#1b1d23",
      autoHideMenuBar: true,
      icon: ICON_128,
      title: "Before Freefall starts",
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else if (kind === "overlay") {
    const b = screen.getPrimaryDisplay().bounds;
    opts = {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      resizable: false,
      webPreferences: { preload: basePreload, contextIsolation: true, nodeIntegration: false },
    };
  } else {
    return null;
  }

  const win = new BrowserWindow(opts);
  windows.set(kind, win);
  loadWindowUrl(win, kind);

  if (kind === "overlay") {
    overlayMouseIgnored = true;
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, "floating");
    if (overlayHitTimer) clearInterval(overlayHitTimer);
    overlayHitTimer = setInterval(updateOverlayCursorPassThrough, 25);
  } else if (kind === "popover") {
    win.setAlwaysOnTop(true, "pop-up-menu");
    win.on("blur", () => {
      if (!win.isDestroyed()) win.hide();
    });
  } else if (kind === "settings" || kind === "history") {
    win.on("close", (e) => {
      if (!app.isQuitting) {
        e.preventDefault();
        win.hide();
      }
    });
  }

  win.on("closed", () => {
    windows.delete(kind);
    if (kind === "onboarding" && !runtime.config.onboarded && !tray) {
      app.quit();
    }
  });
  return win;
}

function togglePopover() {
  const existing = windows.get("popover");
  if (existing && !existing.isDestroyed() && existing.isVisible()) {
    existing.hide();
    return;
  }
  const win = openNamedWindow("popover");
  if (win) {
    win.show();
    win.focus();
  }
}

function setupTray() {
  if (tray) return;
  const img = nativeImage.createFromPath(ICON_32);
  tray = new Tray(img);
  tray.setToolTip("Freefall — Ctrl+Space to talk");
  const menu = Menu.buildFromTemplate([
    { label: "Open Freefall", click: () => openNamedWindow("popover") },
    {
      label: "Toggle Live Mode",
      click: () => {
        runtime.live = !runtime.live;
        runtime.liveDetail = runtime.live ? "Listening and watching" : null;
        runtime.listening = runtime.live;
        runtime.overlay.listening = runtime.live;
        runtime.overlay.buddyState = runtime.live ? "listening" : "idle";
        broadcastState();
      },
    },
    { label: "Settings...", click: () => openNamedWindow("settings") },
    { label: "History", click: () => openNamedWindow("history") },
    { label: "Run Onboarding", click: () => openNamedWindow("onboarding") },
    { type: "separator" },
    {
      label: "Quit Freefall",
      click: () => {
        app.isQuitting = true;
        stopManagedBrain();
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on("click", () => togglePopover());
}

function checkCodexCli() {
  return new Promise((resolve) => {
    const bin = process.platform === "win32" ? "codex.cmd" : "codex";
    execFile(bin, ["login", "status"], { timeout: 8000 }, (err, stdout, stderr) => {
      const txt = `${stdout || ""}\n${stderr || ""}`.toLowerCase();
      if (!err) {
        if (txt.includes("api key")) runtime.chatgptSignIn = "apiKey";
        else if (txt.includes("chatgpt") || txt.includes("logged in")) runtime.chatgptSignIn = "chatgpt";
        else runtime.chatgptSignIn = "unknown";
      } else if (err.code === "ENOENT") {
        runtime.chatgptSignIn = "missing";
      } else if (txt.includes("not logged in") || txt.includes("logged out")) {
        runtime.chatgptSignIn = "signedOut";
      } else {
        runtime.chatgptSignIn = "unknown";
      }
      broadcastState();
      resolve(getSnapshot());
    });
  });
}

function registerIpc() {
  ipcMain.handle("get_state", () => getSnapshot());

  ipcMain.handle("update_config", (_e, { patch }) => {
    const beforeMode = effectiveMode();
    const beforeConsent = Boolean(runtime.config.driveConsent);
    runtime.config = { ...runtime.config, ...patch };
    runtime.overlay.visible = Boolean(runtime.config.showBuddy);
    writeJson(CONFIG_PATH, runtime.config);
    if (brainProc && computeBrainSignature() !== brainSignature) {
      stopManagedBrain();
      runtime.status = "off";
    } else if (wsConn && (effectiveMode() !== beforeMode || Boolean(runtime.config.driveConsent) !== beforeConsent)) {
      try {
        wsConn.close();
      } catch {}
      wsConn = null;
      wsSessionId = null;
      ensureBrainConnected().catch(() => {});
    }
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("save_api_key", (_e, { account, value }) => {
    saveKeyEncrypted(account, value);
    if (brainProc && computeBrainSignature() !== brainSignature) {
      stopManagedBrain();
      runtime.status = "off";
    }
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("delete_api_key", (_e, { account }) => {
    deleteKeyEncrypted(account);
    if (brainProc && computeBrainSignature() !== brainSignature) {
      stopManagedBrain();
      runtime.status = "off";
    }
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("check_permissions", () => runtime.permissions);

  ipcMain.handle("open_settings_pane", (_e, { pane }) => {
    if (process.platform === "win32") {
      const uri =
        pane === "microphone"
          ? "ms-settings:privacy-microphone"
          : pane === "screen"
          ? "ms-settings:privacy-graphics"
          : "ms-settings:easeofaccess";
      void shell.openExternal(uri);
    } else {
      const target = pane === "microphone" ? "sound" : "privacy";
      spawn("gnome-control-center", [target], { detached: true, stdio: "ignore" }).unref();
    }
    runtime.permissions[pane] = true;
    broadcastState();
  });

  ipcMain.handle("list_running_apps", () => ["Firefox", "Chrome", "Terminal", "VS Code", "Files"]);
  ipcMain.handle("list_microphones", () => [{ id: "default", name: "System default microphone" }]);
  ipcMain.handle("list_system_voices", () => []);
  ipcMain.handle("check_codex_cli", () => checkCodexCli());

  ipcMain.handle("set_launch_at_login", (_e, { enabled }) => {
    runtime.launchAtLogin = Boolean(enabled);
    if (process.platform === "win32") {
      app.setLoginItemSettings({ openAtLogin: runtime.launchAtLogin });
    }
    broadcastState();
    return runtime.launchAtLogin;
  });

  ipcMain.handle("accept_disclosure", () => {
    const d = computeDisclosure();
    runtime.config.acceptedRecipients = [...d.recipients];
    runtime.config.legacyDisclosureAccepted = true;
    writeJson(CONFIG_PATH, runtime.config);
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("complete_onboarding", () => {
    runtime.config.onboarded = true;
    runtime.config.onboardingResumeStep = null;
    writeJson(CONFIG_PATH, runtime.config);
    const ob = windows.get("onboarding");
    if (ob && !ob.isDestroyed()) ob.close();
    openNamedWindow("popover");
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("open_window", (_e, { label }) => {
    openNamedWindow(label);
  });

  ipcMain.handle("close_window", (_e, { label }) => {
    const w = windows.get(label);
    if (w && !w.isDestroyed()) w.hide();
  });

  ipcMain.handle("resize_onboarding", (_e, { width, height }) => {
    const w = windows.get("onboarding");
    if (w && !w.isDestroyed()) {
      w.setSize(Math.round(width), Math.round(height));
    }
  });

  ipcMain.handle("ask_task", async (_e, { text }) => {
    try {
      await submitTextToBrain(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      runtime.answer = msg;
      runtime.answerIsProblem = true;
      runtime.overlay.buddyState = "error";
      runtime.overlay.label = msg.slice(0, 40);
      broadcastState();
    }
  });

  ipcMain.handle("stop_task", () => {
    if (runtime.currentTask) {
      sendWire("computer.input.nack", { scope: "stop" });
      sendWire("task.dismiss", { task_id: runtime.currentTask.id });
    }
    stopSpeaking();
    runtime.currentTask = null;
    runtime.listening = false;
    runtime.live = false;
    runtime.liveDetail = null;
    runtime.overlay.listening = false;
    runtime.overlay.transcript = null;
    runtime.overlay.confirm = null;
    runtime.overlay.bubble = null;
    runtime.overlay.ink = [];
    runtime.overlay.buddyState = "idle";
    runtime.overlay.label = "";
    broadcastState();
  });

  ipcMain.handle("run_dry_run", async () => {
    const d = computeDisclosure();
    if (!d.disclosureAccepted) {
      runtime.demo = {
        running: false,
        instant: false,
        plannedSteps: 0,
        summary: "",
        error: "Accept What Freefall sends first.",
      };
      broadcastState();
      return;
    }
    demoPending = true;
    runtime.demo = { running: true, instant: false, plannedSteps: 0, summary: "", error: null };
    broadcastState();
    try {
      await submitTextToBrain("Look at my screen and plan one safe dry-run step.");
    } catch (err) {
      demoPending = false;
      runtime.demo = {
        running: false,
        instant: false,
        plannedSteps: 0,
        summary: "",
        error: err instanceof Error ? err.message : String(err),
      };
      broadcastState();
    }
  });

  ipcMain.handle("run_instant_demo", () => {
    runtime.demo = {
      running: false,
      instant: true,
      plannedSteps: 1,
      summary: '“scroll down” ran instantly: no model, no key, no network. Dry run, so nothing moved.',
      error: null,
    };
    runtime.overlay.buddyState = "done";
    runtime.overlay.label = "Done";
    runtime.overlay.bubble = "Dry run: would scroll down here.";
    broadcastState();
  });

  ipcMain.handle("set_live", async (_e, { enabled }) => {
    runtime.live = Boolean(enabled);
    runtime.liveDetail = runtime.live ? "Listening and watching" : null;
    runtime.listening = runtime.live;
    runtime.overlay.listening = runtime.live;
    if (!runtime.live) runtime.overlay.transcript = null;
    runtime.overlay.buddyState = runtime.live ? "listening" : "idle";
    runtime.overlay.label = runtime.live ? "Listening" : "";
    if (runtime.live) {
      ensureBrainConnected().catch((err) => {
        runtime.brainNote = err instanceof Error ? err.message : String(err);
        broadcastState();
      });
    }
    broadcastState();
    return getSnapshot();
  });

  ipcMain.handle("start_listening", () => startListening());

  ipcMain.handle("stop_listening", () => stopListening());

  ipcMain.on("audio_level", (_e, { level }) => {
    runtime.overlay.micLevel = Number(level) || 0;
    const ov = windows.get("overlay");
    if (ov && !ov.isDestroyed()) {
      ov.webContents.send("state:changed", getSnapshot());
    }
  });

  ipcMain.handle("submit_audio_utterance", async (_e, { pcmBase64, sampleRate }) => {
    await handleAudioUtterance(pcmBase64, sampleRate);
  });

  ipcMain.handle("report_audio_error", (_e, { message }) => {
    runtime.listening = false;
    runtime.live = false;
    runtime.overlay.listening = false;
    runtime.answer = message;
    runtime.answerIsProblem = true;
    runtime.overlay.buddyState = "error";
    runtime.overlay.label = String(message).slice(0, 40);
    broadcastState();
  });

  ipcMain.handle("answer_confirm", (_e, { confirmId, approved }) => {
    if (confirmTimer) {
      clearInterval(confirmTimer);
      confirmTimer = null;
    }
    runtime.overlay.confirm = null;
    runtime.overlay.buddyState = approved ? "working" : "idle";
    runtime.overlay.label = approved ? "Working" : "";
    sendWire("confirm.reply", { confirm_id: confirmId, approved: Boolean(approved) });
    broadcastState();
  });

  ipcMain.on("overlay_rects", (_e, { rects }) => {
    overlayInteractiveRects = Array.isArray(rects) ? rects : [];
    updateOverlayCursorPassThrough();
  });

  ipcMain.handle("set_overlay_interactive", (_e, { interactive }) => {
    const ov = windows.get("overlay");
    if (ov && !ov.isDestroyed()) {
      const shouldIgnore = !interactive;
      overlayMouseIgnored = shouldIgnore;
      ov.setIgnoreMouseEvents(shouldIgnore, { forward: true });
    }
  });

  ipcMain.handle("clear_drawings", () => {
    runtime.overlay.ink = [];
    runtime.overlay.answerCard = null;
    broadcastState();
  });

  ipcMain.handle("get_memory", () => readJson(MEMORY_PATH, { preferences: [], tasks: [] }));
  ipcMain.handle("clear_memory", () => {
    writeJson(MEMORY_PATH, { preferences: [], tasks: [] });
    return { preferences: [], tasks: [] };
  });

  ipcMain.handle("get_app_notes", () => readJson(NOTES_PATH, { enabled: true, apps: {} }));
  ipcMain.handle("add_app_note", (_e, { appName, note }) => {
    const store = readJson(NOTES_PATH, { enabled: true, apps: {} });
    store.apps[appName] = [...(store.apps[appName] || []), note];
    writeJson(NOTES_PATH, store);
    return store;
  });
  ipcMain.handle("remove_app_note", (_e, { appName }) => {
    const store = readJson(NOTES_PATH, { enabled: true, apps: {} });
    delete store.apps[appName];
    writeJson(NOTES_PATH, store);
    return store;
  });

  ipcMain.handle("play_test_reply", (_e, { text } = {}) => {
    const ov = windows.get("overlay");
    if (ov && !ov.isDestroyed()) {
      const rate = 0.75 + Number(runtime.config.voiceRate ?? 0.5) * 0.75;
      ov.webContents.send("speech:speak", {
        text: text || "Found one result: Jev Lindqvist.",
        rate,
        lang: runtime.config.voiceLanguage || "",
        voiceName: runtime.config.voiceName || "",
      });
    }
  });
  ipcMain.handle("copy_text", (_e, { text }) => clipboard.writeText(text));
  ipcMain.handle("insert_answer", () => {
    if (runtime.answer && !runtime.answerIsProblem) {
      clipboard.writeText(runtime.answer);
    }
  });

  ipcMain.handle("quit_app", () => {
    app.isQuitting = true;
    stopManagedBrain();
    app.quit();
  });
}

app.whenReady().then(() => {
  try {
    ensureDir();
    fs.writeFileSync(LOG_PATH, "", "utf8");
  } catch {}
  logSession("app.whenReady");
  // Allow getUserMedia & desktopCapturer cleanly without interactive prompt blocks.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "media" || permission === "audioCapture" || permission === "display-capture");
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return permission === "media" || permission === "audioCapture" || permission === "display-capture";
  });

  registerIpc();
  setupTray();
  openNamedWindow("overlay");

  const startPopover = process.argv.includes("--popover");
  if (runtime.config.onboarded && !process.argv.includes("--onboarding")) {
    openNamedWindow("popover");
  } else if (startPopover) {
    openNamedWindow("popover");
  } else {
    openNamedWindow("onboarding");
  }

  // Warm up connection to Python brain immediately if disclosure already accepted
  if (computeDisclosure().disclosureAccepted) {
    ensureBrainConnected().catch(() => {});
  }

  try {
    globalShortcut.register("CommandOrControl+Shift+Space", () => togglePopover());
    globalShortcut.register("CommandOrControl+Space", () => {
      const now = Date.now();
      const isKeyRepeat = now - lastTalkShortcutAt < 220;
      lastTalkShortcutAt = now;
      if (isKeyRepeat) return;
      if (runtime.live) {
        stopSpeaking();
        return;
      }
      if (runtime.listening) {
        stopListening();
      } else {
        startListening();
      }
    });
    globalShortcut.register("CommandOrControl+Shift+Escape", () => {
      if (runtime.currentTask || runtime.live) {
        sendWire("computer.input.nack", { scope: "stop" });
      }
      stopSpeaking();
      runtime.currentTask = null;
      runtime.live = false;
      runtime.liveDetail = null;
      runtime.listening = false;
      runtime.overlay.listening = false;
      runtime.overlay.transcript = null;
      runtime.overlay.confirm = null;
      runtime.overlay.bubble = null;
      runtime.overlay.ink = [];
      runtime.overlay.buddyState = "idle";
      runtime.overlay.label = "";
      broadcastState();
    });
  } catch {}

  const batchIdx = process.argv.indexOf("--run-batch");
  if (batchIdx !== -1 && process.argv[batchIdx + 1]) {
    void runBatchFromFile(process.argv[batchIdx + 1]);
  }
});

async function runBatchFromFile(filePath) {
  const spec = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const prompts = Array.isArray(spec.prompts) ? spec.prompts : [];
  const outDir = spec.outDir || path.dirname(filePath);
  fs.mkdirSync(outDir, { recursive: true });
  const resultsPath = path.join(outDir, "batch_results.json");
  const report = [];

  try {
    const pop = windows.get("popover");
    if (pop && !pop.isDestroyed()) pop.hide();
    await ensureBrainConnected();
    await new Promise((r) => setTimeout(r, 600));

    for (let i = 0; i < prompts.length; i++) {
      const prompt = String(prompts[i]);
      logSession(`batch_start step=${i + 1} prompt=${JSON.stringify(prompt)}`);

      const donePromise = new Promise((resolve) => {
        let timer = null;
        const finish = (res) => {
          if (timer) clearTimeout(timer);
          resolve(res);
        };
        batchTaskDoneResolve = finish;
        timer = setTimeout(async () => {
          if (batchTaskDoneResolve === finish) {
            batchTaskDoneResolve = null;
          }
          const curSteps = runtime.currentTask?.steps || [];
          sendWire("computer.input.nack", { scope: "stop" });
          if (runtime.currentTask) {
            sendWire("task.dismiss", { task_id: runtime.currentTask.id });
          }
          runtime.currentTask = null;
          runtime.overlay.ink = [];
          runtime.overlay.buddyState = "error";
          runtime.overlay.label = "Timeout";
          broadcastState();
          await new Promise((r) => setTimeout(r, 1500));
          resolve({
            state: "timeout",
            durationS: 60,
            notes: ["Timed out after 60s"],
            steps: curSteps,
          });
        }, 60_000);
      });

      await submitTextToBrain(prompt);
      const finished = await donePromise;

      await new Promise((r) => setTimeout(r, 500));
      const shot = await grabScreenJpeg().catch(() => null);
      const shotPath = path.join(outDir, `step_${i + 1}.jpg`);
      if (shot?.jpeg) {
        fs.writeFileSync(shotPath, shot.jpeg);
      }

      report.push({
        step: i + 1,
        prompt,
        state: finished.state,
        durationS: Number((finished.durationS || 0).toFixed(2)),
        notes: finished.notes || [],
        steps: (finished.steps || []).map((s) => s.line),
        screenshot: shot?.jpeg ? shotPath : null,
      });
      fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2), "utf8");
      logSession(`batch_done step=${i + 1} state=${finished.state} commands=${(finished.steps || []).length}`);

      if (i + 1 < prompts.length) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  } catch (err) {
    logSession(`batch_error ${err instanceof Error ? err.message : String(err)}`);
    fs.writeFileSync(
      resultsPath,
      JSON.stringify({ error: err instanceof Error ? err.message : String(err), partial: report }, null, 2),
      "utf8"
    );
  } finally {
    app.isQuitting = true;
    stopManagedBrain();
    app.quit();
  }
}

app.on("will-quit", () => {
  if (overlayHitTimer) {
    clearInterval(overlayHitTimer);
    overlayHitTimer = null;
  }
  globalShortcut.unregisterAll();
  stopManagedBrain();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !tray) {
    app.quit();
  }
});
