import type {
  AppConfig,
  AppNotesStore,
  AudioDeviceInfo,
  MemoryContents,
  PermissionsState,
  Provider,
  TaskRecord,
  UiSnapshot,
} from "./types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
    __FREEFALL_DESKTOP__?: {
      invoke: <T>(channel: string, args?: Record<string, unknown>) => Promise<T>;
      send?: (channel: string, args?: Record<string, unknown>) => void;
      onStateChanged: (cb: (snap: UiSnapshot) => void) => () => void;
      onSpeak?: (
        cb: (payload: { text: string; rate: number; lang: string; voiceName: string }) => void,
      ) => () => void;
      onStopSpeak?: (cb: () => void) => () => void;
    };
  }
}

export const PROVIDERS: Provider[] = [
  {
    name: "OpenRouter",
    vendor: "openrouter",
    keyAccount: "OPENROUTER_API_KEY",
    defaultModel: "google/gemini-3-flash-preview",
    keyHint: "One key for many models: openrouter.ai/keys",
    company: "OpenRouter",
    scripted: false,
  },
  {
    name: "OpenAI",
    vendor: "openai",
    keyAccount: "OPENAI_API_KEY",
    defaultModel: "gpt-6-luna",
    keyHint: "platform.openai.com/api-keys",
    company: "OpenAI",
    scripted: false,
  },
  {
    name: "Anthropic",
    vendor: "anthropic",
    keyAccount: "ANTHROPIC_API_KEY",
    defaultModel: "claude-haiku-5-5",
    keyHint: "console.anthropic.com/settings/keys",
    company: "Anthropic",
    scripted: false,
  },
  {
    name: "Gemini",
    vendor: "gemini",
    keyAccount: "GEMINI_API_KEY",
    defaultModel: "gemini-3.1-flash-lite",
    keyHint: "aistudio.google.com/apikey",
    company: "Google",
    scripted: false,
  },
  {
    name: "DeepSeek",
    vendor: "deepseek",
    keyAccount: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-flash",
    keyHint: "platform.deepseek.com/api_keys",
    company: "DeepSeek",
    scripted: false,
  },
  {
    name: "Local",
    vendor: "ollama",
    keyAccount: null,
    defaultModel: "qwen2.5vl:7b",
    keyHint: "Runs on this PC with Ollama, no key needed",
    company: null,
    scripted: false,
  },
  {
    name: "ChatGPT plan",
    vendor: "chatgpt",
    keyAccount: null,
    defaultModel: "default",
    keyHint: "Uses your own Codex CLI (codex login), no API key",
    company: "OpenAI",
    scripted: false,
  },
  {
    name: "Demo",
    vendor: "fake",
    keyAccount: null,
    defaultModel: "demo",
    keyHint: "A scripted model for a first look: no key, no network",
    company: null,
    scripted: true,
  },
];

export const KEY_ACCOUNTS = [
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "DEEPSEEK_API_KEY",
];

export const VOICE_LANGUAGES = [
  { code: "en", name: "English" },
  { code: "pt", name: "Português" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "de", name: "Deutsch" },
  { code: "it", name: "Italiano" },
  { code: "ja", name: "日本語" },
  { code: "ar", name: "العربية" },
];

export const LOCAL_SPEECH_MODELS = [
  {
    id: "parakeet-tdt-0.6b-v3",
    name: "Parakeet TDT 0.6B v3",
    size: "640 MB",
    isDefault: true,
    note: "Fast, multilingual, runs locally via ONNX.",
  },
  {
    id: "whisper-small",
    name: "Whisper Small",
    size: "465 MB",
    isDefault: false,
    note: "Balanced accuracy and speed on CPU.",
  },
  {
    id: "whisper-base",
    name: "Whisper Base",
    size: "145 MB",
    isDefault: false,
    note: "Lightest download for quick commands.",
  },
];

export const isTauri = () =>
  typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);

export const isElectron = () =>
  typeof window !== "undefined" && Boolean(window.__FREEFALL_DESKTOP__);

export const isDesktop = () => isTauri() || isElectron();

