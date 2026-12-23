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
} from 'lucide-react';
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

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const abortControllerRef = useRef(null);
  const coldStartTimerRef = useRef(null);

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
    clearColdStartTimer();
    setIsGenerating(false);
    setInput('');
    setMessages([WELCOME_MESSAGE]);
    textareaRef.current?.focus();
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
                <button
                  type="button"
                  className="ai-chatbot-icon-btn"
                  onClick={handleClearChat}
                  disabled={!hasConversation && !isGenerating}
                  title="Clear conversation"
                  aria-label="Clear chat"
                >
                  <Trash2 size={14} />
                  <span>Clear</span>
                </button>
                <button
                  type="button"
                  className="ai-chatbot-icon-btn"
                  onClick={() => setIsOpen(false)}
                  title="Close chat"
                  aria-label="Close chat"
                >
                  <X size={16} />
                </button>
              </div>
            </header>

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

                    <div
                      className={`ai-chatbot-bubble ${
                        isUser
                          ? 'ai-chatbot-bubble-user'
                          : msg.isError
                            ? 'ai-chatbot-bubble-assistant ai-chatbot-bubble-error'
                            : 'ai-chatbot-bubble-assistant'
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

            {/* Composer */}
            <form className="ai-chatbot-composer" onSubmit={handleSubmit}>
              <div className="ai-chatbot-input-shell">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  className="ai-chatbot-textarea"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about Ravi's experience, skills, projects..."
                  aria-label="Ask a question about Ravi"
                  disabled={isGenerating}
                />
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
                <span>Powered by AI</span>
              </div>
            </form>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
