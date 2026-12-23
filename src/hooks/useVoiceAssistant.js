import { useState, useEffect, useRef, useCallback } from 'react';

const AUTO_SPEAK_STORAGE_KEY = 'ai_chatbot_auto_speak';
const VOICE_URI_STORAGE_KEY = 'ai_chatbot_voice_uri';

const ROBOTIC_VOICE_PATTERN =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|compact|deranged|espeak|fred|good news|hysterical|jester|junior|kathy|novelty|organ|pipe|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|eddy|flo|grandma|grandpa|jacques|reed|rocko|sandy|shelley)\b/i;

const PREMIUM_TIER_PATTERN = /\b(natural|neural|online \(natural\)|multilingual|premium|enhanced|wavenet|studio)\b/i;
const KNOWN_HUMAN_VOICES_PATTERN =
  /\b(aria|jenny|guy|andrew|brian|emma|ava|zoe|evan|nathan|siri|neerja|prabhat|rishi|samantha|allison|serena|daniel|moira|karen|oliver|tessa|alex|sonia|ryan|libby|google us english|google uk english)\b/i;

function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function getSpeechSynthesis() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  if (typeof window.SpeechSynthesisUtterance !== 'function') return null;
  return window.speechSynthesis;
}

function loadAutoSpeakPreference() {
  try {
    const saved = localStorage.getItem(AUTO_SPEAK_STORAGE_KEY);
    if (saved === null) return true;
    return saved === 'true';
  } catch {
    return true;
  }
}

