import React, { useEffect, useState } from "react";
import { CornerBrackets, DropBuddy } from "../components/DropBuddy";
import { bridge, PROVIDERS } from "../lib/bridge";
import type { OnboardingStep, UiSnapshot } from "../lib/types";

const STEPS: OnboardingStep[] = [
  "microphone",
  "screen",
  "accessibility",
  "model",
  "share",
  "try_it",
  "say_hi",
];

const CHIPS = [
  { name: "Local", x: 0, y: -56 },
  { name: "OpenRouter", x: -148, y: -24 },
  { name: "Anthropic", x: 56, y: -24 },
  { name: "OpenAI", x: -54, y: 12 },
  { name: "Gemini", x: 148, y: 12 },
];

interface OnboardingWindowProps {
  snap: UiSnapshot;
  forcedStep?: OnboardingStep;
  onStepChange?: (step: OnboardingStep) => void;
  previewOpenDropdown?: boolean;
  previewReplied?: boolean;
}

export const OnboardingWindow: React.FC<OnboardingWindowProps> = ({
  snap,
  forcedStep,
  onStepChange,
  previewOpenDropdown = false,
  previewReplied = false,
}) => {
  const [step, setStep] = useState<OnboardingStep>(forcedStep ?? "microphone");
  const [dropdownOpen, setDropdownOpen] = useState(previewOpenDropdown);
  const [keyInput, setKeyInput] = useState("");
  const [replacingKey, setReplacingKey] = useState(false);
  const [runningApps, setRunningApps] = useState<string[]>([]);
  const [replied, setReplied] = useState(previewReplied);

  const activeStep = forcedStep ?? step;
  const stepIdx = STEPS.indexOf(activeStep);

  useEffect(() => {
    setDropdownOpen(previewOpenDropdown);
  }, [previewOpenDropdown]);

  useEffect(() => {
    setReplied(previewReplied);
  }, [previewReplied]);

  useEffect(() => {
    const height = activeStep === "model" ? 540 : activeStep === "say_hi" ? 500 : 470;
    void bridge.resizeOnboarding(540, height);
  }, [activeStep]);

  useEffect(() => {
    if (activeStep === "share") {
      void bridge.listRunningApps().then(setRunningApps);
    }
    if (activeStep === "model" && snap.chatgptSignIn === "unchecked") {
      void bridge.checkCodexCli();
    }
  }, [activeStep, snap.chatgptSignIn]);

  const go = (next: OnboardingStep) => {
    setStep(next);
    onStepChange?.(next);
  };

  const nextStep = () => {
    if (stepIdx < STEPS.length - 1) go(STEPS[stepIdx + 1]);
  };

  const chosenProvider =
    PROVIDERS.find((p) => p.name === snap.config.provider) ?? PROVIDERS[3];
  const hasKey = chosenProvider.keyAccount
    ? snap.savedKeys.includes(chosenProvider.keyAccount)
    : true;

  const granted =
    activeStep === "microphone"
      ? snap.permissions.microphone
      : activeStep === "screen"
      ? snap.permissions.screen
      : activeStep === "accessibility"
      ? snap.permissions.accessibility
      : false;

  const heroHeight =
    activeStep === "say_hi"
      ? 230
      : activeStep === "model"
      ? 156
      : activeStep === "share"
      ? 122
      : 196;

  const selectProvider = async (name: string) => {
    const p = PROVIDERS.find((x) => x.name === name) ?? PROVIDERS[3];
    setDropdownOpen(false);
    setKeyInput("");
    setReplacingKey(false);
    await bridge.updateConfig({
      provider: p.name,
      model: p.defaultModel,
      useChatgptPlan: p.name === "ChatGPT plan",
    });
  };

  const handleSaveKey = async () => {
    if (!chosenProvider.keyAccount || !keyInput.trim()) return;
    await bridge.saveApiKey(chosenProvider.keyAccount, keyInput.trim());
    setKeyInput("");
    setReplacingKey(false);
  };

  const renderHeroArt = () => {
    switch (activeStep) {
      case "microphone":
        return (
          <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <DropBuddy state="listening" size={62} micLevel={0.5} rings={3} />
          </div>
        );

      case "screen":
        return (
          <div style={{ position: "relative", width: 206, height: 136, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ position: "absolute", inset: 0 }}>
              <CornerBrackets width={206} height={136} />
            </div>
            <div
              style={{
                width: 180,
                height: 110,
                borderRadius: 9,
                background: "rgba(255,255,255,0.92)",
                boxShadow: "0 10px 22px rgba(0,0,0,0.16)",
                padding: "16px 18px",
                display: "flex",
                flexDirection: "column",
                gap: 9,
              }}
            >
              {[120, 142, 92, 130].map((w, i) => (
                <div
                  key={i}
                  style={{
                    width: w,
                    height: 5.5,
                    borderRadius: 99,
                    background: "rgba(0,0,0,0.13)",
                  }}
                />
              ))}
            </div>
            <div style={{ position: "absolute", right: -10, bottom: -8 }}>
              <DropBuddy state="idle" size={44} rings={0} />
            </div>
          </div>
        );

      case "accessibility":
        return (
          <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div
              style={{
                background: "#FFFFFF",
                color: "#1B1D23",
                fontWeight: 600,
                fontSize: 13,
                padding: "0 16px",
                height: 32,
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                boxShadow: "0 6px 16px rgba(0,0,0,0.14)",
              }}
            >
              Search
            </div>
            <div
              style={{
                position: "absolute",
                right: -18,
                bottom: -14,
                width: 38,
                height: 38,
                borderRadius: "50%",
                border: "2px solid rgba(255, 98, 51, 0.55)",
              }}
            />
            <div style={{ position: "absolute", right: -34, bottom: -32 }}>
              <DropBuddy state="working" size={42} rings={0} />
            </div>
          </div>
        );

      case "model":
        return (
          <div style={{ position: "relative", width: "100%", height: "100%" }}>
            {CHIPS.map((c) => {
              const on = c.name === chosenProvider.name;
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => void selectProvider(c.name)}
                  style={{
                    position: "absolute",
                    left: `calc(50% + ${c.x}px)`,
                    top: `calc(52% + ${c.y}px)`,
                    transform: "translate(-50%, -50%)",
                    height: 28,
                    padding: "0 12px",
                    borderRadius: 999,
                    background: on ? "#FFFFFF" : "rgba(255,255,255,0.78)",
                    border: on ? "2px solid #FF6233" : "2px solid transparent",
                    color: "#1B1D23",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    boxShadow: "0 4px 10px rgba(0,0,0,0.10)",
                  }}
                >
                  {c.name}
                </button>
              );
            })}
            <div
              style={{
                position: "absolute",
                left: "50%",
                bottom: 8,
                transform: "translateX(-50%)",
              }}
            >
              <DropBuddy state="thinking" size={46} rings={0} />
            </div>
          </div>
        );

      case "share":
        return (
          <div style={{ position: "relative", width: 220, height: 84 }}>
            <CornerBrackets width={220} height={84} />
            <div style={{ position: "absolute", right: -10, bottom: -10 }}>
              <DropBuddy state="idle" size={42} rings={0} />
            </div>
          </div>
        );

      case "try_it":
        return (
          <div style={{ position: "relative", width: 204, height: 124 }}>
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: 10,
                background: "rgba(255,255,255,0.92)",
                boxShadow: "0 12px 26px rgba(0,0,0,0.18)",
                position: "relative",
                padding: 14,
              }}
            >
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: 1,
                  color: "#E34A1C",
                }}
              >
                DRY RUN
              </div>
              <div
                style={{
                  position: "absolute",
                  right: 36,
                  bottom: 24,
                  width: 40,
                  height: 40,
                  borderRadius: "50%",
                  border: "2px dashed #FF6233",
                }}
              />
              <div style={{ position: "absolute", right: 20, bottom: 8 }}>
                <DropBuddy state="working" size={42} rings={0} />
              </div>
            </div>
          </div>
        );

      case "say_hi":
        return (
          <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <DropBuddy state="listening" size={64} micLevel={0.45} rings={2} />
            {replied && (
              <div
                style={{
                  position: "absolute",
                  left: 84,
                  top: -6,
                  whiteSpace: "nowrap",
                  padding: "8px 13px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.92)",
                  color: "#15171C",
                  fontSize: 13,
                  fontWeight: 500,
                  boxShadow: "0 6px 18px rgba(0,0,0,0.16)",
                }}
              >
                Hi. I&apos;m here when you need me.
              </div>
            )}
          </div>
        );
    }
  };

  const copyMap: Record<OnboardingStep, { title: string; body: string }> = {
    microphone: {
      title: "Let Freefall hear you",
      body: "Freefall hears you while you hold the talk keys, and all the time in Live mode. Your voice goes to the model you pick.",
    },
    screen: {
      title: "Let Freefall see your screen",
      body: "While it is running, Freefall streams your whole screen to the model you pick, so it can see what you see and where to click.",
    },
    accessibility: {
      title: "Let Freefall use your apps",
      body: "Accessibility lets Freefall press buttons and type for you, and stop the moment you touch the mouse or keyboard.",
    },
    model: {
      title: "Pick a model",
      body: "Any provider works. Your key goes to Windows Credential Manager and is handed only to the brain Freefall starts on this PC.",
    },
    share: {
      title: "What Freefall sends",
      body: "",
    },
    try_it: {
      title: "Try a dry run",
      body: "Freefall looks at your screen and plans its steps. Dry run: it draws where it would act and clicks nothing.",
    },
    say_hi: {
      title: "Say hi",
      body: `Hold ${snap.config.shortcuts.talk} and say hello. Let go when you are done.`,
    },
  };

  const copy = copyMap[activeStep];

  return (
    <div
      style={{
        width: 540,
        minHeight: activeStep === "model" ? 530 : 470,
        background: "var(--surface)",
        color: "var(--ink)",
        display: "flex",
        flexDirection: "column",
        overflow: "visible",
        position: "relative",
        borderRadius: 12,
        border: "1px solid var(--hairline-strong)",
        boxShadow: "var(--shadow-lg)",
      }}
    >
      {/* Hero sky banner */}
      <div
        data-tauri-drag-region
        className="drag-region"
        style={{
          height: heroHeight,
          background: "var(--altitude-gradient)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          overflow: "hidden",
          borderTopLeftRadius: 11,
          borderTopRightRadius: 11,
          flexShrink: 0,
        }}
      >
        {renderHeroArt()}

        {/* Subtle Windows window close/minimize controls */}
        <div
          style={{
            position: "absolute",
            top: 8,
            right: 10,
            display: "flex",
            gap: 6,
          }}
        >
          <button
            type="button"
            title="Close"
            onClick={() => void bridge.closeWindow("onboarding")}
            style={{
              width: 22,
              height: 22,
              borderRadius: 999,
              border: "none",
              background: "rgba(21, 23, 28, 0.20)",
              color: "#FFFFFF",
              fontSize: 12,
              lineHeight: 1,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ×
          </button>
        </div>
      </div>

      {/* Main body */}
      <div
        style={{
          flex: 1,
          padding: "16px 32px 20px",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* 7-step progress bar */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            {STEPS.map((s, idx) => (
              <span
                key={s}
                onClick={() => {
                  if (idx <= stepIdx || snap.disclosureAccepted) go(s);
                }}
                style={{
                  width: 16,
                  height: 3,
                  borderRadius: 99,
                  cursor: idx <= stepIdx || snap.disclosureAccepted ? "pointer" : "default",
                  background:
                    idx === stepIdx
                      ? "var(--canopy)"
                      : idx < stepIdx
                      ? "rgba(255, 98, 51, 0.55)"
                      : "var(--hairline-strong)",
                }}
              />
            ))}
          </div>
          <span style={{ fontSize: 11.5, color: "var(--ink3)", fontWeight: 500 }}>
            Step {stepIdx + 1} of {STEPS.length}
          </span>
        </div>

        <h1
          style={{
            margin: "0 0 8px",
            fontSize: 25,
            fontWeight: 700,
            letterSpacing: "-0.4px",
            lineHeight: 1.15,
            color: "var(--ink)",
          }}
        >
          {copy.title}
        </h1>

        {copy.body && (
          <p
            style={{
              margin: activeStep === "model" ? "0 0 12px" : "0 0 16px",
              fontSize: 13,
              lineHeight: 1.45,
              color: "var(--ink2)",
            }}
          >
            {copy.body}
          </p>
        )}

        {/* Step-specific controls */}
        {(activeStep === "microphone" || activeStep === "screen" || activeStep === "accessibility") && (
          <div>
            <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
              {granted ? (
                <button type="button" className="btn-primary" onClick={nextStep}>
                  Next
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void bridge.openSettingsPane(activeStep)}
                  >
                    {activeStep === "microphone" ? "Allow Microphone" : "Open Windows Settings"}
                  </button>
                  <button type="button" className="btn-secondary" onClick={nextStep}>
                    Not now
                  </button>
                </>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "var(--ink2)" }}>
              {granted ? (
                <>
                  <span style={{ color: "var(--landed)", fontWeight: 700 }}>✓</span>
                  <span>Done</span>
                </>
              ) : (
                <>
                  <span className="spinner" />
                  <span>
                    {activeStep === "microphone"
                      ? "Waiting for Microphone"
                      : activeStep === "screen"
                      ? "Waiting for Screen Recording"
                      : "Waiting for Accessibility"}
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {activeStep === "model" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {/* Provider dropdown + Model input */}
            <div style={{ display: "flex", gap: 8, position: "relative" }}>
              <div style={{ position: "relative", width: 136, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen((v) => !v)}
                  style={{
                    width: "100%",
                    height: 30,
                    padding: "0 10px",
                    borderRadius: 7,
                    background: "var(--control-bg)",
                    border: "1px solid var(--hairline-strong)",
                    color: "var(--ink)",
                    fontSize: 13,
                    fontWeight: 500,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {chosenProvider.name}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--ink2)" }}>↕</span>
                </button>

                {dropdownOpen && (
                  <div
                    style={{
                      position: "absolute",
                      top: -14,
                      left: -6,
                      width: 152,
                      padding: 4,
                      borderRadius: 9,
                      background: "var(--surface-elevated)",
                      border: "1px solid var(--hairline-strong)",
                      boxShadow: "0 14px 30px rgba(0,0,0,0.5)",
                      zIndex: 40,
                    }}
                  >
                    {PROVIDERS.map((p) => {
                      const selected = p.name === chosenProvider.name;
                      return (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => void selectProvider(p.name)}
                          style={{
                            width: "100%",
                            padding: "4px 8px",
                            borderRadius: 5,
                            border: "none",
                            background: selected ? "#2563EB" : "transparent",
                            color: selected ? "#FFFFFF" : "var(--ink)",
                            fontSize: 12.5,
                            textAlign: "left",
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ width: 12, fontSize: 11 }}>{selected ? "✓" : ""}</span>
                          <span>{p.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <input
                type="text"
                className="field-input mono"
                value={snap.config.model}
                onChange={(e) => void bridge.updateConfig({ model: e.target.value })}
                placeholder="Model"
                style={{ flex: 1 }}
              />
            </div>

            {/* Key input or saved indicator */}
            {chosenProvider.keyAccount && (
              <div>
                {hasKey && !replacingKey ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 30 }}>
                    <span style={{ color: "var(--landed)", fontSize: 13 }}>●</span>
                    <span style={{ fontSize: 12.5, color: "var(--ink2)" }}>
                      {chosenProvider.keyAccount} saved in Credential Manager
                    </span>
                    <div style={{ flex: 1 }} />
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setReplacingKey(true)}
                    >
                      Replace
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="password"
                      className="field-input"
                      placeholder={`Paste your ${chosenProvider.name} key`}
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSaveKey();
                      }}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={!keyInput.trim()}
                      onClick={() => void handleSaveKey()}
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            )}

            <div style={{ fontSize: 11.5, color: "var(--ink3)" }}>{chosenProvider.keyHint}</div>

            {/* ChatGPT plan checkbox */}
            <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={snap.config.useChatgptPlan}
                  disabled={snap.chatgptSignIn !== "chatgpt" && !snap.config.useChatgptPlan}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    if (checked) {
                      void selectProvider("ChatGPT plan");
                    } else {
                      void bridge.updateConfig({ useChatgptPlan: false });
                    }
                  }}
                />
                <span>Use my ChatGPT plan</span>
              </label>
              <div style={{ fontSize: 11.5, color: "var(--ink2)", lineHeight: 1.35 }}>
                Plans with your ChatGPT plan through the Codex CLI you signed in with. No API key; Freefall only runs the CLI and never reads your Codex sign-in.
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--ink3)" }}>
                <span style={{ color: snap.chatgptSignIn === "chatgpt" ? "var(--landed)" : "var(--ink3)" }}>
                  {snap.chatgptSignIn === "chatgpt" ? "●" : "○"}
                </span>
                <span>
                  {snap.chatgptSignIn === "chatgpt"
                    ? "Codex CLI found, signed in with ChatGPT."
                    : snap.chatgptSignIn === "missing"
                    ? "Codex CLI not found on PATH."
                    : "Codex CLI not signed in yet."}
                </span>
                <button
                  type="button"
                  className="btn-link"
                  style={{ fontSize: 11.5, padding: "0 4px" }}
                  onClick={() => void bridge.checkCodexCli()}
                >
                  Check again
                </button>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6 }}>
              <button type="button" className="btn-primary" onClick={nextStep}>
                Continue
              </button>
              {!hasKey && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => void selectProvider("Demo")}
                >
                  Use the Demo model
                </button>
              )}
            </div>
          </div>
        )}

        {activeStep === "share" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
                    style={{ width: 210 }}
                  >
                    <option value="">Pick an app</option>
                    {runningApps.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ fontSize: 12, color: "var(--ink2)" }}>{snap.sendingText}</div>
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: "var(--ink2)" }}>
                Private mode sends only the windows of one app you pick.
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className="btn-primary"
                disabled={snap.config.captureMode === "app" && !snap.config.privateApp.trim()}
                onClick={async () => {
                  await bridge.acceptDisclosure();
                  nextStep();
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
        )}

        {activeStep === "try_it" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 8, minHeight: 24, fontSize: 12.5, color: "var(--ink2)" }}>
              {snap.demo.running ? (
                <>
                  <span className="spinner" style={{ marginTop: 2 }} />
                  <span>Planning on your screen...</span>
                </>
              ) : snap.demo.error ? (
                <span style={{ color: "var(--cutaway)" }}>{snap.demo.error}</span>
              ) : snap.demo.summary ? (
                <>
                  <span style={{ color: "var(--landed)", fontWeight: 700 }}>✓</span>
                  <span>{snap.demo.summary}</span>
                </>
              ) : (
                <>
                  <span>👁</span>
                  <span>
                    Model: {chosenProvider.vendor}:{snap.config.model}
                  </span>
                </>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {snap.demo.summary ? (
                <>
                  <button type="button" className="btn-primary" onClick={nextStep}>
                    Continue
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      snap.demo.instant
                        ? void bridge.runInstantDemo()
                        : void bridge.runDryRun()
                    }
                  >
                    Run again
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={snap.demo.running}
                    onClick={() => void bridge.runDryRun()}
                  >
                    Run a dry run
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={snap.demo.running}
                    onClick={() => void bridge.runInstantDemo()}
                  >
                    Try &ldquo;scroll down&rdquo;
                  </button>
                  <button type="button" className="btn-link" onClick={nextStep}>
                    Skip
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {activeStep === "say_hi" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Keycap label="Ctrl" lit={snap.listening} />
              <span style={{ color: "var(--ink3)" }}>+</span>
              <Keycap label="Space" wide lit={snap.listening} />
              <div style={{ marginLeft: 4 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>Your talk shortcut</div>
                <div style={{ fontSize: 11.5, color: "var(--ink2)" }}>
                  Works in any app. Also shown in the system tray menu and Settings &gt; Shortcuts.
                </div>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button
                type="button"
                className="btn-primary"
                onClick={async () => {
                  setReplied(true);
                  await bridge.completeOnboarding();
                }}
              >
                Start using Freefall
              </button>
              <button
                type="button"
                className="btn-link"
                onClick={() => void bridge.completeOnboarding()}
              >
                Skip for now
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const Keycap: React.FC<{ label: string; wide?: boolean; lit?: boolean }> = ({
  label,
  wide,
  lit,
}) => (
  <div
    style={{
      minWidth: wide ? 92 : 52,
      height: 34,
      padding: "0 10px",
      borderRadius: 8,
      background: "var(--control-bg)",
      border: `1.5px solid ${lit ? "var(--canopy)" : "var(--hairline-strong)"}`,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: 13,
      fontWeight: 600,
      color: "var(--ink)",
      boxShadow: "0 2px 0 rgba(0,0,0,0.25)",
    }}
  >
    {label}
  </div>
);
