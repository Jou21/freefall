import React, { useMemo, useState } from "react";
import { bridge } from "../lib/bridge";
import type { TaskRecord, UiSnapshot } from "../lib/types";

const CLOCK_NAMES = ["See", "Send", "Think", "Act", "App", "Check"] as const;
const CLOCK_COLORS = [
  "var(--ink3)",
  "rgba(140, 145, 156, 0.5)",
  "var(--canopy)",
  "rgba(255, 143, 97, 0.65)",
  "var(--sky)",
  "rgba(94, 155, 255, 0.45)",
];

interface HistoryWindowProps {
  snap: UiSnapshot;
}

export const HistoryWindow: React.FC<HistoryWindowProps> = ({ snap }) => {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedLog, setCopiedLog] = useState(false);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term
      ? snap.allTasks.filter((t) => t.title.toLowerCase().includes(term))
      : snap.allTasks;
  }, [snap.allTasks, query]);

  const groups = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86_400_000;

    const today: TaskRecord[] = [];
    const yesterday: TaskRecord[] = [];
    const earlier: TaskRecord[] = [];
    for (const t of filtered) {
      if (t.startedMs >= startOfToday) today.push(t);
      else if (t.startedMs >= startOfYesterday) yesterday.push(t);
      else earlier.push(t);
    }
    return [
      { label: "Today", items: today },
      { label: "Yesterday", items: yesterday },
      { label: "Earlier", items: earlier },
    ].filter((g) => g.items.length > 0);
  }, [filtered]);

  const detail =
    filtered.find((t) => t.id === selectedId) ??
    filtered.find((t) => t.state !== "active") ??
    filtered[0] ??
    null;

  const maxStepMs = detail
    ? Math.max(1, ...detail.steps.map((s) => s.totalMs))
    : 1;
  const totalWaited = detail
    ? detail.steps.reduce((acc, s) => acc + (s.waitedMs ?? 0), 0)
    : 0;

  return (
    <div
      style={{
        width: 780,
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
          width: 230,
          background: "var(--surface-sunken)",
          borderRight: "1px solid var(--hairline)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ padding: 10, borderBottom: "1px solid var(--hairline)" }}>
          <input
            type="search"
            className="field-input"
            placeholder="Search tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ width: "100%", fontSize: 12.5 }}
          />
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 8, display: "flex", flexDirection: "column", gap: 10 }}>
          {groups.map((g) => (
            <div key={g.label}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "var(--ink3)", padding: "2px 8px 4px" }}>
                {g.label}
              </div>
              {g.items.map((t) => {
                const active = detail?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: 7,
                      border: "none",
                      background: active ? "var(--control-bg)" : "transparent",
                      color: "var(--ink)",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        color:
                          t.state === "active"
                            ? "var(--canopy)"
                            : t.landed
                            ? "var(--landed)"
                            : "var(--cutaway)",
                      }}
                    >
                      {t.state === "active" ? "●" : t.landed ? "✓" : "✕"}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: active ? 600 : 400,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {t.title}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--ink3)" }}>
                        {new Date(t.startedMs).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </div>
                    <span className="mono" style={{ fontSize: 11, color: "var(--ink3)" }}>
                      {t.durationS.toFixed(1)}s
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Detail view */}
      <div style={{ flex: 1, overflowY: "auto", padding: 20 }}>
        {!detail ? (
          <div style={{ color: "var(--ink2)", fontSize: 13 }}>
            {query.trim() ? "No tasks match your search" : "No tasks yet"}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{detail.title}</div>
              <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 4 }}>
                {new Date(detail.startedMs).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · {detail.mode} · {detail.steps.length} actions ·{" "}
                {detail.durationS.toFixed(1)} s
                {totalWaited > 0 && `, ${(totalWaited / 1000).toFixed(1)} s of it waiting for you`}
              </div>
            </div>

            {detail.notes.length > 0 && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--surface-sunken)",
                  fontSize: 12.5,
                  color: "var(--ink2)",
                }}
              >
                {detail.notes.join(" ")}
              </div>
            )}

            {/* 6-clock legend */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              {CLOCK_NAMES.map((name, i) => (
                <div key={name} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: CLOCK_COLORS[i],
                    }}
                  />
                  <span style={{ fontSize: 11, color: "var(--ink2)" }}>{name}</span>
                </div>
              ))}
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span className="hatch-amber" style={{ width: 8, height: 8, borderRadius: 2 }} />
                <span style={{ fontSize: 11, color: "var(--ink2)" }}>Waited for you</span>
              </div>
            </div>

            {/* Action rows */}
            <div style={{ display: "flex", flexDirection: "column" }}>
              {detail.steps.map((s, idx) => {
                const values = [
                  s.seeMs ?? 0,
                  s.sendMs ?? 0,
                  s.thinkMs ?? 0,
                  s.actMs ?? 0,
                  s.appMs ?? 0,
                  s.checkMs ?? 0,
                ];
                const barWidth = 220;
                return (
                  <div
                    key={s.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "9px 0",
                      borderBottom:
                        idx < detail.steps.length - 1
                          ? "1px solid var(--hairline)"
                          : undefined,
                    }}
                  >
                    <span className="mono" style={{ width: 16, fontSize: 11, color: "var(--ink3)" }}>
                      {idx + 1}
                    </span>
                    <div style={{ width: 160, minWidth: 0 }}>
                      <div
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {s.line}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--ink3)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {s.text}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color: s.ok ? "var(--canopy)" : "var(--cutaway)",
                      }}
                    >
                      {s.ok ? "✓" : "✕"}
                    </span>
                    <div
                      title={CLOCK_NAMES.map((n, i) => `${n} ${Math.round(values[i])} ms`).join("  ")}
                      style={{ display: "flex", flexDirection: "column", gap: 2, width: barWidth }}
                    >
                      <div style={{ display: "flex", gap: 1, height: 10, alignItems: "center" }}>
                        {values.map((v, i) => {
                          const w = Math.max(0, (v / maxStepMs) * barWidth);
                          if (w <= 0) return null;
                          if (i === 3 && s.waitedMs && s.waitedMs > 0) {
                            const ww = Math.min(w, (s.waitedMs / maxStepMs) * barWidth);
                            return (
                              <div key={i} style={{ display: "flex", height: 10 }}>
                                <span
                                  style={{
                                    width: Math.max(1, w - ww),
                                    height: 10,
                                    borderRadius: 2,
                                    background: CLOCK_COLORS[3],
                                  }}
                                />
                                <span
                                  className="hatch-amber"
                                  style={{ width: ww, height: 10, borderRadius: 2 }}
                                />
                              </div>
                            );
                          }
                          return (
                            <span
                              key={i}
                              style={{
                                width: Math.max(2, w),
                                height: 10,
                                borderRadius: 2,
                                background: CLOCK_COLORS[i],
                              }}
                            />
                          );
                        })}
                      </div>
                      {s.waitedMs && s.waitedMs > 0 && (
                        <div style={{ fontSize: 10, color: "var(--hold)" }}>
                          waited {(s.waitedMs / 1000).toFixed(1)} s for you
                        </div>
                      )}
                    </div>
                    <div style={{ flex: 1 }} />
                    <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                      {(s.totalMs / 1000).toFixed(2)} s
                    </span>
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={async () => {
                  await bridge.updateConfig({ mode: "dry-run" });
                  await bridge.askTask(detail.title);
                }}
              >
                Replay in Dry-run
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const log = detail.steps
                    .map((s) => `${s.line}\t${(s.totalMs / 1000).toFixed(2)} s`)
                    .join("\n");
                  void bridge.copyText(log);
                  setCopiedLog(true);
                  setTimeout(() => setCopiedLog(false), 1200);
                }}
              >
                {copiedLog ? "Copied" : "Copy log"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
