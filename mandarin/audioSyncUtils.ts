import { Sentence, TextDocument } from "../types";
import { getCloudRegistry, getStreamableAudioUrl } from "./cloudImportUtils";

/**
 * Formats a duration in seconds into a clean MM:SS string (e.g. 65 -> "01:05").
 */
export function formatSecondsToMmSs(totalSeconds?: number): string {
  if (totalSeconds === undefined || totalSeconds === null || isNaN(totalSeconds) || totalSeconds < 0) {
    return "";
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Formats a duration in seconds with 1 decimal place (e.g. 65.4 -> "01:05.4").
 */
export function formatSecondsToMmSsDec(totalSeconds?: number): string {
  if (totalSeconds === undefined || totalSeconds === null || isNaN(totalSeconds) || totalSeconds < 0) {
    return "";
  }
  const mins = Math.floor(totalSeconds / 60);
  const remSecs = totalSeconds % 60;
  const secsInt = Math.floor(remSecs);
  const dec = Math.floor((remSecs - secsInt) * 10);
  return `${mins.toString().padStart(2, "0")}:${secsInt.toString().padStart(2, "0")}.${dec}`;
}

/**
 * Splits seconds into minutes and seconds components for editable form fields.
 */
export function splitSecondsToMmSs(totalSeconds?: number): { minutes: string; seconds: string } {
  if (totalSeconds === undefined || totalSeconds === null || isNaN(totalSeconds) || totalSeconds < 0) {
    return { minutes: "", seconds: "" };
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  // If decimal is zero or close to int, round to 1 decimal place or int
  const formattedSecs = Number.isInteger(secs) ? secs.toString().padStart(2, "0") : secs.toFixed(1).padStart(4, "0");
  return {
    minutes: mins.toString(),
    seconds: formattedSecs,
  };
}

/**
 * Converts minute and second strings to total seconds.
 */
export function parseMmSsToSeconds(minsStr: string | number, secsStr: string | number): number | undefined {
  const mClean = typeof minsStr === "number" ? minsStr : String(minsStr || "").trim();
  const sClean = typeof secsStr === "number" ? secsStr : String(secsStr || "").trim();

  if (mClean === "" && sClean === "") return undefined;

  const m = typeof mClean === "number" ? mClean : parseInt(mClean, 10);
  const s = typeof sClean === "number" ? sClean : parseFloat(sClean);

  if (isNaN(m) && isNaN(s)) return undefined;

  const validM = isNaN(m) || m < 0 ? 0 : m;
  const validS = isNaN(s) || s < 0 ? 0 : s;

  return validM * 60 + validS;
}

/**
 * Resolves the MP3 URL for the current active document.
 */
export function getActiveLessonMp3Url(document?: TextDocument | null): string {
  if (document?.mp3Url && document.mp3Url.trim()) {
    return document.mp3Url.trim();
  }
  if (document?.title) {
    try {
      const registry = getCloudRegistry();
      const match = registry.find(
        (item) =>
          item.mp3Url &&
          item.mp3Url.trim() &&
          (item.name === document.title ||
            item.title === document.title ||
            item.id === document.id)
      );
      if (match?.mp3Url?.trim()) {
        return match.mp3Url.trim();
      }
    } catch {}
  }
  return "";
}

/**
 * Resolves the direct streamable audio URL for the active lesson.
 */
export function getActiveStreamableMp3Url(document?: TextDocument | null): string {
  const rawUrl = getActiveLessonMp3Url(document);
  if (!rawUrl) return "";
  try {
    return getStreamableAudioUrl(rawUrl);
  } catch {
    return rawUrl;
  }
}

/**
 * Given the current audio playback position in seconds, finds the index of the sentence
 * that should be highlighted/synchronized.
 * Chooses the sentence whose audioStartTime is <= currentTime and has the greatest timestamp.
 */
export function findActiveSentenceIndexByTimestamp(
  sentences: Sentence[],
  currentTime: number
): number {
  if (!sentences || sentences.length === 0 || currentTime < 0) return -1;

  let bestIndex = -1;
  let maxStartTime = -1;

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (s.audioStartTime !== undefined && s.audioStartTime <= currentTime) {
      if (s.audioStartTime >= maxStartTime) {
        maxStartTime = s.audioStartTime;
        bestIndex = i;
      }
    }
  }

  return bestIndex;
}
