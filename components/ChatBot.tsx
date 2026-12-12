// components/ChatBot.tsx
"use client";

import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { VisualizerState } from '../types/visualizer';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  mode?: 'local' | 'ai';
}

interface ChatBotProps {
  code: string;
  currentState: VisualizerState;
  stepIndex: number;
  totalSteps: number;
}

function buildLocalExplanation(
  query: string,
  state: VisualizerState,
  stepIndex: number,
  totalSteps: number
): string {
  const q = query.toLowerCase();
  const stackTop =
    state.callStack.length > 0 ? state.callStack[state.callStack.length - 1] : null;
  const microNext = state.microtaskQueue[0] || null;
  const macroNext = state.macrotaskQueue[0] || null;

  if (q.includes('microtask') || q.includes('promise')) {
    return [
      `**Microtask Queue (Priority 1)**`,
      state.microtaskQueue.length > 0
        ? `Currently queued (${state.microtaskQueue.length}): **${state.microtaskQueue.join('**, **')}**.`
        : `The Microtask Queue is currently empty.`,
      `Microtasks (from \`Promise.then/catch/finally\`, \`queueMicrotask\`, and \`await\` continuations) always **drain completely** right after the Call Stack empties, before the Event Loop picks even one Macrotask.`,
    ].join('\n\n');
  }

  if (q.includes('timeout') || q.includes('macrotask') || q.includes('web api')) {
    return [
      `**Web APIs & Macrotask Queue (Priority 2)**`,
      state.webAPIs.length > 0
        ? `Active in Web APIs (${state.webAPIs.length}): **${state.webAPIs.map((w) => w.name).join('**, **')}**.`
        : `No pending timers or fetch requests in Web APIs right now.`,
      state.macrotaskQueue.length > 0
        ? `Ready in Macrotask Queue (${state.macrotaskQueue.length}): **${state.macrotaskQueue.join('**, **')}**.`
        : `Macrotask Queue is currently empty.`,
      `Timers (\`setTimeout\`, \`setInterval\`) and network callbacks start in **Web APIs**, move to the **Macrotask Queue** once ready, and execute **one per Event Loop tick** after all microtasks finish.`,
    ].join('\n\n');
  }

  if (q.includes('next') || q.includes('order')) {
    if (stackTop) {
      return `The Call Stack is not empty — **${stackTop}** is currently executing on line ${state.currentLine || 'N/A'}. The Event Loop waits until the Call Stack clears before pulling from any queue.`;
    }
    if (microNext) {
      return `The Call Stack is empty and **${microNext}** is at the front of the Microtask Queue, so it runs **next** (before any Macrotask).`;
    }
    if (macroNext) {
      return `Both the Call Stack and Microtask Queue are empty, so the Event Loop will pick **${macroNext}** from the Macrotask Queue next.`;
    }
    if (state.webAPIs.length > 0) {
      return `Queues are empty while Web APIs still hold **${state.webAPIs.map((w) => w.name).join(', ')}**. Once the earliest timer/request finishes, it moves to the Macrotask Queue.`;
    }
    return `All stacks, queues, and Web APIs are clear — execution has finished!`;
  }

  // Default: explain current frame in detail
  const parts: string[] = [
    `**Step ${stepIndex + 1} of ${Math.max(1, totalSteps)}** (Phase: **${state.phase || 'sync'}**${state.currentLine > 0 ? `, Line ${state.currentLine}` : ''})`,
  ];

  if (state.description) {
    parts.push(`Event: ${state.description}.`);
  }

  if (state.error) {
    parts.push(`Error detected: \`${state.error}\``);
  }

  parts.push(
    stackTop
      ? `• **Call Stack (${state.callStack.length})**: Executing **${stackTop}** at top of stack.`
      : `• **Call Stack**: Empty (idle).`
  );

  if (state.webAPIs.length > 0) {
    parts.push(
      `• **Web APIs (${state.webAPIs.length})**: Waiting on ${state.webAPIs.map((w) => `\`${w.name}\``).join(', ')}.`
    );
  }

  if (state.microtaskQueue.length > 0) {
    parts.push(
      `• **Microtask Queue (${state.microtaskQueue.length})**: Next up is \`${microNext}\`.`
    );
  }

  if (state.macrotaskQueue.length > 0) {
    parts.push(
      `• **Macrotask Queue (${state.macrotaskQueue.length})**: Waiting behind microtasks: \`${macroNext}\`.`
    );
  }

  if (state.consoleLogs.length > 0) {
    parts.push(`• **Console Output**: \`${state.consoleLogs.join(' -> ')}\``);
  }

  return parts.join('\n');
}