async function desktopInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isElectron()) {
    return window.__FREEFALL_DESKTOP__!.invoke<T>(cmd, args);
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

// ------------------------------------------------------------------ Browser mock engine (for preview/dev on Linux)

const now = Date.now();
const sampleTasks: TaskRecord[] = [
  {
    id: "t1",
    title: "Find Jev in Directory",
    mode: "dry-run",
    state: "done",
    landed: true,
    startedMs: now - 12 * 60_000,
    durationS: 2.84,
    notes: ["Found Jev Lindqvist (Research lead · Kitehouse) in Directory."],
    steps: [
      {
        id: "s1",
        line: "click 420 154",
        text: "Click Search people field",
        status: "done",
        ok: true,
        totalMs: 740,
        seeMs: 110,
        sendMs: 90,
        thinkMs: 380,
        actMs: 70,
        appMs: 50,
        checkMs: 40,
        waitedMs: null,
      },
      {
        id: "s2",
        line: 'type "Jev"',
        text: 'Type "Jev"',
        status: "done",
        ok: true,
        totalMs: 620,
        seeMs: 80,
        sendMs: 75,
        thinkMs: 310,
        actMs: 85,
        appMs: 40,
        checkMs: 30,
        waitedMs: null,
      },
      {
        id: "s3",
        line: "ax press #4 (Jev Lindqvist)",
        text: "Select Jev Lindqvist",
        status: "done",
        ok: true,
        totalMs: 1480,
        seeMs: 120,
        sendMs: 95,
        thinkMs: 510,
        actMs: 540,
        appMs: 135,
        checkMs: 80,
        waitedMs: 420,
      },
    ],
  },
  {
    id: "t2",
    title: "scroll down",
    mode: "dry-run",
    state: "done",
    landed: true,
    startedMs: now - 2 * 3600_000,
    durationS: 0.14,
    notes: ["Instant command (no network, no model)."],
    steps: [
      {
        id: "s4",
        line: "scroll down 3",
        text: "Scroll down",
        status: "done",
        ok: true,
        totalMs: 140,
        seeMs: 25,
        sendMs: 0,
        thinkMs: 45,
        actMs: 35,
        appMs: 20,
        checkMs: 15,
        waitedMs: null,
      },
    ],
  },
  {
    id: "t3",
    title: "Open Settings and check privacy mode",
    mode: "guide",
    state: "done",
    landed: true,
    startedMs: now - 26 * 3600_000,
    durationS: 4.12,
    notes: [],
    steps: [
      {
        id: "s5",
        line: "point 180 64",
        text: "Point to Privacy tab",
        status: "done",
        ok: true,
        totalMs: 920,
        seeMs: 130,
        sendMs: 110,
        thinkMs: 480,
        actMs: 110,
        appMs: 45,
        checkMs: 45,
        waitedMs: null,
      },
    ],
  },
];

let mockState: UiSnapshot = {
  version: "0.2.0",
  config: {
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
  },
  permissions: {
    microphone: false,
    screen: true,
    accessibility: true,
    microphoneDetail: null,
  },
  status: "connected",
  brainNote: null,
  live: false,
  liveDetail: null,
  listening: false,
  savedKeys: [],
  disclosureAccepted: false,
  disclosureText:
    "Freefall sends your screen, your voice and the text of the app you are using to Google, while it is running.",
  disclosureNewLine: null,
  sendingText: "Sending whole screen to Google",
  recipients: ["Google"],
  chatgptSignIn: "chatgpt",
  launchAtLogin: false,
  currentTask: null,
  recentTasks: sampleTasks.slice(0, 4),
  allTasks: sampleTasks,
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
    visible: true,
    buddyState: "listening",
    label: "",
    x: 685,
    y: 430,
    micLevel: 0.55,
    listening: true,
    transcript: "Find Jev in Directory",
    bubble: null,
    confirm: null,
    answerCard: null,
    ink: [],
  },
  updateNote: null,
};

let mockMemory: MemoryContents = {
  preferences: ["Prefer Dry-run when testing new workflows"],
  tasks: ["Found Jev Lindqvist in Directory"],
};

let mockNotes: AppNotesStore = {
  enabled: true,
  apps: {
    Outlook: ["Always sign emails with 'Best, Jonny'"],
  },
};

