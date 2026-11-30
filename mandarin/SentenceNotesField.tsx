import React, { useState, useEffect, useRef } from "react";
import { StickyNote, Edit2, Check, X } from "lucide-react";

export interface SentenceNotesFieldProps {
  sentenceId: string;
  notes?: string;
  onUpdateNotes?: (sentenceId: string, notes: string) => void;
  className?: string;
  readOnly?: boolean;
}

export const SentenceNotesField: React.FC<SentenceNotesFieldProps> = ({
  sentenceId,
  notes = "",
  onUpdateNotes,
  className = "",
  readOnly = false,
}) => {
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editValue, setEditValue] = useState<string>(notes || "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Exit edit mode if readOnly becomes true
  useEffect(() => {
    if (readOnly && isEditing) {
      setIsEditing(false);
    }
  }, [readOnly, isEditing]);

  // Synchronize editValue when incoming notes prop changes while not editing
  useEffect(() => {
    if (!isEditing) {
      setEditValue(notes || "");
    }
  }, [notes, isEditing]);

  // Focus textarea when entering edit mode
  useEffect(() => {
    if (isEditing) {
      setEditValue(notes || "");
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          // Move cursor to end of text
          const len = textareaRef.current.value.length;
          textareaRef.current.setSelectionRange(len, len);
        }
      }, 50);
    }
  }, [isEditing, notes]);

  const handleStartEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditing(true);
    setEditValue(notes || "");
  };

  const handleSaveEdit = (e?: React.MouseEvent | React.FormEvent) => {
    if (e) e.stopPropagation();
    const clean = editValue.trim();
    setIsEditing(false);
    onUpdateNotes?.(sentenceId, clean);
  };

  const handleCancelEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsEditing(false);
    setEditValue(notes || "");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleCancelEdit(e as any);
    }
  };

  const hasNotes = Boolean(notes && notes.trim());

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-xl transition-all duration-150 ${
        isEditing
          ? "bg-amber-50/90 dark:bg-slate-800/95 border border-amber-300 dark:border-amber-700/80 shadow-xs"
          : hasNotes
          ? "bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 shadow-2xs"
          : "bg-slate-50/60 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800 hover:border-amber-200/70 dark:hover:border-amber-900/40"
      } ${className || "mt-3.5"}`}
    >
      {isEditing ? (
        /* Edit Mode */
        <div className="p-2.5 sm:p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400 select-none">
              <StickyNote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Edit Sentence Notes:</span>
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 hidden sm:inline">
              Markdown & multiline supported
            </span>
          </div>

          <textarea
            ref={textareaRef}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Add sentence notes, grammar points, or usage tips..."
            rows={editValue.includes("\n") || editValue.length > 60 ? 3 : 2}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500 leading-relaxed font-sans resize-none"
          />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              Press <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[9px]">Ctrl+Enter</kbd> to save, <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono text-[9px]">Esc</kbd> to cancel
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                title="Discard note changes"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 active:scale-95 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer"
                title="Save notes"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Read-Only Display Mode */
        <div className="px-3 py-2 sm:py-2.5 flex items-start justify-between gap-2.5 group">
          <div className="flex items-start gap-2 flex-1 min-w-0">
            <div className="flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 select-none">
              <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="uppercase tracking-wider">Notes:</span>
            </div>
            <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed break-words flex-1 min-w-0">
              {hasNotes ? (
                <p className="whitespace-pre-wrap font-sans">{notes}</p>
              ) : (
                <span className="italic text-slate-400 dark:text-slate-500">
                  No notes added.
                </span>
              )}
            </div>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={handleStartEditing}
              className="p-1 sm:p-1.5 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer shrink-0 ml-1"
              title={hasNotes ? "Edit notes" : "Add notes"}
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