function loadVoiceUriPreference() {
  try {
    return localStorage.getItem(VOICE_URI_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function scoreVoice(voice) {
  const name = voice?.name || '';
  const lang = (voice?.lang || '').toLowerCase();
  let score = 0;

  if (!lang.startsWith('en')) return -1000;

  // Strongly penalize robotic/novelty voices.
  if (ROBOTIC_VOICE_PATTERN.test(name)) score -= 500;

  // Strongly boost neural/natural/enhanced voices.
  if (/online \(natural\)/i.test(name)) score += 160;
  else if (/natural|neural/i.test(name)) score += 140;
  else if (/premium/i.test(name)) score += 130;
  else if (/enhanced|siri|wavenet|studio/i.test(name)) score += 110;
  else if (PREMIUM_TIER_PATTERN.test(name)) score += 90;

  // Boost well-known human-sounding browser/OS voices.
  if (KNOWN_HUMAN_VOICES_PATTERN.test(name)) score += 55;
  if (/google (us|uk) english/i.test(name)) score += 45;
  if (/microsoft.*online/i.test(name)) score += 40;

  // Subtle boost for remote cloud voices (usually higher quality than default local desktop synth).
  if (voice.localService === false) score += 20;

  // Slight accent preference for English locales relevant to the portfolio.
  if (lang === 'en-us') score += 14;
  else if (lang === 'en-in') score += 13;
  else if (lang === 'en-gb') score += 12;
  else score += 6;

  return score;
}

function getSortedEnglishVoices(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return [];
  const seen = new Set();
  const english = [];

  for (const voice of voices) {
    if (!voice?.lang?.toLowerCase().startsWith('en')) continue;
    const key = voice.voiceURI || `${voice.name}-${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    english.push({ voice, score: scoreVoice(voice) });
  }

  english.sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));

  // Hide novelty/robotic voices when better options exist.
  const natural = english.filter((entry) => entry.score > -200);
  const chosen = natural.length > 0 ? natural : english;

  return chosen.map((entry) => entry.voice);
}

function splitIntoSpeechChunks(text, maxChunkLength = 210) {
  const normalized = text.trim();
  if (!normalized) return [];

  // Split on sentence boundaries without breaking decimals like "3.7+" or "Salescode.AI".
  const sentences = normalized.split(/(?<=[.!?])\s+(?=[A-Z0-9"'])/);
  const chunks = [];

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length <= maxChunkLength) {
      chunks.push(sentence);
      continue;
    }

    // Break very long sentences on clauses so Chrome never drops playback mid-sentence.
    const clauses = sentence.split(/(?<=[,;:])\s+/);
    let current = '';
    for (const clause of clauses) {
      const candidate = current ? `${current} ${clause}` : clause;
      if (candidate.length <= maxChunkLength) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        current = clause;
      }
    }
    if (current) chunks.push(current);
  }

  // Merge tiny trailing/standalone fragments for smoother cadence.
  const merged = [];
  for (const chunk of chunks) {
    if (merged.length > 0 && chunk.length < 18 && merged[merged.length - 1].length + chunk.length < maxChunkLength) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${chunk}`;
    } else {
      merged.push(chunk);
    }
  }

  return merged;
}

export function cleanTextForSpeech(rawText = '') {
  return rawText
    .replace(/```[\s\S]*?```/g, ' ') // Skip fenced code blocks
    .replace(/`([^`]+)`/g, '$1') // Unwrap inline code
    .replace(/\*\*([^*]+)\*\*/g, '$1') // Unwrap bold markdown
    .replace(/\*([^*]+)\*/g, '$1') // Unwrap italic markdown
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1') // Keep link label only
    .replace(/https?:\/\/\S+/g, '') // Drop raw URLs
    .replace(/^\s*[-*•]\s+/gm, '') // Remove bullet prefixes
    .replace(/^\s*#{1,6}\s+/gm, '') // Remove heading hashes
    .replace(/\s*[•·—–]\s*/g, ', ') // Natural breathing pause for dashes/bullets
    .replace(/\n+/g, '. ') // Natural pauses between lines
    .replace(/\.(\s*\.)+/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function mapRecognitionError(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was denied. Allow mic permission in your browser settings to use voice input, or continue typing.';
    case 'audio-capture':
      return 'No microphone was detected. Check your audio input device and try again.';
    case 'no-speech':
      return 'No speech was detected. Tap the microphone and try speaking again.';
    case 'network':
      return 'Voice recognition encountered a network issue. Please try again or type your question.';
    case 'aborted':
      return null;
    default:
      return 'Voice recognition could not complete. Please try again or type your question.';
  }
}

function pickEnglishVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const exact =
    voices.find((v) => v.lang === 'en-US' && /google|samantha|natural|neural/i.test(v.name)) ||
    voices.find((v) => v.lang === 'en-US') ||
    voices.find((v) => v.lang?.toLowerCase().startsWith('en-in')) ||
    voices.find((v) => v.lang?.toLowerCase().startsWith('en'));
  return exact || null;
}

export default function useVoiceAssistant({ lang = 'en-US' } = {}) {
  const isSttSupported = Boolean(getSpeechRecognitionConstructor());
  const isTtsSupported = Boolean(getSpeechSynthesis());

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const [autoSpeak, setAutoSpeakState] = useState(loadAutoSpeakPreference);
  const [availableVoices, setAvailableVoices] = useState([]);
  const [selectedVoiceURI, setSelectedVoiceURIState] = useState(loadVoiceUriPreference);
  const [voiceError, setVoiceError] = useState(null);

  const recognitionRef = useRef(null);
  const restartTimerRef = useRef(null);
  const userStoppedRef = useRef(true);
  const prefixRef = useRef('');
  const committedRef = useRef('');
  const sessionFinalRef = useRef('');
  const silentRestartsRef = useRef(0);
  const onTranscriptChangeRef = useRef(null);
  const voicesRef = useRef([]);
  const selectedVoiceURIRef = useRef(selectedVoiceURI);
  const speakRequestIdRef = useRef(0);
  const speakTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    selectedVoiceURIRef.current = selectedVoiceURI;
  }, [selectedVoiceURI]);

  const MAX_SILENT_RESTARTS = 6;

  const clearRestartTimer = () => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const clearSpeakTimer = () => {
    if (speakTimerRef.current) {
      clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
  };

  // Preload available speech synthesis voices (populates asynchronously in Chrome).
  useEffect(() => {
    isMountedRef.current = true;
    const synth = getSpeechSynthesis();
    if (!synth) {
      return () => {
        isMountedRef.current = false;
      };
    }

    const updateVoices = () => {
      try {
        const sorted = getSortedEnglishVoices(synth.getVoices() || []);
        voicesRef.current = sorted;
        if (isMountedRef.current) {
          setAvailableVoices(sorted);
        }
      } catch {
        voicesRef.current = [];
        if (isMountedRef.current) {
          setAvailableVoices([]);
        }
      }
    };

    updateVoices();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', updateVoices);
    }

    return () => {
      isMountedRef.current = false;
      clearSpeakTimer();
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', updateVoices);
      }
      try {
        synth.cancel();
      } catch {
        // Ignore cleanup errors on restricted browsers.
      }
    };
  }, []);

  // Ensure speech recognition stops on unmount.
  useEffect(() => {
    return () => {
      userStoppedRef.current = true;
      clearRestartTimer();
      const rec = recognitionRef.current;
      if (rec) {
        recognitionRef.current = null;
        try {
          rec.abort();
        } catch {
          // Ignore InvalidStateError if already stopped.
        }
      }
    };
  }, []);

  const clearVoiceError = useCallback(() => {
    setVoiceError(null);
  }, []);

  const stopSpeaking = useCallback(() => {
    speakRequestIdRef.current += 1;
    clearSpeakTimer();
    const synth = getSpeechSynthesis();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore cancellation errors.
      }
    }
    if (isMountedRef.current) {
      setIsSpeaking(false);
      setSpeakingMessageId(null);
    }
  }, []);

  const stopListening = useCallback(() => {
    userStoppedRef.current = true;
    clearRestartTimer();
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore if recognition already stopped.
      }
    }
    if (isMountedRef.current) {
      setIsListening(false);
    }
  }, []);

  const stopAllVoice = useCallback(() => {
    userStoppedRef.current = true;
    clearRestartTimer();
    const rec = recognitionRef.current;
    if (rec) {
      recognitionRef.current = null;
      try {
        rec.abort();
      } catch {
        // Ignore abort errors.
      }
    }
    if (isMountedRef.current) {
      setIsListening(false);
    }
    stopSpeaking();
  }, [stopSpeaking]);

  const setAutoSpeak = useCallback(
    (enabled) => {
      setAutoSpeakState(enabled);
      try {
        localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, String(enabled));
      } catch {
        // Ignore storage quota/privacy errors.
      }
      if (!enabled) {
        stopSpeaking();
      }
    },
    [stopSpeaking]
  );

  const toggleAutoSpeak = useCallback(() => {
    setAutoSpeak(!autoSpeak);
  }, [autoSpeak, setAutoSpeak]);

  const setSelectedVoiceURI = useCallback((uri) => {
    selectedVoiceURIRef.current = uri || '';
    setSelectedVoiceURIState(uri || '');
    try {
      if (uri) {
        localStorage.setItem(VOICE_URI_STORAGE_KEY, uri);
      } else {
        localStorage.removeItem(VOICE_URI_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const startListening = useCallback(
    ({ initialText = '', onTranscriptChange } = {}) => {
      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) {
        setVoiceError(
          'Voice input is not supported in this browser. Try Chrome, Edge, or Safari, or type your question.'
        );
        return false;
      }

      // Stop any active speech so the microphone doesn't transcribe the assistant.
      stopSpeaking();
      setVoiceError(null);
      clearRestartTimer();

      // Abort any stale recognition session before starting a new one.
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore stale session errors.
        }
        recognitionRef.current = null;
      }

      userStoppedRef.current = false;
      prefixRef.current = initialText.trim();
      committedRef.current = '';
      sessionFinalRef.current = '';
      silentRestartsRef.current = 0;
      onTranscriptChangeRef.current = onTranscriptChange;

      const startSession = () => {
        if (!isMountedRef.current || userStoppedRef.current) return false;

        const recognition = new RecognitionCtor();
        recognition.lang = lang;
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          if (!isMountedRef.current || userStoppedRef.current || recognitionRef.current !== recognition) {
            return;
          }
          setIsListening(true);
          setVoiceError(null);
        };

        recognition.onresult = (event) => {
          if (!isMountedRef.current || userStoppedRef.current || recognitionRef.current !== recognition) {
            return;
          }

          // Speech resumed, so reset the consecutive silent auto-restart guard.
          silentRestartsRef.current = 0;

          let finalChunk = '';
          let interimChunk = '';
          for (let i = 0; i < event.results.length; i += 1) {
            const result = event.results[i];
            const transcript = result[0]?.transcript || '';
            if (result.isFinal) {
              finalChunk += `${transcript} `;
            } else {
              interimChunk += transcript;
            }
          }

          sessionFinalRef.current = finalChunk.trim();
          const combined = [
            prefixRef.current,
            committedRef.current,
            sessionFinalRef.current,
            interimChunk.trim(),
          ]
            .filter(Boolean)
            .join(' ');

          onTranscriptChangeRef.current?.(combined);
        };

        recognition.onerror = (event) => {
          if (!isMountedRef.current || recognitionRef.current !== recognition) return;
          const errorCode = event?.error;

          // Ignore transient pauses/silence while the user hasn't stopped listening.
          if (errorCode === 'no-speech' && !userStoppedRef.current) {
            return;
          }

          if (errorCode === 'aborted') {
            return;
          }

          userStoppedRef.current = true;
          clearRestartTimer();
          const message = mapRecognitionError(errorCode);
          if (message) {
            setVoiceError(message);
          }
          setIsListening(false);
        };

        recognition.onend = () => {
          if (recognitionRef.current !== recognition) {
            return;
          }
          recognitionRef.current = null;
          if (!isMountedRef.current) return;

          // Commit finalized text before checking whether to seamlessly resume.
          if (sessionFinalRef.current) {
            committedRef.current = [committedRef.current, sessionFinalRef.current]
              .filter(Boolean)
              .join(' ');
            sessionFinalRef.current = '';
          }

          // Chrome/Safari can still end continuous sessions after a pause.
          // Resume automatically until the user explicitly stops or sends.
          if (!userStoppedRef.current && silentRestartsRef.current < MAX_SILENT_RESTARTS) {
            silentRestartsRef.current += 1;
            clearRestartTimer();
            restartTimerRef.current = setTimeout(() => {
              if (!userStoppedRef.current && isMountedRef.current) {
                startSession();
              }
            }, 150);
            return;
          }

          userStoppedRef.current = true;
          setIsListening(false);
        };

        recognitionRef.current = recognition;

        try {
          recognition.start();
          return true;
        } catch {
          recognitionRef.current = null;
          userStoppedRef.current = true;
          setIsListening(false);
          setVoiceError(
            'Could not start voice input. Please check microphone permissions and try again.'
          );
          return false;
        }
      };

      return startSession();
    },
    [lang, stopSpeaking]
  );

  const speak = useCallback(
    (text, messageId = null, overrideVoiceURI = null) => {
      const synth = getSpeechSynthesis();
      if (!synth) {
        setVoiceError(
          'Voice playback is not supported in this browser. Text responses are unaffected.'
        );
        return false;
      }

      const cleaned = cleanTextForSpeech(text);
      const chunks = splitIntoSpeechChunks(cleaned);
      if (chunks.length === 0) return false;

      // Cancel any previous utterance cleanly and track the latest request.
      const requestId = speakRequestIdRef.current + 1;
      speakRequestIdRef.current = requestId;
      clearSpeakTimer();

      const wasActive = synth.speaking || synth.pending;
      try {
        synth.cancel();
      } catch {
        // Ignore cancellation errors.
      }

      const resolveVoice = () => {
        const pool =
          voicesRef.current.length > 0
            ? voicesRef.current
            : getSortedEnglishVoices(synth.getVoices?.() || []);
        const targetURI = overrideVoiceURI ?? selectedVoiceURIRef.current;
        if (targetURI) {
          const match = pool.find((v) => v.voiceURI === targetURI);
          if (match) return match;
        }
        return pool[0] || null;
      };

      const speakChunkAt = (index) => {
        if (!isMountedRef.current || speakRequestIdRef.current !== requestId) return;

        if (index >= chunks.length) {
          setIsSpeaking(false);
          setSpeakingMessageId(null);
          return;
        }

        const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
        const preferredVoice = resolveVoice();
        if (preferredVoice) {
          utterance.voice = preferredVoice;
          utterance.lang = preferredVoice.lang || lang;
        } else {
          utterance.lang = lang;
        }

        // Slightly softer rate improves naturalness on browser voices.
        utterance.rate = 0.96;
        utterance.pitch = 1.0;

        utterance.onstart = () => {
          if (!isMountedRef.current || speakRequestIdRef.current !== requestId) return;
          setIsSpeaking(true);
          setSpeakingMessageId(messageId);
        };

        utterance.onend = () => {
          if (!isMountedRef.current || speakRequestIdRef.current !== requestId) return;
          if (index + 1 < chunks.length) {
            speakChunkAt(index + 1);
          } else {
            setIsSpeaking(false);
            setSpeakingMessageId(null);
          }
        };

        utterance.onerror = (event) => {
          if (!isMountedRef.current || speakRequestIdRef.current !== requestId) return;
          setIsSpeaking(false);
          setSpeakingMessageId(null);
          if (event?.error && event.error !== 'canceled' && event.error !== 'interrupted') {
            setVoiceError('Could not play voice response right now.');
          }
        };

        try {
          if (typeof synth.resume === 'function' && synth.paused) {
            synth.resume();
          }
          synth.speak(utterance);
        } catch {
          setIsSpeaking(false);
          setSpeakingMessageId(null);
          setVoiceError('Could not play voice response right now.');
        }
      };

      // Chrome can drop an utterance spoken synchronously right after cancel().
      if (wasActive) {
        speakTimerRef.current = setTimeout(() => speakChunkAt(0), 30);
      } else {
        speakChunkAt(0);
      }

      return true;
    },
    [lang]
  );

  const previewVoice = useCallback(
    (voiceURI) => {
      speak(
        "Hi, I'm Ravi's AI assistant. How can I help you learn about his experience today?",
        '__preview__',
        voiceURI
      );
    },
    [speak]
  );

  return {
    isSttSupported,
    isTtsSupported,
    isListening,
    isSpeaking,
    speakingMessageId,
    autoSpeak,
    availableVoices,
    selectedVoiceURI,
    voiceError,
    startListening,
    stopListening,
    speak,
    previewVoice,
    stopSpeaking,
    stopAllVoice,
    toggleAutoSpeak,
    setSelectedVoiceURI,
    clearVoiceError,
  };
}
