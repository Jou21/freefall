import React, { useEffect, useRef, useState } from "react";
import { DropBuddy } from "../components/DropBuddy";
import { bridge } from "../lib/bridge";
import type { OverlayState } from "../lib/types";

interface OverlayWindowProps {
  overlay: OverlayState;
  contained?: boolean;
}

/**
 * Full-screen transparent Windows overlay:
 * - Animated orange Drop buddy with concentric listening rings & breathing float
 * - Live voice waveform + transcript pill ("Find Jev in Directory|") matching screenshots 1 & 2
 * - Status LabelPill with Stop square button
 * - ConfirmPill with circular SVG countdown ring + Cancel / Now (hover pauses)
 * - SpeechBubble with pointed tail
 * - DrawLayer (rect, circle, highlight, arrow, step badge, note) + AnswerCard
 */
export const OverlayWindow: React.FC<OverlayWindowProps> = ({ overlay, contained = false }) => {
  const [confirmHover, setConfirmHover] = useState(false);
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const answerCardRef = useRef<HTMLDivElement | null>(null);
  const confirmPillRef = useRef<HTMLDivElement | null>(null);
  const labelPillRef = useRef<HTMLDivElement | null>(null);
  const buddyRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number }>({ x: overlay.x, y: overlay.y });
  const velRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const targetRef = useRef<{ x: number; y: number }>({ x: overlay.x, y: overlay.y });

  const setInteractive = (active: boolean) => {
    if (!contained) {
      void bridge.setOverlayInteractive(active);
    }
  };

  useEffect(() => {
    if (!overlay.confirm) setConfirmHover(false);
  }, [overlay.confirm]);

  useEffect(() => {
    targetRef.current = { x: overlay.x, y: overlay.y };
    if (contained) {
      posRef.current = { x: overlay.x, y: overlay.y };
      velRef.current = { x: 0, y: 0 };
    }
  }, [contained, overlay.x, overlay.y]);

  useEffect(() => {
    if (contained || !overlay.visible) return;
    let rafId = 0;
    let lastTs = performance.now();
    const k = 120.0;
    const damp = 2 * Math.sqrt(k) * 0.72;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const pos = posRef.current;
      const vel = velRef.current;
      const target = targetRef.current;

      const dx = target.x - pos.x;
      const dy = target.y - pos.y;
      const dist = Math.hypot(dx, dy);
      const speed = Math.hypot(vel.x, vel.y);

      if (dist < 0.25 && speed < 1.0) {
        pos.x = target.x;
        pos.y = target.y;
        vel.x = 0;
        vel.y = 0;
      } else {
        const ax = k * dx - damp * vel.x;
        const ay = k * dy - damp * vel.y;
        vel.x += ax * dt;
        vel.y += ay * dt;
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;
      }

      if (buddyRef.current) {
        buddyRef.current.style.transform = `translate3d(${pos.x - 3}px, ${pos.y - 3}px, 0)`;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [contained, overlay.visible]);

  useEffect(() => {
    if (contained) return;
    const collect = () => {
      const rects: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const ref of [answerCardRef, confirmPillRef, labelPillRef]) {
        const el = ref.current;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          rects.push({ x: r.left - 6, y: r.top - 6, width: r.width + 12, height: r.height + 12 });
        }
      }
      bridge.reportOverlayRects(rects);
    };
    const raf = requestAnimationFrame(collect);
    const hasInteractive = Boolean(overlay.confirm || overlay.label || overlay.answerCard);
    const intervalId = hasInteractive ? window.setInterval(collect, 80) : null;
    return () => {
      cancelAnimationFrame(raf);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [contained, overlay.answerCard, overlay.confirm, overlay.label, overlay.x, overlay.y]);

  if (!overlay.visible) return null;

  const showSpeechBubble = Boolean(overlay.bubble && overlay.bubble.trim().length > 0);
  const showWaveformPill =
    !showSpeechBubble &&
    !overlay.confirm &&
    (overlay.listening || Boolean(overlay.transcript && overlay.transcript.trim().length > 0));
  const bubbleOnRight = overlay.x < 280;

  return (
    <div
      style={{
        position: contained ? "absolute" : "fixed",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
      }}
    >
      {/* Draw Layer */}
      {overlay.ink.map((item) => {
        if (item.shape === "rect" || item.shape === "highlight") {
          return (
            <div
              key={item.id}
              style={{
                position: "absolute",
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                borderRadius: 8,
                border: `2px solid ${item.color || "#FF6233"}`,
                background:
                  item.shape === "highlight" ? "rgba(255, 98, 51, 0.14)" : "transparent",
              }}
            />
          );
        }
        if (item.shape === "circle") {
          return (
            <div
              key={item.id}
              style={{
                position: "absolute",
                left: item.x,
                top: item.y,
                width: item.width,
                height: item.height,
                borderRadius: "50%",
                border: `2px dashed ${item.color || "#FF6233"}`,
              }}
            />
          );
        }
        if (item.shape === "step") {
          return (
            <div
              key={item.id}
              style={{
                position: "absolute",
                left: item.x - 12,
                top: item.y - 12,
                width: 24,
                height: 24,
                borderRadius: "50%",
                background: item.color || "#FF6233",
                color: "#FFFFFF",
                fontSize: 12,
                fontWeight: 800,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "0 3px 10px rgba(0,0,0,0.28)",
              }}
            >
              {item.stepNum ?? 1}
            </div>
          );
        }
        if (item.shape === "note" && item.text) {
          return (
            <div
              key={item.id}
              className="floating-surface"
              style={{
                position: "absolute",
                left: item.x,
                top: item.y,
                maxWidth: 260,
                padding: "8px 12px",
                borderRadius: 10,
                borderLeft: `3.5px solid ${item.color || "#FF6233"}`,
                fontSize: 12.5,
                color: "var(--ink)",
              }}
            >
              {item.text}
            </div>
          );
        }
        return null;
      })}

      {/* Answer Card */}
      {overlay.answerCard && (
        <div
          ref={answerCardRef}
          className="floating-surface"
          onMouseEnter={() => setInteractive(true)}
          onMouseLeave={() => setInteractive(false)}
          style={{
            pointerEvents: "auto",
            position: "absolute",
            right: 24,
            top: 24,
            width: 360,
            maxHeight: 340,
            borderRadius: 14,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "10px 14px 6px",
              fontSize: 11.5,
              color: "var(--ink2)",
            }}
          >
            <span style={{ color: "var(--canopy)", fontWeight: 700 }}>●</span>
            <span>Freefall</span>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-link"
              style={{ fontSize: 11.5, padding: "2px 6px" }}
              onClick={() => {
                void bridge.copyText(overlay.answerCard ?? "");
                setCopiedAnswer(true);
                setTimeout(() => setCopiedAnswer(false), 1400);
              }}
            >
              {copiedAnswer ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className="btn-link"
              style={{ fontSize: 13, padding: "2px 6px" }}
              onClick={() => void bridge.clearDrawings()}
            >
              ×
            </button>
          </div>
          <div
            style={{
              padding: "4px 14px 14px",
              fontSize: 13,
              lineHeight: 1.5,
              color: "var(--ink)",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {renderAnswerBlocks(overlay.answerCard)}
          </div>
        </div>
      )}

      {/* Companion Drop + Waveform Transcript Pill + Label / Confirm Pill */}
      <div
        ref={buddyRef}
        style={
          contained
            ? {
                position: "absolute",
                left: overlay.x,
                top: overlay.y,
                transform: "translate(-3px, -3px)",
              }
            : {
                position: "absolute",
                left: 0,
                top: 0,
                transform: `translate3d(${posRef.current.x - 3}px, ${posRef.current.y - 3}px, 0)`,
                willChange: "transform",
              }
        }
      >
        {/* Voice waveform + live transcript pill left of Drop (Screenshots 1 & 2) */}
        {showWaveformPill && (
          <div
            style={{
              position: "absolute",
              right: 54,
              top: 2,
              height: 32,
              padding: "0 12px",
              borderRadius: 10,
              background: "rgba(255, 255, 255, 0.96)",
              color: "#15171C",
              border: "1px solid rgba(21, 23, 28, 0.10)",
              boxShadow: "0 6px 18px rgba(15, 23, 42, 0.16), 0 1px 3px rgba(15, 23, 42, 0.08)",
              display: "flex",
              alignItems: "center",
              gap: 9,
              whiteSpace: "nowrap",
            }}
          >
            {/* 6 animated orange equalizer bars */}
            <div style={{ display: "flex", alignItems: "center", gap: 2, height: 14 }}>
              {[0.55, 0.95, 0.4, 0.85, 0.5, 0.75].map((h, i) => (
                <span
                  key={i}
                  style={{
                    width: 2,
                    height: 12 * Math.max(0.35, h * (0.65 + overlay.micLevel * 0.5)),
                    borderRadius: 99,
                    background: "#FF6233",
                    animation: `ff-wave ${0.45 + i * 0.09}s ease-in-out infinite`,
                  }}
                />
              ))}
            </div>
            <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: "-0.1px" }}>
              {overlay.transcript ?? ""}
            </span>
            <span
              style={{
                width: 1.5,
                height: 15,
                background: "#FF6233",
                marginLeft: -6,
                animation: "ff-caret 1s step-end infinite",
              }}
            />
          </div>
        )}

        {/* Speech Bubble */}
        {showSpeechBubble && (
          <div
            className="floating-surface"
            style={{
              position: "absolute",
              ...(bubbleOnRight ? { left: 52 } : { right: 52 }),
              top: -4,
              width: "max-content",
              maxWidth: 280,
              padding: "9px 13px",
              borderRadius: 14,
              fontSize: 13,
              lineHeight: 1.4,
              fontWeight: 500,
              color: "var(--ink)",
              whiteSpace: "normal",
              wordBreak: "break-word",
            }}
          >
            {overlay.bubble}
          </div>
        )}

        {/* Drop Buddy */}
        <DropBuddy
          state={overlay.buddyState}
          size={36}
          micLevel={overlay.micLevel}
          rings={overlay.listening ? 2 : 0}
        />

        {/* Confirm Pill or Label Pill below the Drop */}
        {overlay.confirm ? (
          <div
            ref={confirmPillRef}
            className="floating-surface"
            onMouseEnter={() => {
              setConfirmHover(true);
              setInteractive(true);
            }}
            onMouseLeave={() => {
              setConfirmHover(false);
              setInteractive(false);
            }}
            style={{
              pointerEvents: "auto",
              position: "absolute",
              top: 46,
              left: "50%",
              transform: "translateX(-50%)",
              height: 34,
              padding: "0 7px",
              borderRadius: 999,
              display: "flex",
              alignItems: "center",
              gap: 8,
              whiteSpace: "nowrap",
            }}
          >
            {/* Countdown ring */}
            <div style={{ position: "relative", width: 22, height: 22, flexShrink: 0 }}>
              <svg width="22" height="22" viewBox="0 0 22 22">
                <circle
                  cx="11"
                  cy="11"
                  r="9"
                  fill="none"
                  stroke={confirmHover ? "rgba(242,166,0,0.28)" : "var(--hairline-strong)"}
                  strokeWidth="2.2"
                />
                <circle
                  cx="11"
                  cy="11"
                  r="9"
                  fill="none"
                  stroke="var(--hold)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 9}
                  strokeDashoffset={
                    2 *
                    Math.PI *
                    9 *
                    (1 -
                      Math.max(
                        0,
                        Math.min(
                          1,
                          overlay.confirm.totalS > 0
                            ? overlay.confirm.remainingS / overlay.confirm.totalS
                            : 0
                        )
                      ))
                  }
                  transform="rotate(-90 11 11)"
                />
              </svg>
              <span
                className="mono"
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 10.5,
                  fontWeight: 700,
                }}
              >
                {Math.ceil(overlay.confirm.remainingS)}
              </span>
            </div>

            <span style={{ fontSize: 12, fontWeight: 600 }}>{overlay.confirm.summary}</span>
            <span style={{ fontSize: 12, color: "var(--ink2)" }}>
              in {Math.ceil(overlay.confirm.remainingS)} s
            </span>
            <span style={{ width: 1, height: 18, background: "var(--hairline-strong)" }} />

            <button
              type="button"
              onClick={() =>
                void bridge.answerConfirm(overlay.confirm!.id, false, "click")
              }
              style={{
                border: "none",
                borderRadius: 999,
                height: 22,
                padding: "0 9px",
                background: "var(--hairline)",
                color: "var(--ink)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                void bridge.answerConfirm(overlay.confirm!.id, true, "click")
              }
              style={{
                border: "none",
                borderRadius: 999,
                height: 22,
                padding: "0 9px",
                background: "transparent",
                color: "var(--canopy)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Now
            </button>
          </div>
        ) : (
          overlay.label && (
            <div
              ref={labelPillRef}
              className="floating-surface"
              onMouseEnter={() => setInteractive(true)}
              onMouseLeave={() => setInteractive(false)}
              style={{
                pointerEvents: "auto",
                position: "absolute",
                top: 44,
                left: "50%",
                transform: "translateX(-50%)",
                height: 26,
                padding: "0 4px 0 10px",
                borderRadius: 999,
                display: "flex",
                alignItems: "center",
                gap: 7,
                whiteSpace: "nowrap",
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background:
                    overlay.buddyState === "error"
                      ? "var(--cutaway)"
                      : overlay.buddyState === "done"
                      ? "var(--landed)"
                      : overlay.buddyState === "waiting" || overlay.buddyState === "paused"
                      ? "var(--hold)"
                      : "var(--canopy)",
                }}
              />
              <span style={{ fontSize: 12, fontWeight: 600 }}>{overlay.label}</span>
              <button
                type="button"
                title="Stop task (Esc twice)"
                onClick={() => void bridge.stopTask()}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: "50%",
                  border: "none",
                  background: "var(--hairline)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 1.5,
                    background: "var(--ink)",
                  }}
                />
              </button>
            </div>
          )
        )}
      </div>
    </div>
  );
};

function renderInlineMarkdown(text: string): React.ReactNode[] {
  // Bold (**text**) and inline code (`code`) only; links stay plain text (matching macOS security rule).
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return (
        <strong key={i} style={{ fontWeight: 600 }}>
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="mono"
          style={{
            fontSize: 11.5,
            padding: "1px 4px",
            borderRadius: 4,
            background: "var(--surface-sunken)",
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function renderAnswerBlocks(raw: string): React.ReactNode[] {
  return raw.split("\n").map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={idx} style={{ height: 2 }} />;
    if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
      const heading = trimmed.replace(/^#+\s*/, "");
      return (
        <div key={idx} style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
          {renderInlineMarkdown(heading)}
        </div>
      );
    }
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      return (
        <div key={idx} style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
          <span
            style={{
              width: 5,
              height: 5,
              borderRadius: "50%",
              background: "var(--canopy)",
              flexShrink: 0,
              transform: "translateY(-1px)",
            }}
          />
          <span>{renderInlineMarkdown(trimmed.slice(2))}</span>
        </div>
      );
    }
    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
    if (numMatch) {
      return (
        <div key={idx} style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
          <span
            style={{
              width: 17,
              height: 17,
              borderRadius: "50%",
              background: "var(--canopy)",
              color: "#FFFFFF",
              fontSize: 10.5,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            {numMatch[1]}
          </span>
          <span>{renderInlineMarkdown(numMatch[2])}</span>
        </div>
      );
    }
    return <div key={idx}>{renderInlineMarkdown(trimmed)}</div>;
  });
}
