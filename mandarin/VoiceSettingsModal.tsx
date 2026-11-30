import React, { useEffect, useState } from "react";
import { X, Volume2, Sliders, Palette, Mic, Check, Globe, Type, Play, Repeat, Sun, Moon, RotateCcw, Activity, LayoutList, Target, BookMarked } from "lucide-react";
import { AudioSettings, SentenceLoopCount } from "../types";
import { ttsEngine, detectVoiceGender } from "../utils/speechSynthesis";

interface VoiceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AudioSettings;
  onUpdateSettings: (newSettings: AudioSettings) => void;
  onOpenSync?: () => void;
  onOpenRuleBasedModal?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

// Clean and cleanly truncate voice names for mobile display without breaking engine lookup values
const cleanVoiceOptionLabel = (
  voice: SpeechSynthesisVoice,
  gender: string,
  maxNameLen = 32
): string => {
  const genderIcon = gender === "female" ? "👩 [Female]" : gender === "male" ? "👨 [Male]" : "✨";
  let displayName = voice.name
    .replace(/\s*Online\s*\(Natural\)\s*-\s*/gi, " ")
    .replace(/\s*\(Natural\)\s*-\s*/gi, " ")
    .replace(/\s*\(Natural\)/gi, "")
    .replace(/\s*Enhanced\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (displayName.length > maxNameLen) {
    displayName = displayName.slice(0, maxNameLen - 1).trim() + "…";
  }
  return `${genderIcon} ${displayName} (${voice.lang})`;
};

export const VoiceSettingsModal: React.FC<VoiceSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  isDarkMode = true,
  onToggleDarkMode,
}) => {
  const [mandarinVoices, setMandarinVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [englishVoices, setEnglishVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isPlayingTestZh, setIsPlayingTestZh] = useState(false);
  const [isPlayingTestEn, setIsPlayingTestEn] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const zh = ttsEngine.getMandarinVoices();
      setMandarinVoices(zh);
      const en = ttsEngine.getEnglishVoices();
      setEnglishVoices(en);
    }
  }, [isOpen]);

  const handleTestMandarinVoice = (genderPref?: "auto" | "female" | "male", voiceName?: string) => {
    ttsEngine.stop();
    setIsPlayingTestZh(true);
    const chosenGender = genderPref !== undefined ? genderPref : (settings.mandarinGender || "female");
    const chosenVoiceName = voiceName !== undefined ? voiceName : settings.voiceName;
    ttsEngine.speak("你好！欢迎学习中文普通话。", {
      rate: settings.rate,
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: chosenGender,
      voiceName: chosenVoiceName,
      onEnd: () => setIsPlayingTestZh(false),
      onError: () => setIsPlayingTestZh(false),
    });
  };

  const handleTestEnglishVoice = (genderPref?: "auto" | "female" | "male", voiceName?: string) => {
    ttsEngine.stop();
    setIsPlayingTestEn(true);
    const chosenGender = genderPref !== undefined ? genderPref : (settings.englishGender || "female");
    const chosenVoiceName = voiceName !== undefined ? voiceName : settings.englishVoiceName;
    ttsEngine.speakEnglish("Hello! Welcome to your bilingual Chinese reading practice.", {
      rate: 1.0, // Standard 1.0x natural speed for English speech audio globally
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: chosenGender,
      voiceName: chosenVoiceName,
      onEnd: () => setIsPlayingTestEn(false),
      onError: () => setIsPlayingTestEn(false),
    });
  };

  if (!isOpen) return null;

  const currentMandarinGender = settings.mandarinGender || "auto";
  const currentEnglishGender = settings.englishGender || "auto";
  const isBypassActive = settings.autoBypassCompoundConflict !== false;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding"
      style={{
        paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl w-full sm:max-w-lg max-h-[92dvh] sm:max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Mobile Pull Indicator */}
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto my-2 sm:hidden shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400 shrink-0">
              <Sliders className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Preferences & Settings
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Voice, Reader, Practice Quiz & Display Settings
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
            title="Close Preferences"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Single-Column Responsive Scrollable Content */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-5 sm:space-y-6 overscroll-contain">
          {/* SECTION: Mandarin Voice & Gender */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50 space-y-3 w-full min-w-0">
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                <Volume2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="truncate">Mandarin Audio Voice (中文发音)</span>
              </label>
              <button
                type="button"
                onClick={() => handleTestMandarinVoice()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 min-h-[34px]"
                title="Test Mandarin Voice"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{isPlayingTestZh ? "Playing..." : "Test Mandarin"}</span>
              </button>
            </div>

            {/* Mandarin Gender Toggle Buttons */}
            <div className="w-full min-w-0">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Voice Gender Selection:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full min-w-0">
                {[
                  { id: "auto", label: "✨ Auto System", desc: "Default Engine" },
                  { id: "female", label: "👩 Female (女声)", desc: "Soft & Clear" },
                  { id: "male", label: "👨 Male (男声)", desc: "Deep & Natural" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      let newVoiceName = "";
                      if (opt.id !== "auto") {
                        const matching = mandarinVoices.find((v) => detectVoiceGender(v) === opt.id);
                        if (matching) {
                          newVoiceName = matching.name;
                        }
                      }
                      onUpdateSettings({
                        ...settings,
                        mandarinGender: opt.id as any,
                        voiceName: newVoiceName,
                      });
                      handleTestMandarinVoice(opt.id as any, newVoiceName);
                    }}
                    className={`py-2.5 px-3 sm:py-2 sm:px-2 rounded-xl border text-xs flex items-center justify-between sm:flex-col sm:justify-center gap-1 transition-all cursor-pointer min-h-[44px] ${
                      currentMandarinGender === opt.id
                        ? "bg-rose-600 border-rose-600 text-white shadow-sm font-bold ring-2 ring-rose-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-300 dark:hover:border-rose-700"
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:flex-col sm:gap-0.5 min-w-0 text-left sm:text-center">
                      <span className="font-bold truncate">{opt.label}</span>
                      <span
                        className={`text-[11px] sm:text-[10px] truncate ${
                          currentMandarinGender === opt.id
                            ? "text-rose-100 font-medium"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </div>
                    {currentMandarinGender === opt.id && (
                      <Check className="w-4 h-4 sm:hidden shrink-0 text-white" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Specific Mandarin System Voice override with clean truncation */}
            <div className="w-full min-w-0 space-y-1.5">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Specific Mandarin Voice (Optional Override):
              </span>
              <div className="relative w-full min-w-0 max-w-full">
                <select
                  value={settings.voiceName}
                  onChange={(e) => {
                    const vName = e.target.value;
                    let newGender = settings.mandarinGender;
                    if (vName) {
                      const vObj = mandarinVoices.find((v) => v.name === vName);
                      if (vObj) {
                        newGender = detectVoiceGender(vObj) as any;
                      }
                    }
                    onUpdateSettings({ ...settings, voiceName: vName, mandarinGender: newGender });
                    handleTestMandarinVoice(newGender, vName);
                  }}
                  className="w-full min-w-0 max-w-full px-3 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none cursor-pointer truncate text-ellipsis block min-h-[42px]"
                  style={{ textOverflow: "ellipsis", maxWidth: "100%" }}
                >
                  <option value="">
                    {currentMandarinGender === "female"
                      ? "✨ Auto Select Best Female Mandarin Voice"
                      : currentMandarinGender === "male"
                      ? "✨ Auto Select Best Male Mandarin Voice"
                      : "✨ Auto System (Default Mandarin Voice)"}
                  </option>
                  {mandarinVoices.map((v) => {
                    const g = detectVoiceGender(v);
                    return (
                      <option key={v.name} value={v.name}>
                        {cleanVoiceOptionLabel(v, g, 34)}
                      </option>
                    );
                  })}
                </select>
              </div>

              {settings.voiceName && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-100/70 dark:bg-rose-950/40 text-[11px] text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 min-w-0 max-w-full overflow-hidden">
                  <Check className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="truncate min-w-0 flex-1 font-medium">
                    Selected: {settings.voiceName}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* SECTION: English Voice & Gender for Bilingual Mode */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200/80 dark:border-sky-900/50 space-y-3 w-full min-w-0">
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="truncate">English Audio Voice (英文朗读)</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shrink-0">
                  1.0x Standard Speed
                </span>
              </label>
              <button
                type="button"
                onClick={() => handleTestEnglishVoice()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-[11px] shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 min-h-[34px]"
                title="Test English Voice (1.0x Natural Speed)"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{isPlayingTestEn ? "Playing..." : "Test English"}</span>
              </button>
            </div>

            {/* English Gender Toggle Buttons */}
            <div className="w-full min-w-0">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Voice Gender Selection:
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full min-w-0">
                {[
                  { id: "auto", label: "✨ Auto System", desc: "Default Engine" },
                  { id: "female", label: "👩 Female (女声)", desc: "Warm & Articulate" },
                  { id: "male", label: "👨 Male (男声)", desc: "Resonant & Calm" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      let newVoiceName = "";
                      if (opt.id !== "auto") {
                        const matching = englishVoices.find((v) => detectVoiceGender(v) === opt.id);
                        if (matching) {
                          newVoiceName = matching.name;
                        }
                      }
                      onUpdateSettings({
                        ...settings,
                        englishGender: opt.id as any,
                        englishVoiceName: newVoiceName,
                      });
                      handleTestEnglishVoice(opt.id as any, newVoiceName);
                    }}
                    className={`py-2.5 px-3 sm:py-2 sm:px-2 rounded-xl border text-xs flex items-center justify-between sm:flex-col sm:justify-center gap-1 transition-all cursor-pointer min-h-[44px] ${
                      currentEnglishGender === opt.id
                        ? "bg-sky-600 border-sky-600 text-white shadow-sm font-bold ring-2 ring-sky-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-300 dark:hover:border-sky-700"
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:flex-col sm:gap-0.5 min-w-0 text-left sm:text-center">
                      <span className="font-bold truncate">{opt.label}</span>
                      <span
                        className={`text-[11px] sm:text-[10px] truncate ${
                          currentEnglishGender === opt.id
                            ? "text-sky-100 font-medium"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </div>
                    {currentEnglishGender === opt.id && (
                      <Check className="w-4 h-4 sm:hidden shrink-0 text-white" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Specific English System Voice override with clean truncation */}
            <div className="w-full min-w-0 space-y-1.5">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Specific English Voice (Optional Override):
              </span>
              <div className="relative w-full min-w-0 max-w-full">
                <select
                  value={settings.englishVoiceName || ""}
                  onChange={(e) => {
                    const vName = e.target.value;
                    let newGender = settings.englishGender;
                    if (vName) {
                      const vObj = englishVoices.find((v) => v.name === vName);
                      if (vObj) {
                        newGender = detectVoiceGender(vObj) as any;
                      }
                    }
                    onUpdateSettings({ ...settings, englishVoiceName: vName, englishGender: newGender });
                    handleTestEnglishVoice(newGender, vName);
                  }}
                  className="w-full min-w-0 max-w-full px-3 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none cursor-pointer truncate text-ellipsis block min-h-[42px]"
                  style={{ textOverflow: "ellipsis", maxWidth: "100%" }}
                >
                  <option value="">
                    {currentEnglishGender === "female"
                      ? "✨ Auto Select Best Female English Voice"
                      : currentEnglishGender === "male"
                      ? "✨ Auto Select Best Male English Voice"
                      : "✨ Auto System (Default English Voice)"}
                  </option>
                  {englishVoices.map((v) => {
                    const g = detectVoiceGender(v);
                    return (
                      <option key={v.name} value={v.name}>
                        {cleanVoiceOptionLabel(v, g, 34)}
                      </option>
                    );
                  })}
                </select>
              </div>

              {settings.englishVoiceName && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-100/70 dark:bg-sky-950/40 text-[11px] text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-900/60 min-w-0 max-w-full overflow-hidden">
                  <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span className="truncate min-w-0 flex-1 font-medium">
                    Selected: {settings.englishVoiceName}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Speed Rate Control */}
          <div className="space-y-3 p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 w-full min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-1.5 min-w-0">
                <Volume2 className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="truncate">Mandarin Read-Aloud (TTS) Speed</span>
                {settings.rate === 0.75 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 shrink-0">
                    Default 0.75x
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {settings.rate !== 0.75 && (
                  <button
                    type="button"
                    id="btn-reset-default-speed"
                    onClick={() => onUpdateSettings({ ...settings, rate: 0.75, preservePitch: true })}
                    className="flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400 underline cursor-pointer"
                    title="Set to default 0.75x speed with pitch preservation"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to 0.75x</span>
                  </button>
                )}
                <span className="text-rose-600 dark:text-rose-400 font-mono font-bold text-sm bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-lg border border-rose-200 dark:border-rose-900">
                  {settings.rate}x
                </span>
              </div>
            </div>

            {/* Quick Speed Preset Buttons */}
            <div className="grid grid-cols-5 gap-1 sm:gap-1.5 w-full min-w-0">
              {[
                { val: 0.5, label: "0.5x" },
                { val: 0.75, label: "0.75x", isDefault: true },
                { val: 1.0, label: "1.0x" },
                { val: 1.25, label: "1.25x" },
                { val: 1.5, label: "1.5x" },
              ].map((item) => (
                <button
                  key={item.val}
                  type="button"
                  id={`btn-speed-preset-${item.val}`}
                  onClick={() => onUpdateSettings({ ...settings, rate: item.val })}
                  className={`py-2 sm:py-2.5 px-0.5 sm:px-1 text-xs font-bold rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer min-h-[44px] ${
                    settings.rate === item.val
                      ? "bg-rose-600 border-rose-600 text-white shadow-sm"
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-300 dark:hover:border-rose-800"
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  {item.isDefault && (
                    <span
                      className={`text-[9px] font-semibold leading-none truncate ${
                        settings.rate === item.val ? "text-rose-100" : "text-rose-500 dark:text-rose-400"
                      }`}
                    >
                      Default
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Fluid Slider */}
            <div className="w-full min-w-0 py-1">
              <input
                id="input-read-aloud-speed-slider"
                type="range"
                min="0.5"
                max="1.5"
                step="0.05"
                value={settings.rate}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    rate: parseFloat(e.target.value),
                  })
                }
                className="w-full max-w-full min-w-0 accent-rose-600 cursor-pointer h-3 sm:h-2.5 rounded-lg touch-pan-x my-1 block"
              />
              <div className="flex justify-between items-center text-[10px] text-slate-400 gap-1 w-full min-w-0">
                <span className="shrink-0">0.5x (Slow)</span>
                <span className="font-semibold text-rose-600 dark:text-rose-400 truncate">
                  0.75x (Default)
                </span>
                <span className="shrink-0">1.0x (Normal)</span>
                <span className="shrink-0">1.5x (Fast)</span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Controls Mandarin speech pace. English speech audio plays at standard 1.0x natural speed globally.
              </p>
            </div>

            {/* Pitch Preservation Toggle & Status */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 w-full min-w-0">
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      Pitch Preservation (Half-Speed Playback)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Maintains natural vocal pitch and accurate tonal contours (1st–4th tones) during 0.5x half-speed playback, preventing synthetic bass sag or octave distortion.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5 min-w-[36px]">
                  <input
                    id="checkbox-pitch-preservation"
                    type="checkbox"
                    checked={settings.preservePitch ?? true}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        preservePitch: e.target.checked,
                      })
                    }
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-slate-600 peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {(settings.preservePitch ?? true) && (
                <div className="mt-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 stroke-[2.5]" />
                  <span>
                    {settings.rate <= 0.55
                      ? "Pitch Preservation Active: Natural acoustic pitch preserved at 0.5x speed"
                      : "Pitch Preservation Armed: Will automatically preserve natural tones whenever speed drops to half-speed (≤0.5x)"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Pinyin Display Mode */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Pinyin Display Annotation
            </label>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full min-w-0">
              {[
                { id: "above", label: "Above Character" },
                { id: "below", label: "Below Character" },
                { id: "none", label: "Hidden" },
              ].map((mode) => (
                <button
                  key={mode.id}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      pinyinDisplay: mode.id as any,
                    })
                  }
                  className={`py-2.5 sm:py-2 px-1 text-xs font-semibold rounded-xl border transition-all cursor-pointer min-h-[42px] flex items-center justify-center text-center ${
                    settings.pinyinDisplay === mode.id
                      ? "bg-rose-50 border-rose-500 text-rose-700 dark:bg-rose-950/60 dark:border-rose-600 dark:text-rose-300 shadow-sm font-bold"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <span className="truncate">{mode.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Pinyin & Text Font Size (Standard Cards Exclusively) */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 min-w-0">
                <Type className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="truncate">Pinyin & Text Font Size</span>
                <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 px-1.5 py-0.5 rounded shrink-0">
                  Standard Cards
                </span>
              </span>
              <span className="text-rose-600 dark:text-rose-400 font-bold uppercase text-[11px] shrink-0">
                {settings.pinyinFontSize === "xs"
                  ? "Smaller"
                  : settings.pinyinFontSize === "sm"
                  ? "Small"
                  : settings.pinyinFontSize === "lg"
                  ? "Large"
                  : "Medium (Standard)"}
              </span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full min-w-0">
              {[
                { id: "xs", label: "Smaller", sub: "Ultra Compact" },
                { id: "sm", label: "Small", sub: "Compact" },
                { id: "base", label: "Medium", sub: "Standard" },
                { id: "lg", label: "Large", sub: "Big Pinyin" },
              ].map((sizeOpt) => (
                <button
                  key={sizeOpt.id}
                  type="button"
                  id={`btn-font-size-standard-${sizeOpt.id}`}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      pinyinFontSize: sizeOpt.id as any,
                    })
                  }
                  className={`py-2.5 sm:py-2 px-2 text-xs rounded-xl border transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer min-h-[44px] ${
                    (settings.pinyinFontSize || "base") === sizeOpt.id
                      ? "bg-rose-50 border-rose-500 text-rose-700 dark:bg-rose-950/60 dark:border-rose-600 dark:text-rose-300 shadow-sm font-bold ring-1 ring-rose-500/20"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <span className="font-bold truncate">{sizeOpt.label}</span>
                  <span className="text-[10px] opacity-70 font-normal truncate">{sizeOpt.sub}</span>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
              Applies exclusively to standard (non-compacted) sentence cards.
            </p>
          </div>

          {/* Compact Sentence Font Size (Compact Cards Exclusively) */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 min-w-0">
                <LayoutList className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="truncate">Compact Sentence Font Size</span>
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded shrink-0">
                  Compact Cards
                </span>
              </span>
              <span className="text-indigo-600 dark:text-indigo-400 font-bold uppercase text-[11px] shrink-0">
                {settings.compactSentenceFontSize === "xs"
                  ? "Smaller"
                  : settings.compactSentenceFontSize === "sm"
                  ? "Small"
                  : settings.compactSentenceFontSize === "lg"
                  ? "Large"
                  : "Medium (Standard)"}
              </span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full min-w-0">
              {[
                { id: "xs", label: "Smaller", sub: "Ultra Dense" },
                { id: "sm", label: "Small", sub: "Compact" },
                { id: "base", label: "Medium", sub: "Standard" },
                { id: "lg", label: "Large", sub: "Expanded" },
              ].map((sizeOpt) => (
                <button
                  key={sizeOpt.id}
                  type="button"
                  id={`btn-font-size-compact-${sizeOpt.id}`}
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      compactSentenceFontSize: sizeOpt.id as any,
                    })
                  }
                  className={`py-2.5 sm:py-2 px-2 text-xs rounded-xl border transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer min-h-[44px] ${
                    (settings.compactSentenceFontSize || "base") === sizeOpt.id
                      ? "bg-indigo-50 border-indigo-500 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-600 dark:text-indigo-300 shadow-sm font-bold ring-1 ring-indigo-500/20"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                  }`}
                >
                  <span className="font-bold truncate">{sizeOpt.label}</span>
                  <span className="text-[10px] opacity-70 font-normal truncate">{sizeOpt.sub}</span>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
              Independently scales Chinese characters and Pinyin on compact sentence cards.
            </p>
          </div>

          {/* Sentence Audio Repetition Loop (1x, 2x, 3x) */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 min-w-0">
                <Repeat className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">Sentence Audio Repetitions</span>
              </span>
              <span className="text-amber-600 dark:text-amber-400 font-mono font-bold shrink-0">
                {`${settings.sentenceLoopCount ?? 1}x Loop`}
              </span>
            </label>
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2 w-full min-w-0">
              {(
                [
                  { value: 1, label: "1x", desc: "Single" },
                  { value: 2, label: "2x", desc: "2 repeats" },
                  { value: 3, label: "3x", desc: "3 repeats" },
                ] as { value: SentenceLoopCount; label: string; desc: string }[]
              ).map((opt) => (
                <button
                  key={String(opt.value)}
                  onClick={() => {
                    onUpdateSettings({ ...settings, sentenceLoopCount: opt.value });
                    try {
                      localStorage.setItem("mandarin_sentence_loop_count", String(opt.value));
                    } catch {}
                  }}
                  className={`py-2.5 sm:py-2 px-1 text-xs font-semibold rounded-xl border transition-all cursor-pointer text-center min-h-[42px] flex items-center justify-center ${
                    (settings.sentenceLoopCount ?? 1) === opt.value
                      ? "bg-amber-50 border-amber-500 text-amber-900 dark:bg-amber-950/80 dark:border-amber-600 dark:text-amber-200 shadow-sm font-bold ring-2 ring-amber-400/30"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                  title={`${opt.label}: ${opt.desc}`}
                >
                  <span className="font-bold">{opt.label}</span>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              Repetitions and a 2s fixed delay apply exclusively to Mandarin audio before the inter-sentence pause advances.
            </p>
          </div>

          {/* Pause Between Sentences Duration */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span className="truncate">Inter-Sentence Advance Delay</span>
              <span className="text-rose-600 dark:text-rose-400 font-mono shrink-0">
                {settings.sentencePauseDuration ?? 2}s delay
              </span>
            </label>
            <div className="grid grid-cols-5 gap-1 sm:gap-1.5 w-full min-w-0">
              {[0, 2, 3, 5, 8].map((sec) => (
                <button
                  key={sec}
                  onClick={() =>
                    onUpdateSettings({ ...settings, sentencePauseDuration: sec })
                  }
                  className={`py-2.5 sm:py-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer min-h-[42px] flex items-center justify-center text-center ${
                    (settings.sentencePauseDuration ?? 2) === sec
                      ? "bg-rose-50 border-rose-500 text-rose-700 dark:bg-rose-950/60 dark:border-rose-600 dark:text-rose-300 shadow-sm font-bold"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <span className="truncate">{sec === 0 ? "None" : `${sec}s`}</span>
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              Gives you time to repeat, digest, or practice reading out loud after each sentence.
            </p>
          </div>

          {/* Practice Quiz Cards Per Session */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 space-y-3 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                <Target className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Cards Per Quiz Session</span>
              </label>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-mono shrink-0 border border-emerald-300/60 dark:border-emerald-700/60">
                {settings.quizCardsPerSession ?? 10} Cards {(settings.quizCardsPerSession ?? 10) === 10 ? "(Default)" : ""}
              </span>
            </div>

            {/* Quick preset buttons */}
            <div className="grid grid-cols-5 gap-1 sm:gap-1.5 w-full min-w-0">
              {[10, 15, 20, 25, 30].map((count) => (
                <button
                  key={count}
                  type="button"
                  id={`btn-quiz-cards-${count}`}
                  onClick={() => {
                    onUpdateSettings({ ...settings, quizCardsPerSession: count });
                    try {
                      localStorage.setItem("mandarin_quiz_cards_per_session", String(count));
                    } catch {}
                  }}
                  className={`py-2 sm:py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer min-h-[38px] flex flex-col items-center justify-center text-center ${
                    (settings.quizCardsPerSession ?? 10) === count
                      ? "bg-emerald-50 border-emerald-500 text-emerald-800 dark:bg-emerald-950/70 dark:border-emerald-600 dark:text-emerald-200 shadow-sm font-bold ring-2 ring-emerald-400/30"
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  <span className="font-bold">{count}</span>
                  {count === 10 && (
                    <span className="text-[9px] font-normal opacity-75">Def</span>
                  )}
                </button>
              ))}
            </div>

            {/* Stepper with direct number input */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700/60">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Custom Count:</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  id="btn-quiz-cards-decrement"
                  onClick={() => {
                    const current = settings.quizCardsPerSession ?? 10;
                    const nextVal = Math.max(5, current - 5);
                    onUpdateSettings({ ...settings, quizCardsPerSession: nextVal });
                    try {
                      localStorage.setItem("mandarin_quiz_cards_per_session", String(nextVal));
                    } catch {}
                  }}
                  disabled={(settings.quizCardsPerSession ?? 10) <= 5}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Decrease cards by 5"
                >
                  -
                </button>
                <input
                  type="number"
                  id="input-quiz-cards-per-session"
                  data-testid="input-quiz-cards-per-session"
                  min={1}
                  max={100}
                  value={settings.quizCardsPerSession ?? 10}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 1 && val <= 200) {
                      onUpdateSettings({ ...settings, quizCardsPerSession: val });
                      try {
                        localStorage.setItem("mandarin_quiz_cards_per_session", String(val));
                      } catch {}
                    }
                  }}
                  className="w-14 h-8 text-center font-mono font-bold text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  id="btn-quiz-cards-increment"
                  onClick={() => {
                    const current = settings.quizCardsPerSession ?? 10;
                    const nextVal = Math.min(100, current + 5);
                    onUpdateSettings({ ...settings, quizCardsPerSession: nextVal });
                    try {
                      localStorage.setItem("mandarin_quiz_cards_per_session", String(nextVal));
                    } catch {}
                  }}
                  disabled={(settings.quizCardsPerSession ?? 10) >= 100}
                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-300 font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Increase cards by 5"
                >
                  +
                </button>
                {(settings.quizCardsPerSession ?? 10) !== 10 && (
                  <button
                    type="button"
                    id="btn-reset-quiz-cards-default"
                    onClick={() => {
                      onUpdateSettings({ ...settings, quizCardsPerSession: 10 });
                      try {
                        localStorage.setItem("mandarin_quiz_cards_per_session", "10");
                      } catch {}
                    }}
                    className="ml-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    title="Reset to 10 cards default"
                  >
                    Reset (10)
                  </button>
                )}
              </div>
            </div>

            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              Configures the number of cards included per quiz session. Untested sentences are always prioritized first. Default is 10 cards.
            </p>
          </div>

          {/* App Theme Mode (Light Mode / Dark Mode Toggle) */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 space-y-3 w-full min-w-0">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 min-w-0">
                {isDarkMode ? (
                  <Moon className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="truncate">App Theme Mode</span>
              </label>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-300 uppercase tracking-wide shrink-0">
                {isDarkMode ? "Dark Active" : "Light Active"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
              <button
                type="button"
                id="btn-theme-light-mode"
                onClick={() => {
                  if (isDarkMode && onToggleDarkMode) {
                    onToggleDarkMode();
                  }
                }}
                className={`py-3 sm:py-2.5 px-3 rounded-xl border text-xs flex items-center justify-center gap-2 transition-all cursor-pointer min-h-[44px] ${
                  !isDarkMode
                    ? "bg-amber-500 border-amber-500 text-white shadow-sm font-bold ring-2 ring-amber-400/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400 dark:hover:border-amber-500"
                }`}
                title="Switch to Light Mode"
              >
                <Sun className={`w-4 h-4 shrink-0 ${!isDarkMode ? "text-white" : "text-amber-500"}`} />
                <span className="truncate">Light Mode</span>
                {!isDarkMode && <Check className="w-3.5 h-3.5 text-white stroke-[2.5] shrink-0" />}
              </button>

              <button
                type="button"
                id="btn-theme-dark-mode"
                onClick={() => {
                  if (!isDarkMode && onToggleDarkMode) {
                    onToggleDarkMode();
                  }
                }}
                className={`py-3 sm:py-2.5 px-3 rounded-xl border text-xs flex items-center justify-center gap-2 transition-all cursor-pointer min-h-[44px] ${
                  isDarkMode
                    ? "bg-indigo-600 border-indigo-600 text-white shadow-sm font-bold ring-2 ring-indigo-500/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400 dark:hover:border-indigo-500"
                }`}
                title="Switch to Dark Mode"
              >
                <Moon className={`w-4 h-4 shrink-0 ${isDarkMode ? "text-white" : "text-indigo-400"}`} />
                <span className="truncate">Dark Mode</span>
                {isDarkMode && <Check className="w-3.5 h-3.5 text-white stroke-[2.5] shrink-0" />}
              </button>
            </div>
            <p className="text-[10px] text-slate-400 dark:text-slate-500">
              Personalize your reading interface contrast with crisp Light Mode or eye-safe Dark Mode.
            </p>
          </div>

          {/* Color-Coded Tones Toggle */}
          <div className="flex items-center justify-between p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 w-full min-w-0 min-h-[48px] gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Palette className="w-4 h-4 text-purple-500 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  Color-Coded Tone System
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  1st Tone Red, 2nd Green, 3rd Blue, 4th Purple
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.toneColoring}
              onChange={(e) =>
                onUpdateSettings({ ...settings, toneColoring: e.target.checked })
              }
              className="w-5 h-5 accent-rose-600 rounded cursor-pointer shrink-0"
            />
          </div>

          {/* Compound Dictionary Conflict Bypass Option */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 space-y-3 w-full min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 shrink-0 mt-0.5">
                  <BookMarked className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Bypass Compound Dictionary Conflict Warning
                    </p>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                      Default: Bypass (Max Records Rule)
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Automatically bypass the conflict warning during file uploads on the <strong>Upload Mandarin Text & Spreadsheets</strong> and <strong>Cloud Lesson Import</strong> screens, always preserving the dictionary with the larger number of records.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 mt-1">
                <button
                  type="button"
                  role="switch"
                  id="toggle-auto-bypass-compound-conflict"
                  data-testid="toggle-auto-bypass-compound-conflict"
                  aria-checked={isBypassActive}
                  onClick={() => {
                    const nextVal = !isBypassActive;
                    onUpdateSettings({
                      ...settings,
                      autoBypassCompoundConflict: nextVal,
                    });
                    try {
                      localStorage.setItem(
                        "mandarin_auto_bypass_compound_conflict_manual_choice",
                        String(nextVal)
                      );
                      localStorage.setItem(
                        "mandarin_auto_bypass_compound_conflict",
                        String(nextVal)
                      );
                    } catch {}
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ease-in-out cursor-pointer p-0.5 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 ${
                    isBypassActive
                      ? "bg-emerald-600 dark:bg-emerald-500 ring-2 ring-emerald-500/40"
                      : "bg-slate-300 dark:bg-slate-700"
                  }`}
                  title={isBypassActive ? "Bypass Conflict Warning: ON (Default)" : "Bypass Conflict Warning: OFF"}
                >
                  <span className="sr-only">Toggle Bypass Compound Dictionary Conflict Warning</span>
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-200 ease-in-out ${
                      isBypassActive ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Status explanation pills */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between text-[10px] gap-2">
              <span className="text-slate-500 dark:text-slate-400 font-medium">
                {isBypassActive ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                    <Check className="w-3 h-3 shrink-0" /> Preserves dictionary with most records (Max Records Rule)
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    Prompts warning modal to manually choose Keep vs Replace on conflict
                  </span>
                )}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isBypassActive && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({
                        ...settings,
                        autoBypassCompoundConflict: true,
                      });
                      try {
                        localStorage.setItem("mandarin_auto_bypass_compound_conflict_manual_choice", "true");
                        localStorage.setItem("mandarin_auto_bypass_compound_conflict", "true");
                      } catch {}
                    }}
                    className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    title="Reset to default (Bypass • Max Records Rule)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to Bypass</span>
                  </button>
                )}
                <span className={`px-2 py-0.5 rounded-md font-bold uppercase tracking-wider text-[9px] shrink-0 ${
                  isBypassActive
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    : "bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-300"
                }`}>
                  {isBypassActive ? "Bypass Active (Default)" : "Off (Prompt)"}
                </span>
              </div>
            </div>
          </div>

          {/* Speech Recognition Accent */}
          <div className="w-full min-w-0">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Mic className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate">Speech Recognition Target Accent</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, recordingLanguage: "zh-CN" })
                }
                className={`py-3 sm:py-2 px-3 text-xs font-semibold rounded-xl border transition-all cursor-pointer min-h-[44px] flex items-center justify-center ${
                  settings.recordingLanguage === "zh-CN"
                    ? "bg-rose-50 border-rose-500 text-rose-700 dark:bg-rose-950/60 dark:border-rose-600 dark:text-rose-300 shadow-sm font-bold"
                    : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                }`}
              >
                普通话 (zh-CN)
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, recordingLanguage: "zh-TW" })
                }
                className={`py-3 sm:py-2 px-3 text-xs font-semibold rounded-xl border transition-all cursor-pointer min-h-[44px] flex items-center justify-center ${
                  settings.recordingLanguage === "zh-TW"
                    ? "bg-rose-50 border-rose-500 text-rose-700 dark:bg-rose-950/60 dark:border-rose-600 dark:text-rose-300 shadow-sm font-bold"
                    : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                }`}
              >
                國語 (zh-TW)
              </button>
            </div>
          </div>
        </div>

        {/* Footer with Safe-Area Inset Support */}
        <div
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0 safe-area-bottom-padding"
          style={{
            paddingBottom: "max(1rem, calc(1rem + env(safe-area-inset-bottom, 0px)))",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 text-sm sm:text-xs font-bold shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 min-h-[44px]"
          >
            <Check className="w-4 h-4" />
            <span>Save Preferences</span>
          </button>
        </div>
      </div>
    </div>
  );
};