const listeners = new Set<(snap: UiSnapshot) => void>();

function recomputeMockDisclosure() {
  const p = PROVIDERS.find((x) => x.name === mockState.config.provider) ?? PROVIDERS[3];
  const recs: string[] = [];
  if (p.company && !p.scripted) recs.push(p.company);
  if (mockState.savedKeys.includes("OPENAI_API_KEY") && !mockState.config.voiceLocal && !p.scripted) {
    if (!recs.includes("OpenAI")) recs.push("OpenAI");
  }
  mockState.recipients = recs;
  const list =
    recs.length <= 1
      ? recs[0] ?? ""
      : recs.length === 2
      ? `${recs[0]} and ${recs[1]}`
      : `${recs.slice(0, -1).join(", ")}, and ${recs[recs.length - 1]}`;
  const scope =
    mockState.config.captureMode === "app"
      ? `only ${mockState.config.privateApp || "your chosen app"}'s windows, your voice and its text`
      : "your screen, your voice and the text of the app you are using";
  mockState.disclosureText = recs.length
    ? `Freefall sends ${scope} to ${list}, while it is running.`
    : `Freefall keeps ${scope} on this PC. Nothing is sent over the network.`;
  mockState.sendingText = recs.length
    ? `${mockState.config.captureMode === "app" ? `Sending ${mockState.config.privateApp || "app"}` : "Sending whole screen"} to ${list}`
    : "Keeping data on this PC only";
  mockState.disclosureAccepted =
    mockState.config.legacyDisclosureAccepted &&
    recs.every((r) => mockState.config.acceptedRecipients.includes(r));
}

function notifyMock() {
  recomputeMockDisclosure();
  const snap = structuredClone(mockState);
  for (const cb of listeners) cb(snap);
}

