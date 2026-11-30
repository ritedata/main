import React, { useState, useEffect } from "react";
import { X, Star, Trash2, Volume2, Search, Languages, Loader2, AlertTriangle, Layers, Hash, Download, Table, Check, StickyNote, Edit3, Network } from "lucide-react";
import { StarredSentence, WordItem } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import { getToneColorClass, groupWordsWithPunctuation } from "../utils/pinyinUtils";
import { isCustomCompoundWord, getCustomCompoundEntryByWord } from "../utils/mandarinDictionary";
import { translationService } from "../utils/translationService";
import { SentenceTranslationField } from "./SentenceTranslationField";
import { SentenceNotesField } from "./SentenceNotesField";
import { EditSentenceModal } from "./EditSentenceModal";
import { SentenceSyntaxModal } from "./SentenceSyntaxModal";

interface ReviewLaterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  starredSentences: StarredSentence[];
  onToggleStarSentence: (sentence: StarredSentence) => void;
  onUpdateSentenceNotes?: (sentenceId: string, notes: string) => void;
  onUpdateSentenceTranslation?: (sentenceId: string, translation: string) => void;
  onEditSentence?: (
    sentenceId: string,
    newText: string,
    newPinyin?: string,
    newTranslation?: string,
    newNotes?: string,
    chapterNumber?: string,
    classNumber?: string,
    originalText?: string
  ) => void;
  onClearAllStarred?: () => void;
  onSelectWord?: (word: WordItem, sentenceContext: string) => void;
  onOpenPronunciationStudio?: (sentence: { id: string; index: number; text: string; pinyin: string; words: WordItem[] }) => void;
}

