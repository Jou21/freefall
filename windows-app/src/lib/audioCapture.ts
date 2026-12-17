import { bridge } from "./bridge";

const TARGET_RATE = 24_000;
const PRE_ROLL_MAX_BYTES = TARGET_RATE * 2 * 0.25; // 250 ms pre-roll
const SPEECH_START_RMS = 0.018;
const SPEECH_KEEP_RMS = 0.012;
const SILENCE_HANGOVER_MS = 900;
const MIN_SPEECH_MS = 160;

/**
 * Downsample mono Float32 PCM from `srcRate` to 24 kHz signed 16-bit PCM.
 */
function downsampleToPcm16(input: Float32Array, srcRate: number): Int16Array {
  if (srcRate === TARGET_RATE) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = srcRate / TARGET_RATE;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const avg = count > 0 ? sum / count : input[start] ?? 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class MicCaptureController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private running = false;
  private liveMode = false;
  private deviceId: string | null = null;

  private pttChunks: Uint8Array[] = [];
  private preRoll: Uint8Array[] = [];
  private preRollBytes = 0;
  private liveSpeechChunks: Uint8Array[] = [];
  private inSpeech = false;
  private pttAutoStopping = false;
  private speechStartedAt = 0;
  private lastVoiceAt = 0;
  private lastLevelSentAt = 0;

  async sync(active: boolean, liveMode: boolean, deviceId: string | null): Promise<void> {
    this.liveMode = liveMode;
    if (!active) {
      await this.stop(!liveMode);
      return;
    }
    if (this.running && this.deviceId === deviceId) {
      return;
    }
    if (this.running && this.deviceId !== deviceId) {
      await this.stop(false);
    }
    await this.start(deviceId);
  }

  private async start(deviceId: string | null): Promise<void> {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      await bridge.reportAudioError("Microphone API unavailable in this window.");
      return;
    }
    this.running = true;
    this.deviceId = deviceId;
    this.pttChunks = [];
    this.preRoll = [];
    this.preRollBytes = 0;
    this.liveSpeechChunks = [];
    this.inSpeech = false;
    this.pttAutoStopping = false;

    try {
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: deviceId ? { ideal: deviceId } : undefined,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      };
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!this.running) {
        this.cleanupTracks();
        return;
      }
      this.ctx = new AudioContext();
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.processor = this.ctx.createScriptProcessor(4096, 1, 1);

      this.processor.onaudioprocess = (ev) => {
        if (!this.running) return;
        const input = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) {
          sumSq += input[i] * input[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, input.length));
        const normLevel = Math.min(1, rms * 8.0);

        const now = performance.now();
        if (now - this.lastLevelSentAt >= 50) {
          this.lastLevelSentAt = now;
          void bridge.sendAudioLevel(normLevel);
        }

        const pcm16 = downsampleToPcm16(input, this.ctx?.sampleRate ?? 48_000);
        const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);

        if (!this.liveMode) {
          this.pttChunks.push(bytes.slice());
          if (!this.inSpeech) {
            if (rms >= SPEECH_START_RMS) {
              this.inSpeech = true;
              this.speechStartedAt = now;
              this.lastVoiceAt = now;
            }
          } else if (rms >= SPEECH_KEEP_RMS) {
            this.lastVoiceAt = now;
          } else if (!this.pttAutoStopping && now - this.lastVoiceAt >= 1100) {
            const spokeMs = this.lastVoiceAt - this.speechStartedAt;
            if (spokeMs >= MIN_SPEECH_MS) {
              this.pttAutoStopping = true;
              void bridge.stopListening();
            } else {
              this.inSpeech = false;
            }
          }
          return;
        }

        // Live mode: energy VAD with 250ms pre-roll + 900ms silence hangover
        if (!this.inSpeech) {
          this.preRoll.push(bytes.slice());
          this.preRollBytes += bytes.byteLength;
          while (this.preRollBytes > PRE_ROLL_MAX_BYTES && this.preRoll.length > 1) {
            const dropped = this.preRoll.shift()!;
            this.preRollBytes -= dropped.byteLength;
          }
          if (rms >= SPEECH_START_RMS) {
            this.inSpeech = true;
            this.speechStartedAt = now;
            this.lastVoiceAt = now;
            this.liveSpeechChunks = [...this.preRoll];
            this.preRoll = [];
            this.preRollBytes = 0;
          }
        } else {
          this.liveSpeechChunks.push(bytes.slice());
          if (rms >= SPEECH_KEEP_RMS) {
            this.lastVoiceAt = now;
          } else if (now - this.lastVoiceAt >= SILENCE_HANGOVER_MS) {
            const spokeMs = this.lastVoiceAt - this.speechStartedAt;
            const chunks = this.liveSpeechChunks;
            this.liveSpeechChunks = [];
            this.inSpeech = false;
            if (spokeMs >= MIN_SPEECH_MS && chunks.length > 0) {
              const merged = concatUint8(chunks);
              void bridge.submitAudioUtterance(toBase64(merged), TARGET_RATE);
            }
          }
        }
      };

      this.source.connect(this.processor);
      this.processor.connect(this.ctx.destination);
    } catch (err) {
      this.running = false;
      this.cleanupTracks();
      const msg = err instanceof Error ? err.message : String(err);
      await bridge.reportAudioError(`Microphone error: ${msg}`);
    }
  }

  private cleanupTracks(): void {
    try {
      this.processor?.disconnect();
    } catch {}
    try {
      this.source?.disconnect();
    } catch {}
    if (this.stream) {
      for (const t of this.stream.getTracks()) {
        try {
          t.stop();
        } catch {}
      }
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
    }
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.ctx = null;
  }

  async stop(flushPtt: boolean): Promise<void> {
    if (!this.running) return;
    this.running = false;

    const ptt = this.pttChunks;
    const livePending = this.inSpeech ? this.liveSpeechChunks : [];
    this.pttChunks = [];
    this.liveSpeechChunks = [];
    this.preRoll = [];
    this.preRollBytes = 0;
    this.inSpeech = false;
    this.pttAutoStopping = false;

    this.cleanupTracks();
    void bridge.sendAudioLevel(0);

    const chunks = flushPtt && ptt.length > 0 ? ptt : livePending;
    if (chunks.length > 0) {
      const merged = concatUint8(chunks);
      const minBytes = (TARGET_RATE * 2 * MIN_SPEECH_MS) / 1000;
      if (merged.byteLength >= minBytes) {
        await bridge.submitAudioUtterance(toBase64(merged), TARGET_RATE);
      }
    }
  }
}
