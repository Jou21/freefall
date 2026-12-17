import React, { useState } from "react";
import { DropMark } from "../components/DropBuddy";
import { bridge, PROVIDERS } from "../lib/bridge";
import type { InputMode, UiSnapshot } from "../lib/types";

interface PopoverWindowProps {
  snap: UiSnapshot;
}

const MODES: { value: InputMode; label: string }[] = [
  { value: "dry-run", label: "Dry-run" },
  { value: "guide", label: "Guide" },
  { value: "background", label: "Background" },
  { value: "drive", label: "Drive" },
];

const MODE_NOTES: Record<InputMode, string> = {
  "dry-run": "Plans every step and draws where it would act. Clicks nothing.",
  guide: "Explains, points and draws on screen. You click.",
  background: "Acts inside the chosen app without moving your mouse.",
  drive: "Uses your mouse and keyboard. Press Esc twice to stop.",
};

export const PopoverWindow: React.FC<PopoverWindowProps> = ({ snap }) => {
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [copiedNote, setCopiedNote] = useState<string | null>(null);
  const [dismissedAnswer, setDismissedAnswer] = useState<string | null>(null);

  const chosen = PROVIDERS.find((p) => p.name === snap.config.provider) ?? PROVIDERS[3];
  const hasKey = chosen.keyAccount ? snap.savedKeys.includes(chosen.keyAccount) : true;
  const needsRealModel = chosen.scripted || !hasKey;

  const statusDisplay = (() => {
    switch (snap.status) {
      case "off":
        return { text: "Not connected", color: "var(--ink3)" };
      case "connecting":
        return { text: "Connecting", color: "var(--hold)" };
      case "unreachable":
        return { text: "Not reachable", color: "var(--cutaway)" };
      case "connected":
        return snap.listening
          ? { text: "Listening", color: "var(--canopy)" }
          : { text: "Ready", color: "var(--landed)" };
    }
  })();

  const submitAsk = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setDraft("");
    setDismissedAnswer(null);
    void bridge.askTask(trimmed);
  };

  const ago = (startedMs: number) => {
    const sec = Math.max(60, (Date.now() - startedMs) / 1000);
    if (sec < 3600) return `${Math.max(1, Math.floor(sec / 60))} m`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} h`;
    return new Date(startedMs).toLocaleDateString("en-US", { weekday: "short" });
  };

  const visibleAnswer =
    snap.answer && snap.answer !== dismissedAnswer ? snap.answer : null;

  return (
    <div
      style={{
        width: 360,
        background: "var(--surface)",
        color: "var(--ink)",
        borderRadius: 14,
        border: "1px solid var(--hairline-strong)",
        boxShadow: "var(--shadow-lg)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Header */}
      <div
        data-tauri-drag-region
        className="drag-region"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "12px 14px 10px",
        }}
      >
        <DropMark size={16} />
        <span style={{ fontSize: 13, fontWeight: 600 }}>Freefall</span>
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: statusDisplay.color,
            }}
          />
          <span style={{ fontSize: 11, color: "var(--ink2)", fontWeight: 500 }}>
            {statusDisplay.text}
          </span>
        </div>
        <button
          type="button"
          title="Settings"
          onClick={() => void bridge.openWindow("settings")}
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            border: "none",
            background: "transparent",
            color: "var(--ink2)",
            cursor: "pointer",
            fontSize: 14,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          ⚙
        </button>
      </div>

      {/* Brain warning */}
      {snap.brainNote && snap.status !== "connected" && (
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            padding: "0 14px 10px",
            fontSize: 12,
            color: "var(--ink2)",
          }}
        >
          {snap.status === "unreachable" ? (
            <span style={{ color: "var(--cutaway)" }}>▲</span>
          ) : (
            <span className="spinner" style={{ marginTop: 2 }} />
          )}
          <span style={{ flex: 1, lineHeight: 1.35 }}>{snap.brainNote}</span>
        </div>
      )}

      {/* Sending indicator */}
      {snap.status === "connected" && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "0 14px 10px",
            fontSize: 12,
            color: "var(--ink2)",
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "var(--canopy)",
              flexShrink: 0,
            }}
          />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {snap.sendingText}
          </span>
        </div>
      )}

      {/* Model offer banner if Demo or missing key */}
      {needsRealModel && (
        <div style={{ padding: "0 14px 10px" }}>
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: "var(--surface-sunken)",
              border: "1px solid rgba(242, 166, 0, 0.55)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", gap: 8, fontSize: 12, lineHeight: 1.35 }}>
              <span style={{ color: "var(--hold)" }}>▲</span>
              <span>
                {chosen.scripted
                  ? "The Demo model cannot act on apps. Pick a real model in Settings."
                  : `Add your ${chosen.name} key in Settings > Models to run tasks.`}
              </span>
            </div>
            <div>
              <button
                type="button"
                className="btn-primary"
                style={{ fontSize: 12, minHeight: 26, padding: "4px 10px" }}
                onClick={() => void bridge.openWindow("settings")}
              >
                Pick a model
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ask field */}
      <div style={{ padding: "0 14px" }}>
        <div
          style={{
            height: 40,
            padding: "0 8px 0 6px",
            borderRadius: 8,
            background: "var(--surface-sunken)",
            border: focused
              ? "1.5px solid rgba(255, 98, 51, 0.65)"
              : "1px solid var(--hairline)",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <button
            type="button"
            title={`Talk: hold ${snap.config.shortcuts.talk}`}
            onClick={() =>
              snap.listening ? void bridge.stopListening() : void bridge.startListening()
            }
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              border: snap.listening ? "none" : "1.2px solid var(--canopy)",
              background: snap.listening ? "var(--canopy)" : "transparent",
              color: snap.listening ? "#FFFFFF" : "var(--canopy)",
              fontSize: 12,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            🎙
          </button>
          <input
            type="text"
            value={draft}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitAsk();
            }}
            placeholder="Ask Freefall to do something"
            style={{
              flex: 1,
              border: "none",
              background: "transparent",
              color: "var(--ink)",
              fontSize: 13,
              outline: "none",
            }}
          />
        </div>
      </div>

      {/* Talk hint */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "6px 14px 0",
          fontSize: 11,
          color: "var(--ink2)",
        }}
      >
        <span>Hold</span>
        <span
          className="mono"
          style={{
            padding: "1px 6px",
            borderRadius: 5,
            background: "var(--control-bg)",
            border: "1px solid var(--hairline-strong)",
            color: "var(--ink)",
            fontSize: 10.5,
            fontWeight: 600,
          }}
        >
          {snap.config.shortcuts.talk}
        </span>
        <span>to talk from any app</span>
        <div style={{ flex: 1 }} />
        <span style={{ color: "var(--ink3)" }}>Instant: &ldquo;scroll down&rdquo;</span>
      </div>

      {/* Live toggle + Mode segments */}
      <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: snap.live ? "var(--canopy)" : "var(--ink3)",
            }}
          />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Live</div>
            <div style={{ fontSize: 11, color: "var(--ink2)" }}>
              {snap.live ? snap.liveDetail ?? "Listening and watching" : "Talk while it watches and acts"}
            </div>
          </div>
          <SwitchPill
            checked={snap.live}
            disabled={snap.config.voiceLocal}
            onChange={(on) => void bridge.setLive(on)}
          />
        </div>

        {/* Segmented Mode picker */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            gap: 3,
            padding: 3,
            borderRadius: 8,
            background: "var(--surface-sunken)",
            border: "1px solid var(--hairline)",
          }}
        >
          {MODES.map((m) => {
            const active = snap.config.mode === m.value;
            const disabled = m.value === "drive" && !snap.config.driveConsent;
            return (
              <button
                key={m.value}
                type="button"
                disabled={disabled}
                onClick={() => void bridge.updateConfig({ mode: m.value })}
                style={{
                  height: 26,
                  borderRadius: 6,
                  border: "none",
                  background: active ? "var(--control-bg)" : "transparent",
                  color: active ? "var(--ink)" : "var(--ink2)",
                  fontSize: 11.5,
                  fontWeight: active ? 600 : 500,
                  cursor: disabled ? "not-allowed" : "pointer",
                  opacity: disabled ? 0.45 : 1,
                  boxShadow: active ? "0 1px 2px rgba(0,0,0,0.2)" : undefined,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: 12, color: "var(--ink2)", lineHeight: 1.35 }}>
          {chosen.scripted && snap.config.mode !== "guide"
            ? "The Demo model always runs as a dry run (or Guide): it plans and clicks nothing."
            : MODE_NOTES[snap.config.mode]}
        </div>
      </div>

      {/* Answer card */}
      {visibleAnswer && (
        <>
          <div style={{ height: 1, background: "var(--hairline)" }} />
          <div style={{ padding: 14 }}>
            <div
              style={{
                padding: 10,
                borderRadius: 10,
                background: "var(--surface-sunken)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center" }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ink2)", textTransform: "uppercase", letterSpacing: 0.5 }}>
                  {snap.answerIsProblem ? "What happened" : "Answer"}
                </span>
                <div style={{ flex: 1 }} />
                <button
                  type="button"
                  className="btn-link"
                  style={{ fontSize: 11.5, padding: "1px 4px" }}
                  onClick={() => setDismissedAnswer(snap.answer)}
                >
                  Dismiss
                </button>
              </div>
              <div style={{ fontSize: 12.5, lineHeight: 1.45, color: "var(--ink)", userSelect: "text" }}>
                {visibleAnswer}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: 24, padding: "2px 10px", fontSize: 12 }}
                  onClick={() => {
                    void bridge.copyText(visibleAnswer);
                    setCopiedNote("Copied");
                    setTimeout(() => setCopiedNote(null), 1200);
                  }}
                >
                  Copy
                </button>
                {!snap.answerIsProblem && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: 24, padding: "2px 10px", fontSize: 12 }}
                    onClick={() => void bridge.insertAnswer()}
                  >
                    Insert
                  </button>
                )}
                <div style={{ flex: 1 }} />
                {copiedNote && (
                  <span style={{ fontSize: 11, color: "var(--ink2)" }}>{copiedNote}</span>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Active task "Now" */}
      {snap.currentTask && (
        <>
          <div style={{ height: 1, background: "var(--hairline)" }} />
          <div style={{ padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--ink2)", marginBottom: 8 }}>
              Now
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 10,
                background: "var(--surface-sunken)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {snap.currentTask.title}
                </span>
                <button
                  type="button"
                  onClick={() => void bridge.stopTask()}
                  style={{
                    height: 22,
                    padding: "0 8px",
                    borderRadius: 999,
                    background: "var(--surface)",
                    border: "1px solid var(--hairline-strong)",
                    color: "var(--ink)",
                    fontSize: 11.5,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ width: 7, height: 7, borderRadius: 1.5, background: "var(--cutaway)" }} />
                  Stop
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {snap.currentTask.steps.map((s) => (
                  <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, height: 22 }}>
                    <span
                      style={{
                        fontSize: 11,
                        color:
                          s.status === "done"
                            ? "var(--landed)"
                            : s.status === "active"
                            ? "var(--canopy)"
                            : "var(--ink3)",
                      }}
                    >
                      {s.status === "done" ? "✓" : s.status === "active" ? "●" : "○"}
                    </span>
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: s.status === "active" ? 600 : 400,
                        color: s.status === "todo" ? "var(--ink3)" : "var(--ink)",
                        flex: 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {s.text}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Recent tasks */}
      <div style={{ height: 1, background: "var(--hairline)" }} />
      <div style={{ padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ink2)" }}>Recent</span>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className="btn-link"
            style={{ fontSize: 11.5, padding: 0 }}
            onClick={() => void bridge.openWindow("history")}
          >
            See all
          </button>
        </div>
        {snap.recentTasks.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ink2)", height: 26, display: "flex", alignItems: "center" }}>
            Nothing yet. Ask for something above.
          </div>
        ) : (
          snap.recentTasks.map((t) => (
            <div
              key={t.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                height: 26,
                fontSize: 12.5,
              }}
            >
              <span style={{ color: t.landed ? "var(--landed)" : "var(--cutaway)", fontSize: 11 }}>
                {t.landed ? "✓" : "✕"}
              </span>
              <span
                style={{
                  flex: 1,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {t.title}
              </span>
              <span className="mono" style={{ fontSize: 11, color: "var(--ink3)" }}>
                {t.durationS.toFixed(1)} s
              </span>
              <span style={{ fontSize: 11, color: "var(--ink3)", width: 36, textAlign: "right" }}>
                {ago(t.startedMs)}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div style={{ height: 1, background: "var(--hairline)" }} />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "8px 14px",
        }}
      >
        <button
          type="button"
          className="btn-link"
          style={{ padding: 0, fontSize: 12 }}
          onClick={() => void bridge.openWindow("history")}
        >
          History
        </button>
        <button
          type="button"
          className="btn-link"
          style={{ padding: 0, fontSize: 12 }}
          onClick={() => void bridge.openWindow("settings")}
        >
          Settings
        </button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="btn-link"
          style={{ padding: 0, fontSize: 12 }}
          onClick={() => void bridge.quitApp()}
        >
          Quit
        </button>
      </div>
    </div>
  );
};

export const SwitchPill: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}> = ({ checked, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    style={{
      width: 34,
      height: 19,
      borderRadius: 999,
      border: "none",
      padding: 2,
      background: checked ? "var(--canopy)" : "var(--hairline-strong)",
      display: "flex",
      alignItems: "center",
      justifyContent: checked ? "flex-end" : "flex-start",
      cursor: disabled ? "not-allowed" : "pointer",
      opacity: disabled ? 0.5 : 1,
      transition: "background 150ms ease",
      flexShrink: 0,
    }}
  >
    <span
      style={{
        width: 15,
        height: 15,
        borderRadius: "50%",
        background: "#FFFFFF",
        boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
      }}
    />
  </button>
);