function subscribeGroqKey(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener('groq-key-updated', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('groq-key-updated', callback);
  };
}

function getGroqKeySnapshot(): string {
  try {
    return window.localStorage.getItem('groq_api_key') || '';
  } catch {
    return '';
  }
}

function getGroqKeyServerSnapshot(): string {
  return '';
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ChatBot({ code, currentState, stepIndex, totalSteps }: ChatBotProps) {
  const [isOpen, setIsOpen] = useState(false);
  const apiKey = useSyncExternalStore(
    subscribeGroqKey,
    getGroqKeySnapshot,
    getGroqKeyServerSnapshot
  );
  const [draftKey, setDraftKey] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'initial',
      sender: 'assistant',
      text: "Hi! I'm your **JS Runtime Assistant**. Ask me about the current Call Stack, Microtask/Macrotask queues, or what runs next — works offline instantly, or connect a Groq API key for full AI Q&A.",
      timestamp: '',
      mode: 'local',
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const msgSeqRef = useRef(0);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const handleSaveApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftKey.trim();
    try {
      if (cleaned) {
        window.localStorage.setItem('groq_api_key', cleaned);
      } else {
        window.localStorage.removeItem('groq_api_key');
      }
      window.dispatchEvent(new Event('groq-key-updated'));
    } catch {
      // Ignore storage errors
    }
    setShowSettings(false);
  };

  const handleClearApiKey = () => {
    try {
      window.localStorage.removeItem('groq_api_key');
      window.dispatchEvent(new Event('groq-key-updated'));
    } catch {
      // Ignore storage errors
    }
    setDraftKey('');
    setShowSettings(false);
  };

  const nextId = (prefix: string) => {
    msgSeqRef.current += 1;
    return `${prefix}_${msgSeqRef.current}`;
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isLoading) return;

    const userMsg: ChatMessage = {
      id: nextId('u'),
      sender: 'user',
      text: trimmed,
      timestamp: formatTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    // If no Groq API key is configured, use built-in deterministic runtime explainer
    if (!apiKey) {
      const localReply = buildLocalExplanation(trimmed, currentState, stepIndex, totalSteps);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId('a'),
          sender: 'assistant',
          text: localReply,
          timestamp: formatTime(),
          mode: 'local',
        },
      ]);
      return;
    }

    setIsLoading(true);

    const systemPrompt = `You are an expert AI Assistant specialized in JavaScript Runtime Architecture, the Event Loop, and V8 engine mechanics.
Help developers understand how JavaScript code runs step-by-step using the exact runtime state below.

[CURRENT CODE]:
\`\`\`javascript
${code}
\`\`\`

[CURRENT FRAME STATE (Step ${stepIndex + 1}/${totalSteps})]:
- Phase: ${currentState.phase || 'sync'}
- Step Description: ${currentState.description || 'N/A'}
- Focused Line: ${currentState.currentLine || 'None'}
- Call Stack (bottom -> top): ${currentState.callStack.length > 0 ? currentState.callStack.join(' -> ') : 'Empty (Idle)'}
- Web APIs: ${currentState.webAPIs.length > 0 ? JSON.stringify(currentState.webAPIs) : 'None'}
- Microtask Queue: ${currentState.microtaskQueue.length > 0 ? currentState.microtaskQueue.join(', ') : 'Empty'}
- Macrotask Queue: ${currentState.macrotaskQueue.length > 0 ? currentState.macrotaskQueue.join(', ') : 'Empty'}
- Console Outputs: ${currentState.consoleLogs.length > 0 ? JSON.stringify(currentState.consoleLogs) : 'No logs yet'}`;

    try {
      const historyPayload = messages
        .filter((m) => m.id !== 'initial')
        .slice(-8)
        .map((m) => ({
          role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
          content: m.text,
        }));

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [
            { role: 'system', content: systemPrompt },
            ...historyPayload,
            { role: 'user', content: trimmed },
          ],
          temperature: 0.4,
        }),
      });

      if (!response.ok) {
        const errorData = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(errorData?.error?.message || `HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const assistantText =
        data?.choices?.[0]?.message?.content || 'No response generated.';

      setMessages((prev) => [
        ...prev,
        {
          id: nextId('a'),
          sender: 'assistant',
          text: assistantText,
          timestamp: formatTime(),
          mode: 'ai',
        },
      ]);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Network error';
      const fallback = buildLocalExplanation(trimmed, currentState, stepIndex, totalSteps);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId('a'),
          sender: 'assistant',
          text: `Groq API unreachable (${errMsg}). Falling back to local analysis:\n\n${fallback}`,
          timestamp: formatTime(),
          mode: 'local',
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const renderInlineFormatting = (line: string) => {
    const tokens = line.split(/(\*\*.*?\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return (
          <strong key={i} className="text-teal-300 font-semibold">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return (
          <code
            key={i}
            className="bg-slate-950/90 text-amber-300 px-1 py-0.5 rounded font-mono text-[10px] border border-white/10"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return tok;
    });
  };

  const formatMessageText = (text: string) => {
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part, index) => {
      if (part.startsWith('```')) {
        const match = part.match(/```(\w*)\n?([\s\S]*?)```/);
        const codeText = match ? match[2] : part.slice(3, -3);
        return (
          <pre
            key={index}
            className="bg-slate-950 border border-white/10 text-slate-200 text-[10px] p-2.5 rounded-lg my-1.5 font-mono overflow-x-auto whitespace-pre"
          >
            <code>{codeText.trim()}</code>
          </pre>
        );
      }

      return (
        <div key={index} className="text-[11px] leading-relaxed space-y-1">
          {part.split('\n').map((line, lineIdx) => (
            <p key={lineIdx} className={line.trim() === '' ? 'h-1' : ''}>
              {renderInlineFormatting(line)}
            </p>
          ))}
        </div>
      );
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="fixed bottom-5 right-5 z-50 bg-gradient-to-r from-teal-500 to-sky-500 hover:from-teal-400 hover:to-sky-400 text-slate-950 font-bold px-4 py-3 rounded-full shadow-2xl shadow-teal-500/25 hover:scale-105 transition-all duration-200 cursor-pointer flex items-center gap-2 border border-white/20"
        title="Open JS Runtime Assistant"
      >
        {isOpen ? (
          <>
            <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor">
              <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
            </svg>
            <span className="text-xs">Close</span>
          </>
        ) : (
          <>
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3z" />
              <path d="M5 18l.9 2.1L8 21l-2.1.9L5 24l-.9-2.1L2 21l2.1-.9L5 18z" />
            </svg>
            <span className="text-xs">Runtime Explainer</span>
          </>
        )}
      </button>

      {isOpen && (
        <div className="animate-fade-slide-up fixed bottom-20 right-5 w-[380px] max-w-[calc(100vw-2.5rem)] h-[490px] z-50 bg-[#0b101b]/95 border border-white/12 backdrop-blur-xl rounded-2xl flex flex-col shadow-2xl shadow-black/70 overflow-hidden">
          <div className="bg-slate-950/80 border-b border-white/8 px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  apiKey ? 'bg-emerald-400' : 'bg-teal-400'
                }`}
              />
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-100">
                  Runtime Assistant
                </h4>
                <p className="text-[10px] font-mono text-slate-400">
                  {apiKey ? 'Groq Llama 3.3 Connected' : 'Built-in Local Step Explainer'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowSettings((prev) => {
                    if (!prev) setDraftKey(apiKey);
                    return !prev;
                  });
                }}
                className="text-[10px] font-mono px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 transition cursor-pointer"
                title="Optional Groq API Key"
              >
                {apiKey ? 'API Key ✓' : 'Add AI Key'}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-100 p-1 rounded-md hover:bg-white/5 transition cursor-pointer"
                aria-label="Close assistant"
              >
                <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor">
                  <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
              </button>
            </div>
          </div>

          {showSettings && (
            <div className="bg-slate-950 border-b border-white/10 p-3.5">
              <form onSubmit={handleSaveApiKey} className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-mono font-bold text-slate-300 uppercase tracking-wider">
                    Groq API Key (Optional)
                  </label>
                  {apiKey && (
                    <button
                      type="button"
                      onClick={handleClearApiKey}
                      className="text-[10px] text-rose-400 font-semibold hover:underline cursor-pointer"
                    >
                      Remove Key
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={draftKey}
                    onChange={(e) => setDraftKey(e.target.value)}
                    placeholder="gsk_..."
                    className="flex-1 bg-slate-900 border border-white/10 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-teal-500 font-mono"
                  />
                  <button
                    type="submit"
                    className="bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    Save
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  Without a key, the assistant uses built-in deterministic step analysis.
                </p>
              </form>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
            {messages.map((m) => {
              const isUser = m.sender === 'user';
              return (
                <div
                  key={m.id}
                  className={`flex flex-col max-w-[88%] ${
                    isUser ? 'self-end items-end' : 'self-start items-start'
                  }`}
                >
                  <div
                    className={`px-3 py-2.5 rounded-2xl text-slate-100 ${
                      isUser
                        ? 'bg-gradient-to-r from-teal-600 to-sky-600 rounded-br-sm border border-teal-400/30'
                        : 'bg-slate-900/90 rounded-bl-sm border border-white/10'
                    }`}
                  >
                    {formatMessageText(m.text)}
                  </div>
                  {(m.timestamp || m.mode) && (
                    <span className="text-[9px] text-slate-500 mt-1 font-mono px-1">
                      {m.mode === 'ai' ? 'AI · ' : m.mode === 'local' ? 'Local · ' : ''}
                      {m.timestamp}
                    </span>
                  )}
                </div>
              );
            })}

            {isLoading && (
              <div className="self-start bg-slate-900 border border-white/10 px-3.5 py-2.5 rounded-2xl rounded-bl-sm flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce" />
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce [animation-delay:120ms]" />
                <span className="w-1.5 h-1.5 bg-teal-400 rounded-full animate-bounce [animation-delay:240ms]" />
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="px-3 py-2 border-t border-white/8 bg-slate-950/50 flex gap-1.5 overflow-x-auto whitespace-nowrap">
            {[
              { label: 'Explain Step', prompt: 'Explain the current execution step.' },
              { label: 'What Runs Next?', prompt: 'What will run next and in what order?' },
              { label: 'Why Microtasks?', prompt: 'Explain how microtasks work here.' },
              { label: 'Explain Timers', prompt: 'Explain Web APIs and setTimeout macrotasks.' },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isLoading}
                onClick={() => sendMessage(chip.prompt)}
                className="text-[10px] font-mono bg-white/5 hover:bg-teal-500/15 border border-white/10 hover:border-teal-500/35 text-slate-300 hover:text-teal-200 px-2.5 py-1 rounded-full transition cursor-pointer disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleFormSubmit}
            className="p-3 border-t border-white/8 bg-slate-950/80 flex gap-2 flex-shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about current step, stack, or queues..."
              disabled={isLoading}
              className="flex-1 bg-slate-900 border border-white/10 text-slate-100 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-teal-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              className="bg-teal-500 hover:bg-teal-400 disabled:opacity-30 text-slate-950 font-bold text-xs px-3.5 rounded-xl transition cursor-pointer flex-shrink-0"
            >
              Ask
            </button>
          </form>
        </div>
      )}
    </>
  );
}
