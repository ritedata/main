import re

with open("src/components/QuickSyncModal.tsx", "r") as f:
    content = f.read()

start_marker = "  return (\n    <div className=\"fixed inset-0 z-50 bg-slate-900/60"
start_idx = content.find(start_marker)
if start_idx == -1:
    # try with regex or simpler prefix
    pattern = r"  return \(\s*<div className=\"fixed inset-0 z-50 bg-slate-900/60"
    m = re.search(pattern, content)
    if m:
        start_idx = m.start()
    else:
        raise Exception("Could not find start_marker in QuickSyncModal.tsx")

new_jsx = """  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding"
      style={{
        paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Mobile Pull Handle */}
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto my-2 sm:hidden shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/80 dark:text-indigo-400 shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Sync, Import & Export
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Backup, restore, and transfer your Mandarin learning data
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
            title="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body (Single-Column Responsive Scrollable Content) */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-5 sm:space-y-6 overscroll-contain">
          {/* Status Message Notification */}
          {importStatus.type !== "idle" && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs min-w-0 ${
                importStatus.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800/80 dark:text-emerald-300"
                  : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:border-rose-800/80 dark:text-rose-300"
              }`}
            >
              {importStatus.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <p className="leading-relaxed font-medium break-words min-w-0">{importStatus.message}</p>
            </div>
          )}

          {/* Export Section */}
          <div className="space-y-3 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0 truncate">
                <Download className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">Step 1: Export (Includes English Translations)</span>
              </h3>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-md border border-sky-200 dark:border-sky-800 shrink-0">
                <Languages className="w-3 h-3" />
                EN Included
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                onClick={() => {
                  setBackupFileNameInput(getDefaultBackupName());
                  setShowFileNamePrompt(true);
                }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Download full backup with English translations"
              >
                <FileJson className="w-4 h-4 shrink-0" />
                <span>Full Backup (.json)</span>
              </button>

              <button
                type="button"
                onClick={handleCopyJson}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold shadow-xs transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Copy sync payload with English translations"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Copy Sync Code</span>
                  </>
                )}
              </button>
            </div>

            {/* Additional Bilingual Export Formats */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 w-full">
              {currentDocument && currentDocument.sentences && currentDocument.sentences.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadBilingualTxt}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all cursor-pointer min-h-[44px]"
                    title="Export sentences and vocabulary with Pinyin & English translations as text file"
                  >
                    <FileText className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>Bilingual Text (.txt)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadBilingualCsv}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all cursor-pointer min-h-[44px]"
                    title="Export sentences with Pinyin & English translations as CSV spreadsheet"
                  >
                    <Table className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Sentences CSV (.csv)</span>
                  </button>
                </>
              )}

              {savedWords && savedWords.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadVocabCsv}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold transition-all cursor-pointer sm:col-span-2 min-h-[44px]"
                  title="Export saved vocabulary with Pinyin & English translations as CSV spreadsheet"
                >
                  <Bookmark className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="truncate">Export Saved Vocabulary CSV ({savedWords.length} words with English translations)</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Exports <strong>{savedWords.length}</strong> saved vocabulary words (with English definitions), <strong>{starredSentenceIds.length}</strong> starred sentences, sentence notes, document progress, custom compound words, dictionary overrides, and word boundary metadata for complete segmentation synchronization.
            </p>
          </div>

          {/* Audio & Voice Backup Preferences (Single-Column Fluid Scaling, Cleanly Truncated) */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 space-y-3.5 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5 min-w-0 truncate">
                <Volume2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">Voice & Playback Backup Settings</span>
              </h3>
              <button
                type="button"
                onClick={handleTestVoice}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer shrink-0 min-h-[32px]"
                title="Test TTS Voice"
              >
                {isPlayingTest ? (
                  <>
                    <Square className="w-3 h-3 fill-indigo-600 dark:fill-indigo-400" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-indigo-600 dark:fill-indigo-400" />
                    <span>Test Voice</span>
                  </>
                )}
              </button>
            </div>

            {/* Voice Picker Control (Scales Fluidly, Cleanly Truncates Long Voice Names) */}
            <div className="space-y-1.5 w-full min-w-0">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
                <span>Mandarin TTS Voice Picker</span>
                {mandarinVoices.length > 0 && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">
                    {mandarinVoices.length} voices available
                  </span>
                )}
              </label>
              <div className="relative w-full min-w-0">
                <select
                  value={localSettings.voiceName || ""}
                  onChange={(e) => handleVoiceChange(e.target.value)}
                  className="w-full text-xs font-semibold py-2.5 px-3 rounded-xl border appearance-none truncate bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer pr-8"
                >
                  <option value="">✨ Auto-Select Best System Voice</option>
                  {mandarinVoices.map((voice) => {
                    const gender = detectVoiceGender(voice);
                    return (
                      <option key={voice.name} value={voice.name}>
                        {cleanVoiceOptionLabel(voice, gender, 32)}
                      </option>
                    );
                  })}
                </select>
                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
                  ▼
                </div>
              </div>

              {/* Cleanly Truncated Active Voice Display */}
              {localSettings.voiceName && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0 pt-0.5">
                  <span className="shrink-0">Configured Voice:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate min-w-0" title={localSettings.voiceName}>
                    {localSettings.voiceName}
                  </span>
                </div>
              )}
            </div>

            {/* Fluid Slider Controls (Scale Fluidly Across Mobile Widths) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0 pt-1">
              {/* Playback Speed Slider */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1">
                    <Sliders className="w-3 h-3 text-indigo-500" />
                    Speech Rate
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 font-mono text-[11px]">
                    {(localSettings.rate || 1.0).toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="1.5"
                  step="0.05"
                  value={localSettings.rate || 1.0}
                  onChange={(e) => handleRateChange(parseFloat(e.target.value))}
                  className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600 dark:accent-indigo-400 touch-none"
                />
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  <span>0.5x Slow</span>
                  <span>1.0x Normal</span>
                  <span>1.5x Fast</span>
                </div>
              </div>

              {/* Sentence Pause Slider */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <span>Pause Duration</span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 font-mono text-[11px]">
                    {localSettings.sentencePauseDuration !== undefined ? localSettings.sentencePauseDuration : 2}s
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="5"
                  step="0.5"
                  value={localSettings.sentencePauseDuration !== undefined ? localSettings.sentencePauseDuration : 2}
                  onChange={(e) => handlePauseChange(parseFloat(e.target.value))}
                  className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600 dark:accent-indigo-400 touch-none"
                />
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  <span>0s Instant</span>
                  <span>2s Default</span>
                  <span>5s Extended</span>
                </div>
              </div>
            </div>
          </div>

          {/* Import Section */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3 w-full min-w-0">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0 truncate">
                <Upload className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">Step 2: Import Backup (Full Database Wipe & Restore)</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Deletes all existing sentences, saved vocabulary, and compound dictionary entries prior to restoring data from your backup.
              </p>
            </div>

            {/* Hidden file input */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>Load Backup File (.json)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowRawInput(!showRawInput)}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold shadow-xs transition-all cursor-pointer min-h-[44px]"
              >
                <RefreshCw className="w-4 h-4 text-slate-500 shrink-0" />
                <span>{showRawInput ? "Hide Code Paste" : "Paste Sync Code"}</span>
              </button>
            </div>

            {/* Collapsible raw json paste area */}
            {showRawInput && (
              <div className="space-y-2 pt-2 animate-in fade-in slide-in-from-top-2 duration-200 w-full min-w-0">
                <textarea
                  value={rawJsonInput}
                  onChange={(e) => setRawJsonInput(e.target.value)}
                  placeholder='Paste the copied JSON sync code here (e.g. {"version": 2, ...})'
                  rows={4}
                  className="w-full text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-400 min-w-0"
                />
                <button
                  type="button"
                  onClick={handlePasteImport}
                  disabled={!rawJsonInput.trim()}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all cursor-pointer min-h-[44px]"
                >
                  Apply Pasted Data (With English Translations)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer with Mobile Safe Area Inset Support */}
        <div
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0 safe-area-bottom-padding"
          style={{
            paddingBottom: "max(1rem, calc(1rem + env(safe-area-inset-bottom, 0px)))",
          }}
        >
          <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center sm:text-left">
            Data is stored safely in your browser
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 text-sm sm:text-xs font-bold shadow-md transition-all active:scale-[0.98] cursor-pointer min-h-[44px] flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Custom File Name Dialog for JSON Backup (Single-Column Responsive with Safe-Area Support) */}
      {showFileNamePrompt && (
        <div
          className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding animate-in fade-in"
          style={{
            paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-w-md w-full border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    Save Full Backup (.json)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Customize backup file name before downloading
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFileNamePrompt(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleDownloadBackup(backupFileNameInput);
              }}
              className="space-y-3.5 w-full min-w-0"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  File Name
                </label>
                <div className="flex items-center rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus-within:ring-2 focus-within:ring-indigo-500 overflow-hidden">
                  <input
                    type="text"
                    autoFocus
                    value={backupFileNameInput}
                    onChange={(e) => setBackupFileNameInput(e.target.value)}
                    placeholder="e.g. Mandarinflow-backup-2026-08-20"
                    className="flex-1 px-3 py-2.5 text-xs text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none font-mono min-w-0"
                  />
                  <span className="px-3 py-2.5 text-xs font-bold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 select-none shrink-0">
                    .json
                  </span>
                </div>
              </div>

              {/* Quick Reset to Default Button & Sanitized Preview */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] gap-2">
                  <span className="text-slate-500 dark:text-slate-400 truncate">Preview saved file:</span>
                  <button
                    type="button"
                    onClick={() => setBackupFileNameInput(getDefaultBackupName())}
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset to Default
                  </button>
                </div>
                <div className="px-3 py-2 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 font-mono text-xs text-indigo-800 dark:text-indigo-300 break-all flex items-center gap-1.5 min-w-0">
                  <FileJson className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="font-semibold truncate">{sanitizeFileName(backupFileNameInput)}</span>
                </div>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                  Illegal characters (<code className="font-mono text-[10px]">/\\:*?&quot;&lt;&gt;|</code>) are automatically sanitized.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowFileNamePrompt(false)}
                  className="flex-1 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-md shadow-indigo-600/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download Backup</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Compound Dictionary Backup Restore Intercept Option Modal Prompt (Single-Column Responsive with Safe-Area Support) */}
      {pendingRestore && (
        <div
          id="modal-confirm-compound-dict-backup"
          data-testid="modal-confirm-compound-dict-backup"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding animate-in fade-in duration-150"
          style={{
            paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingRestore(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-lg w-full border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto flex flex-col animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-compound-dict-backup-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-compound-dict-backup-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                >
                  Custom Compound Word Dictionary
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
                  When restoring the backup{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingRestore.sourceInfo.fileName}"
                  </span>
                  , choose whether to keep your existing Custom Compound Word Dictionary or replace it with the loaded backup data:
                </p>
              </div>
            </div>

            {/* Option Cards */}
            <div className="space-y-2.5 pt-1 w-full min-w-0">
              {/* Option 1: Keep existing */}
              <button
                id="btn-keep-compound-dict-backup"
                data-testid="btn-keep-compound-dict-backup"
                type="button"
                onClick={() => handleConfirmRestore(pendingRestore, "keep")}
                className="w-full text-left p-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] min-h-[44px]"
              >
                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Keep Existing Dictionary
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                      {typeof existingCompoundCount === "number"
                        ? existingCompoundCount
                        : getCustomCompoundEntries().length}{" "}
                      {(typeof existingCompoundCount === "number"
                        ? existingCompoundCount
                        : getCustomCompoundEntries().length) === 1
                        ? "entry"
                        : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Retain all your existing custom compound words, pinyin overrides, and word boundary rules. The loaded backup sentences will be segmented using your existing dictionary.
                  </p>
                </div>
              </button>

              {/* Option 2: Replace with backup */}
              <button
                id="btn-replace-compound-dict-backup"
                data-testid="btn-replace-compound-dict-backup"
                type="button"
                onClick={() => handleConfirmRestore(pendingRestore, "replace")}
                className="w-full text-left p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] min-h-[44px]"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  <RefreshCw className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Replace with Backup Dictionary
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
                      {pendingRestore.backupCompoundCount} backup{" "}
                      {pendingRestore.backupCompoundCount === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Overwrite your custom compound dictionary with the definitions, pronunciations, and compound words stored in this backup file.
                  </p>
                </div>
              </button>
            </div>

            {/* Cancel Button */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-compound-backup"
                data-testid="btn-cancel-compound-backup"
                type="button"
                onClick={() => {
                  setPendingRestore(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
"""

content = content[:start_idx] + new_jsx

with open("src/components/QuickSyncModal.tsx", "w") as f:
    f.write(content)

print("Stage 2 updated successfully!")
