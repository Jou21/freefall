import React, { useEffect, useState } from "react";
import { DropMark } from "../components/DropBuddy";
import {
  bridge,
  KEY_ACCOUNTS,
  LOCAL_SPEECH_MODELS,
  PROVIDERS,
  VOICE_LANGUAGES,
} from "../lib/bridge";
import type {
  AppNotesStore,
  AudioDeviceInfo,
  CaptureMode,
  CursorSpeed,
  InputMode,
  MemoryContents,
  PointerTolerance,
  SpeechEngine,
  UiSnapshot,
} from "../lib/types";
import { SwitchPill } from "./PopoverWindow";

export type SettingsPane =
  | "general"
  | "voice"
  | "models"
  | "safety"
  | "shortcuts"
  | "privacy"
  | "about";

const PANES: { id: SettingsPane; label: string; icon: string; color: string }[] = [
  { id: "general", label: "General", icon: "⚙", color: "#6D7380" },
  { id: "voice", label: "Voice", icon: "🎙", color: "#FF6233" },
  { id: "models", label: "Models", icon: "◈", color: "#5E9BFF" },
  { id: "safety", label: "Safety", icon: "🛡", color: "#F2A600" },
  { id: "shortcuts", label: "Shortcuts", icon: "⌘", color: "#6D7380" },
  { id: "privacy", label: "Privacy", icon: "🔒", color: "#1FA971" },
  { id: "about", label: "About", icon: "ⓘ", color: "#6D7380" },
];

interface SettingsWindowProps {
  snap: UiSnapshot;
  forcedPane?: SettingsPane;
  onPaneChange?: (pane: SettingsPane) => void;
}