export const bridge = {
  async getState(): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("get_state");
    recomputeMockDisclosure();
    return structuredClone(mockState);
  },

  async subscribe(cb: (snap: UiSnapshot) => void): Promise<() => void> {
    if (isElectron()) {
      return window.__FREEFALL_DESKTOP__!.onStateChanged(cb);
    }
    if (isTauri()) {
      const { listen } = await import("@tauri-apps/api/event");
      const unlisten = await listen<UiSnapshot>("state:changed", (ev) => cb(ev.payload));
      return () => unlisten();
    }
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  async updateConfig(patch: Partial<AppConfig>): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("update_config", { patch });
    mockState.config = { ...mockState.config, ...patch };
    notifyMock();
    return structuredClone(mockState);
  },

  async saveApiKey(account: string, value: string): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("save_api_key", { account, value });
    if (!mockState.savedKeys.includes(account)) mockState.savedKeys.push(account);
    notifyMock();
    return structuredClone(mockState);
  },

  async deleteApiKey(account: string): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("delete_api_key", { account });
    mockState.savedKeys = mockState.savedKeys.filter((k) => k !== account);
    notifyMock();
    return structuredClone(mockState);
  },

  async checkPermissions(): Promise<PermissionsState> {
    if (isDesktop()) return desktopInvoke<PermissionsState>("check_permissions");
    return structuredClone(mockState.permissions);
  },

  async openSettingsPane(pane: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("open_settings_pane", { pane });
    if (pane === "microphone" || pane === "Privacy_Microphone") {
      mockState.permissions.microphone = true;
    } else if (pane === "screen" || pane === "Privacy_ScreenCapture") {
      mockState.permissions.screen = true;
    } else {
      mockState.permissions.accessibility = true;
    }
    notifyMock();
  },

  async listRunningApps(): Promise<string[]> {
    if (isDesktop()) return desktopInvoke<string[]>("list_running_apps");
    return ["Directory", "Notepad", "Google Chrome", "Microsoft Edge", "Slack", "VS Code"];
  },

  async listMicrophones(): Promise<AudioDeviceInfo[]> {
    if (isDesktop()) return desktopInvoke<AudioDeviceInfo[]>("list_microphones");
    return [
      { id: "0", name: "Microphone Array (Realtek High Definition Audio)" },
      { id: "1", name: "USB Condenser Microphone" },
    ];
  },

  async listSystemVoices(): Promise<string[]> {
    if (isDesktop()) return desktopInvoke<string[]>("list_system_voices");
    return ["Microsoft David Desktop", "Microsoft Zira Desktop", "Microsoft Maria Desktop"];
  },

  async checkCodexCli(): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("check_codex_cli");
    mockState.chatgptSignIn = "chatgpt";
    notifyMock();
    return structuredClone(mockState);
  },

  async setLaunchAtLogin(enabled: boolean): Promise<boolean> {
    if (isDesktop()) return desktopInvoke<boolean>("set_launch_at_login", { enabled });
    mockState.launchAtLogin = enabled;
    notifyMock();
    return enabled;
  },

  async acceptDisclosure(): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("accept_disclosure");
    recomputeMockDisclosure();
    mockState.config.acceptedRecipients = [...mockState.recipients];
    mockState.config.legacyDisclosureAccepted = true;
    notifyMock();
    return structuredClone(mockState);
  },

  async completeOnboarding(): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("complete_onboarding");
    mockState.config.onboarded = true;
    notifyMock();
    return structuredClone(mockState);
  },

  async openWindow(label: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("open_window", { label });
  },

  async closeWindow(label: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("close_window", { label });
  },

  async resizeOnboarding(width: number, height: number): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("resize_onboarding", { width, height });
  },

  async askTask(text: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("ask_task", { text });
    const started = Date.now();
    mockState.currentTask = {
      id: `task_${started}`,
      title: text,
      mode: mockState.config.mode,
      state: "active",
      landed: false,
      startedMs: started,
      durationS: 0.4,
      notes: [],
      steps: [
        {
          id: "s_1",
          line: "capture screen",
          text: "Reading screen",
          status: "done",
          ok: true,
          totalMs: 120,
          seeMs: 120,
          sendMs: 0,
          thinkMs: 0,
          actMs: 0,
          appMs: 0,
          checkMs: 0,
          waitedMs: null,
        },
        {
          id: "s_2",
          line: "plan",
          text: `Planning: ${text}`,
          status: "active",
          ok: true,
          totalMs: 280,
          seeMs: null,
          sendMs: null,
          thinkMs: 280,
          actMs: null,
          appMs: null,
          checkMs: null,
          waitedMs: null,
        },
      ],
    };
    mockState.overlay.buddyState = "thinking";
    mockState.overlay.label = "Thinking";
    notifyMock();
    setTimeout(() => {
      if (!mockState.currentTask) return;
      const doneTask: TaskRecord = {
        ...mockState.currentTask,
        state: "done",
        landed: true,
        durationS: 1.2,
        steps: mockState.currentTask.steps.map((s) => ({ ...s, status: "done" })),
      };
      mockState.currentTask = null;
      mockState.allTasks = [doneTask, ...mockState.allTasks];
      mockState.recentTasks = mockState.allTasks.slice(0, 4);
      mockState.answer = `Planned "${text}" in ${mockState.config.mode} mode.`;
      mockState.answerIsProblem = false;
      mockState.overlay.buddyState = "done";
      mockState.overlay.label = "Done";
      mockState.overlay.bubble = `Done: ${text}`;
      notifyMock();
    }, 900);
  },

  async stopTask(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("stop_task");
    mockState.currentTask = null;
    mockState.overlay.confirm = null;
    mockState.overlay.buddyState = "idle";
    mockState.overlay.label = "";
    notifyMock();
  },

  async runDryRun(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("run_dry_run");
    mockState.demo = {
      running: true,
      instant: false,
      plannedSteps: 0,
      summary: "",
      error: null,
    };
    notifyMock();
    setTimeout(() => {
      mockState.demo = {
        running: false,
        instant: false,
        plannedSteps: 2,
        summary: "Planned 2 steps. Nothing was clicked or typed.",
        error: null,
      };
      notifyMock();
    }, 700);
  },

  async runInstantDemo(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("run_instant_demo");
    mockState.demo = {
      running: false,
      instant: true,
      plannedSteps: 1,
      summary: '“scroll down” ran instantly: no model, no key, no network. Dry run, so nothing moved.',
      error: null,
    };
    notifyMock();
  },

  async setLive(enabled: boolean): Promise<UiSnapshot> {
    if (isDesktop()) return desktopInvoke<UiSnapshot>("set_live", { enabled });
    mockState.live = enabled;
    mockState.liveDetail = enabled ? "Listening and watching" : null;
    mockState.listening = enabled;
    mockState.overlay.listening = enabled;
    mockState.overlay.buddyState = enabled ? "listening" : "idle";
    notifyMock();
    return structuredClone(mockState);
  },

  async startListening(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("start_listening");
    mockState.listening = true;
    mockState.overlay.listening = true;
    mockState.overlay.buddyState = "listening";
    mockState.overlay.transcript = "Find Jev in Directory";
    notifyMock();
  },

  async stopListening(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("stop_listening");
    mockState.listening = false;
    mockState.overlay.listening = false;
    mockState.overlay.buddyState = "idle";
    notifyMock();
  },

  async answerConfirm(confirmId: string, approved: boolean, source: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("answer_confirm", { confirmId, approved, source });
    mockState.overlay.confirm = null;
    mockState.overlay.buddyState = approved ? "working" : "idle";
    mockState.overlay.label = approved ? "Working" : "";
    notifyMock();
  },

  async setOverlayInteractive(interactive: boolean): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("set_overlay_interactive", { interactive });
  },

  reportOverlayRects(rects: Array<{ x: number; y: number; width: number; height: number }>): void {
    if (isElectron()) {
      window.__FREEFALL_DESKTOP__?.send?.("overlay_rects", { rects });
    }
  },

  async clearDrawings(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("clear_drawings");
    mockState.overlay.ink = [];
    mockState.overlay.answerCard = null;
    notifyMock();
  },

  async getMemory(): Promise<MemoryContents> {
    if (isDesktop()) return desktopInvoke<MemoryContents>("get_memory");
    return structuredClone(mockMemory);
  },

  async clearMemory(): Promise<MemoryContents> {
    if (isDesktop()) return desktopInvoke<MemoryContents>("clear_memory");
    mockMemory = { preferences: [], tasks: [] };
    return structuredClone(mockMemory);
  },

  async getAppNotes(): Promise<AppNotesStore> {
    if (isDesktop()) return desktopInvoke<AppNotesStore>("get_app_notes");
    return structuredClone(mockNotes);
  },

  async addAppNote(appName: string, note: string): Promise<AppNotesStore> {
    if (isDesktop()) return desktopInvoke<AppNotesStore>("add_app_note", { appName, note });
    mockNotes.apps[appName] = [...(mockNotes.apps[appName] ?? []), note];
    return structuredClone(mockNotes);
  },

  async removeAppNote(appName: string): Promise<AppNotesStore> {
    if (isDesktop()) return desktopInvoke<AppNotesStore>("remove_app_note", { appName });
    delete mockNotes.apps[appName];
    return structuredClone(mockNotes);
  },

  async playTestReply(text?: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("play_test_reply", { text });
    if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(text ?? "Found one result: Jev Lindqvist.");
      window.speechSynthesis.speak(u);
    }
  },

  async copyText(text: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("copy_text", { text });
    await navigator.clipboard?.writeText(text).catch(() => {});
  },

  async insertAnswer(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("insert_answer");
  },

  async quitApp(): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("quit_app");
  },

  async sendAudioLevel(level: number): Promise<void> {
    if (isElectron()) {
      window.__FREEFALL_DESKTOP__?.send?.("audio_level", { level });
      return;
    }
    mockState.overlay.micLevel = level;
  },

  async submitAudioUtterance(pcmBase64: string, sampleRate: number): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("submit_audio_utterance", { pcmBase64, sampleRate });
  },

  async reportAudioError(message: string): Promise<void> {
    if (isDesktop()) return desktopInvoke<void>("report_audio_error", { message });
  },

  // Browser-preview helper to inject overlay states for visual testing
  __setMockOverlay(patch: Partial<UiSnapshot["overlay"]>) {
    mockState.overlay = { ...mockState.overlay, ...patch };
    notifyMock();
  },
};
