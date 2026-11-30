import React, { useState, useEffect } from "react";
import { X, Bookmark, Layers, Hash, Check, Trash2 } from "lucide-react";
import { Sentence } from "../types";

export type CategoryApplyScope = "single" | "forward" | "all";

interface SentenceCategoryModalProps {
  sentence: Sentence | null;
  sentenceIndex?: number;
  totalSentences?: number;
  existingChapters?: string[];
  existingClasses?: string[];
  isOpen?: boolean;
  onClose: () => void;
  onSave: (
    sentenceId: string,
    chapterNumber: string,
    classNumber: string,
    scope?: CategoryApplyScope
  ) => void;
  onRemove?: (sentenceId: string) => void;
}

export const SentenceCategoryModal: React.FC<SentenceCategoryModalProps> = ({
  sentence,
  sentenceIndex,
  existingChapters = [],
  existingClasses = [],
  isOpen = true,
  onClose,
  onSave,
  onRemove,
}) => {
  const [chapterInput, setChapterInput] = useState("");
  const [classInput, setClassInput] = useState("");
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false);

  useEffect(() => {
    if (sentence && isOpen) {
      setChapterInput(sentence.chapterNumber ? String(sentence.chapterNumber) : "");
      setClassInput(sentence.classNumber ? String(sentence.classNumber) : "");
      setIsConfirmingRemove(false);
    }
  }, [sentence, isOpen]);

  if (!isOpen || !sentence) return null;

  const currentIndex = (sentenceIndex ?? sentence.index) + 1;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(sentence.id, chapterInput.trim(), classInput.trim(), "single");
    onClose();
  };

  const handleClear = () => {
    if (onRemove) {
      onRemove(sentence.id);
    } else {
      onSave(sentence.id, "", "", "single");
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/80 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                Categorize Sentence #{currentIndex}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Assign Chapter # and Class # for study tracking
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sentence Preview Card */}
        <div className="px-6 pt-4 pb-2">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Sentence Preview
            </span>
            <p className="text-base font-bold text-slate-900 dark:text-white line-clamp-2">
              {sentence.words && sentence.words.length > 0
                ? sentence.words.map((w) => w.char).join("")
                : sentence.text}
            </p>
            {sentence.pinyin && (
              <p className="text-xs text-slate-500 dark:text-slate-400 font-sans line-clamp-1">
                {sentence.pinyin}
              </p>
            )}
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 pt-2 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            {/* Chapter # Field */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-indigo-500" />
                <span>Chapter #</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={chapterInput}
                  onChange={(e) => setChapterInput(e.target.value)}
                  placeholder="e.g. 1, 2, Intro"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all placeholder:text-slate-400"
                  autoFocus
                />
              </div>

              {/* Suggestions */}
              {existingChapters.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {existingChapters.slice(0, 4).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChapterInput(ch)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all ${
                        chapterInput === ch
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100"
                      }`}
                    >
                      Ch. {ch}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Class # Field */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-teal-500" />
                <span>Class #</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={classInput}
                  onChange={(e) => setClassInput(e.target.value)}
                  placeholder="e.g. 1, 2, Part A"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 transition-all placeholder:text-slate-400"
                />
              </div>

              {/* Suggestions */}
              {existingClasses.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {existingClasses.slice(0, 4).map((cl) => (
                    <button
                      key={cl}
                      type="button"
                      onClick={() => setClassInput(cl)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-all ${
                        classInput === cl
                          ? "bg-teal-600 text-white border-teal-600"
                          : "bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800 hover:bg-teal-100"
                      }`}
                    >
                      Cl. {cl}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            {(sentence.chapterNumber || sentence.classNumber) ? (
              isConfirmingRemove ? (
                <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-900/80 px-2 py-1 rounded-xl animate-in fade-in zoom-in-95 duration-150">
                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                    Remove category?
                  </span>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                    title="Confirm remove category"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Confirm</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingRemove(false)}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-all cursor-pointer"
                    title="Cancel remove"
                  >
                    <X className="w-3 h-3" />
                    <span>Cancel</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConfirmingRemove(true)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 font-semibold text-xs transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )
            ) : (
              <div></div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Category</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