export const SettingsWindow: React.FC<SettingsWindowProps> = ({
  snap,
  forcedPane,
  onPaneChange,
}) => {
  const [pane, setPane] = useState<SettingsPane>(forcedPane ?? "general");
  const [keyAccount, setKeyAccount] = useState("GEMINI_API_KEY");
  const [keyInput, setKeyInput] = useState("");
  const [replacingKey, setReplacingKey] = useState(false);
  const [mics, setMics] = useState<AudioDeviceInfo[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [apps, setApps] = useState<string[]>([]);
  const [memory, setMemory] = useState<MemoryContents>({ preferences: [], tasks: [] });
  const [appNotes, setAppNotes] = useState<AppNotesStore>({ enabled: true, apps: {} });
  const [noteApp, setNoteApp] = useState("");
  const [noteText, setNoteText] = useState("");
  const [recordingFor, setRecordingFor] = useState<"talk" | "open" | "stop" | null>(null);

  const activePane = forcedPane ?? pane;

  useEffect(() => {
    void bridge.listMicrophones().then(setMics);
    void bridge.listSystemVoices().then(setVoices);
    void bridge.listRunningApps().then(setApps);
    void bridge.getMemory().then(setMemory);
    void bridge.getAppNotes().then(setAppNotes);
  }, []);

  const selectPane = (p: SettingsPane) => {
    setPane(p);
    onPaneChange?.(p);
  };

  const statusMeta = (() => {
    switch (snap.status) {
      case "connected":
        return { text: "Connected", color: "var(--landed)" };
      case "connecting":
        return { text: "Connecting", color: "var(--hold)" };
      case "unreachable":
        return { text: "Not reachable", color: "var(--cutaway)" };
      default:
        return { text: "Not connected", color: "var(--ink3)" };
    }
  })();

  const handleShortcutKeyDown = (e: React.KeyboardEvent, which: "talk" | "open" | "stop") => {
    e.preventDefault();
    if (e.key === "Escape") {
      setRecordingFor(null);
      return;
    }
    const parts: string[] = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    const main = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
    parts.push(main);
    const combo = parts.join("+");
    setRecordingFor(null);
    void bridge.updateConfig({
      shortcuts: {
        ...snap.config.shortcuts,
        [which]: combo,
      },
    });
  };

  const safetySection = (
    <Section title="Safety">
      <Row
        label="Ask before sending, deleting, paying or entering a password"
        detail="Everything else runs without asking. Off: Freefall never asks."
      >
        <SwitchPill
          checked={snap.config.confirmRisky}
          onChange={(v) => void bridge.updateConfig({ confirmRisky: v })}
        />
      </Row>
      <Row
        label="Countdown"
        detail="How long a confirmation waits. If you don't choose Now, Freefall does not do it."
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: 24, padding: "0 8px" }}
            onClick={() =>
              void bridge.updateConfig({ countdownS: Math.max(1, snap.config.countdownS - 1) })
            }
          >
            −
          </button>
          <span className="mono" style={{ width: 34, textAlign: "center", fontSize: 12 }}>
            {snap.config.countdownS} s
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: 24, padding: "0 8px" }}
            onClick={() =>
              void bridge.updateConfig({ countdownS: Math.min(10, snap.config.countdownS + 1) })
            }
          >
            +
          </button>
        </div>
      </Row>
      <Row
        label="Allow Drive mode"
        detail="Drive uses your real mouse and keyboard. Press Esc twice to stop."
      >
        <SwitchPill
          checked={snap.config.driveConsent}
          onChange={(v) => void bridge.updateConfig({ driveConsent: v })}
        />
      </Row>
      <Row label="Stop">
        <span style={{ fontSize: 12, color: "var(--ink2)" }}>Esc twice, always on</span>
      </Row>
      <Row
        label="Pointer tolerance"
        detail={
          snap.config.pointerTolerance === "tight"
            ? "Tight: exact target only. Used in Drive and Dry-run."
            : snap.config.pointerTolerance === "loose"
            ? "Loose: forgiving target area. Used in Drive and Dry-run."
            : "Normal: balanced click margin. Used in Drive and Dry-run."
        }
      >
        <Segmented<PointerTolerance>
          value={snap.config.pointerTolerance}
          options={[
            { value: "tight", label: "Tight" },
            { value: "normal", label: "Normal" },
            { value: "loose", label: "Loose" },
          ]}
          onChange={(v) => void bridge.updateConfig({ pointerTolerance: v })}
        />
      </Row>
    </Section>
  );

  const brainSection = (
    <Section title="Brain">
      <Row label="Brain">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: statusMeta.color }} />
          <span style={{ fontSize: 11.5, color: "var(--ink2)" }}>{statusMeta.text}</span>
          <input
            type="text"
            className="field-input mono"
            style={{ width: 248, fontSize: 11.5 }}
            value={snap.config.brainUrl}
            onChange={(e) => void bridge.updateConfig({ brainUrl: e.target.value })}
          />
        </div>
      </Row>
      <Row
        label="Start the brain automatically"
        detail="When nothing answers at a local brain URL, Freefall starts one with your model and keys."
      >
        <SwitchPill
          checked={snap.config.autoStartBrain}
          onChange={(v) => void bridge.updateConfig({ autoStartBrain: v })}
        />
      </Row>
      <Row label="Provider and model">
        <div style={{ display: "flex", gap: 8 }}>
          <select
            className="field-input"
            style={{ width: 120 }}
            value={snap.config.provider}
            onChange={(e) => {
              const p = PROVIDERS.find((x) => x.name === e.target.value) ?? PROVIDERS[3];
              void bridge.updateConfig({ provider: p.name, model: p.defaultModel });
            }}
          >
            {PROVIDERS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="field-input mono"
            style={{ width: 192 }}
            value={snap.config.model}
            onChange={(e) => void bridge.updateConfig({ model: e.target.value })}
          />
        </div>
      </Row>
      <Row
        label="Use my ChatGPT plan"
        detail={
          snap.chatgptSignIn === "chatgpt"
            ? "Codex CLI found, signed in with ChatGPT."
            : "Sign in with `codex login` to use your ChatGPT plan without an API key."
        }
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            className="btn-link"
            style={{ fontSize: 12 }}
            onClick={() => void bridge.checkCodexCli()}
          >
            Check again
          </button>
          <SwitchPill
            checked={snap.config.useChatgptPlan}
            disabled={snap.chatgptSignIn !== "chatgpt" && !snap.config.useChatgptPlan}
            onChange={(v) => void bridge.updateConfig({ useChatgptPlan: v })}
          />
        </div>
      </Row>
    </Section>
  );

  return (
    <div
      style={{
        width: 700,
        height: 520,
        background: "var(--surface)",
        color: "var(--ink)",
        display: "flex",
        borderRadius: 12,
        border: "1px solid var(--hairline-strong)",
        overflow: "hidden",
      }}
    >
      {/* Left sidebar */}
      <div
        style={{
          width: 170,
          background: "var(--surface-sunken)",
          borderRight: "1px solid var(--hairline)",
          padding: "14px 10px",
          display: "flex",
          flexDirection: "column",
          gap: 3,
        }}
      >
        {PANES.map((p) => {
          const active = activePane === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPane(p.id)}
              style={{
                height: 32,
                padding: "0 8px",
                borderRadius: 7,
                border: "none",
                background: active ? "var(--control-bg)" : "transparent",
                color: active ? "var(--ink)" : "var(--ink2)",
                fontSize: 13,
                fontWeight: active ? 600 : 500,
                display: "flex",
                alignItems: "center",
                gap: 9,
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 5,
                  background: p.color,
                  color: "#FFFFFF",
                  fontSize: 11,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {p.icon}
              </span>
              <span>{p.label}</span>
            </button>
          );
        })}
      </div>

      {/* Detail content */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div
          style={{
            padding: "14px 20px 10px",
            fontSize: 15,
            fontWeight: 600,
            borderBottom: "1px solid var(--hairline)",
          }}
        >
          {PANES.find((p) => p.id === activePane)?.label}
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: 16 }}>
          {activePane === "general" && (
            <>
              <Section title="Behaviour">
                <Row label="Input mode">
                  <Segmented<InputMode>
                    value={snap.config.mode}
                    options={[
                      { value: "dry-run", label: "Dry-run" },
                      { value: "guide", label: "Guide" },
                      { value: "background", label: "Background" },
                      { value: "drive", label: "Drive" },
                    ]}
                    onChange={(v) => void bridge.updateConfig({ mode: v })}
                  />
                </Row>
                <Row
                  label="Speed"
                  detail="Careful waits for the screen to settle after every step."
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "var(--ink3)" }}>Careful</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.5}
                      value={snap.config.speed}
                      onChange={(e) =>
                        void bridge.updateConfig({ speed: Number(e.target.value) })
                      }
                      style={{ width: 120, accentColor: "var(--canopy)" }}
                    />
                    <span style={{ fontSize: 11, color: "var(--ink3)" }}>Fast</span>
                  </div>
                </Row>
                <Row label="Show the buddy">
                  <SwitchPill
                    checked={snap.config.showBuddy}
                    onChange={(v) => void bridge.updateConfig({ showBuddy: v })}
                  />
                </Row>
                <Row label="Follow my cursor when idle">
                  <SwitchPill
                    checked={snap.config.followCursor}
                    onChange={(v) => void bridge.updateConfig({ followCursor: v })}
                  />
                </Row>
              </Section>

              <Section title="Drawing on screen">
                <Row
                  label="Let Freefall draw on my screen"
                  detail="Boxes, arrows, numbered steps, notes and written answers. Esc clears them."
                >
                  <SwitchPill
                    checked={snap.config.drawingOn}
                    onChange={(v) => void bridge.updateConfig({ drawingOn: v })}
                  />
                </Row>
                <Row
                  label="Let the model see its drawings"
                  detail="On: drawings are in screenshots so the model can check them. Private mode never includes them."
                >
                  <SwitchPill
                    checked={snap.config.drawingsVisible}
                    onChange={(v) => void bridge.updateConfig({ drawingsVisible: v })}
                  />
                </Row>
                <Row label="Pointer speed">
                  <Segmented<CursorSpeed>
                    value={snap.config.cursorSpeed}
                    options={[
                      { value: "slow", label: "Slow" },
                      { value: "normal", label: "Normal" },
                      { value: "fast", label: "Fast" },
                    ]}
                    onChange={(v) => void bridge.updateConfig({ cursorSpeed: v })}
                  />
                </Row>
              </Section>

              <Section title="Startup">
                <Row label="Open Freefall at login">
                  <SwitchPill
                    checked={snap.launchAtLogin}
                    onChange={(v) => void bridge.setLaunchAtLogin(v)}
                  />
                </Row>
                <Row
                  label="Check for updates once a day"
                  detail="Asks GitHub for a newer release and only tells you; nothing downloads without your OK."
                >
                  <SwitchPill
                    checked={snap.config.updateDaily}
                    onChange={(v) => void bridge.updateConfig({ updateDaily: v })}
                  />
                </Row>
              </Section>

              {safetySection}
              {brainSection}

              <Section title="Setup">
                <Row label="Onboarding">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void bridge.openWindow("onboarding")}
                  >
                    Run onboarding again
                  </button>
                </Row>
              </Section>
            </>
          )}

          {activePane === "models" && (
            <>
              {brainSection}
              <Section title="API keys">
                <Row label="Key">
                  <select
                    className="field-input mono"
                    value={keyAccount}
                    onChange={(e) => {
                      setKeyAccount(e.target.value);
                      setReplacingKey(false);
                      setKeyInput("");
                    }}
                  >
                    {KEY_ACCOUNTS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </Row>
                {snap.savedKeys.includes(keyAccount) && !replacingKey ? (
                  <Row label="Saved in Credential Manager">
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setReplacingKey(true)}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() => void bridge.deleteApiKey(keyAccount)}
                      >
                        Remove
                      </button>
                    </div>
                  </Row>
                ) : (
                  <Row label="Key value">
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        type="password"
                        className="field-input"
                        placeholder="Paste the key"
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!keyInput.trim()}
                        onClick={async () => {
                          await bridge.saveApiKey(keyAccount, keyInput.trim());
                          setKeyInput("");
                          setReplacingKey(false);
                        }}
                      >
                        Save
                      </button>
                    </div>
                  </Row>
                )}
                <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.4, padding: "4px 2px" }}>
                  Keys stay in Windows Credential Manager. Freefall hands the selected model&apos;s key (and the OpenAI key, for voice) only to the brain it starts on this PC: never to files or logs.
                </div>
              </Section>
            </>
          )}

          {activePane === "voice" && (
            <>
              <Section title="Voice">
                <Row
                  label="Microphone"
                  detail="24 kHz mono, 40 ms chunks. Opens while holding the talk keys, and stays open in Live mode."
                >
                  <select
                    className="field-input"
                    value={snap.config.microphoneId ?? ""}
                    onChange={(e) =>
                      void bridge.updateConfig({
                        microphoneId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">System default</option>
                    {mics.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </Row>
              </Section>

              <Section title="Speech to text">
                <Row
                  label="Voice stays on this PC"
                  detail="Your speech is turned into text locally. Live mode stays off while this is on."
                >
                  <SwitchPill
                    checked={snap.config.voiceLocal}
                    onChange={(v) => void bridge.updateConfig({ voiceLocal: v })}
                  />
                </Row>
                <Row label="Language">
                  <select
                    className="field-input"
                    value={snap.config.voiceLanguage}
                    onChange={(e) =>
                      void bridge.updateConfig({ voiceLanguage: e.target.value })
                    }
                  >
                    {VOICE_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Row>
                {LOCAL_SPEECH_MODELS.map((m) => {
                  const active = snap.config.speechModel === m.id;
                  return (
                    <Row
                      key={m.id}
                      label={`${m.name} (${m.size})`}
                      detail={m.note}
                    >
                      <button
                        type="button"
                        className={active ? "btn-primary" : "btn-secondary"}
                        onClick={() =>
                          void bridge.updateConfig({ speechModel: active ? "" : m.id })
                        }
                      >
                        {active ? "In use" : "Use"}
                      </button>
                    </Row>
                  );
                })}
              </Section>

              <Section title="Spoken replies">
                <Row
                  label="Speak replies"
                  detail="Off by default. Answers are always written on screen; this reads them out loud too."
                >
                  <SwitchPill
                    checked={snap.config.voiceOn}
                    onChange={(v) => void bridge.updateConfig({ voiceOn: v })}
                  />
                </Row>
                <Row label="Voice engine">
                  <Segmented<SpeechEngine>
                    value={snap.config.voiceEngine}
                    options={[
                      { value: "system", label: "On this PC" },
                      { value: "openai", label: "OpenAI (cloud)" },
                    ]}
                    onChange={(v) => void bridge.updateConfig({ voiceEngine: v })}
                  />
                </Row>
                {snap.config.voiceEngine === "system" && (
                  <Row label="Windows voice">
                    <select
                      className="field-input"
                      value={snap.config.voiceName}
                      onChange={(e) =>
                        void bridge.updateConfig({ voiceName: e.target.value })
                      }
                    >
                      <option value="">Default</option>
                      {voices.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Row>
                )}
                <Row label="Rate">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={snap.config.voiceRate}
                    onChange={(e) =>
                      void bridge.updateConfig({ voiceRate: Number(e.target.value) })
                    }
                    style={{ width: 140, accentColor: "var(--canopy)" }}
                  />
                </Row>
                <Row label="Test">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!snap.config.voiceOn}
                    onClick={() => void bridge.playTestReply()}
                  >
                    Play a test reply
                  </button>
                </Row>
              </Section>
            </>
          )}

          {activePane === "safety" && safetySection}

          {activePane === "shortcuts" && (
            <Section title="Keys">
              <Row label="Push to talk (hold)">
                <button
                  type="button"
                  className="btn-secondary mono"
                  onKeyDown={(e) => recordingFor === "talk" && handleShortcutKeyDown(e, "talk")}
                  onClick={() => setRecordingFor("talk")}
                >
                  {recordingFor === "talk" ? "Press keys..." : snap.config.shortcuts.talk}
                </button>
              </Row>
              <Row label="Open the command box">
                <button
                  type="button"
                  className="btn-secondary mono"
                  onKeyDown={(e) => recordingFor === "open" && handleShortcutKeyDown(e, "open")}
                  onClick={() => setRecordingFor("open")}
                >
                  {recordingFor === "open"
                    ? "Press keys..."
                    : snap.config.shortcuts.open ?? "None"}
                </button>
              </Row>
              <Row label="Stop everything">
                <span className="mono" style={{ fontSize: 12, padding: "4px 8px", borderRadius: 6, background: "var(--control-bg)" }}>
                  Esc Esc
                </span>
              </Row>
              <Row label="Also stop with">
                <button
                  type="button"
                  className="btn-secondary mono"
                  onKeyDown={(e) => recordingFor === "stop" && handleShortcutKeyDown(e, "stop")}
                  onClick={() => setRecordingFor("stop")}
                >
                  {recordingFor === "stop"
                    ? "Press keys..."
                    : snap.config.shortcuts.stop ?? "None"}
                </button>
              </Row>
              <Row label="Confirm / cancel">
                <span className="mono" style={{ fontSize: 12, color: "var(--ink2)" }}>
                  Enter / Esc
                </span>
              </Row>
              <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.4, padding: "4px 2px" }}>
                Esc twice always stops everything and cannot be changed.
              </div>
              {snap.config.shortcuts.talk !== "Ctrl+Space" && (
                <div>
                  <button
                    type="button"
                    className="btn-link accent"
                    onClick={() =>
                      void bridge.updateConfig({
                        shortcuts: { ...snap.config.shortcuts, talk: "Ctrl+Space" },
                      })
                    }
                  >
                    Restore Ctrl+Space
                  </button>
                </div>
              )}
            </Section>
          )}

          {activePane === "privacy" && (
            <>
              <Section title="What leaves your PC">
                <Row label="Share">
                  <Segmented<CaptureMode>
                    value={snap.config.captureMode}
                    options={[
                      { value: "screen", label: "Whole screen" },
                      { value: "app", label: "Private mode: one app" },
                    ]}
                    onChange={(v) => void bridge.updateConfig({ captureMode: v })}
                  />
                </Row>
                {snap.config.captureMode === "app" && (
                  <Row label="App to share">
                    <select
                      className="field-input"
                      value={snap.config.privateApp}
                      onChange={(e) =>
                        void bridge.updateConfig({ privateApp: e.target.value })
                      }
                    >
                      <option value="">Pick an app</option>
                      {apps.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </Row>
                )}
                <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.45 }}>
                  {snap.sendingText}.{" "}
                  {snap.config.captureMode === "screen"
                    ? "Every window on the display you are using streams to the model while Freefall runs."
                    : "Only that app's windows are sent; everything else is blacked out."}
                </div>
              </Section>

              <Section title="What the model sees">
                <Row
                  label="Let the model see Freefall"
                  detail="Off: the buddy, pills and popover are excluded from screen capture (WDA_EXCLUDEFROMCAPTURE)."
                >
                  <SwitchPill
                    checked={snap.config.letModelSeeFreefall}
                    onChange={(v) =>
                      void bridge.updateConfig({ letModelSeeFreefall: v })
                    }
                  />
                </Row>
              </Section>

              <Section title="Memory">
                <Row
                  label="Remember my recent tasks and preferences"
                  detail="Kept locally in ~/.freefall/memory.json. A short summary goes with each request."
                >
                  <SwitchPill
                    checked={snap.config.memoryEnabled}
                    onChange={(v) => void bridge.updateConfig({ memoryEnabled: v })}
                  />
                </Row>
                {memory.preferences.length === 0 && memory.tasks.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--ink3)" }}>Nothing remembered yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--ink2)" }}>
                    {memory.preferences.map((p, i) => (
                      <div key={i}>Preference: {p}</div>
                    ))}
                    {memory.tasks.map((t, i) => (
                      <div key={i}>Task: {t}</div>
                    ))}
                  </div>
                )}
                <div>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={memory.preferences.length === 0 && memory.tasks.length === 0}
                    onClick={() => void bridge.clearMemory().then(setMemory)}
                  >
                    Clear memory
                  </button>
                </div>
              </Section>

              <Section title="Notes for one app">
                {Object.entries(appNotes.apps).map(([app, lines]) => (
                  <Row key={app} label={app} detail={lines.join(" · ")}>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => void bridge.removeAppNote(app).then(setAppNotes)}
                    >
                      Remove
                    </button>
                  </Row>
                ))}
                <div style={{ display: "flex", gap: 8 }}>
                  <select
                    className="field-input"
                    value={noteApp}
                    onChange={(e) => setNoteApp(e.target.value)}
                    style={{ width: 150 }}
                  >
                    <option value="">Choose app</option>
                    {apps.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="One line, up to 200 characters"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={!noteApp || !noteText.trim()}
                    onClick={async () => {
                      const next = await bridge.addAppNote(noteApp, noteText.trim());
                      setAppNotes(next);
                      setNoteText("");
                    }}
                  >
                    Add note
                  </button>
                </div>
              </Section>

              <Section title="Windows Permissions">
                <Row label="Screen Capture (Windows.Graphics.Capture)">
                  <StatusOpen ok={snap.permissions.screen} onOpen={() => void bridge.openSettingsPane("screen")} />
                </Row>
                <Row label="Accessibility (UI Automation)">
                  <StatusOpen ok={snap.permissions.accessibility} onOpen={() => void bridge.openSettingsPane("accessibility")} />
                </Row>
                <Row label="Microphone">
                  <StatusOpen ok={snap.permissions.microphone} onOpen={() => void bridge.openSettingsPane("microphone")} />
                </Row>
              </Section>
            </>
          )}

          {activePane === "about" && (
            <Section title="">
              <div style={{ display: "flex", alignItems: "center", gap: 14, padding: 6 }}>
                <DropMark size={38} />
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>Freefall for Windows</div>
                  <div style={{ fontSize: 12.5, color: "var(--ink2)" }}>
                    Version {snap.version}. Open source, model-agnostic.
                  </div>
                </div>
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
    {title && (
      <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink2)", paddingLeft: 2 }}>
        {title}
      </div>
    )}
    <div
      style={{
        background: "var(--surface-sunken)",
        border: "1px solid var(--hairline)",
        borderRadius: 10,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      {children}
    </div>
  </div>
);

const Row: React.FC<{
  label: string;
  detail?: string;
  children: React.ReactNode;
}> = ({ label, detail, children }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 13, color: "var(--ink)" }}>{label}</div>
      {detail && (
        <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 2, lineHeight: 1.35 }}>
          {detail}
        </div>
      )}
    </div>
    <div style={{ flexShrink: 0 }}>{children}</div>
  </div>
);

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div
      style={{
        display: "inline-flex",
        gap: 2,
        padding: 2,
        borderRadius: 7,
        background: "var(--surface)",
        border: "1px solid var(--hairline)",
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            style={{
              height: 24,
              padding: "0 10px",
              borderRadius: 5,
              border: "none",
              background: on ? "var(--control-bg)" : "transparent",
              color: on ? "var(--ink)" : "var(--ink2)",
              fontSize: 12,
              fontWeight: on ? 600 : 500,
              cursor: "pointer",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const StatusOpen: React.FC<{ ok: boolean; onOpen: () => void }> = ({ ok, onOpen }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
    <span style={{ color: ok ? "var(--landed)" : "var(--ink3)", fontSize: 13 }}>
      {ok ? "✓" : "○"}
    </span>
    <button type="button" className="btn-secondary" style={{ minHeight: 24, padding: "2px 10px", fontSize: 12 }} onClick={onOpen}>
      Open
    </button>
  </div>
);
