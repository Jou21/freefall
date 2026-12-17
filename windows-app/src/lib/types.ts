export type InputMode = "dry-run" | "guide" | "background" | "drive";
export type CaptureMode = "screen" | "app";
export type PointerTolerance = "tight" | "normal" | "loose";
export type CursorSpeed = "slow" | "normal" | "fast";
export type SpeechEngine = "system" | "openai";
export type BuddyState =
  | "idle"
  | "listening"
  | "thinking"
  | "working"
  | "waiting"
  | "paused"
  | "error"
  | "done";
export type ConnectionStatus = "off" | "connecting" | "connected" | "unreachable";
export type ChatGptSignIn =
  | "unchecked"
  | "chatgpt"
  | "apiKey"
  | "signedOut"
  | "missing"
  | "unknown";

export type OnboardingStep =
  | "microphone"
  | "screen"
  | "accessibility"
  | "model"
  | "share"
  | "try_it"
  | "say_hi";

export interface Provider {
  name: string;
  vendor: string;
  keyAccount: string | null;
  defaultModel: string;
  keyHint: string;
  company: string | null;
  scripted: boolean;
}

export interface ShortcutConfig {
  talk: string;
  open: string | null;
  stop: string | null;
}

export interface AppConfig {
  onboarded: boolean;
  onboardingResumeStep: string | null;
  provider: string;
  model: string;
  brainUrl: string;
  autoStartBrain: boolean;
  useChatgptPlan: boolean;
  mode: InputMode;
  speed: number;
  showBuddy: boolean;
  followCursor: boolean;
  drawingOn: boolean;
  drawingsVisible: boolean;
  cursorSpeed: CursorSpeed;
  confirmRisky: boolean;
  countdownS: number;
  driveConsent: boolean;
  pointerTolerance: PointerTolerance;
  captureMode: CaptureMode;
  privateApp: string;
  letModelSeeFreefall: boolean;
  acceptedRecipients: string[];
  legacyDisclosureAccepted: boolean;
  shortcuts: ShortcutConfig;
  microphoneId: string | null;
  voiceLocal: boolean;
  voiceLanguage: string;
  speechModel: string;
  voiceOn: boolean;
  voiceEngine: SpeechEngine;
  voiceName: string;
  voiceRate: number;
  memoryEnabled: boolean;
  updateDaily: boolean;
  liveProvider: string;
  localBaseUrl: string | null;
}

export interface PermissionsState {
  microphone: boolean;
  screen: boolean;
  accessibility: boolean;
  microphoneDetail: string | null;
}

export interface TaskStep {
  id: string;
  line: string;
  text: string;
  status: "todo" | "active" | "waiting" | "done" | "failed";
  ok: boolean;
  totalMs: number;
  seeMs: number | null;
  sendMs: number | null;
  thinkMs: number | null;
  actMs: number | null;
  appMs: number | null;
  checkMs: number | null;
  waitedMs: number | null;
}

export interface TaskRecord {
  id: string;
  title: string;
  mode: string;
  state: string;
  landed: boolean;
  startedMs: number;
  durationS: number;
  notes: string[];
  steps: TaskStep[];
}

export interface ConfirmRequest {
  id: string;
  summary: string;
  totalS: number;
  remainingS: number;
  shownAtMs: number;
}

export interface DrawInk {
  id: string;
  shape: "rect" | "circle" | "highlight" | "arrow" | "step" | "note";
  x: number;
  y: number;
  width: number;
  height: number;
  endX: number | null;
  endY: number | null;
  color: string;
  text: string | null;
  stepNum: number | null;
}

export interface OverlayState {
  visible: boolean;
  buddyState: BuddyState;
  label: string;
  x: number;
  y: number;
  micLevel: number;
  listening: boolean;
  transcript: string | null;
  bubble: string | null;
  confirm: ConfirmRequest | null;
  answerCard: string | null;
  ink: DrawInk[];
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
}

export interface DemoOutcome {
  running: boolean;
  instant: boolean;
  plannedSteps: number;
  summary: string;
  error: string | null;
}

export interface MemoryContents {
  preferences: string[];
  tasks: string[];
}

export interface AppNotesStore {
  enabled: boolean;
  apps: Record<string, string[]>;
}

export interface UiSnapshot {
  version: string;
  config: AppConfig;
  permissions: PermissionsState;
  status: ConnectionStatus;
  brainNote: string | null;
  live: boolean;
  liveDetail: string | null;
  listening: boolean;
  savedKeys: string[];
  disclosureAccepted: boolean;
  disclosureText: string;
  disclosureNewLine: string | null;
  sendingText: string;
  recipients: string[];
  chatgptSignIn: ChatGptSignIn;
  launchAtLogin: boolean;
  currentTask: TaskRecord | null;
  recentTasks: TaskRecord[];
  allTasks: TaskRecord[];
  answer: string | null;
  answerIsProblem: boolean;
  demo: DemoOutcome;
  overlay: OverlayState;
  updateNote: string | null;
}
