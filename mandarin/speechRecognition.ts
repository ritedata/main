// Web Speech API SpeechRecognition interface declarations
interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

export interface SpeechRecognitionCallbacks {
  onResult: (finalTranscript: string, interimTranscript: string, confidence: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: string) => void;
}

export class MandarinSpeechRecognizer {
  private recognition: any = null;
  private isListening: boolean = false;
  private lang: string = "zh-CN";

  constructor(lang: string = "zh-CN") {
    this.lang = lang;
    if (typeof window !== "undefined") {
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        this.recognition = new SpeechRecognition();
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
          navigator.userAgent
        );
        // On Android / mobile browsers, continuous mode can cause immediate termination or permission locks
        this.recognition.continuous = !isMobile;
        this.recognition.interimResults = true;
        this.recognition.lang = this.lang;
      }
    }
  }

  public isSupported(): boolean {
    return !!this.recognition;
  }

  public setLanguage(lang: string) {
    this.lang = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
    }
  }

  public start(callbacks: SpeechRecognitionCallbacks) {
    if (!this.recognition) {
      callbacks.onError?.("Speech Recognition API is not supported in this browser. Please use Chrome, Edge, or Safari.");
      return;
    }

    if (this.isListening) {
      this.stop();
    }

    let finalTranscript = "";

    this.recognition.onstart = () => {
      this.isListening = true;
      callbacks.onStart?.();
    };

    this.recognition.onresult = (event: SpeechRecognitionEvent) => {
      let interimTranscript = "";
      let lastConfidence = 0.9;

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const result = event.results[i];
        if (result.isFinal) {
          finalTranscript += result[0].transcript;
          if (result[0].confidence) {
            lastConfidence = result[0].confidence;
          }
        } else {
          interimTranscript += result[0].transcript;
        }
      }

      callbacks.onResult(finalTranscript, interimTranscript, lastConfidence);
    };

    this.recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      let errorMsg = event.error;
      if (event.error === "not-allowed") {
        errorMsg = "Microphone access denied. Please allow microphone permissions in your browser.";
      } else if (event.error === "no-speech") {
        errorMsg = "No speech detected. Please speak clearly into your microphone.";
      }
      callbacks.onError?.(errorMsg);
    };

    this.recognition.onend = () => {
      this.isListening = false;
      callbacks.onEnd?.();
    };

    try {
      this.recognition.start();
    } catch (e: any) {
      callbacks.onError?.(e.message || "Failed to start microphone recording.");
    }
  }

  public stop() {
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch (e) {
        // ignore
      }
      this.isListening = false;
    }
  }

  public getIsListening(): boolean {
    return this.isListening;
  }
}

export const speechRecognizer = new MandarinSpeechRecognizer();