export const ReviewLaterDrawer: React.FC<ReviewLaterDrawerProps> = ({
  isOpen,
  onClose,
  starredSentences,
  onToggleStarSentence,
  onUpdateSentenceNotes,
  onUpdateSentenceTranslation,
  onEditSentence,
  onClearAllStarred,
  onSelectWord,
  onOpenPronunciationStudio,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [loadingTranslations, setLoadingTranslations] = useState<Record<string, boolean>>({});
  const [visibleTranslations, setVisibleTranslations] = useState<Record<string, boolean>>({});
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [exportedStatus, setExportedStatus] = useState(false);
  const [editingSentence, setEditingSentence] = useState<StarredSentence | null>(null);
  const [analyzingSentence, setAnalyzingSentence] = useState<StarredSentence | null>(null);

  // Pre-fill cached translations when drawer opens
  useEffect(() => {
    if (!isOpen || starredSentences.length === 0) return;
    const initial: Record<string, string> = {};
    starredSentences.forEach((s) => {
      const text = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
      const cached = s.englishTranslation || s.translation || translationService.getCached(text);
      if (cached) {
        initial[s.id] = cached;
      }
    });
    if (Object.keys(initial).length > 0) {
      setTranslations((prev) => ({ ...prev, ...initial }));
    }
  }, [isOpen, starredSentences]);

  if (!isOpen) return null;

  const handleExportStarred = () => {
    if (starredSentences.length === 0) return;
    const rows: string[] = [
      `"Index","Chinese Text","Pinyin","English Translation","Notes","Document","Chapter","Class"`,
    ];
    const allCache = translationService.getAllCached();

    starredSentences.forEach((sent, idx) => {
      const text = sent.words && sent.words.length > 0 ? sent.words.map((w) => w.char).join("") : sent.text;
      const en =
        translations[sent.id] ||
        sent.englishTranslation ||
        sent.translation ||
        allCache[text] ||
        translationService.getCached(text) ||
        "";

      const escapeCsv = (str: string) => `"${(str || "").replace(/"/g, '""')}"`;

      rows.push([
        idx + 1,
        escapeCsv(text),
        escapeCsv(sent.pinyin),
        escapeCsv(en),
        escapeCsv(sent.notes || ""),
        escapeCsv(sent.docTitle || sent.documentTitle || ""),
        escapeCsv(sent.chapterNumber || ""),
        escapeCsv(sent.classNumber || ""),
      ].join(","));
    });

    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateStr = new Date().toISOString().split("T")[0];
    link.href = url;
    link.download = `mandarinflow-starred-sentences-${dateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportedStatus(true);
    setTimeout(() => setExportedStatus(false), 2500);
  };

  const filtered = starredSentences.filter(
    (s) =>
      s.text.includes(searchTerm) ||
      s.pinyin.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.docTitle && s.docTitle.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const handleTranslate = async (sentence: StarredSentence) => {
    if (translations[sentence.id]) {
      setVisibleTranslations((prev) => ({
        ...prev,
        [sentence.id]: prev[sentence.id] === false ? true : false,
      }));
      return;
    }

    const mandarinText = sentence.words && sentence.words.length > 0
      ? sentence.words.map((w) => w.char).join("")
      : sentence.text;

    // Check synchronous cache (0ms instant response)
    const cached = translationService.getCached(mandarinText);
    if (cached) {
      setTranslations((prev) => ({ ...prev, [sentence.id]: cached }));
      setVisibleTranslations((prev) => ({ ...prev, [sentence.id]: true }));
      return;
    }

    setLoadingTranslations((prev) => ({ ...prev, [sentence.id]: true }));
    setVisibleTranslations((prev) => ({ ...prev, [sentence.id]: true }));

    const fallbackKeywords = sentence.words
      ? sentence.words.map((w) => w.meaning).filter(Boolean).join(" ")
      : "";

    try {
      const result = await translationService.translate(mandarinText, fallbackKeywords);
      setTranslations((prev) => ({ ...prev, [sentence.id]: result }));
    } catch {
      setTranslations((prev) => ({ ...prev, [sentence.id]: sentence.text }));
    } finally {
      setLoadingTranslations((prev) => ({ ...prev, [sentence.id]: false }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end">
      <div className="bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-500 border border-amber-200 dark:border-amber-800">
              <Star className="w-5 h-5 fill-amber-400 text-amber-500" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                Review Later
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-extrabold border border-amber-300 dark:border-amber-700">
                  {starredSentences.length}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Starred sentences for future practice
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {starredSentences.length > 0 && (
              <button
                onClick={handleExportStarred}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/80 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                title="Export starred sentences with English translations (CSV)"
              >
                {exportedStatus ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">Exported!</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 text-indigo-500" />
                    <span className="hidden sm:inline">Export</span>
                  </>
                )}
              </button>
            )}

            {starredSentences.length > 0 && onClearAllStarred && (
              <button
                onClick={() => setShowClearConfirm(true)}
                className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600 transition-colors text-xs font-semibold flex items-center gap-1 cursor-pointer"
                title="Clear all starred sentences"
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search & Header Stats */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search starred sentences or pinyin..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500/50"
            />
          </div>
        </div>

        {/* List Content */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {starredSentences.length === 0 ? (
            <div className="py-20 text-center text-slate-400 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 border border-amber-200 dark:border-amber-800 flex items-center justify-center mx-auto shadow-inner">
                <Star className="w-6 h-6 fill-amber-400 text-amber-500 animate-bounce" />
              </div>
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                No records available
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                No sentences bookmarked yet. Click the <Star className="w-3.5 h-3.5 inline fill-amber-400 text-amber-500 mx-0.5" /> star icon on the top-right corner of any sentence card in the reader to save it for review later.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-1">
              <p className="text-xs font-semibold">No starred sentences match "{searchTerm}"</p>
            </div>
          ) : (
            filtered.map((item, idx) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/60 shadow-xs hover:border-amber-400/80 dark:hover:border-amber-500/60 transition-all space-y-3 relative group"
              >
                {/* Top Item Bar */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 pb-2">
                  <div className="flex items-center gap-1.5 overflow-hidden flex-wrap">
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      #{idx + 1}
                    </span>
                    {item.docTitle && (
                      <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-md border border-rose-200 dark:border-rose-900 truncate max-w-[140px]">
                        {item.docTitle}
                      </span>
                    )}
                    {item.chapterNumber && item.chapterNumber.trim() && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/70 px-1.5 py-0.5 rounded-md border border-indigo-200/80 dark:border-indigo-800">
                        <Layers className="w-2.5 h-2.5 text-indigo-500" />
                        <span>Ch.{item.chapterNumber}</span>
                      </span>
                    )}
                    {item.classNumber && item.classNumber.trim() && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 px-1.5 py-0.5 rounded-md border border-teal-200/80 dark:border-teal-800">
                        <Hash className="w-2.5 h-2.5 text-teal-500" />
                        <span>Cl.{item.classNumber}</span>
                      </span>
                    )}
                  </div>

                  {/* Unstar / Remove Button */}
                  <button
                    onClick={() => onToggleStarSentence(item)}
                    className="p-1 rounded-lg bg-amber-50 dark:bg-amber-950/80 hover:bg-rose-100 dark:hover:bg-rose-950 text-amber-500 hover:text-rose-600 transition-colors border border-amber-200 dark:border-amber-800"
                    title="Remove from Review Later"
                  >
                    <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                  </button>
                </div>

                {/* Sentence Words Flow */}
                <div className="flex flex-wrap items-end gap-x-2 gap-y-3 pt-1">
                  {item.words && item.words.length > 0 ? (
                    groupWordsWithPunctuation(item.words).map((unit) => {
                      if (unit.isStandalonePunctuation && unit.standaloneText) {
                        return (
                          <span
                            key={unit.id}
                            className="text-lg font-bold text-slate-600 dark:text-slate-400 select-none leading-none mb-0.5"
                          >
                            {unit.standaloneText}
                          </span>
                        );
                      }

                      if (!unit.word) return null;
                      const w = unit.word;
                      const toneClass = getToneColorClass(w.toneNumber);
                      const isCompoundWord =
                        (w.charDetails && w.charDetails.length >= 2) ||
                        (Array.from(w.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(w.char));
                      const isCustom =
                        isCustomCompoundWord(w.char) ||
                        !!w.isCustomCompound ||
                        !!getCustomCompoundEntryByWord(w.char, false);
                      const isUnregisteredCompound = isCompoundWord && !isCustom;

                      return (
                        <div key={unit.id} className="inline-flex items-end flex-nowrap shrink-0">
                          {unit.leadingPunctuation && (
                            <span className="text-lg font-bold text-slate-600 dark:text-slate-300 select-none leading-none mb-0.5 mr-0.5">
                              {unit.leadingPunctuation}
                            </span>
                          )}
                          <div
                            onClick={() => onSelectWord && onSelectWord(w, item.text)}
                            className="flex flex-col items-center cursor-pointer hover:scale-110 transition-transform"
                            title={`${w.char} - ${w.pinyin}${w.meaning || translationService.getCached(w.char) ? ` • ${w.meaning || translationService.getCached(w.char)}` : ""}`}
                          >
                            <span className="text-xs sm:text-sm font-sans font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                              {w.pinyin}
                            </span>
                            <span
                              className={`text-lg font-bold ${toneClass} ${
                                isUnregisteredCompound
                                  ? "underline decoration-red-500 decoration-2 underline-offset-4"
                                  : ""
                              }`}
                            >
                              {w.char}
                            </span>
                          </div>
                          {unit.trailingPunctuation && (
                            <span className="text-lg font-bold text-slate-600 dark:text-slate-300 select-none leading-none mb-0.5 ml-0.5">
                              {unit.trailingPunctuation}
                            </span>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-base font-bold text-slate-900 dark:text-white">
                      {item.text}
                    </p>
                  )}
                </div>

                {/* Notes Field in Review Drawer */}
                <SentenceNotesField
                  sentenceId={item.id}
                  notes={item.notes}
                  onUpdateNotes={onUpdateSentenceNotes}
                  className="mt-2.5"
                />

                {/* Editable English Translation */}
                <SentenceTranslationField
                  sentenceId={item.id}
                  chineseText={
                    item.words && item.words.length > 0
                      ? item.words.map((w) => w.char).join("")
                      : item.text
                  }
                  pinyinText={item.pinyin}
                  initialTranslation={
                    translations[item.id] ||
                    item.englishTranslation ||
                    item.translation
                  }
                  isVisible={visibleTranslations[item.id] !== false}
                  onToggleVisible={() => handleTranslate(item)}
                  onUpdateTranslation={(id, newTrans) => {
                    setTranslations((prev) => ({ ...prev, [id]: newTrans }));
                    onUpdateSentenceTranslation?.(id, newTrans);
                  }}
                  className="mt-2.5"
                />

                {/* Action Buttons */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                    <div className="flex items-center gap-1.5">
                      {/* Edit Button */}
                      <button
                        onClick={() => setEditingSentence(item)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-medium transition-colors shrink-0 cursor-pointer"
                        title="Edit Mandarin sentence text, Pinyin, and translation"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        <span>Edit</span>
                      </button>

                      {/* Translate Button */}
                      <button
                        onClick={() => handleTranslate(item)}
                        disabled={loadingTranslations[item.id]}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors shrink-0"
                      >
                        <Languages className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>
                          {translations[item.id] && visibleTranslations[item.id] !== false
                            ? "Hide Translation"
                            : "Trans"}
                        </span>
                      </button>

                      {/* Syntactic Analysis Button */}
                      <button
                        onClick={() => setAnalyzingSentence(item)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 text-xs font-medium transition-colors shrink-0 cursor-pointer"
                        title="Analyze sentence syntactic structure: Subject (S), Time (T), Place (P), Action/Verb (V), Object (O)"
                      >
                        <Network className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>Analyze</span>
                      </button>
                    </div>
                  </div>

                  {/* Centered Listen Voice Button */}
                  <div className="flex items-center justify-center pt-0.5">
                    <button
                      onClick={() => ttsEngine.speak(item.text)}
                      className="flex items-center justify-center gap-1.5 px-5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-xs active:scale-95 shrink-0 cursor-pointer"
                      title="Listen to native voice"
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Listen</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Confirmation Modal for Clear All */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-500 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Clear All Starred Sentences?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Are you sure you want to remove all starred sentences from your Review Later list?
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="flex-1 py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (onClearAllStarred) onClearAllStarred();
                  setShowClearConfirm(false);
                }}
                className="flex-1 py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95"
              >
                Yes, Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sentence Syntactic Analysis Modal */}
      {analyzingSentence && (
        <SentenceSyntaxModal
          sentence={{
            id: analyzingSentence.id,
            index: analyzingSentence.index ?? 0,
            text: analyzingSentence.text,
            pinyin: analyzingSentence.pinyin,
            words: analyzingSentence.words || [],
            translation: analyzingSentence.translation,
            englishTranslation: analyzingSentence.englishTranslation,
            notes: analyzingSentence.notes,
          }}
          sentenceIndex={analyzingSentence.index ?? 0}
          englishTranslation={
            translations[analyzingSentence.id] ||
            analyzingSentence.englishTranslation ||
            analyzingSentence.translation
          }
          settings={{
            voiceName: "",
            rate: 1.0,
            pitch: 1.0,
            volume: 1.0,
            pinyinDisplay: "above",
            toneColoring: true,
            autoAdvance: false,
            sentencePauseDuration: 1.0,
            recordingLanguage: "zh-CN",
          }}
          onClose={() => setAnalyzingSentence(null)}
        />
      )}

      {/* Edit Sentence Modal in Review Later */}
      {editingSentence && (
        <EditSentenceModal
          isOpen={true}
          sentence={{
            id: editingSentence.id,
            index: editingSentence.index ?? 0,
            text: editingSentence.text,
            pinyin: editingSentence.pinyin,
            words: editingSentence.words || [],
            translation: editingSentence.translation,
            englishTranslation: editingSentence.englishTranslation,
            notes: editingSentence.notes,
            chapterNumber: editingSentence.chapterNumber,
            classNumber: editingSentence.classNumber,
          }}
          sentenceIndex={editingSentence.index}
          onClose={() => setEditingSentence(null)}
          onSave={(sentenceId, newText, newPinyin, newTranslation, newNotes, chapterNum, classNum, origText) => {
            const cleanTrans = newTranslation ? newTranslation.trim() : "";
            setTranslations((prev) => {
              const next = { ...prev };
              if (cleanTrans) {
                next[sentenceId] = cleanTrans;
              } else {
                delete next[sentenceId];
              }
              return next;
            });

            if (onEditSentence) {
              onEditSentence(
                sentenceId,
                newText,
                newPinyin,
                newTranslation,
                newNotes,
                chapterNum,
                classNum,
                origText
              );
            }
            setEditingSentence(null);
          }}
        />
      )}
    </div>
  );
};
