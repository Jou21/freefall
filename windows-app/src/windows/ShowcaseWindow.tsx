import React, { useState } from "react";
import { bridge } from "../lib/bridge";
import type { OnboardingStep, UiSnapshot } from "../lib/types";
import { DisclosureWindow } from "./DisclosureWindow";
import { HistoryWindow } from "./HistoryWindow";
import { OnboardingWindow } from "./OnboardingWindow";
import { OverlayWindow } from "./OverlayWindow";
import { PopoverWindow } from "./PopoverWindow";
import { SettingsWindow } from "./SettingsWindow";

type GalleryTab =
  | "onboarding"
  | "overlay"
  | "popover"
  | "settings"
  | "history"
  | "disclosure";

const DIRECTORY_PEOPLE = [
  { init: "AO", color: "#B85C3A", name: "Amara Okafor", role: "Head of Partnerships", company: "Lumen" },
  { init: "BH", color: "#5476B8", name: "Ben Haddad", role: "Engineer", company: "Kitehouse" },
  { init: "CM", color: "#7B61A8", name: "Chloe Martin", role: "Designer", company: "Northwind" },
  { init: "DR", color: "#43876A", name: "Daniel Ruiz", role: "Sales", company: "Fieldline" },
  { init: "JL", color: "#C46D3B", name: "Jev Lindqvist", role: "Research lead", company: "Kitehouse" },
  { init: "MS", color: "#A9893C", name: "Mira Sato", role: "Product", company: "Lumen" },
  { init: "NB", color: "#606E80", name: "Noah Becker", role: "Finance", company: "Fieldline" },
  { init: "PS", color: "#A95070", name: "Priya Shah", role: "Operations", company: "Northwind" },
];

