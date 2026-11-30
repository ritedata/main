import React from "react";
import { X, Sparkles, BookOpen, Layers, Lightbulb, Bookmark } from "lucide-react";
import { TextAnalysis, SavedWord } from "../types";

interface TextAnalysisDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  analysis: TextAnalysis | null;
  isLoading: boolean;
  onSaveVocab?: (word: SavedWord) => void;
}

export const TextAnalysisDrawer: React.FC<TextAnalysisDrawerProps> = ({
  isOpen,
  onClose,
  analysis,
  isLoading,
  onSaveVocab,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex justify-end">
      <div className="bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                AI Passage Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                HSK level breakdown, translation & key grammar
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {isLoading ? (
            <div className="py-20 text-center space-y-3">
              <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Analyzing Mandarin Passage with AI...
              </p>
              <p className="text-xs text-slate-500">
                Evaluating vocabulary difficulty, HSK classification & sentence structure
              </p>
            </div>
          ) : !analysis ? (
            <div className="py-20 text-center text-slate-500">
              No analysis available yet. Click "AI Overview" to analyze the current document.
            </div>
          ) : (
            <>
              {/* Title & Level Banner */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/40 dark:to-purple-950/40 border border-indigo-100 dark:border-indigo-900 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-indigo-900 dark:text-indigo-200">
                    {analysis.title}
                  </h3>
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-0.5">
                    Estimated Reading Difficulty
                  </p>
                </div>
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-indigo-600 text-white shadow-sm shadow-indigo-600/20">
                  {analysis.estimatedHskLevel}
                </span>
              </div>

              {/* English Translation */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-indigo-500" />
                  <span>English Translation</span>
                </h4>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 leading-relaxed font-sans">
                  {analysis.englishTranslation}
                </div>
              </div>

              {/* Key Vocabulary Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-emerald-500" />
                  <span>Key Vocabulary ({analysis.keyVocabulary.length})</span>
                </h4>
                <div className="grid grid-cols-1 gap-2">
                  {analysis.keyVocabulary.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="font-mono text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums min-w-[20px] text-right shrink-0 pt-0.5 select-none">
                          {idx + 1}.
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-base font-bold text-slate-900 dark:text-white">
                              {item.word}
                            </span>
                            <span className="text-sm font-sans text-rose-600 dark:text-rose-400 font-bold">
                              {item.pinyin}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.meaning}
                          </p>
                        </div>
                      </div>

                      {onSaveVocab && (
                        <button
                          onClick={() =>
                            onSaveVocab({
                              id: `vocab-ai-${Date.now()}-${idx}`,
                              word: item.word,
                              pinyin: item.pinyin,
                              meaning: item.meaning,
                              dateAdded: Date.now(),
                            })
                          }
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-400 hover:text-rose-600 transition-colors"
                          title="Save to Vocabulary List"
                        >
                          <Bookmark className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Grammar Notes */}
              {analysis.grammarNotes && analysis.grammarNotes.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-purple-500" />
                    <span>Grammar & Sentence Patterns</span>
                  </h4>
                  <ul className="space-y-2">
                    {analysis.grammarNotes.map((note, idx) => (
                      <li
                        key={idx}
                        className="p-3 rounded-xl bg-purple-50/50 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900 text-xs text-purple-900 dark:text-purple-200 leading-relaxed"
                      >
                        • {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Reading Tips */}
              {analysis.readingTips && analysis.readingTips.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Lightbulb className="w-4 h-4 text-amber-500" />
                    <span>Fluency & Tone Tips</span>
                  </h4>
                  <ul className="space-y-2">
                    {analysis.readingTips.map((tip, idx) => (
                      <li
                        key={idx}
                        className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 leading-relaxed"
                      >
                        💡 {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
