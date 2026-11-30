import React, { useState, useEffect, useRef } from "react";
import {
  Languages,
  Edit2,
  Check,
  X,
  Loader2,
  Sparkles,
} from "lucide-react";
import { translationService } from "../utils/translationService";

export interface SentenceTranslationFieldProps {
  sentenceId: string;
  chineseText: string;
  pinyinText?: string;
  initialTranslation?: string;
  isVisible?: boolean;
  onToggleVisible?: () => void;
  onUpdateTranslation?: (sentenceId: string, translation: string) => void;
  className?: string;
  compact?: boolean;
  showToggleOnlyWhenHidden?: boolean;
  readOnly?: boolean;
}

export const SentenceTranslationField: React.FC<SentenceTranslationFieldProps> = ({
  sentenceId,
  chineseText,
  pinyinText,
  initialTranslation,
  isVisible: controlledVisible,
  onToggleVisible,
  onUpdateTranslation,
  className = "",
  compact = false,
  showToggleOnlyWhenHidden = false,
  readOnly = false,
}) => {
  const [translation, setTranslation] = useState<string>(() => {
    return (
      initialTranslation ||
      translationService.getCached(chineseText) ||
      ""
    );
  });
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [internalVisible, setInternalVisible] = useState(
    Boolean(initialTranslation || translationService.getCached(chineseText))
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Exit edit mode if readOnly becomes true
  useEffect(() => {
    if (readOnly && isEditing) {
      setIsEditing(false);
    }
  }, [readOnly, isEditing]);

  const isVisible =
    controlledVisible !== undefined ? controlledVisible : internalVisible;

  // Sync translation when initialTranslation or chineseText changes
  useEffect(() => {
    const cached = translationService.getCached(chineseText);
    const resolved = initialTranslation !== undefined ? initialTranslation : cached || "";
    setTranslation(resolved || "");
    if (!isEditing) {
      setEditValue(resolved || "");
    }
  }, [initialTranslation, chineseText, isEditing]);

  // Focus textarea when entering edit mode
  useEffect(() => {
    if (isEditing) {
      setEditValue(translation);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          textareaRef.current.select();
        }
      }, 50);
    }
  }, [isEditing, translation]);

  const handleStartEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditing(true);
    setEditValue(translation);
  };

  const handleSaveEdit = (e?: React.MouseEvent | React.FormEvent) => {
    if (e) e.stopPropagation();
    const clean = editValue.trim();
    setTranslation(clean);
    setIsEditing(false);

    if (chineseText && clean) {
      translationService.setCached(chineseText, clean);
    }

    onUpdateTranslation?.(sentenceId, clean);
  };

  const handleCancelEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditing(false);
    setEditValue(translation);
  };

  const handleFetchTranslation = async (e?: React.MouseEvent, forceRefresh: boolean = false) => {
    if (e) e.stopPropagation();

    if (!chineseText.trim()) return;

    if (!forceRefresh) {
      const cached = translationService.getCached(chineseText);
      if (cached) {
        setTranslation(cached);
        if (onToggleVisible) onToggleVisible();
        else setInternalVisible(true);
        return;
      }
    }

    setIsLoading(true);
    if (!isVisible) {
      if (onToggleVisible) onToggleVisible();
      else setInternalVisible(true);
    }

    try {
      // If forcing refresh, bypass memory cache
      const result = await translationService.translate(chineseText);
      if (result) {
        setTranslation(result);
        onUpdateTranslation?.(sentenceId, result);
      }
    } catch (err) {
      console.error("Failed to translate sentence:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleCancelEdit(e as any);
    }
  };

  // If not visible and not loading and showToggleOnlyWhenHidden is true
  if (!isVisible && !isLoading) {
    if (showToggleOnlyWhenHidden) return null;

    return (
      <div onClick={(e) => e.stopPropagation()} className={className}>
        <button
          onClick={(e) => handleFetchTranslation(e)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-600 dark:hover:text-sky-400 text-slate-600 dark:text-slate-300 text-xs font-semibold transition-all border border-slate-200 dark:border-slate-700 cursor-pointer shadow-2xs"
          title="Show or fetch English translation"
        >
          <Languages className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <span>Translate to English (T)</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-xl transition-all duration-150 ${
        isEditing
          ? "bg-sky-50/90 dark:bg-slate-800/90 border border-sky-300 dark:border-sky-700 shadow-sm ring-2 ring-sky-500/20"
          : "bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60"
      } ${className}`}
    >
      {/* Loading state */}
      {isLoading ? (
        <div className="px-3 sm:px-3.5 py-2 sm:py-2.5 flex items-center gap-2.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
          <Loader2 className="w-4 h-4 animate-spin text-sky-500 shrink-0" />
          <span>Translating sentence to English...</span>
        </div>
      ) : isEditing ? (
        /* Edit Mode */
        <div className="p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-400">
              <Languages className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              <span>Edit English Translation:</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => handleFetchTranslation(e, true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-100 dark:bg-sky-900/60 hover:bg-sky-200 dark:hover:bg-sky-800 text-[11px] font-semibold text-sky-800 dark:text-sky-200 transition-colors cursor-pointer"
                title="Re-translate using AI"
              >
                <Sparkles className="w-3 h-3 text-sky-600 dark:text-sky-300" />
                <span>AI Translate</span>
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type your English translation for this sentence..."
            rows={editValue.length > 80 || editValue.includes("\n") ? 3 : 2}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 leading-relaxed font-sans resize-none"
          />

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              Press <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[9px]">Enter</kbd> to save, <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[9px]">Esc</kbd> to cancel
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Display Mode */
        <div className="px-3 sm:px-3.5 py-2 sm:py-2.5 flex items-center justify-between gap-2.5 sm:gap-3 group">
          <div className="flex items-start gap-2 sm:gap-2.5 flex-1 min-w-0">
            <Languages className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 leading-relaxed break-words flex-1">
              <span className="font-bold text-sky-600 dark:text-sky-400 mr-1.5 select-none">[EN]</span>
              {translation ? (
                <span>{translation}</span>
              ) : (
                <span className="italic text-slate-400 dark:text-slate-500">
                  No translation yet. Click edit to add or AI to translate.
                </span>
              )}
            </div>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={handleStartEditing}
              className="p-1 sm:p-1.5 rounded-lg text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors cursor-pointer shrink-0"
              title="Edit English translation"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
