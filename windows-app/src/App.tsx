import React, { useEffect, useRef, useState } from "react";
import { MicCaptureController } from "./lib/audioCapture";
import { bridge, isDesktop } from "./lib/bridge";
import type { UiSnapshot } from "./lib/types";
import { DisclosureWindow } from "./windows/DisclosureWindow";
import { HistoryWindow } from "./windows/HistoryWindow";
import { OnboardingWindow } from "./windows/OnboardingWindow";
import { OverlayWindow } from "./windows/OverlayWindow";
import { PopoverWindow } from "./windows/PopoverWindow";
import { SettingsWindow } from "./windows/SettingsWindow";
import { ShowcaseWindow } from "./windows/ShowcaseWindow";

function getWindowKind(): string {
  const params = new URLSearchParams(window.location.search);
  const w = params.get("window");
  if (w) return w;
  return isDesktop() ? "onboarding" : "showcase";
}

export const App: React.FC = () => {
  const [snap, setSnap] = useState<UiSnapshot | null>(null);
  const micRef = useRef<MicCaptureController | null>(null);
  const kind = getWindowKind();

  useEffect(() => {
    if (kind === "overlay" || (isDesktop() && (kind === "onboarding" || kind === "popover"))) {
      document.body.classList.add("overlay-body");
    }
    let unsub: (() => void) | undefined;
    void bridge.getState().then(setSnap);
    void bridge.subscribe(setSnap).then((u) => {
      unsub = u;
    });
    return () => {
      unsub?.();
      void micRef.current?.stop(false);
    };
  }, [kind]);

  useEffect(() => {
    if (kind !== "overlay" || !snap) return;
    if (!micRef.current) micRef.current = new MicCaptureController();
    const active = snap.listening || snap.live;
    void micRef.current.sync(active, snap.live, snap.config.microphoneId);
  }, [kind, snap?.listening, snap?.live, snap?.config.microphoneId]);

  useEffect(() => {
    if (kind !== "overlay") return;
    const desktop = window.__FREEFALL_DESKTOP__;
    if (!desktop?.onSpeak || !desktop?.onStopSpeak) return;

    const speak = (payload: { text: string; rate: number; lang: string; voiceName: string }) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const text = payload.text?.trim();
      if (!text) return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = Math.max(0.5, Math.min(2.0, payload.rate || 1));
      if (payload.lang) utter.lang = payload.lang;
      if (payload.voiceName) {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.name === payload.voiceName || v.voiceURI === payload.voiceName);
        if (match) utter.voice = match;
      }
      window.speechSynthesis.speak(utter);
    };

    const unsubSpeak = desktop.onSpeak(speak);
    const unsubStop = desktop.onStopSpeak(() => {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    });

    return () => {
      unsubSpeak();
      unsubStop();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [kind]);

  if (!snap) return null;

  switch (kind) {
    case "onboarding":
      return <OnboardingWindow snap={snap} />;
    case "overlay":
      return <OverlayWindow overlay={snap.overlay} />;
    case "popover":
      return <PopoverWindow snap={snap} />;
    case "settings":
      return <SettingsWindow snap={snap} />;
    case "history":
      return <HistoryWindow snap={snap} />;
    case "disclosure":
      return <DisclosureWindow snap={snap} />;
    default:
      return <ShowcaseWindow snap={snap} />;
  }
};

export default App;
