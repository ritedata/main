import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Play,
  Pause,
  Square,
  Volume2,
  Clock,
  Zap,
  RotateCcw,
  Check,
  AlertCircle,
  Sparkles,
  ChevronRight,
  Music,
  MoreVertical,
  Download,
  Upload,
  Trash2,
  ListChecks,
  AlertTriangle,
  CheckCircle2,
  Unlink,
  Tag,
} from "lucide-react";
import { Sentence, TextDocument } from "../types";
import {
  formatSecondsToMmSs,
  formatSecondsToMmSsDec,
  splitSecondsToMmSs,
  parseMmSsToSeconds,
  getActiveStreamableMp3Url,
  findActiveSentenceIndexByTimestamp,
} from "../utils/audioSyncUtils";
import {
  getSentenceImportIndex,
  detachCompoundWords,
  groupWordsWithPunctuation,
  segmentMandarinText,
} from "../utils/pinyinUtils";
import {
  isCustomCompoundWord,
  getCustomCompoundEntryByWord,
} from "../utils/mandarinDictionary";
import { translationService } from "../utils/translationService";
import { resolveOfflineAudioUrl } from "../utils/offlineCacheService";

interface AudioSyncSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: TextDocument | null;
  onSaveTimestamps: (sentenceTimestamps: { sentenceId: string; audioStartTime?: number }[]) => void;
  onToggleTagSentence?: (sentence: Sentence) => void;
  onDeleteSentence?: (sentenceId: string) => void;
}

interface SentenceTimestampDraft {
  sentenceId: string;
  minutes: string;
  seconds: string;
}

export interface SequenceCheckItemResult {
  sentenceId: string;
  index: number;
  importNumber: number;
  text: string;
  seconds?: number;
  status: "ok" | "blank" | "out_of_order" | "duplicate";
  message?: string;
  comparisonImportNumber?: number;
  comparisonSeconds?: number;
}

export interface SequenceCheckSummary {
  checkedAt: number;
  totalCards: number;
  stampedCount: number;
  blankCount: number;
  outOfOrderCount: number;
  duplicateCount: number;
  hasErrors: boolean;
  hasWarnings: boolean;
  results: Record<string, SequenceCheckItemResult>;
  firstDiscrepancyId?: string;
  firstWarningId?: string;
}

