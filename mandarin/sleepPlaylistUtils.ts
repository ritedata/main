import { Sentence } from "../types";

export type PlaylistStepType = "mandarin" | "english" | "pause";

export interface PlaylistStep {
  id: string;
  type: PlaylistStepType;
  rate?: number;
  pauseSeconds?: number;
}

export interface PlaylistPreset {
  id: string;
  label: string;
  description: string;
  steps: PlaylistStep[];
}

export type PlaylistLoopMode = "playlist" | "single-card" | "once";
export type SleepTimerMinutes = 0 | 10 | 15 | 30 | 45 | 60;

export interface SleepPlaylistConfig {
  presetId: string;
  customSteps: PlaylistStep[];
  loopMode: PlaylistLoopMode;
  sleepTimerMinutes: SleepTimerMinutes;
  nightstandDim: boolean;
}

export interface Mp3ClipWindow {
  startTime: number;
  endTime: number | null;
}

export const PLAYLIST_SPEED_OPTIONS = [0.5, 0.75, 0.85, 1.0, 1.15, 1.25] as const;
export const PLAYLIST_PAUSE_OPTIONS = [0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 8.0] as const;
export const SLEEP_TIMER_OPTIONS: { value: SleepTimerMinutes; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 10, label: "10m" },
  { value: 15, label: "15m" },
  { value: 30, label: "30m" },
  { value: 45, label: "45m" },
  { value: 60, label: "60m" },
];

export const LOOP_MODE_OPTIONS: { value: PlaylistLoopMode; label: string; hint: string }[] = [
  { value: "playlist", label: "Loop Playlist", hint: "Continuously cycle all unmuted cards" },
  { value: "once", label: "Play Once", hint: "Stop after the final card" },
];

let stepSeqCounter = 1;
export function createPlaylistStep(
  type: PlaylistStepType,
  overrides?: { rate?: number; pauseSeconds?: number; id?: string }
): PlaylistStep {
  const id = overrides?.id || `step_${Date.now()}_${stepSeqCounter++}`;
  if (type === "pause") {
    return {
      id,
      type: "pause",
      pauseSeconds: overrides?.pauseSeconds ?? 2.0,
    };
  }
  return {
    id,
    type,
    rate: overrides?.rate ?? (type === "mandarin" ? 1.0 : 1.0),
  };
}

export const SLEEP_PLAYLIST_PRESETS: PlaylistPreset[] = [
  {
    id: "classic-recall",
    label: "Classic Recall",
    description: "Mandarin (0.75x) → Pause → English → Mandarin (1.0x)",
    steps: [
      { id: "preset_cr_1", type: "mandarin", rate: 0.75 },
      { id: "preset_cr_2", type: "pause", pauseSeconds: 2.0 },
      { id: "preset_cr_3", type: "english", rate: 1.0 },
      { id: "preset_cr_4", type: "mandarin", rate: 1.0 },
    ],
  },
  {
    id: "shadow-drill",
    label: "Shadowing Drill",
    description: "Slow Mandarin → Think → Natural Mandarin → Think",
    steps: [
      { id: "preset_sd_1", type: "mandarin", rate: 0.75 },
      { id: "preset_sd_2", type: "pause", pauseSeconds: 3.0 },
      { id: "preset_sd_3", type: "mandarin", rate: 1.0 },
      { id: "preset_sd_4", type: "pause", pauseSeconds: 2.0 },
    ],
  },
  {
    id: "bedtime-immersion",
    label: "Bedtime Drift",
    description: "Mandarin (0.85x) → English → Short Pause",
    steps: [
      { id: "preset_bi_1", type: "mandarin", rate: 0.85 },
      { id: "preset_bi_2", type: "english", rate: 1.0 },
      { id: "preset_bi_3", type: "pause", pauseSeconds: 1.5 },
    ],
  },
  {
    id: "mandarin-only",
    label: "Mandarin Flow",
    description: "Mandarin (1.0x) → Pause (1.5s)",
    steps: [
      { id: "preset_mo_1", type: "mandarin", rate: 1.0 },
      { id: "preset_mo_2", type: "pause", pauseSeconds: 1.5 },
    ],
  },
];

const STORAGE_KEY = "mandarin_sleep_commute_playlist_v1";

export function clonePlaylistSteps(steps: PlaylistStep[]): PlaylistStep[] {
  return steps.map((step, index) => ({
    ...step,
    id: step.id || `step_${index}_${Date.now()}`,
  }));
}

export function getDefaultSleepPlaylistConfig(): SleepPlaylistConfig {
  return {
    presetId: SLEEP_PLAYLIST_PRESETS[0].id,
    customSteps: clonePlaylistSteps(SLEEP_PLAYLIST_PRESETS[0].steps),
    loopMode: "playlist",
    sleepTimerMinutes: 0,
    nightstandDim: false,
  };
}

