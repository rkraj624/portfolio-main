import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot,
  Sparkles,
  Send,
  X,
  Trash2,
  RotateCcw,
  MessageSquareText,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  AudioLines,
  ChevronDown,
  Check,
} from 'lucide-react';
import useVoiceAssistant from '../hooks/useVoiceAssistant';
import './AIChatbot.css';

const API_BASE_URL = (
  import.meta.env.VITE_AI_API_URL || 'https://ai-candidate-assistant.onrender.com'
)
  .trim()
  .replace(/\/+$/, '');

const CHAT_ENDPOINT = `${API_BASE_URL}/chat`;

const WELCOME_MESSAGE = {
  id: 'welcome',
  role: 'assistant',
  isWelcome: true,
  content:
    "Hi! I'm Ravi's AI representative. Ask me anything about his professional experience, technical skills, projects, education, or achievements.",
};

const QUICK_PROMPTS = [
  'Tell me about Ravi’s experience',
  'What are his core technical skills?',
  'Highlight his key projects',
  'What is his education background?',
  'Share his top achievements',
];

function createMessageId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Safe inline bold parser (**text**) without dangerouslySetInnerHTML.
function renderInlineFormatting(text, keyPrefix) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={`${keyPrefix}-b-${idx}`}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

// Lightweight plain-text formatter supporting paragraphs and bullet lines.
function MessageContent({ content, isStreaming }) {
  const lines = content.split('\n');
  const blocks = [];
  let listItems = [];

  const flushList = (key) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`list-${key}`} className="ai-chatbot-list">
          {listItems.map((item, idx) => (
            <li key={`li-${key}-${idx}`}>
              {renderInlineFormatting(item, `li-${key}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (/^[-*•]\s+/.test(trimmed)) {
      listItems.push(trimmed.replace(/^[-*•]\s+/, ''));
      return;
    }

    flushList(idx);
    if (!trimmed) {
      return;
    }

    blocks.push(
      <p key={`p-${idx}`} className="ai-chatbot-paragraph">
        {renderInlineFormatting(trimmed, `p-${idx}`)}
      </p>
    );
  });

  flushList('end');

  if (blocks.length === 0) {
    return isStreaming ? <span className="ai-chatbot-cursor" aria-hidden="true" /> : null;
  }

  return (
    <>
      {blocks}
      {isStreaming && <span className="ai-chatbot-cursor" aria-hidden="true" />}
    </>
  );
}

export default function AIChatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showColdStartHint, setShowColdStartHint] = useState(false);
  const [showVoiceMenu, setShowVoiceMenu] = useState(false);
  const [isVoiceDropdownOpen, setIsVoiceDropdownOpen] = useState(false);

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const voiceDropdownRef = useRef(null);
  const abortControllerRef = useRef(null);
  const coldStartTimerRef = useRef(null);
  const isOpenRef = useRef(isOpen);
  const autoSpeakRef = useRef(true);

  const {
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
  } = useVoiceAssistant({ lang: 'en-US' });

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  const scrollToBottom = useCallback((behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom(messages.length <= 2 ? 'auto' : 'smooth');
    }
  }, [messages, isOpen, scrollToBottom]);

  useEffect(() => {
    if (isOpen) {
      const focusTimer = setTimeout(() => {
        textareaRef.current?.focus();
      }, 180);
      return () => clearTimeout(focusTimer);
    }
  }, [isOpen]);

  // Close voice dropdown on outside click or Escape key.
  useEffect(() => {
    if (!isVoiceDropdownOpen) return;

    const handleOutsideClick = (event) => {
      if (voiceDropdownRef.current && !voiceDropdownRef.current.contains(event.target)) {
        setIsVoiceDropdownOpen(false);
      }
    };

    const handleEsc = (event) => {
      if (event.key === 'Escape') {
        setIsVoiceDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isVoiceDropdownOpen]);

  // Cancel any in-flight stream and timers on unmount.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (coldStartTimerRef.current) clearTimeout(coldStartTimerRef.current);
    };
  }, []);

  // Auto-resize composer textarea up to CSS max-height.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [input]);

  const clearColdStartTimer = () => {
    if (coldStartTimerRef.current) {
      clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = null;
    }
    setShowColdStartHint(false);
  };

  const buildHistory = (messageList) =>
    messageList
      .filter((msg) => !msg.isWelcome && !msg.isError && msg.content.trim().length > 0)
      .map(({ role, content }) => ({ role, content }));

  const sendQuestion = async (rawQuestion, baseMessages = messages) => {
    const question = rawQuestion.trim();
    if (!question || isGenerating) return;

    if (isListening) {
      stopListening();
    }
    stopSpeaking();
    clearVoiceError();

    const history = buildHistory(baseMessages);
    const userMessage = {
      id: createMessageId('user'),
      role: 'user',
      content: question,
    };
    const assistantMessageId = createMessageId('assistant');
    const placeholderMessage = {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      isStreaming: true,
    };

    setMessages([...baseMessages, userMessage, placeholderMessage]);
    setInput('');
    setIsGenerating(true);
    clearColdStartTimer();

    coldStartTimerRef.current = setTimeout(() => {
      setShowColdStartHint(true);
    }, 4500);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch(CHAT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      let accumulated = '';

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          if (!chunk) continue;

          clearColdStartTimer();
          accumulated += chunk;

          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === assistantMessageId
                ? { ...msg, content: accumulated, isStreaming: true }
                : msg
            )
          );
        }

        // Flush any remaining bytes from the UTF-8 decoder.
        const trailing = decoder.decode();
        if (trailing) {
          accumulated += trailing;
        }
      } else {
        accumulated = await response.text();
      }

      clearColdStartTimer();

      const finalText = accumulated.trim();
      if (!finalText) {
        throw new Error('Empty response received from assistant.');
      }

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessageId
            ? { ...msg, content: finalText, isStreaming: false }
            : msg
        )
      );

      // Speak only the completed response, and only while the chat window is open.
      if (isTtsSupported && autoSpeakRef.current && isOpenRef.current) {
        speak(finalText, assistantMessageId);
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return;
      }

      clearColdStartTimer();
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessageId
            ? {
                ...msg,
                isStreaming: false,
                isError: true,
                retryQuestion: question,
                content:
                  "Sorry, I couldn't reach Ravi's AI assistant right now. The service may be waking up or temporarily unavailable. Please try again in a moment.",
              }
            : msg
        )
      );
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      clearColdStartTimer();
      setIsGenerating(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isGenerating && input.trim()) {
        sendQuestion(input);
      }
    }
  };

  const handleRetry = (failedMsgId, retryQuestion) => {
    if (isGenerating || !retryQuestion) return;
    // Remove the failed turn and its preceding user message before re-sending cleanly.
    const failedIdx = messages.findIndex((msg) => msg.id === failedMsgId);
    const cleaned =
      failedIdx > 0 && messages[failedIdx - 1].role === 'user'
        ? messages.slice(0, failedIdx - 1)
        : messages.filter((msg) => msg.id !== failedMsgId);
    sendQuestion(retryQuestion, cleaned);
  };

  const handleClearChat = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    stopAllVoice();
    clearVoiceError();
    clearColdStartTimer();
    setIsGenerating(false);
    setInput('');
    setMessages([WELCOME_MESSAGE]);
    textareaRef.current?.focus();
  };

  const handleCloseChat = () => {
    stopAllVoice();
    clearVoiceError();
    setIsVoiceDropdownOpen(false);
    setShowVoiceMenu(false);
    setIsOpen(false);
  };

  const activeVoice =
    (selectedVoiceURI && availableVoices.find((v) => v.voiceURI === selectedVoiceURI)) ||
    availableVoices[0] ||
    null;

  const activeVoiceURI = activeVoice?.voiceURI || '';

  const handleMicToggle = () => {
    if (isGenerating) return;
    if (isListening) {
      stopListening();
      return;
    }
    startListening({
      initialText: input,
      onTranscriptChange: (transcript) => {
        setInput(transcript);
      },
    });
  };

  const handleMessageSpeakToggle = (msg) => {
    if (!msg?.content) return;
    if (isSpeaking && speakingMessageId === msg.id) {
      stopSpeaking();
      return;
    }
    speak(msg.content, msg.id);
  };

  const hasConversation = messages.some((msg) => !msg.isWelcome);

  return (
    <div className="ai-chatbot-root">
      <AnimatePresence mode="wait">
        {!isOpen && (
          <motion.button
            key="ai-launcher"
            type="button"
            onClick={() => setIsOpen(true)}
            className="ai-chatbot-launcher"
            aria-label="Open Ravi's AI Candidate Assistant"
            aria-expanded={isOpen}
            initial={{ opacity: 0, scale: 0.85, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 12 }}
            whileHover={{ scale: 1.04, y: -2 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 26 }}
          >
            <span className="ai-chatbot-launcher-icon">
              <MessageSquareText size={16} />
              <span className="ai-chatbot-status-dot" aria-hidden="true" />
            </span>
            <span>Ask Ravi&apos;s AI</span>
          </motion.button>
        )}

        {isOpen && (
          <motion.section
            key="ai-window"
            className="ai-chatbot-window"
            role="dialog"
            aria-label="Ravi's AI Candidate Assistant"
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 18 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          >
            {/* Header */}
            <header className="ai-chatbot-header">
              <div className="ai-chatbot-header-identity">
                <div className="ai-chatbot-avatar" aria-hidden="true">
                  <Bot size={20} />
                </div>
                <div className="ai-chatbot-title-group">
                  <div className="ai-chatbot-title">Ravi&apos;s AI Assistant</div>
                  <div className="ai-chatbot-subtitle">
                    <span className="ai-chatbot-online-indicator" aria-hidden="true" />
                    <span>AI representative &bull; Instant Q&amp;A</span>
                  </div>
                </div>
              </div>

              <div className="ai-chatbot-header-actions">
                {isTtsSupported && availableVoices.length > 0 && (
                  <button
                    type="button"
                    className={`ai-chatbot-icon-btn ${
                      showVoiceMenu ? 'ai-chatbot-icon-btn-active' : ''
                    }`}
                    onClick={() => {
                      setIsVoiceDropdownOpen(false);
                      setShowVoiceMenu((prev) => !prev);
                    }}
                    aria-expanded={showVoiceMenu}
                    title="Choose assistant voice"
                    aria-label="Choose assistant voice"
                  >
                    <AudioLines size={15} />
                  </button>
                )}
                {isTtsSupported && (
                  <button
                    type="button"
                    className={`ai-chatbot-icon-btn ${
                      autoSpeak ? 'ai-chatbot-icon-btn-active' : ''
                    }`}
                    onClick={toggleAutoSpeak}
                    aria-pressed={autoSpeak}
                    title={
                      autoSpeak
                        ? 'Auto-speak replies is ON (click to disable)'
                        : 'Auto-speak replies is OFF (click to enable)'
                    }
                    aria-label={
                      autoSpeak ? 'Disable automatic voice output' : 'Enable automatic voice output'
                    }
                  >
                    {autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
                  </button>
                )}
                <button
                  type="button"
                  className="ai-chatbot-icon-btn"
                  onClick={handleClearChat}
                  disabled={!hasConversation && !isGenerating}
                  title="Clear conversation"
                  aria-label="Clear chat"
                >
                  <Trash2 size={14} />
                </button>
                <button
                  type="button"
                  className="ai-chatbot-icon-btn"
                  onClick={handleCloseChat}
                  title="Close chat"
                  aria-label="Close chat"
                >
                  <X size={16} />
                </button>
              </div>
            </header>

            {/* Compact Voice Selector Dropdown */}
            <AnimatePresence initial={false}>
              {showVoiceMenu && isTtsSupported && availableVoices.length > 0 && (
                <motion.div
                  key="ai-voice-menu"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className="ai-chatbot-voice-menu"
                >
                  <div className="ai-chatbot-voice-menu-row">
                    <span className="ai-chatbot-voice-label" id="ai-voice-label">
                      Voice
                    </span>

                    <div className="ai-chatbot-dropdown" ref={voiceDropdownRef}>
                      <button
                        type="button"
                        className={`ai-chatbot-dropdown-trigger ${
                          isVoiceDropdownOpen ? 'ai-chatbot-dropdown-trigger-open' : ''
                        }`}
                        aria-haspopup="listbox"
                        aria-expanded={isVoiceDropdownOpen}
                        aria-labelledby="ai-voice-label"
                        onClick={() => setIsVoiceDropdownOpen((prev) => !prev)}
                      >
                        <span className="ai-chatbot-dropdown-trigger-text">
                          {activeVoice ? activeVoice.name : 'Select a voice'}
                        </span>
                        {activeVoice?.lang && (
                          <span className="ai-chatbot-voice-lang">{activeVoice.lang}</span>
                        )}
                        <ChevronDown
                          size={14}
                          className={`ai-chatbot-dropdown-chevron ${
                            isVoiceDropdownOpen ? 'ai-chatbot-dropdown-chevron-open' : ''
                          }`}
                        />
                      </button>

                      <AnimatePresence>
                        {isVoiceDropdownOpen && (
                          <motion.ul
                            role="listbox"
                            aria-labelledby="ai-voice-label"
                            className="ai-chatbot-dropdown-list"
                            initial={{ opacity: 0, y: -4, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -4, scale: 0.98 }}
                            transition={{ duration: 0.14, ease: 'easeOut' }}
                          >
                            {availableVoices.slice(0, 12).map((voice) => {
                              const isSelected = voice.voiceURI === activeVoiceURI;
                              return (
                                <li
                                  key={voice.voiceURI}
                                  role="option"
                                  aria-selected={isSelected}
                                >
                                  <button
                                    type="button"
                                    className={`ai-chatbot-dropdown-option ${
                                      isSelected ? 'ai-chatbot-dropdown-option-selected' : ''
                                    }`}
                                    onClick={() => {
                                      setSelectedVoiceURI(voice.voiceURI);
                                      setIsVoiceDropdownOpen(false);
                                    }}
                                  >
                                    <span className="ai-chatbot-dropdown-option-name">
                                      {voice.name}
                                    </span>
                                    <span className="ai-chatbot-dropdown-option-meta">
                                      <span className="ai-chatbot-voice-lang">{voice.lang}</span>
                                      {isSelected && (
                                        <Check size={13} className="ai-chatbot-dropdown-check" />
                                      )}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                          </motion.ul>
                        )}
                      </AnimatePresence>
                    </div>

                    <button
                      type="button"
                      className="ai-chatbot-voice-preview-btn"
                      onClick={() => previewVoice(activeVoiceURI)}
                    >
                      Test
                    </button>
                  </div>
                  <p className="ai-chatbot-voice-tip">
                    Tip: Microsoft Edge&apos;s &ldquo;Online (Natural)&rdquo; voices sound most human. On macOS, download Enhanced/Premium voices in System Settings &rarr; Spoken Content.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Message list */}
            <div className="ai-chatbot-messages" role="log" aria-live="polite">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const showTyping = msg.isStreaming && !msg.content;

                return (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    className={`ai-chatbot-row ${
                      isUser ? 'ai-chatbot-row-user' : 'ai-chatbot-row-assistant'
                    }`}
                  >
                    {!isUser && (
                      <div className="ai-chatbot-msg-avatar" aria-hidden="true">
                        <Sparkles size={13} />
                      </div>
                    )}

                    <div className="ai-chatbot-bubble-wrap">
                      <div
                        className={`ai-chatbot-bubble ${
                          isUser
                            ? 'ai-chatbot-bubble-user'
                            : msg.isError
                              ? 'ai-chatbot-bubble-assistant ai-chatbot-bubble-error'
                              : 'ai-chatbot-bubble-assistant'
                        } ${
                          !isUser && isSpeaking && speakingMessageId === msg.id
                            ? 'ai-chatbot-bubble-speaking'
                            : ''
                        }`}
                      >
                        {isUser ? (
                          msg.content
                        ) : showTyping ? (
                          <>
                            <div className="ai-chatbot-typing" aria-label="Assistant is typing">
                              <span className="ai-chatbot-typing-dot" />
                              <span className="ai-chatbot-typing-dot" />
                              <span className="ai-chatbot-typing-dot" />
                            </div>
                            {showColdStartHint && (
                              <span className="ai-chatbot-cold-hint">
                                Waking up the AI server, hang tight...
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <MessageContent
                              content={msg.content}
                              isStreaming={Boolean(msg.isStreaming)}
                            />
                            {msg.isError && msg.retryQuestion && (
                              <button
                                type="button"
                                className="ai-chatbot-retry-btn"
                                onClick={() => handleRetry(msg.id, msg.retryQuestion)}
                              >
                                <RotateCcw size={12} />
                                <span>Retry</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      {!isUser && !msg.isStreaming && !msg.isError && isTtsSupported && (
                        <div className="ai-chatbot-msg-actions">
                          {isSpeaking && speakingMessageId === msg.id ? (
                            <button
                              type="button"
                              className="ai-chatbot-speak-btn ai-chatbot-speak-btn-active"
                              onClick={stopSpeaking}
                              aria-label="Stop speaking this response"
                              title="Stop speaking"
                            >
                              <span className="ai-chatbot-eq" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                              </span>
                              <Square size={10} fill="currentColor" />
                              <span>Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="ai-chatbot-speak-btn"
                              onClick={() => handleMessageSpeakToggle(msg)}
                              aria-label="Read response aloud"
                              title="Listen to this response"
                            >
                              <Volume2 size={12} />
                              <span>Listen</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              })}

              {!hasConversation && (
                <div className="ai-chatbot-suggestions" aria-label="Suggested questions">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="ai-chatbot-chip"
                      disabled={isGenerating}
                      onClick={() => sendQuestion(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Voice / Processing / Error status strip */}
            <AnimatePresence initial={false}>
              {(isListening || isGenerating || isSpeaking) && (
                <motion.div
                  key="ai-state-banner"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className={`ai-chatbot-state-banner ${
                    isListening
                      ? 'ai-chatbot-state-listening'
                      : isSpeaking
                        ? 'ai-chatbot-state-speaking'
                        : 'ai-chatbot-state-processing'
                  }`}
                  role="status"
                  aria-live="polite"
                >
                  <div className="ai-chatbot-state-label">
                    {isListening ? (
                      <>
                        <span className="ai-chatbot-listening-dot" aria-hidden="true" />
                        <span>Listening (English)&hellip; edit or send when ready</span>
                      </>
                    ) : isSpeaking ? (
                      <>
                        <span className="ai-chatbot-eq" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        <span>Speaking response&hellip;</span>
                      </>
                    ) : (
                      <>
                        <span className="ai-chatbot-processing-dot" aria-hidden="true" />
                        <span>Processing response&hellip;</span>
                      </>
                    )}
                  </div>

                  {isListening && (
                    <button
                      type="button"
                      className="ai-chatbot-state-action ai-chatbot-state-action-listening"
                      onClick={stopListening}
                    >
                      <Square size={10} fill="currentColor" />
                      <span>Stop</span>
                    </button>
                  )}

                  {isSpeaking && (
                    <button
                      type="button"
                      className="ai-chatbot-state-action ai-chatbot-state-action-speaking"
                      onClick={stopSpeaking}
                    >
                      <Square size={10} fill="currentColor" />
                      <span>Stop Speaking</span>
                    </button>
                  )}
                </motion.div>
              )}

              {voiceError && (
                <motion.div
                  key="ai-voice-error"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="ai-chatbot-voice-error"
                  role="alert"
                >
                  <span>{voiceError}</span>
                  <button
                    type="button"
                    className="ai-chatbot-voice-error-dismiss"
                    onClick={clearVoiceError}
                    aria-label="Dismiss voice notice"
                  >
                    <X size={13} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Composer */}
            <form className="ai-chatbot-composer" onSubmit={handleSubmit}>
              <div
                className={`ai-chatbot-input-shell ${
                  isListening ? 'ai-chatbot-input-shell-listening' : ''
                }`}
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  className="ai-chatbot-textarea"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    isListening
                      ? 'Listening... speak your question'
                      : "Ask about Ravi's experience, skills, projects..."
                  }
                  aria-label="Ask a question about Ravi"
                  disabled={isGenerating}
                />
                <button
                  type="button"
                  className={`ai-chatbot-mic-btn ${
                    isListening ? 'ai-chatbot-mic-btn-listening' : ''
                  } ${!isSttSupported ? 'ai-chatbot-mic-btn-unsupported' : ''}`}
                  onClick={handleMicToggle}
                  disabled={isGenerating}
                  aria-pressed={isListening}
                  aria-disabled={!isSttSupported}
                  aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                  title={
                    !isSttSupported
                      ? 'Voice input unavailable in this browser'
                      : isListening
                        ? 'Stop listening'
                        : 'Speak your question (English)'
                  }
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
                <button
                  type="submit"
                  className="ai-chatbot-send-btn"
                  disabled={isGenerating || !input.trim()}
                  aria-label="Send message"
                  title="Send message"
                >
                  <Send size={15} />
                </button>
              </div>
              <div className="ai-chatbot-footer-note">
                <span>
                  <kbd className="ai-chatbot-kbd">Enter</kbd> send &middot;{' '}
                  <kbd className="ai-chatbot-kbd">Shift+Enter</kbd> new line
                </span>
                <span>{isSttSupported || isTtsSupported ? 'Voice + Text' : 'Powered by AI'}</span>
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