export const ShowcaseWindow: React.FC<{ snap: UiSnapshot }> = ({ snap }) => {
  const [tab, setTab] = useState<GalleryTab>("onboarding");
  const [obStep, setObStep] = useState<OnboardingStep>("microphone");
  const [obDropdown, setObDropdown] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [overlayPreset, setOverlayPreset] = useState<
    "waveform" | "confirm" | "draw" | "thinking"
  >("waveform");

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  };

  const applyOverlayPreset = (preset: "waveform" | "confirm" | "draw" | "thinking") => {
    setOverlayPreset(preset);
    if (preset === "waveform") {
      bridge.__setMockOverlay({
        visible: true,
        buddyState: "listening",
        label: "",
        x: 685,
        y: 430,
        listening: true,
        micLevel: 0.55,
        transcript: "Find Jev in Directory",
        bubble: null,
        confirm: null,
        answerCard: null,
        ink: [],
      });
    } else if (preset === "confirm") {
      bridge.__setMockOverlay({
        visible: true,
        buddyState: "waiting",
        label: "Waiting for you",
        x: 560,
        y: 340,
        listening: false,
        transcript: null,
        bubble: null,
        confirm: {
          id: "c1",
          summary: "Click Jev Lindqvist",
          totalS: 5,
          remainingS: 4,
          shownAtMs: Date.now() - 1000,
        },
        answerCard: null,
        ink: [],
      });
    } else if (preset === "draw") {
      bridge.__setMockOverlay({
        visible: true,
        buddyState: "done",
        label: "Done",
        x: 430,
        y: 280,
        listening: false,
        transcript: null,
        bubble: null,
        confirm: null,
        answerCard:
          "**Found Jev Lindqvist**\n\n- Role: Research lead\n- Company: Kitehouse",
        ink: [
          {
            id: "ink1",
            shape: "rect",
            x: 205,
            y: 266,
            width: 495,
            height: 36,
            endX: null,
            endY: null,
            color: "#FF6233",
            text: null,
            stepNum: null,
          },
          {
            id: "ink2",
            shape: "step",
            x: 205,
            y: 266,
            width: 0,
            height: 0,
            endX: null,
            endY: null,
            color: "#FF6233",
            text: null,
            stepNum: 1,
          },
        ],
      });
    } else {
      bridge.__setMockOverlay({
        visible: true,
        buddyState: "thinking",
        label: "Thinking",
        x: 640,
        y: 380,
        listening: false,
        transcript: null,
        bubble: null,
        confirm: null,
        answerCard: null,
        ink: [],
      });
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0E121D",
        color: "#F3F4F7",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "16px 24px 36px",
        gap: 16,
      }}
    >
      {/* Top toolbar */}
      <div
        style={{
          width: "100%",
          maxWidth: 980,
          display: "flex",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
          padding: "10px 14px",
          borderRadius: 12,
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.12)",
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 13.5, marginRight: 6 }}>
          Freefall for Windows — UI Preview
        </span>
        {(
          [
            ["onboarding", "Onboarding (1–7)"],
            ["overlay", "Overlay + Drop"],
            ["popover", "Tray Popover"],
            ["settings", "Settings"],
            ["history", "History"],
            ["disclosure", "Disclosure"],
          ] as [GalleryTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            style={{
              height: 28,
              padding: "0 12px",
              borderRadius: 7,
              border: "none",
              background: tab === id ? "#FF6233" : "rgba(255,255,255,0.08)",
              color: "#FFFFFF",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {label}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <button
          type="button"
          onClick={toggleTheme}
          style={{
            height: 28,
            padding: "0 10px",
            borderRadius: 7,
            border: "1px solid rgba(255,255,255,0.18)",
            background: "transparent",
            color: "#F3F4F7",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          Theme: {theme === "dark" ? "Dark" : "Light"}
        </button>
      </div>

      {/* Onboarding step switcher */}
      {tab === "onboarding" && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {(
            [
              ["microphone", "1. Mic"],
              ["screen", "2. Screen"],
              ["accessibility", "3. Apps"],
              ["model", "4. Model"],
              ["share", "5. Sends"],
              ["try_it", "6. Dry run"],
              ["say_hi", "7. Say hi"],
            ] as [OnboardingStep, string][]
          ).map(([s, label]) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setObStep(s);
                setObDropdown(false);
              }}
              style={{
                height: 26,
                padding: "0 10px",
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.14)",
                background: obStep === s ? "rgba(255,98,51,0.22)" : "rgba(255,255,255,0.05)",
                color: obStep === s ? "#FF8F61" : "#A4A9B5",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
          {obStep === "model" && (
            <>
              <span style={{ color: "#6D7380", margin: "0 4px" }}>|</span>
              <button
                type="button"
                className="btn-secondary"
                style={{ minHeight: 26, padding: "2px 10px", fontSize: 11.5 }}
                onClick={() => setObDropdown((v) => !v)}
              >
                {obDropdown ? "Close dropdown" : "Show dropdown"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ minHeight: 26, padding: "2px 10px", fontSize: 11.5 }}
                onClick={() => void bridge.saveApiKey("GEMINI_API_KEY", "AIzaSyMockKey123")}
              >
                Simulate saved key
              </button>
            </>
          )}
        </div>
      )}

      {/* Overlay preset switcher */}
      {tab === "overlay" && (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {(
            [
              ["waveform", "Listening + Waveform Pill"],
              ["confirm", "Confirm Pill Countdown"],
              ["draw", "Draw + Answer Card"],
              ["thinking", "Thinking Shimmer"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyOverlayPreset(id)}
              style={{
                height: 26,
                padding: "0 10px",
                borderRadius: 6,
                border: "1px solid rgba(255,255,255,0.14)",
                background:
                  overlayPreset === id ? "rgba(255,98,51,0.22)" : "rgba(255,255,255,0.05)",
                color: overlayPreset === id ? "#FF8F61" : "#A4A9B5",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Stage */}
      <div style={{ marginTop: 4, maxWidth: "100%", overflowX: "auto" }}>
        {tab === "onboarding" && (
          <OnboardingWindow
            snap={snap}
            forcedStep={obStep}
            onStepChange={setObStep}
            previewOpenDropdown={obDropdown}
            previewReplied={obStep === "say_hi"}
          />
        )}

        {tab === "overlay" && (
          <div
            style={{
              width: 780,
              height: 520,
              borderRadius: 16,
              overflow: "hidden",
              position: "relative",
              background: "var(--altitude-gradient)",
              boxShadow: "0 24px 60px rgba(0,0,0,0.45)",
              padding: 18,
            }}
          >
            {/* Mock Directory window matching screenshots 1 & 2 */}
            <div
              style={{
                width: "100%",
                height: 452,
                borderRadius: 12,
                background: "#FFFFFF",
                color: "#15171C",
                display: "flex",
                overflow: "hidden",
                boxShadow: "0 18px 40px rgba(0,0,0,0.18)",
              }}
            >
              <div
                style={{
                  width: 175,
                  background: "#F5F6F8",
                  borderRight: "1px solid #E5E7EB",
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", marginBottom: 4 }}>
                  WINDOWS APP
                </div>
                {[
                  ["All People", 248, true],
                  ["Favorites", 12, false],
                  ["Recently Added", 9, false],
                ].map(([label, count, active]) => (
                  <div
                    key={String(label)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      borderRadius: 7,
                      background: active ? "#E5E7EB" : "transparent",
                      fontSize: 12.5,
                      fontWeight: active ? 600 : 500,
                    }}
                  >
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        background: active ? "#FF6233" : "#D1D5DB",
                      }}
                    />
                    <span style={{ flex: 1 }}>{label}</span>
                    <span style={{ color: "#6B7280", fontSize: 11.5 }}>{count}</span>
                  </div>
                ))}
                <div style={{ fontSize: 11, fontWeight: 600, color: "#9CA3AF", marginTop: 10 }}>
                  Groups
                </div>
                {[
                  ["Team", 31],
                  ["Clients", 86],
                  ["Partners", 40],
                  ["Press", 17],
                ].map(([label, count]) => (
                  <div
                    key={String(label)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "5px 8px",
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ width: 12, height: 12, borderRadius: 3, background: "#D1D5DB" }} />
                    <span style={{ flex: 1 }}>{label}</span>
                    <span style={{ color: "#6B7280", fontSize: 11.5 }}>{count}</span>
                  </div>
                ))}
              </div>

              <div style={{ flex: 1, padding: "14px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 700 }}>Directory</span>
                  <span style={{ fontSize: 12, color: "#9CA3AF" }}>248 people</span>
                </div>
                <div
                  style={{
                    height: 32,
                    borderRadius: 8,
                    background: "#F3F4F6",
                    border: "1px solid #E5E7EB",
                    display: "flex",
                    alignItems: "center",
                    padding: "0 10px",
                    fontSize: 12.5,
                    color: "#9CA3AF",
                  }}
                >
                  🔍 Search people
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 1fr 0.8fr",
                    fontSize: 11,
                    color: "#9CA3AF",
                    padding: "2px 8px",
                  }}
                >
                  <span>Name</span>
                  <span>Role</span>
                  <span>Company</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  {DIRECTORY_PEOPLE.map((p, idx) => (
                    <div
                      key={p.name}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.4fr 1fr 0.8fr",
                        alignItems: "center",
                        padding: "5px 8px",
                        borderRadius: 7,
                        background: idx % 2 === 1 ? "#F9FAFB" : "#FFFFFF",
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: "50%",
                            background: p.color,
                            color: "#FFFFFF",
                            fontSize: 10,
                            fontWeight: 700,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {p.init}
                        </span>
                        <span>{p.name}</span>
                      </div>
                      <span style={{ color: "#6B7280" }}>{p.role}</span>
                      <span style={{ color: "#6B7280" }}>{p.company}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <OverlayWindow overlay={snap.overlay} contained />
          </div>
        )}

        {tab === "popover" && <PopoverWindow snap={snap} />}
        {tab === "settings" && <SettingsWindow snap={snap} />}
        {tab === "history" && <HistoryWindow snap={snap} />}
        {tab === "disclosure" && <DisclosureWindow snap={snap} />}
      </div>
    </div>
  );
};