export function loadSleepPlaylistConfig(): SleepPlaylistConfig {
  const defaults = getDefaultSleepPlaylistConfig();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const validSteps: PlaylistStep[] = Array.isArray(parsed.customSteps)
      ? parsed.customSteps
          .filter(
            (s: any) =>
              s &&
              (s.type === "mandarin" || s.type === "english" || s.type === "pause")
          )
          .map((s: any, idx: number) => ({
            id: typeof s.id === "string" && s.id ? s.id : `restored_${idx}`,
            type: s.type as PlaylistStepType,
            rate:
              s.type !== "pause"
                ? Number.isFinite(Number(s.rate))
                  ? Math.max(0.5, Math.min(1.5, Number(s.rate)))
                  : 1.0
                : undefined,
            pauseSeconds:
              s.type === "pause"
                ? Number.isFinite(Number(s.pauseSeconds))
                  ? Math.max(0.5, Math.min(15, Number(s.pauseSeconds)))
                  : 2.0
                : undefined,
          }))
      : [];

    const validLoop: PlaylistLoopMode =
      parsed.loopMode === "playlist" || parsed.loopMode === "once"
        ? parsed.loopMode
        : "playlist";

    const validTimer: SleepTimerMinutes = [0, 10, 15, 30, 45, 60].includes(
      Number(parsed.sleepTimerMinutes)
    )
      ? (Number(parsed.sleepTimerMinutes) as SleepTimerMinutes)
      : 0;

    return {
      presetId: typeof parsed.presetId === "string" ? parsed.presetId : defaults.presetId,
      customSteps: validSteps.length > 0 ? validSteps : defaults.customSteps,
      loopMode: validLoop,
      sleepTimerMinutes: validTimer,
      nightstandDim: Boolean(parsed.nightstandDim),
    };
  } catch {
    return defaults;
  }
}

export function saveSleepPlaylistConfig(config: SleepPlaylistConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota issues
  }
}

export function formatStepRate(rate?: number): string {
  const val = typeof rate === "number" && Number.isFinite(rate) ? rate : 1.0;
  return val % 1 === 0 ? `${val.toFixed(1)}x` : `${val}x`;
}

export function formatStepShortLabel(step: PlaylistStep): string {
  if (step.type === "mandarin") {
    return `Mandarin (${formatStepRate(step.rate)})`;
  }
  if (step.type === "english") {
    return `English (${formatStepRate(step.rate)})`;
  }
  const secs = typeof step.pauseSeconds === "number" ? step.pauseSeconds : 2.0;
  return `Pause (${secs % 1 === 0 ? `${secs}s` : `${secs.toFixed(1)}s`})`;
}

export function formatSleepTimerMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Computes MP3 timestamp windows (startTime -> next chronological card startTime,
 * or mp3Duration for the last card) keyed by sentence.id.
 */
export function computeSentenceClipWindows(
  sentences: Sentence[],
  mp3Duration?: number
): Map<string, Mp3ClipWindow> {
  const map = new Map<string, Mp3ClipWindow>();
  if (!sentences || sentences.length === 0) return map;

  const timedEntries = sentences
    .map((sentence, originalIndex) => ({
      id: sentence.id,
      isMuted: Boolean(sentence.isMuted),
      startTime: sentence.audioStartTime,
      originalIndex,
    }))
    .filter(
      (entry): entry is { id: string; isMuted: boolean; startTime: number; originalIndex: number } =>
        !entry.isMuted &&
        typeof entry.startTime === "number" &&
        Number.isFinite(entry.startTime) &&
        entry.startTime >= 0
    )
    .sort((a, b) => a.startTime - b.startTime || a.originalIndex - b.originalIndex);

  for (let i = 0; i < timedEntries.length; i++) {
    const current = timedEntries[i];
    let endTime: number | null = null;
    for (let j = i + 1; j < timedEntries.length; j++) {
      if (timedEntries[j].startTime > current.startTime + 0.15) {
        endTime = timedEntries[j].startTime;
        break;
      }
    }
    if (
      endTime === null &&
      typeof mp3Duration === "number" &&
      Number.isFinite(mp3Duration) &&
      mp3Duration > current.startTime + 0.15
    ) {
      endTime = mp3Duration;
    }
    map.set(current.id, {
      startTime: current.startTime,
      endTime,
    });
  }

  return map;
}

let cachedSilentWavUrl: string | null = null;

/**
 * Generates and caches a tiny valid 1-second silent PCM WAV Object URL.
 * Used as a silent audio keep-alive channel during Pause and TTS steps so
 * mobile browsers preserve lock-screen MediaSession controls.
 */
export function getSilentKeepAliveWavUrl(): string {
  if (cachedSilentWavUrl) return cachedSilentWavUrl;
  if (typeof window === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
    return "";
  }

  const sampleRate = 8000;
  const numChannels = 1;
  const bitsPerSample = 8;
  const numSamples = sampleRate; // 1 second of silence
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  // 8-bit unsigned PCM silence is 128 (0x80)
  const samples = new Uint8Array(buffer, 44, dataSize);
  samples.fill(128);

  const blob = new Blob([buffer], { type: "audio/wav" });
  cachedSilentWavUrl = URL.createObjectURL(blob);
  return cachedSilentWavUrl;
}