export const AudioSyncSetupModal: React.FC<AudioSyncSetupModalProps> = ({
  isOpen,
  onClose,
  document,
  onSaveTimestamps,
  onToggleTagSentence,
  onDeleteSentence,
}) => {
  const [draftTimestamps, setDraftTimestamps] = useState<Record<string, { minutes: string; seconds: string }>>({});
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState<boolean>(false);
  const [dynamicTranslations, setDynamicTranslations] = useState<Record<string, string>>({});
  const [showClearConfirmPrompt, setShowClearConfirmPrompt] = useState<boolean>(false);
  const [cardToDelete, setCardToDelete] = useState<{ sentence: Sentence; idx: number; importNumber: number } | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [syncBanner, setSyncBanner] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [sequenceReport, setSequenceReport] = useState<SequenceCheckSummary | null>(null);
  const [activeSentenceId, setActiveSentenceId] = useState<string | null>(null);

  // Purely in-memory UI layout mode: Detach compound words into single individual characters
  // Ensures words are compounded by default (isDetached = false)
  const [isDetached, setIsDetached] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const menuDropdownRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const initializedDocIdRef = useRef<string | null>(null);
  const lastProgrammaticScrollRef = useRef<number>(0);
  const lockedSelectRef = useRef<{ id: string; time: number } | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const streamableUrl = useMemo(() => getActiveStreamableMp3Url(document), [document]);

  // Ensure English translations are resolved and loaded for all sentences
  useEffect(() => {
    if (!isOpen || !document?.sentences) return;
    const textsToTranslate: string[] = [];
    const cachedMap: Record<string, string> = {};

    document.sentences.forEach((s) => {
      const explicit = s.englishTranslation || s.translation;
      if (explicit) {
        cachedMap[s.id] = explicit;
      } else {
        const cached = translationService.getCached(s.text);
        if (cached) {
          cachedMap[s.id] = cached;
        } else if (s.text && s.text.trim()) {
          textsToTranslate.push(s.text.trim());
        }
      }
    });

    setDynamicTranslations(cachedMap);

    if (textsToTranslate.length > 0) {
      translationService.translateBatch(textsToTranslate).then((batchMap) => {
        setDynamicTranslations((prev) => {
          const next = { ...prev };
          document.sentences.forEach((s) => {
            if (batchMap[s.text.trim()]) {
              next[s.id] = batchMap[s.text.trim()];
            }
          });
          return next;
        });
      });
    }
  }, [isOpen, document?.id, document?.sentences?.length]);

  // Initialize draft timestamps from sentences only when modal opens or active document ID changes
  // so immediate state syncs (e.g. toggling a sentence tag) preserve unsaved timestamp edits
  useEffect(() => {
    if (!isOpen) {
      initializedDocIdRef.current = null;
      setShowClearConfirmPrompt(false);
      setCardToDelete(null);
      setIsMenuOpen(false);
      setSyncBanner(null);
      setAudioError(null);
      setSequenceReport(null);
      setIsDetached(false);
      setActiveSentenceId(null);
      lockedSelectRef.current = null;
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      return;
    }

    const activeDocKey = document?.id || "__empty__";
    if (initializedDocIdRef.current !== activeDocKey) {
      initializedDocIdRef.current = activeDocKey;
      setAudioError(null);
      setSequenceReport(null);
      setCardToDelete(null);
      setIsDetached(false); // Words are compounded by default
      lockedSelectRef.current = null;
      if (!document?.sentences) {
        setDraftTimestamps({});
        setActiveSentenceId(null);
        return;
      }
      const firstUnmuted = document.sentences.find((s) => !s.isMuted);
      setActiveSentenceId(firstUnmuted ? firstUnmuted.id : null);
      const initialMap: Record<string, { minutes: string; seconds: string }> = {};
      document.sentences.forEach((s) => {
        initialMap[s.id] = splitSecondsToMmSs(s.audioStartTime);
      });
      setDraftTimestamps(initialMap);
    } else if (document?.sentences) {
      setDraftTimestamps((prev) => {
        let changed = false;
        const next = { ...prev };
        document.sentences.forEach((s) => {
          if (!next[s.id]) {
            next[s.id] = splitSecondsToMmSs(s.audioStartTime);
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [isOpen, document]);

  // Close 3-dot menu on outside click or Escape key
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuDropdownRef.current && !menuDropdownRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsMenuOpen(false);
      }
    };
    window.document.addEventListener("mousedown", handleClickOutside);
    window.document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.document.removeEventListener("mousedown", handleClickOutside);
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuOpen]);

  // Auto-dismiss notification banner
  useEffect(() => {
    if (!syncBanner) return;
    const timer = setTimeout(() => {
      setSyncBanner(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [syncBanner]);

  // Audio player lifecycle inside modal
  useEffect(() => {
    if (!isOpen || !streamableUrl) {
      if (!isOpen) {
        setAudioError(null);
      }
      return;
    }

    let isDisposed = false;
    setAudioError(null);

    const audio = new Audio();
    audio.preload = "auto";
    // Avoid crossOrigin="anonymous" which forces strict CORS preflight checks that trigger
    // false-positive load errors on valid audio links that stream fine without CORS restrictions
    audio.src = streamableUrl;
    audio.playbackRate = playbackSpeed;
    audioRef.current = audio;

    resolveOfflineAudioUrl(streamableUrl)
      .then((resolved) => {
        if (isDisposed || !resolved || resolved === streamableUrl) return;
        if (audioRef.current === audio && audio.paused && audio.currentTime === 0) {
          audio.src = resolved;
          audio.playbackRate = playbackSpeed;
        }
      })
      .catch(() => {});

    audio.onloadstart = () => {
      if (isDisposed) return;
      setIsLoadingAudio(true);
      setAudioError(null);
    };

    audio.oncanplay = () => {
      if (isDisposed) return;
      setIsLoadingAudio(false);
      setAudioError(null);
    };

    audio.onplay = () => {
      if (isDisposed) return;
      setIsPlaying(true);
      setIsLoadingAudio(false);
      setAudioError(null);
    };

    audio.onplaying = () => {
      if (isDisposed) return;
      setIsPlaying(true);
      setIsLoadingAudio(false);
      setAudioError(null);
    };

    audio.onpause = () => {
      if (isDisposed) return;
      setIsPlaying(false);
    };

    audio.onended = () => {
      if (isDisposed) return;
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.ontimeupdate = () => {
      if (isDisposed) return;
      setCurrentTime(audio.currentTime);
      // If audio is actively progressing through playback, clear any residual error
      if (audio.currentTime > 0) {
        setAudioError(null);
      }
    };

    audio.onloadedmetadata = () => {
      if (isDisposed) return;
      if (!isNaN(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
      setAudioError(null);
    };

    audio.onerror = () => {
      // Disregard if audio instance is disposed or superseded
      if (isDisposed || audioRef.current !== audio) return;

      // Disregard if src was cleared, empty, or cancelled
      if (!audio.src || audio.src === window.location.href || audio.src === "" || audio.src.endsWith("/")) {
        return;
      }

      // Disregard benign MEDIA_ERR_ABORTED (code 1: fetch aborted)
      const err = audio.error;
      if (err && err.code === 1) {
        return;
      }

      // If audio has already buffered data, has duration, or is actively playing, ignore spurious error events
      if (audio.readyState >= 2 || audio.currentTime > 0 || isPlaying) {
        return;
      }

      setIsPlaying(false);
      setIsLoadingAudio(false);
      setAudioError("Unable to load audio from link. Verify permissions or URL.");
    };

    return () => {
      isDisposed = true;
      // Detach listeners BEFORE modifying src to prevent spurious error events on unmount/re-render
      audio.onerror = null;
      audio.onloadstart = null;
      audio.oncanplay = null;
      audio.onplay = null;
      audio.onplaying = null;
      audio.onpause = null;
      audio.onended = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;

      audio.pause();
      audio.src = "";
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setIsLoadingAudio(false);
    };
  }, [isOpen, streamableUrl]);

  // Synchronize playback speed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  const handlePlayPause = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      setAudioError(null);
      audioRef.current.play().catch((err) => {
        if (err?.name === "AbortError") return;
        console.warn("Playback error:", err);
      });
    }
  };

  const handlePlay = () => {
    if (!audioRef.current) return;
    setAudioError(null);
    audioRef.current.play().catch((err) => {
      if (err?.name === "AbortError") return;
      console.warn("Playback error:", err);
    });
  };

  const handlePause = () => {
    if (!audioRef.current) return;
    audioRef.current.pause();
    setIsPlaying(false);
  };

  const handleStop = () => {
    if (!audioRef.current) return;
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    setCurrentTime(0);
    setIsPlaying(false);
  };

  const handleSeek = (timeInSecs: number) => {
    if (!audioRef.current || isNaN(timeInSecs)) return;
    audioRef.current.currentTime = Math.max(0, Math.min(timeInSecs, duration || 9999));
    setCurrentTime(audioRef.current.currentTime);
  };

  // Stamp current player time into a specific sentence
  const handleStampCurrentTime = (sentenceId: string) => {
    handleSelectCard(sentenceId);
    const timeToStamp = audioRef.current ? audioRef.current.currentTime : currentTime;
    const { minutes, seconds } = splitSecondsToMmSs(timeToStamp);
    setDraftTimestamps((prev) => ({
      ...prev,
      [sentenceId]: { minutes, seconds },
    }));
  };

  // Play audio starting from a sentence's timestamp
  const handlePlayFromSentence = (sentenceId: string) => {
    handleSelectCard(sentenceId);
    const draft = draftTimestamps[sentenceId];
    if (!draft) return;
    const secs = parseMmSsToSeconds(draft.minutes, draft.seconds);
    if (secs !== undefined && audioRef.current) {
      setAudioError(null);
      audioRef.current.currentTime = secs;
      setCurrentTime(secs);
      audioRef.current.play().catch((err) => {
        if (err?.name === "AbortError") return;
        console.warn(err);
      });
    }
  };

  // Clear timestamp for a sentence
  const handleClearSentenceTimestamp = (sentenceId: string) => {
    handleSelectCard(sentenceId);
    setDraftTimestamps((prev) => ({
      ...prev,
      [sentenceId]: { minutes: "", seconds: "" },
    }));
  };

  // Quick-shift timestamp for a specific sentence by deltaSeconds
  const handleShiftSentence = (sentenceId: string, deltaSeconds: number) => {
    handleSelectCard(sentenceId);
    setDraftTimestamps((prev) => {
      const currentDraft = prev[sentenceId];
      let baseSecs = currentDraft ? parseMmSsToSeconds(currentDraft.minutes, currentDraft.seconds) : undefined;

      // If not stamped yet, use current audio playback time (or 0) as baseline
      if (baseSecs === undefined) {
        baseSecs = audioRef.current ? audioRef.current.currentTime : currentTime;
      }

      const newSecs = Math.max(0, Math.round(((baseSecs || 0) + deltaSeconds) * 10) / 10);
      return {
        ...prev,
        [sentenceId]: splitSecondsToMmSs(newSecs),
      };
    });
  };

  // Bulk shift all timestamps by deltaSeconds (e.g. +0.5 or -0.5)
  const handleShiftAll = (deltaSeconds: number) => {
    setDraftTimestamps((prev) => {
      const updated: Record<string, { minutes: string; seconds: string }> = {};
      Object.entries(prev).forEach(([sId, val]) => {
        const secs = parseMmSsToSeconds(val.minutes, val.seconds);
        if (secs !== undefined) {
          const shifted = Math.max(0, secs + deltaSeconds);
          updated[sId] = splitSecondsToMmSs(shifted);
        } else {
          updated[sId] = val;
        }
      });
      return updated;
    });
  };

  // Bulk clear all with user confirmation prompt
  const handleClearAllTimestamps = () => {
    setShowClearConfirmPrompt(true);
  };

  const handleConfirmClearAll = () => {
    setDraftTimestamps((prev) => {
      const cleared: Record<string, { minutes: string; seconds: string }> = {};
      Object.keys(prev).forEach((k) => {
        cleared[k] = { minutes: "", seconds: "" };
      });
      return cleared;
    });
    setShowClearConfirmPrompt(false);
  };

  // Export Audio Synchronize data as JSON with default filename Audio-Master.json
  const handleExportAudioSync = () => {
    setIsMenuOpen(false);
    if (!document) return;

    const timestampsList: Array<{
      sentenceId: string;
      sentenceIndex: number;
      text: string;
      audioStartTime?: number;
      formattedTime?: string;
      minutes: string;
      seconds: string;
    }> = [];

    const audioStartTimeMap: Record<string, number> = {};

    (document.sentences || []).forEach((s, idx) => {
      const draft = draftTimestamps[s.id];
      const mins = draft?.minutes ?? "";
      const secs = draft?.seconds ?? "";
      const totalSecs = parseMmSsToSeconds(mins, secs);

      if (totalSecs !== undefined) {
        audioStartTimeMap[s.id] = totalSecs;
        audioStartTimeMap[String(idx)] = totalSecs;
      }

      timestampsList.push({
        sentenceId: s.id,
        sentenceIndex: idx,
        text: s.text || "",
        audioStartTime: totalSecs,
        formattedTime: totalSecs !== undefined ? formatSecondsToMmSsDec(totalSecs) : "",
        minutes: mins,
        seconds: secs,
      });
    });

    const exportPayload = {
      version: "1.0",
      type: "audio-synchronize",
      exportDate: new Date().toISOString(),
      documentId: document.id,
      documentTitle: document.title,
      mp3Url: streamableUrl || document.mp3Url || "",
      timestamps: timestampsList,
      audioStartTimeMap,
      audioSync: {
        mp3Url: streamableUrl || document.mp3Url || "",
        timestamps: timestampsList.filter((t) => t.audioStartTime !== undefined),
      },
    };

    const jsonString = JSON.stringify(exportPayload, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = "Audio-Master.json";
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setSyncBanner({
      type: "success",
      message: 'Exported "Audio-Master.json" successfully!',
    });
  };

  // Import Audio Synchronize JSON file
  const handleImportAudioSyncFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setIsMenuOpen(false);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        if (!content) {
          setSyncBanner({ type: "error", message: "Selected JSON file was empty." });
          return;
        }

        const parsed = JSON.parse(content);
        if (!parsed || typeof parsed !== "object") {
          setSyncBanner({ type: "error", message: "Invalid JSON format." });
          return;
        }

        const rawTimestampsList: any[] =
          Array.isArray(parsed.timestamps)
            ? parsed.timestamps
            : Array.isArray(parsed.audioSync?.timestamps)
            ? parsed.audioSync.timestamps
            : Array.isArray(parsed.currentDocument?.sentences)
            ? parsed.currentDocument.sentences
            : Array.isArray(parsed)
            ? parsed
            : [];

        const rawMap: Record<string, any> =
          parsed.audioStartTimeMap && typeof parsed.audioStartTimeMap === "object"
            ? parsed.audioStartTimeMap
            : {};

        if (!document?.sentences || document.sentences.length === 0) {
          setSyncBanner({
            type: "error",
            message: "No sentences available in this document to map timestamps.",
          });
          return;
        }

        let matchedCount = 0;
        const newDrafts: Record<string, { minutes: string; seconds: string }> = { ...draftTimestamps };

        document.sentences.forEach((sent, idx) => {
          let foundTime: number | undefined = undefined;
          let foundMinutes: string | undefined = undefined;
          let foundSeconds: string | undefined = undefined;

          // 1. Check raw map by ID or index
          if (typeof rawMap[sent.id] === "number") {
            foundTime = rawMap[sent.id];
          } else if (typeof rawMap[String(idx)] === "number") {
            foundTime = rawMap[String(idx)];
          }

          // 2. Check raw timestamps list
          if (foundTime === undefined && rawTimestampsList.length > 0) {
            let match = rawTimestampsList.find((t: any) => t && t.sentenceId === sent.id);
            if (!match && sent.text) {
              match = rawTimestampsList.find(
                (t: any) =>
                  t &&
                  (t.text === sent.text ||
                    (t.words && Array.isArray(t.words) && t.words.map((w: any) => w.char).join("") === sent.text))
              );
            }
            if (!match) {
              match = rawTimestampsList.find((t: any) => t && (t.sentenceIndex === idx || t.index === idx));
            }
            if (!match && rawTimestampsList[idx]) {
              match = rawTimestampsList[idx];
            }

            if (match) {
              if (typeof match.audioStartTime === "number") {
                foundTime = match.audioStartTime;
              } else if (match.minutes !== undefined && match.seconds !== undefined) {
                foundMinutes = String(match.minutes);
                foundSeconds = String(match.seconds);
                foundTime = parseMmSsToSeconds(foundMinutes, foundSeconds);
              } else if (typeof match.formattedTime === "string") {
                const parts = match.formattedTime.split(":");
                if (parts.length === 2) {
                  foundTime = parseMmSsToSeconds(parts[0], parts[1]);
                }
              }
            }
          }

          if (foundTime !== undefined && !isNaN(foundTime) && foundTime >= 0) {
            newDrafts[sent.id] = splitSecondsToMmSs(foundTime);
            matchedCount++;
          } else if (foundMinutes !== undefined && foundSeconds !== undefined) {
            newDrafts[sent.id] = { minutes: foundMinutes, seconds: foundSeconds };
            matchedCount++;
          }
        });

        if (matchedCount > 0) {
          setDraftTimestamps(newDrafts);
          setSyncBanner({
            type: "success",
            message: `Successfully imported ${matchedCount} sentence timestamp${
              matchedCount === 1 ? "" : "s"
            } from "${file.name}". Click "Save Timestamps" to commit changes.`,
          });
        } else {
          setSyncBanner({
            type: "error",
            message: `No matching timestamps could be applied from "${file.name}". Ensure JSON contains sentence IDs, indices, or audioStartTime fields.`,
          });
        }
      } catch (err) {
        console.error("Audio Synchronize import error:", err);
        setSyncBanner({
          type: "error",
          message: "Failed to parse JSON file. Please ensure it is a valid Audio Synchronize backup.",
        });
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    };
    reader.readAsText(file);
  };

  // Exclude muted sentences from the card list on Audio Synchronize screen
  const unmutedSentences = useMemo(() => {
    if (!document?.sentences) return [];
    return document.sentences.filter((s) => !s.isMuted);
  }, [document?.sentences]);

  const mutedCount = useMemo(() => {
    if (!document?.sentences) return 0;
    return document.sentences.length - unmutedSentences.length;
  }, [document?.sentences, unmutedSentences.length]);

  // Compute stamped sentences count and active sentence index during playback for unmuted sentences
  const stampedSentencesWithTimes = useMemo(() => {
    return unmutedSentences.map((s, idx) => {
      const draft = draftTimestamps[s.id];
      const secs = draft ? parseMmSsToSeconds(draft.minutes, draft.seconds) : undefined;
      return {
        sentence: s,
        index: idx,
        seconds: secs,
      };
    });
  }, [unmutedSentences, draftTimestamps]);

  const activeSyncIndex = useMemo(() => {
    if (!isPlaying && currentTime === 0) return -1;
    let bestIdx = -1;
    let maxTime = -1;
    stampedSentencesWithTimes.forEach(({ index, seconds }) => {
      if (seconds !== undefined && seconds <= currentTime) {
        if (seconds >= maxTime) {
          maxTime = seconds;
          bestIdx = index;
        }
      }
    });
    return bestIdx;
  }, [stampedSentencesWithTimes, currentTime, isPlaying]);

  const stampedCount = useMemo(() => {
    return stampedSentencesWithTimes.filter((s) => s.seconds !== undefined).length;
  }, [stampedSentencesWithTimes]);

  const taggedCount = useMemo(() => {
    return unmutedSentences.filter((s) => Boolean(s.isTagged ?? s.is_tagged)).length;
  }, [unmutedSentences]);

  // Resolve current active record index (0-based) and 1-based record counter values
  const currentRecordIndex = useMemo(() => {
    if (unmutedSentences.length === 0) return -1;
    if (activeSentenceId) {
      const idx = unmutedSentences.findIndex((s) => s.id === activeSentenceId);
      if (idx !== -1) return idx;
    }
    if (activeSyncIndex >= 0 && activeSyncIndex < unmutedSentences.length) {
      return activeSyncIndex;
    }
    return 0;
  }, [unmutedSentences, activeSentenceId, activeSyncIndex]);

  const totalRecordsCount = unmutedSentences.length;
  const currentRecordNumber = totalRecordsCount > 0 ? Math.max(1, currentRecordIndex + 1) : 0;

  // Keep activeSentenceId valid whenever unmutedSentences changes (e.g. deletions or document updates)
  useEffect(() => {
    if (!isOpen) return;
    if (unmutedSentences.length === 0) {
      if (activeSentenceId !== null) setActiveSentenceId(null);
      return;
    }
    if (!activeSentenceId || !unmutedSentences.some((s) => s.id === activeSentenceId)) {
      setActiveSentenceId(unmutedSentences[0].id);
    }
  }, [isOpen, unmutedSentences, activeSentenceId]);

  // Sync activeSentenceId during MP3 playback / scrubbing navigation
  useEffect(() => {
    if (!isOpen || activeSyncIndex < 0 || activeSyncIndex >= unmutedSentences.length) return;
    const syncedSentence = unmutedSentences[activeSyncIndex];
    if (syncedSentence && syncedSentence.id !== activeSentenceId) {
      lockedSelectRef.current = null;
      setActiveSentenceId(syncedSentence.id);
    }
  }, [isOpen, activeSyncIndex, unmutedSentences]);

  const handleSelectCard = (sentenceId: string) => {
    lockedSelectRef.current = { id: sentenceId, time: Date.now() };
    setActiveSentenceId(sentenceId);
  };

  const handleJumpToCard = (sentenceId: string) => {
    lastProgrammaticScrollRef.current = Date.now();
    handleSelectCard(sentenceId);
    const el = window.document.getElementById(`sync-card-row-${sentenceId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  // Update active card in real time when scrolling through the card list
  const handleListScroll = () => {
    if (!scrollContainerRef.current || unmutedSentences.length === 0) return;
    if (Date.now() - lastProgrammaticScrollRef.current < 450) return;
    if (lockedSelectRef.current && Date.now() - lockedSelectRef.current.time < 250) return;

    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }

    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = scrollContainerRef.current;
      if (!container) return;

      const containerRect = container.getBoundingClientRect();

      // If user explicitly selected a card that is still visible in the viewport, keep it active until scrolled past
      if (lockedSelectRef.current) {
        const lockedEl = window.document.getElementById(`sync-card-row-${lockedSelectRef.current.id}`);
        if (lockedEl) {
          const lockedRect = lockedEl.getBoundingClientRect();
          const isStillVisible =
            lockedRect.bottom > containerRect.top + 32 && lockedRect.top < containerRect.bottom - 16;
          if (isStillVisible) {
            return;
          }
        }
        lockedSelectRef.current = null;
      }

      // Find the topmost visible card in the scroll viewport
      const cardEls = container.querySelectorAll<HTMLElement>("[data-sync-card-id]");
      for (let i = 0; i < cardEls.length; i++) {
        const el = cardEls[i];
        const rect = el.getBoundingClientRect();
        if (rect.bottom > containerRect.top + 32) {
          const cardId = el.getAttribute("data-sync-card-id");
          if (cardId && cardId !== activeSentenceId) {
            setActiveSentenceId(cardId);
          }
          break;
        }
      }
    });
  };

  // Support ArrowUp / ArrowDown keyboard navigation between cards when not typing in an input
  useEffect(() => {
    if (!isOpen || showClearConfirmPrompt || cardToDelete) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const activeEl = window.document.activeElement as HTMLElement | null;
      const tagName = activeEl?.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") return;
      if (unmutedSentences.length === 0) return;

      e.preventDefault();
      const baseIdx = currentRecordIndex >= 0 ? currentRecordIndex : 0;
      const nextIdx =
        e.key === "ArrowDown"
          ? Math.min(unmutedSentences.length - 1, baseIdx + 1)
          : Math.max(0, baseIdx - 1);
      const nextSentence = unmutedSentences[nextIdx];
      if (nextSentence) {
        lastProgrammaticScrollRef.current = Date.now();
        handleSelectCard(nextSentence.id);
        const rowEl = window.document.getElementById(`sync-card-row-${nextSentence.id}`);
        if (rowEl) {
          rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    };
    window.document.addEventListener("keydown", handleKeyDown);
    return () => window.document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, showClearConfirmPrompt, cardToDelete, unmutedSentences, currentRecordIndex]);

  // Close delete card confirmation dialog on Escape key
  useEffect(() => {
    if (!cardToDelete) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCardToDelete(null);
      }
    };
    window.document.addEventListener("keydown", handleEscape);
    return () => window.document.removeEventListener("keydown", handleEscape);
  }, [cardToDelete]);

  // Request confirmation prior to removing an individual card
  const handleRequestDeleteCard = (sentence: Sentence, idx: number, importNumber: number) => {
    handleSelectCard(sentence.id);
    setCardToDelete({ sentence, idx, importNumber });
  };

  // Confirmed card deletion with immediate counter recalculation and local draft cleanup
  const handleConfirmDeleteCard = () => {
    if (!cardToDelete) return;
    const { sentence, idx } = cardToDelete;
    const sentenceId = sentence.id;
    setCardToDelete(null);
    const remaining = unmutedSentences.filter((s) => s.id !== sentenceId);
    if (remaining.length === 0) {
      lockedSelectRef.current = null;
      setActiveSentenceId(null);
    } else if (activeSentenceId === sentenceId || !activeSentenceId || !remaining.some((s) => s.id === activeSentenceId)) {
      const nextIdx = Math.min(idx, remaining.length - 1);
      const nextId = remaining[nextIdx]?.id ?? null;
      if (nextId) {
        lockedSelectRef.current = { id: nextId, time: Date.now() };
      } else {
        lockedSelectRef.current = null;
      }
      setActiveSentenceId(nextId);
    }

    setDraftTimestamps((prev) => {
      if (!(sentenceId in prev)) return prev;
      const next = { ...prev };
      delete next[sentenceId];
      return next;
    });

    setDynamicTranslations((prev) => {
      if (!(sentenceId in prev)) return prev;
      const next = { ...prev };
      delete next[sentenceId];
      return next;
    });

    setSequenceReport((prev) => {
      if (!prev) return null;
      if (!(sentenceId in prev.results)) {
        return {
          ...prev,
          totalCards: remaining.length,
        };
      }
      const nextResults = { ...prev.results };
      delete nextResults[sentenceId];
      const items = Object.values(nextResults);
      const nextStamped = items.filter((r) => r.status !== "blank").length;
      const nextBlank = items.filter((r) => r.status === "blank").length;
      const nextOutOfOrder = items.filter((r) => r.status === "out_of_order").length;
      const nextDuplicate = items.filter((r) => r.status === "duplicate").length;
      const firstDisc = items.find((r) => r.status === "out_of_order" || r.status === "duplicate")?.sentenceId;
      const firstWarn = items.find((r) => r.status === "blank")?.sentenceId;
      return {
        ...prev,
        totalCards: remaining.length,
        stampedCount: nextStamped,
        blankCount: nextBlank,
        outOfOrderCount: nextOutOfOrder,
        duplicateCount: nextDuplicate,
        hasErrors: nextOutOfOrder > 0 || nextDuplicate > 0,
        hasWarnings: nextBlank > 0,
        results: nextResults,
        firstDiscrepancyId: firstDisc,
        firstWarningId: firstWarn,
      };
    });

    onDeleteSentence?.(sentenceId);
  };

  // Verify that cards and timestamps are in correct ascending order
  // Highlight sequencing discrepancies and flag blank timestamps as warnings
  const handleCheckSequence = () => {
    if (!unmutedSentences || unmutedSentences.length === 0) return;

    let lastValidSecs: number | null = null;
    let lastValidImportNumber: number | null = null;
    let outOfOrderCount = 0;
    let duplicateCount = 0;
    let blankCount = 0;
    let stampedCount = 0;
    let firstDiscrepancyId: string | undefined = undefined;
    let firstWarningId: string | undefined = undefined;

    const results: Record<string, SequenceCheckItemResult> = {};

    unmutedSentences.forEach((sentence, idx) => {
      const originalIndex = document?.sentences
        ? document.sentences.findIndex((s) => s.id === sentence.id)
        : idx;
      const importNumber = getSentenceImportIndex(sentence, originalIndex >= 0 ? originalIndex : idx);
      const draft = draftTimestamps[sentence.id] || { minutes: "", seconds: "" };
      const secs = parseMmSsToSeconds(draft.minutes, draft.seconds);

      if (secs === undefined) {
        blankCount++;
        if (!firstWarningId) firstWarningId = sentence.id;
        results[sentence.id] = {
          sentenceId: sentence.id,
          index: idx,
          importNumber,
          text: sentence.text,
          status: "blank",
          message: `Warning: Blank timestamp (no timing assigned to Card #${importNumber})`,
        };
      } else {
        stampedCount++;
        if (lastValidSecs !== null) {
          if (secs < lastValidSecs) {
            outOfOrderCount++;
            if (!firstDiscrepancyId) firstDiscrepancyId = sentence.id;
            results[sentence.id] = {
              sentenceId: sentence.id,
              index: idx,
              importNumber,
              text: sentence.text,
              seconds: secs,
              status: "out_of_order",
              comparisonImportNumber: lastValidImportNumber ?? undefined,
              comparisonSeconds: lastValidSecs,
              message: `Out of sequence: Timestamp (${formatSecondsToMmSsDec(secs)}) is earlier than preceding Card #${lastValidImportNumber} (${formatSecondsToMmSsDec(lastValidSecs)})`,
            };
            lastValidSecs = Math.max(lastValidSecs, secs);
          } else if (secs === lastValidSecs) {
            duplicateCount++;
            if (!firstDiscrepancyId) firstDiscrepancyId = sentence.id;
            results[sentence.id] = {
              sentenceId: sentence.id,
              index: idx,
              importNumber,
              text: sentence.text,
              seconds: secs,
              status: "duplicate",
              comparisonImportNumber: lastValidImportNumber ?? undefined,
              comparisonSeconds: lastValidSecs,
              message: `Duplicate timestamp: Starts at identical time (${formatSecondsToMmSsDec(secs)}) as preceding Card #${lastValidImportNumber}`,
            };
          } else {
            results[sentence.id] = {
              sentenceId: sentence.id,
              index: idx,
              importNumber,
              text: sentence.text,
              seconds: secs,
              status: "ok",
            };
            lastValidSecs = secs;
            lastValidImportNumber = importNumber;
          }
        } else {
          results[sentence.id] = {
            sentenceId: sentence.id,
            index: idx,
            importNumber,
            text: sentence.text,
            seconds: secs,
            status: "ok",
          };
          lastValidSecs = secs;
          lastValidImportNumber = importNumber;
        }
      }
    });

    const summary: SequenceCheckSummary = {
      checkedAt: Date.now(),
      totalCards: unmutedSentences.length,
      stampedCount,
      blankCount,
      outOfOrderCount,
      duplicateCount,
      hasErrors: outOfOrderCount > 0 || duplicateCount > 0,
      hasWarnings: blankCount > 0,
      results,
      firstDiscrepancyId,
      firstWarningId,
    };

    setSequenceReport(summary);

    // Auto-scroll to the first discrepancy or warning
    const targetScrollId = firstDiscrepancyId || firstWarningId;
    if (targetScrollId) {
      setTimeout(() => {
        handleJumpToCard(targetScrollId);
      }, 50);
    }
  };

  // Handle Save: persist updates to unmuted sentences while preserving existing timestamps of muted sentences
  const handleSave = () => {
    if (!document?.sentences) return;
    const updates = document.sentences.map((s) => {
      if (s.isMuted) {
        return {
          sentenceId: s.id,
          audioStartTime: s.audioStartTime,
        };
      }
      const draft = draftTimestamps[s.id];
      const secs = draft ? parseMmSsToSeconds(draft.minutes, draft.seconds) : undefined;
      return {
        sentenceId: s.id,
        audioStartTime: secs,
      };
    });
    onSaveTimestamps(updates);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      id="audio-sync-setup-modal"
      data-testid="audio-sync-setup-modal"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3.5 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-start sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-start sm:items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <div className="p-1.5 sm:p-2 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0">
              <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                  Audio Synchronize
                </h2>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                    {stampedCount} / {unmutedSentences.length} stamped
                  </span>
                  {taggedCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                      <Tag className="w-2.5 h-2.5 fill-current" />
                      <span>{taggedCount} tagged</span>
                    </span>
                  )}
                  {mutedCount > 0 && (
                    <span className="text-[10px] sm:text-[11px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">
                      ({mutedCount} muted excluded)
                    </span>
                  )}
                </div>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug break-words">
                {document?.title ? `Lesson: ${document.title}` : "Assign custom start times for each sentence card"}
              </p>
            </div>
          </div>

          {/* Top-Right Controls: 3-dot dropdown menu (⋮) and Close button */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Hidden JSON file input for Import Audio Synchronize */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".json,application/json"
              onChange={handleImportAudioSyncFile}
              className="hidden"
            />

            {/* Top-Right 3-Dot Dropdown Menu (⋮) */}
            <div className="relative" ref={menuDropdownRef}>
              <button
                id="btn-audio-sync-options-menu"
                data-testid="btn-audio-sync-options-menu"
                type="button"
                onClick={() => setIsMenuOpen((prev) => !prev)}
                className={`p-1.5 sm:p-2 rounded-xl text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                  isMenuOpen ? "bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100" : ""
                }`}
                title="Options menu (⋮)"
                aria-label="Audio synchronize options menu"
                aria-expanded={isMenuOpen}
              >
                <MoreVertical className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              {isMenuOpen && (
                <div
                  id="audio-sync-dropdown-menu"
                  data-testid="audio-sync-dropdown-menu"
                  className="absolute right-0 top-full mt-1.5 w-64 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    Audio Synchronize
                  </div>

                  {/* 1) Export */}
                  <button
                    id="btn-menu-export-audio-sync"
                    data-testid="btn-menu-export-audio-sync"
                    type="button"
                    onClick={handleExportAudioSync}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                    title="Export Audio Synchronize as Audio-Master.json"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Download className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="truncate">Export</span>
                    </div>
                  </button>

                  {/* 2) Import */}
                  <button
                    id="btn-menu-import-audio-sync"
                    data-testid="btn-menu-import-audio-sync"
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                    title="Import Audio Synchronize JSON file"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="truncate">Import</span>
                    </div>
                  </button>

                  {/* 3) Detach / Reattach Compound Words */}
                  <button
                    id="btn-menu-toggle-detach-compounds"
                    data-testid="btn-menu-toggle-detach-compounds"
                    type="button"
                    onClick={() => {
                      setIsDetached((prev) => !prev);
                      setIsMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                    title={isDetached ? "Reattach compound words" : "Detach compound words into individual characters"}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Unlink className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="truncate">{isDetached ? "Reattach Compounds" : "Detach Compounds"}</span>
                    </div>
                    {isDetached && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        Active
                      </span>
                    )}
                  </button>

                  <div className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

                  {/* 4) Clear All */}
                  <button
                    id="btn-clear-all-timestamps"
                    data-testid="btn-clear-all-timestamps"
                    type="button"
                    onClick={() => {
                      setIsMenuOpen(false);
                      handleClearAllTimestamps();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer text-left"
                    title="Clear all assigned timestamps"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Clear All</span>
                  </button>
                </div>
              )}
            </div>

            {/* Close Modal Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title="Close setup"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Status / Feedback Banner for Import & Export actions */}
        {syncBanner && (
          <div
            id="audio-sync-banner-alert"
            data-testid="audio-sync-banner-alert"
            className={`px-4 sm:px-6 py-2 flex items-center justify-between text-xs font-medium border-b animate-in fade-in duration-150 shrink-0 ${
              syncBanner.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                : "bg-rose-50 dark:bg-rose-950/80 text-rose-900 dark:text-rose-200 border-rose-200 dark:border-rose-800"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {syncBanner.type === "success" ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <span className="truncate">{syncBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncBanner(null)}
              className="p-1 hover:bg-black/5 dark:hover:bg-white/10 rounded-md transition-colors ml-2 cursor-pointer shrink-0"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Audio Player Toolbar */}
        <div className="px-3.5 sm:px-6 py-2.5 sm:py-3.5 bg-indigo-50/60 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900/50 shrink-0 space-y-2 sm:space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
            {/* Play, Pause, Stop Controls */}
            <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
              {/* Dynamic Play / Pause Toggle Button */}
              <button
                id="btn-sync-play-pause"
                data-testid="btn-sync-play-pause"
                type="button"
                onClick={handlePlayPause}
                disabled={isLoadingAudio}
                className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl font-bold text-[11px] sm:text-xs shadow-xs transition-all cursor-pointer ${
                  isLoadingAudio
                    ? "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-60"
                    : isPlaying
                    ? "bg-amber-500 hover:bg-amber-600 active:scale-95 text-white"
                    : "bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white"
                }`}
                title={isPlaying ? "Pause MP3 playback" : "Play MP3"}
                aria-label={isPlaying ? "Pause MP3 playback" : "Play MP3"}
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span>Play</span>
                  </>
                )}
              </button>

              <button
                id="btn-sync-stop"
                data-testid="btn-sync-stop"
                type="button"
                onClick={handleStop}
                disabled={isLoadingAudio || (!isPlaying && currentTime === 0)}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl font-bold text-[11px] sm:text-xs transition-all cursor-pointer shadow-xs ${
                  isPlaying || currentTime > 0
                    ? "bg-slate-800 hover:bg-slate-900 active:scale-95 dark:bg-slate-700 text-white"
                    : "bg-slate-100 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed opacity-60"
                }`}
                title="Stop playback"
              >
                <Square className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current text-rose-400 shrink-0" />
                <span>Stop</span>
              </button>

              {/* Detach Compound Words Button (just like on the main screen) */}
              <button
                id="btn-detach-compounds"
                data-testid="btn-detach-compounds"
                type="button"
                onClick={() => setIsDetached((prev) => !prev)}
                className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl border text-[11px] sm:text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                  isDetached
                    ? "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 border-indigo-300 dark:border-indigo-700/80 text-indigo-900 dark:text-indigo-200 font-bold"
                    : "bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                }`}
                title={
                  isDetached
                    ? "Detach mode active: Compound words broken down into individual characters. Click to reattach."
                    : "Temporarily break all compound words down into single individual characters in UI"
                }
              >
                <Unlink
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isDetached
                      ? "text-indigo-600 dark:text-indigo-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                />
                <span className="whitespace-nowrap">Detach</span>
                {isDetached && (
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0 animate-pulse" />
                )}
              </button>

              {/* Live Record Counter (current record / total records) on the right side of 'Detach' */}
              <span
                id="audio-sync-record-counter"
                data-testid="audio-sync-record-counter"
                aria-live="polite"
                aria-label={
                  totalRecordsCount > 0
                    ? `Record ${currentRecordNumber} of ${totalRecordsCount}`
                    : "0 of 0 records"
                }
                className="inline-flex items-center px-2 sm:px-2.5 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] sm:text-xs font-mono font-bold shadow-xs shrink-0 whitespace-nowrap tabular-nums"
                title={
                  totalRecordsCount > 0
                    ? `Current record ${currentRecordNumber} of ${totalRecordsCount}`
                    : "No records"
                }
              >
                {totalRecordsCount > 0 ? `${currentRecordNumber} / ${totalRecordsCount}` : "0 / 0"}
              </span>
            </div>

            {/* Speed selection controls & Timestamp indicator (placed in the same horizontal row on mobile to maximize vertical space) */}
            <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2.5 w-full sm:w-auto shrink-0">
              {/* Playback speed selector */}
              <div className="flex items-center gap-0.5 sm:gap-1 bg-white dark:bg-slate-800 px-1.5 sm:px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] sm:text-xs font-bold text-slate-700 dark:text-slate-300 shrink-0">
                <span className="text-[9px] sm:text-[10px] text-slate-400 uppercase tracking-wider">Speed:</span>
                {[0.75, 1.0, 1.25].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaybackSpeed(spd)}
                    className={`px-1 sm:px-1.5 py-0.5 rounded text-[10px] sm:text-[11px] font-mono cursor-pointer transition-colors ${
                      playbackSpeed === spd
                        ? "bg-indigo-600 text-white"
                        : "hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              {/* Timestamp indicator */}
              <div className="flex items-center shrink-0">
                <span className="text-xs sm:text-sm font-mono font-bold text-indigo-950 dark:text-indigo-200 bg-white dark:bg-slate-900 px-2 sm:px-2.5 py-1 rounded-xl border border-indigo-200 dark:border-indigo-800 shadow-xs whitespace-nowrap">
                  {formatSecondsToMmSsDec(currentTime)} / {formatSecondsToMmSsDec(duration)}
                </span>
              </div>
            </div>
          </div>

          {/* Scrubber slider */}
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={(e) => handleSeek(parseFloat(e.target.value))}
              className="flex-1 h-2 bg-indigo-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
              title="Seek audio track position"
            />
          </div>

          {/* Quick Tools: Shift all, Clear all */}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1 flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              <span className="text-[10px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-300">Shift All:</span>
              <button
                type="button"
                onClick={() => handleShiftAll(0.5)}
                className="px-1.5 sm:px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[10px] sm:text-[11px] hover:border-indigo-400 cursor-pointer"
                title="Shift all timestamps forward by +0.5s"
              >
                +0.5s
              </button>
              <button
                type="button"
                onClick={() => handleShiftAll(-0.5)}
                className="px-1.5 sm:px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[10px] sm:text-[11px] hover:border-indigo-400 cursor-pointer"
                title="Shift all timestamps backward by -0.5s"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() => handleShiftAll(1.0)}
                className="px-1.5 sm:px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[10px] sm:text-[11px] hover:border-indigo-400 cursor-pointer"
                title="Shift all timestamps forward by +1.0s"
              >
                +1.0s
              </button>
            </div>
          </div>

          {audioError && !isPlaying && (
            <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-lg px-2.5 py-1.5 font-semibold">
              <span className="truncate">{audioError}</span>
              <button
                type="button"
                onClick={() => setAudioError(null)}
                className="p-0.5 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded text-rose-500 cursor-pointer ml-2 shrink-0"
                title="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Sequence Check Results Banner */}
        {sequenceReport && (
          <div
            id="sequence-check-report-banner"
            data-testid="sequence-check-report-banner"
            className={`px-4 sm:px-6 py-3 border-b flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shrink-0 transition-all ${
              sequenceReport.hasErrors
                ? "bg-rose-50 dark:bg-rose-950/70 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200"
                : sequenceReport.hasWarnings
                ? "bg-amber-50 dark:bg-amber-950/70 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200"
                : "bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200"
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              {sequenceReport.hasErrors ? (
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              ) : sequenceReport.hasWarnings ? (
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="font-bold text-sm flex items-center gap-2 flex-wrap">
                  {sequenceReport.hasErrors
                    ? `Sequencing Discrepancies Detected (${sequenceReport.outOfOrderCount} out of order${
                        sequenceReport.duplicateCount > 0 ? `, ${sequenceReport.duplicateCount} duplicate` : ""
                      })`
                    : sequenceReport.hasWarnings
                    ? `Sequence Order Valid with ${sequenceReport.blankCount} Blank Timestamp Warning${
                        sequenceReport.blankCount === 1 ? "" : "s"
                      }`
                    : "Timestamp Sequence Verified Perfectly"}
                  <span className="text-[11px] font-normal opacity-80">
                    ({sequenceReport.stampedCount}/{sequenceReport.totalCards} stamped)
                  </span>
                </div>
                <p className="opacity-90 leading-relaxed">
                  {sequenceReport.hasErrors
                    ? "Highlighted in red below. Timestamps should progress in ascending chronological order."
                    : sequenceReport.hasWarnings
                    ? "All stamped cards are in strictly ascending order. Cards with blank timestamps are flagged in yellow."
                    : "All cards have timestamps in strictly ascending chronological order with no gaps or conflicts."}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              {sequenceReport.firstDiscrepancyId && (
                <button
                  type="button"
                  onClick={() => handleJumpToCard(sequenceReport.firstDiscrepancyId!)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] transition-colors cursor-pointer shadow-xs active:scale-95"
                >
                  Jump to Discrepancy
                </button>
              )}
              {sequenceReport.firstWarningId && !sequenceReport.firstDiscrepancyId && (
                <button
                  type="button"
                  onClick={() => handleJumpToCard(sequenceReport.firstWarningId!)}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition-colors cursor-pointer shadow-xs active:scale-95"
                >
                  Jump to Blank Card
                </button>
              )}
              <button
                type="button"
                onClick={() => setSequenceReport(null)}
                className="p-1 hover:bg-black/10 dark:hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                title="Dismiss sequence check report"
                aria-label="Dismiss report"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Sentences Table */}
        <div
          ref={scrollContainerRef}
          onScroll={handleListScroll}
          className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 custom-scrollbar"
        >
          {unmutedSentences.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <AlertCircle className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-semibold">
                {!document?.sentences || document.sentences.length === 0
                  ? "No sentences found in this document."
                  : "All sentences in this document are currently muted."}
              </p>
            </div>
          ) : (
            unmutedSentences.map((sentence, idx) => {
              const draft = draftTimestamps[sentence.id] || { minutes: "", seconds: "" };
              const currentSecs = parseMmSsToSeconds(draft.minutes, draft.seconds);
              const isStamped = currentSecs !== undefined;
              const hasTimeframe = Boolean(draft.minutes.trim() || draft.seconds.trim());
              const isCurrentlyPlayingThis = idx === activeSyncIndex;
              const isActiveCard = idx === currentRecordIndex;
              const originalIndex = document?.sentences
                ? document.sentences.findIndex((s) => s.id === sentence.id)
                : idx;
              const importNumber = getSentenceImportIndex(sentence, originalIndex >= 0 ? originalIndex : idx);
              const englishTrans =
                sentence.englishTranslation ||
                sentence.translation ||
                dynamicTranslations[sentence.id] ||
                translationService.getCached(sentence.text) ||
                "";

              const cardReport = sequenceReport?.results[sentence.id];
              const isOutOfOrder = cardReport?.status === "out_of_order" || cardReport?.status === "duplicate";
              const isBlankWarning = cardReport?.status === "blank";

              const baseWords =
                sentence.words && sentence.words.length > 0
                  ? sentence.words
                  : segmentMandarinText(sentence.text || "");
              const displayWords = isDetached
                ? detachCompoundWords(baseWords)
                : baseWords;

              return (
                <div
                  key={sentence.id}
                  id={`sync-card-row-${sentence.id}`}
                  data-sync-card-id={sentence.id}
                  data-sentence-text={sentence.text}
                  data-sentence-pinyin={sentence.pinyin}
                  onClick={() => handleSelectCard(sentence.id)}
                  onFocusCapture={() => handleSelectCard(sentence.id)}
                  className={`p-3.5 sm:p-4 rounded-2xl border transition-all ${
                    isCurrentlyPlayingThis
                      ? "bg-indigo-50/90 dark:bg-indigo-950/70 border-indigo-400 dark:border-indigo-600 ring-2 ring-indigo-400/40 shadow-md"
                      : isOutOfOrder
                      ? "bg-rose-50/70 dark:bg-rose-950/40 border-rose-500 dark:border-rose-500 ring-2 ring-rose-400/40 shadow-sm"
                      : isBlankWarning
                      ? "bg-amber-50/60 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600 border-dashed ring-1 ring-amber-400/30"
                      : isActiveCard
                      ? "bg-white dark:bg-slate-900 border-indigo-300 dark:border-indigo-700 ring-1 ring-indigo-300/60 dark:ring-indigo-700/60 shadow-xs"
                      : isStamped
                      ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                      : "bg-slate-50/80 dark:bg-slate-900/40 border-dashed border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    {/* Left: Card # and Text Preview */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="flex flex-col items-center shrink-0">
                        <span className="text-xs font-mono font-extrabold px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          #{importNumber}
                        </span>
                        {isStamped && (
                          <span className="mt-1 text-[9px] font-mono font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/80 px-1 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                            {formatSecondsToMmSs(currentSecs)}
                          </span>
                        )}
                        {cardReport && (
                          <span
                            className={`mt-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5 ${
                              isOutOfOrder
                                ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
                                : isBlankWarning
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800"
                                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                            }`}
                            title={cardReport.message || "Sequence status"}
                          >
                            {isOutOfOrder ? "Out of Order" : isBlankWarning ? "Blank" : "Order OK"}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        {displayWords && displayWords.length > 0 ? (
                          <div className="flex flex-wrap items-start gap-x-2.5 gap-y-2 select-text">
                            {groupWordsWithPunctuation(displayWords).map((unit) => {
                              if (unit.isStandalonePunctuation && unit.standaloneText) {
                                return (
                                  <span
                                    key={unit.id}
                                    className="text-base sm:text-lg font-medium text-slate-700 dark:text-slate-300 select-none leading-tight"
                                  >
                                    {unit.standaloneText}
                                  </span>
                                );
                              }

                              if (!unit.word) return null;
                              const word = unit.word;

                              const isCompoundWord =
                                !isDetached &&
                                ((word.charDetails && word.charDetails.length >= 2) ||
                                  (Array.from(word.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(word.char)));
                              const isCustom =
                                isCustomCompoundWord(word.char) ||
                                !!word.isCustomCompound ||
                                !!getCustomCompoundEntryByWord(word.char, false);
                              const isUnregisteredCompound = isCompoundWord && !isCustom;

                              return (
                                <div key={unit.id} className="inline-flex items-start flex-nowrap shrink-0">
                                  {unit.leadingPunctuation && (
                                    <span className="text-base sm:text-lg font-medium text-slate-700 dark:text-slate-300 select-none leading-tight mr-0.5">
                                      {unit.leadingPunctuation}
                                    </span>
                                  )}
                                  <div
                                    className="flex flex-col items-center select-text px-0.5 bg-transparent"
                                    title={`${word.char}${word.pinyin ? ` (${word.pinyin})` : ""}`}
                                  >
                                    {/* 1. Mandarin Hanzi (Top) - NO color styling */}
                                    <span
                                      className={`text-base sm:text-lg font-medium font-chinese leading-tight text-slate-900 dark:text-slate-100 select-text ${
                                        isUnregisteredCompound
                                          ? "underline decoration-slate-400 dark:decoration-slate-500 decoration-2 underline-offset-4"
                                          : ""
                                      }`}
                                    >
                                      {word.char}
                                    </span>

                                    {/* 2. Pinyin (Middle / Below Hanzi) */}
                                    {word.pinyin && (
                                      <span className="text-[11px] sm:text-xs font-sans font-medium tracking-wide text-slate-500 dark:text-slate-400 mt-1 select-text">
                                        {word.pinyin}
                                      </span>
                                    )}
                                  </div>
                                  {unit.trailingPunctuation && (
                                    <span className="text-base sm:text-lg font-medium text-slate-700 dark:text-slate-300 select-none leading-tight ml-0.5">
                                      {unit.trailingPunctuation}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <>
                            {/* 1. Mandarin Hanzi (Top) */}
                            <p className="text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100 font-chinese leading-relaxed">
                              {sentence.text}
                            </p>
                            {/* 2. Pinyin (Middle / Below Hanzi) */}
                            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                              {sentence.pinyin}
                            </p>
                          </>
                        )}

                        {/* 3. English Translation (Bottom / Below Pinyin) */}
                        {englishTrans && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                            {englishTrans}
                          </p>
                        )}

                        {/* Status message from sequence check */}
                        {cardReport && cardReport.message && (
                          <div
                            className={`mt-2 flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                              isOutOfOrder
                                ? "bg-rose-100/90 dark:bg-rose-950/90 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                                : isBlankWarning
                                ? "bg-amber-100/90 dark:bg-amber-950/80 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                                : "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                            }`}
                          >
                            {isOutOfOrder ? (
                              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            ) : isBlankWarning ? (
                              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            )}
                            <span className="leading-snug">{cardReport.message}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Timestamp Inputs & Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 self-end sm:self-center">
                      {/* Minutes : Seconds container with Clear button directly below */}
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="MM"
                            value={draft.minutes}
                            onChange={(e) => {
                              const val = e.target.value.replace(/[^0-9]/g, "").slice(0, 3);
                              setDraftTimestamps((prev) => ({
                                ...prev,
                                [sentence.id]: { ...draft, minutes: val },
                              }));
                            }}
                            className="w-8 text-center text-xs font-mono font-bold bg-transparent outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                            title="Minutes"
                          />
                          <span className="text-xs font-bold text-slate-400">:</span>
                          {/* Seconds input */}
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="SS"
                            value={draft.seconds}
                            onChange={(e) => {
                              const val = e.target.value.replace(/[^0-9.]/g, "").slice(0, 5);
                              setDraftTimestamps((prev) => ({
                                ...prev,
                                [sentence.id]: { ...draft, seconds: val },
                              }));
                            }}
                            className="w-11 text-center text-xs font-mono font-bold bg-transparent outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                            title="Seconds (e.g. 05 or 05.4)"
                          />
                        </div>

                        {/* 'Clear' button directly below MM:SS to erase the current timeframe */}
                        <button
                          type="button"
                          onClick={() => handleClearSentenceTimestamp(sentence.id)}
                          disabled={!hasTimeframe}
                          className={`w-full py-0.5 px-2 rounded-lg text-[10px] font-semibold transition-all flex items-center justify-center gap-1 ${
                            hasTimeframe
                              ? "text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:underline cursor-pointer active:scale-95"
                              : "text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-50"
                          }`}
                          title="Erase current timeframe"
                        >
                          <X className="w-2.5 h-2.5" />
                          <span>Clear</span>
                        </button>
                      </div>

                      {/* Stamp section with Delete icon button on the right, and quick-shift buttons + Tag toggle grouped underneath */}
                      <div className="flex flex-col items-center gap-1 shrink-0">
                        <div className="flex items-center gap-1.5 w-full">
                          <button
                            type="button"
                            onClick={() => handleStampCurrentTime(sentence.id)}
                            className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/80 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 font-bold text-xs border border-indigo-200 dark:border-indigo-800 transition-all cursor-pointer active:scale-95 shadow-xs"
                            title="Stamp current MP3 playback time into this sentence"
                          >
                            <Zap className="w-3.5 h-3.5 text-indigo-500 fill-current" />
                            <span>Stamp</span>
                          </button>

                          <button
                            id={`btn-sync-delete-card-${sentence.id}`}
                            data-testid={`btn-sync-delete-card-${sentence.id}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestDeleteCard(sentence, idx, importNumber);
                            }}
                            className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/80 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/80 transition-all cursor-pointer active:scale-95 shadow-xs shrink-0"
                            title={`Delete card #${importNumber}`}
                            aria-label={`Delete card #${importNumber}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Quick-shift buttons (+0.5s, +1.0s, +5.0s, -0.5s, -1.0s, -5.0s) */}
                        <div
                          className="grid grid-cols-3 sm:grid-cols-6 gap-0.5 w-full"
                          title="Quick-shift timestamp"
                        >
                          {[
                            { label: "+0.5s", delta: 0.5 },
                            { label: "+1.0s", delta: 1.0 },
                            { label: "+5.0s", delta: 5.0 },
                            { label: "-0.5s", delta: -0.5 },
                            { label: "-1.0s", delta: -1.0 },
                            { label: "-5.0s", delta: -5.0 },
                          ].map((shift) => (
                            <button
                              key={shift.label}
                              type="button"
                              onClick={() => handleShiftSentence(sentence.id, shift.delta)}
                              className={`px-1 py-0.5 rounded text-[10px] font-mono font-bold text-center transition-all cursor-pointer active:scale-95 ${
                                shift.delta > 0
                                  ? "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                                  : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                              }`}
                              title={`Shift timestamp by ${shift.label}`}
                            >
                              {shift.label}
                            </button>
                          ))}
                        </div>

                        {/* Binary ON/OFF Tag Toggle directly underneath timestamp adjustment controls */}
                        {(() => {
                          const isTagged = Boolean(sentence.isTagged ?? sentence.is_tagged);
                          return (
                            <button
                              id={`btn-sync-tag-sentence-${idx}`}
                              data-testid={`btn-sync-tag-sentence-${sentence.id}`}
                              type="button"
                              aria-label={isTagged ? "Tagged (Click to turn Tag OFF)" : "Untagged (Click to turn Tag ON)"}
                              aria-pressed={isTagged}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectCard(sentence.id);
                                onToggleTagSentence?.(sentence);
                              }}
                              className={`w-full mt-0.5 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all whitespace-nowrap select-none cursor-pointer active:scale-95 shadow-xs border ${
                                isTagged
                                  ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 ring-2 ring-emerald-400/40 ring-offset-1 dark:ring-offset-slate-900"
                                  : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                              title={isTagged ? "Tag is ON (Click to turn OFF)" : "Tag is OFF (Click to turn ON)"}
                            >
                              <Tag
                                className={`w-3 h-3 shrink-0 transition-transform ${
                                  isTagged ? "fill-white text-white rotate-12" : "text-slate-400 dark:text-slate-500"
                                }`}
                              />
                              <span>{isTagged ? "Tag ON" : "Tag OFF"}</span>
                            </button>
                          );
                        })()}
                      </div>

                      {/* "Play from here" Button */}
                      {isStamped && (
                        <button
                          type="button"
                          onClick={() => handlePlayFromSentence(sentence.id)}
                          className="p-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-all cursor-pointer"
                          title="Play audio starting from this timestamp"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              id="btn-check-sequence"
              data-testid="btn-check-sequence"
              type="button"
              onClick={handleCheckSequence}
              className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-bold text-xs shadow-xs transition-all cursor-pointer active:scale-95"
              title="Verify cards and timestamps are in ascending order, flag out-of-order timings and blank timestamps"
            >
              <ListChecks className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Check Sequence</span>
            </button>

            <button
              id="btn-save-timestamps"
              data-testid="btn-apply-changes"
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer active:scale-95"
              title="Apply changes and commit audio timestamps"
            >
              <Check className="w-4 h-4" />
              <span>Apply Changes</span>
            </button>
          </div>
        </div>

        {/* User Confirmation Prompt for Clear All Timestamps */}
        {showClearConfirmPrompt && (
          <div
            id="clear-timestamps-confirm-dialog"
            data-testid="clear-timestamps-confirm-dialog"
            className="absolute inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowClearConfirmPrompt(false);
            }}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 text-center space-y-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center border border-rose-200 dark:border-rose-900">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Clear All Timestamps?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Are you sure you want to clear all assigned timestamps? All sentence card timings will be reset to empty.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-2">
                <button
                  id="btn-cancel-clear-timestamps"
                  type="button"
                  onClick={() => setShowClearConfirmPrompt(false)}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="btn-confirm-clear-timestamps"
                  type="button"
                  onClick={handleConfirmClearAll}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 transition-all shadow-xs cursor-pointer"
                >
                  Yes, Clear All
                </button>
              </div>
            </div>
          </div>
        )}

        {/* User Confirmation Prompt before Deleting an Individual Card */}
        {cardToDelete && (
          <div
            id="delete-card-confirm-dialog"
            data-testid="delete-card-confirm-dialog"
            className="absolute inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCardToDelete(null);
            }}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 text-center space-y-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center border border-rose-200 dark:border-rose-900">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Delete Card #{cardToDelete.importNumber}?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Are you sure you want to delete this card? This will permanently remove it from the document.
                </p>
                {cardToDelete.sentence.text && (
                  <div className="mt-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold text-left line-clamp-3">
                    "{cardToDelete.sentence.text}"
                  </div>
                )}
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-2">
                <button
                  id="btn-cancel-delete-card"
                  data-testid="btn-cancel-delete-card"
                  type="button"
                  onClick={() => setCardToDelete(null)}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  id="btn-confirm-delete-card"
                  data-testid="btn-confirm-delete-card"
                  type="button"
                  onClick={handleConfirmDeleteCard}
                  className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 transition-all shadow-xs cursor-pointer"
                >
                  Yes, Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
