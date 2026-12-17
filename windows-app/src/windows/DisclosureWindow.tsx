import React, { useEffect, useState } from "react";
import { DropMark } from "../components/DropBuddy";
import { bridge } from "../lib/bridge";
import type { UiSnapshot } from "../lib/types";

interface DisclosureWindowProps {
  snap: UiSnapshot;
}

export const DisclosureWindow: React.FC<DisclosureWindowProps> = ({ snap }) => {
  const [apps, setApps] = useState<string[]>([]);

  useEffect(() => {
    void bridge.listRunningApps().then(setApps);
  }, []);

  return (
    <div
      style={{
        width: 480,
        minHeight: 250,
        padding: 28,
        background: "var(--surface)",
        color: "var(--ink)",
        borderRadius: 12,
        border: "1px solid var(--hairline-strong)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <DropMark size={28} />
        <span style={{ fontSize: 16, fontWeight: 600 }}>Before Freefall starts</span>
      </div>

      <div style={{ fontSize: 13.5, lineHeight: 1.45, color: "var(--ink)" }}>
        {snap.disclosureText}
      </div>

      {snap.disclosureNewLine && (
        <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--hold)" }}>
          {snap.disclosureNewLine}
        </div>
      )}

      {snap.config.captureMode === "app" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 12, color: "var(--ink2)" }}>App to share</span>
            <select
              className="field-input"
              value={snap.config.privateApp}
              onChange={(e) => void bridge.updateConfig({ privateApp: e.target.value })}
              style={{ width: 200 }}
            >
              <option value="">Pick an app</option>
              {apps.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink2)" }}>{snap.sendingText}</div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: "var(--ink2)" }}>
          Private mode sends only the windows of one app you pick.
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
        <button
          type="button"
          className="btn-primary"
          disabled={snap.config.captureMode === "app" && !snap.config.privateApp.trim()}
          onClick={async () => {
            await bridge.acceptDisclosure();
            await bridge.closeWindow("disclosure");
          }}
        >
          I understand
        </button>
        <button
          type="button"
          className="btn-link"
          onClick={() =>
            void bridge.updateConfig({
              captureMode: snap.config.captureMode === "screen" ? "app" : "screen",
            })
          }
        >
          {snap.config.captureMode === "screen"
            ? "Use Private mode instead"
            : "Share the whole screen"}
        </button>
      </div>
    </div>
  );
};
