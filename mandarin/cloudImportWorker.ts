/**
 * cloudImportWorker.ts
 * Dedicated Web Worker for offloading CPU-intensive lesson parsing,
 * schema normalization, and chunk generation away from the main UI thread.
 */

self.onmessage = (e: MessageEvent) => {
  const { type, payload } = e.data || {};

  if (type === "PROCESS_CHUNKS") {
    const { syncData, chunkSize = 50, transactionId } = payload || {};

    try {
      // Chunk sentences
      const rawSentences = syncData?.currentDocument?.sentences || [];
      const sentenceChunks: any[][] = [];
      for (let i = 0; i < rawSentences.length; i += chunkSize) {
        sentenceChunks.push(rawSentences.slice(i, i + chunkSize));
      }

      // Chunk saved vocabulary
      const rawVocab = syncData?.savedWords || [];
      const vocabChunks: any[][] = [];
      for (let i = 0; i < rawVocab.length; i += chunkSize) {
        vocabChunks.push(rawVocab.slice(i, i + chunkSize));
      }

      // Chunk custom compounds
      const rawCompounds = syncData?.customCompoundEntries || [];
      const compoundChunks: any[][] = [];
      for (let i = 0; i < rawCompounds.length; i += chunkSize) {
        compoundChunks.push(rawCompounds.slice(i, i + chunkSize));
      }

      self.postMessage({
        type: "CHUNKS_PREPARED",
        payload: {
          transactionId,
          totalSentences: rawSentences.length,
          sentenceChunksCount: sentenceChunks.length,
          sentenceChunks,
          totalVocab: rawVocab.length,
          vocabChunksCount: vocabChunks.length,
          vocabChunks,
          totalCompounds: rawCompounds.length,
          compoundChunksCount: compoundChunks.length,
          compoundChunks,
        },
      });
    } catch (err: any) {
      self.postMessage({
        type: "ERROR",
        payload: {
          transactionId,
          error: err?.message || "Worker processing error",
        },
      });
    }
  }
};
