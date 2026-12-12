// app/page.tsx
"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import Editor, { OnMount } from '@monaco-editor/react';
import { DynamicInterpreter } from '../utils/interpreter';
import { VisualizerState } from '../types/visualizer';
import CallStack from '../components/CallStack';
import QueueBox from '../components/QueueBox';
import WebApiBox from '../components/WebApiBox';
import EventLoopRing from '../components/EventLoopRing';
import TemplateSelector, { TEMPLATES } from '../components/TemplateSelector';
import ChatBot from '../components/ChatBot';

type MonacoEditorInstance = Parameters<OnMount>[0];
type MonacoNamespace = Parameters<OnMount>[1];

const EMPTY_STATE: VisualizerState = {
  callStack: [],
  webAPIs: [],
  microtaskQueue: [],
  macrotaskQueue: [],
  consoleLogs: [],
  consoleEntries: [],
  currentLine: 0,
  phase: 'idle',
  description: 'Ready to compile and step through JavaScript execution',
  error: null,
};

const SPEED_OPTIONS = [
  { label: '0.5x', ms: 1600 },
  { label: '1x', ms: 900 },
  { label: '2x', ms: 450 },
  { label: '4x', ms: 220 },
];

export default function Home() {
  const [code, setCode] = useState(TEMPLATES[0].code);
  const [compiledCode, setCompiledCode] = useState(TEMPLATES[0].code);
  const [currentTemplateId, setCurrentTemplateId] = useState(TEMPLATES[0].id);
  const [timeline, setTimeline] = useState<VisualizerState[]>(() =>
    new DynamicInterpreter(TEMPLATES[0].code).generateSteps()
  );
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(900);
  const [isEditorMounted, setIsEditorMounted] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);

  const editorRef = useRef<MonacoEditorInstance | null>(null);
  const monacoRef = useRef<MonacoNamespace | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const codeRef = useRef(code);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  const safeStepIndex = timeline.length > 0 ? Math.min(stepIndex, timeline.length - 1) : 0;
  const currentState = timeline[safeStepIndex] || EMPTY_STATE;
  const isDirty = code !== compiledCode;

  const handleRunInterpreter = useCallback(
    (sourceCode: string = code) => {
      const interpreter = new DynamicInterpreter(sourceCode);
      const steps = interpreter.generateSteps();
      setCompiledCode(sourceCode);
      setTimeline(steps);
      setStepIndex(0);
      setIsPlaying(false);
    },
    [code]
  );

  const handleTemplateSelect = (newCode: string) => {
    setCode(newCode);
    handleRunInterpreter(newCode);
  };

  const handleResetTemplate = () => {
    const template = TEMPLATES.find((t) => t.id === currentTemplateId) || TEMPLATES[0];
    setCode(template.code);
    handleRunInterpreter(template.code);
  };

  const handleTogglePlay = useCallback(() => {
    if (timeline.length <= 1) return;
    setIsPlaying((prev) => {
      if (!prev && safeStepIndex >= timeline.length - 1) {
        setStepIndex(0);
      }
      return !prev;
    });
  }, [timeline.length, safeStepIndex]);

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Bind Ctrl/Cmd + Enter inside Monaco to compile & run
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      const latestCode = editor.getValue();
      handleRunInterpreter(latestCode);
    });

    setIsEditorMounted(true);
  };

  // Sync Monaco line highlight whenever step or editor readiness changes
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !isEditorMounted) return;

    const line = !isDirty ? currentState.currentLine : 0;
    if (line > 0) {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
        {
          range: new monaco.Range(line, 1, line, 1),
          options: {
            isWholeLine: true,
            className: 'active-execution-line',
            glyphMarginClassName: 'active-execution-glyph',
          },
        },
      ]);
      editor.revealLineInCenterIfOutsideViewport(line);
    } else {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
    }
  }, [currentState.currentLine, safeStepIndex, isEditorMounted, isDirty]);

  // Autoplay interval
  useEffect(() => {
    if (!isPlaying || timeline.length === 0) return;

    const interval = setInterval(() => {
      setStepIndex((prev) => {
        if (prev < timeline.length - 1) {
          return prev + 1;
        }
        setIsPlaying(false);
        return prev;
      });
    }, playSpeed);

    return () => clearInterval(interval);
  }, [isPlaying, timeline.length, playSpeed]);

  // Global keyboard shortcuts (outside editor & text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunInterpreter(codeRef.current);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.closest('.monaco-editor') !== null);

      if (isTyping) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setStepIndex((prev) => Math.min(timeline.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setStepIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        setStepIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIsPlaying(false);
        setStepIndex(Math.max(0, timeline.length - 1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRunInterpreter, handleTogglePlay, timeline.length]);

  const handleEditorChange = (val: string | undefined) => {
    setCode(val || '');
    setIsPlaying(false);
  };

  const handleCopyLogs = async () => {
    if (currentState.consoleLogs.length === 0) return;
    try {
      await navigator.clipboard.writeText(currentState.consoleLogs.join('\n'));
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const consoleEntries =
    currentState.consoleEntries && currentState.consoleEntries.length > 0
      ? currentState.consoleEntries
      : currentState.consoleLogs.map((message) => ({
          type: 'log' as const,
          message,
          line: 0,
        }));

  const progressPct =
    timeline.length > 1 ? Math.round((safeStepIndex / (timeline.length - 1)) * 100) : 0;

  return (
    <main className="bg-observatory-grid flex flex-col min-h-screen lg:h-screen lg:overflow-hidden text-slate-100 p-4 lg:p-5 gap-4">
      {/* TOP NAVIGATION & COMMAND HEADER */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 pb-3 border-b border-white/10 flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-400/20 via-sky-500/20 to-purple-500/20 border border-teal-400/35 flex items-center justify-center shadow-lg shadow-teal-950/30">
            <span className="font-mono font-extrabold text-sm bg-gradient-to-r from-teal-300 to-sky-400 bg-clip-text text-transparent">
              JS
            </span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-50">
                Runtime Observatory
              </h1>
              <span className="hidden sm:inline-flex items-center text-[10px] font-mono px-2 py-0.5 rounded-full bg-teal-500/10 text-teal-300 border border-teal-500/25">
                Event Loop · AST Tracer
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">
              Inspect Call Stack, Web APIs, Microtasks, Macrotasks, Promises &amp; async/await
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-end">
          <TemplateSelector
            onSelect={handleTemplateSelect}
            currentTemplateId={currentTemplateId}
            setCurrentTemplateId={setCurrentTemplateId}
          />

          <button
            type="button"
            onClick={handleResetTemplate}
            className="bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 font-medium text-xs px-3 py-2.5 rounded-xl transition cursor-pointer"
            title="Reset code to selected preset"
          >
            Reset
          </button>

          <button
            type="button"
            onClick={() => handleRunInterpreter(code)}
            className="bg-gradient-to-r from-teal-500 to-sky-500 hover:from-teal-400 hover:to-sky-400 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-xl transition-all shadow-lg shadow-teal-500/20 flex items-center gap-2 cursor-pointer"
            title="Compile & Trace (Ctrl+Enter)"
          >
            <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="currentColor">
              <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
            </svg>
            <span>{isDirty ? 'Recompile & Run' : 'Compile & Run'}</span>
            <kbd className="hidden sm:inline-block text-[9px] font-mono bg-slate-950/20 px-1.5 py-0.5 rounded">
              Ctrl+↵
            </kbd>
          </button>
        </div>
      </header>

      {/* MAIN TWO-PANE WORKBENCH */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0">
        {/* LEFT PANE: SOURCE EDITOR & CONSOLE OUTPUT */}
        <section className="w-full lg:w-[44%] flex flex-col gap-3.5 min-h-[500px] lg:min-h-0">
          {/* Code Editor Card */}
          <div className="flex-1 flex flex-col rounded-2xl border border-white/10 bg-[#0b101b]/95 shadow-2xl overflow-hidden min-h-[280px]">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/8 bg-slate-950/60 flex-shrink-0">
              <div className="flex items-center gap-2">
                <div className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/70" />
                </div>
                <span className="text-[11px] font-mono text-slate-300 ml-1">script.js</span>
              </div>

              <div className="flex items-center gap-2">
                {isDirty ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Modified · Recompile to trace
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                    Synced · {timeline.length} frames
                  </span>
                )}
              </div>
            </div>

            {currentState.error && !isDirty && (
              <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/25 text-red-300 text-xs font-mono flex items-center gap-2 flex-shrink-0">
                <span className="font-bold uppercase text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/30">
                  Error
                </span>
                <span className="truncate">{currentState.error}</span>
              </div>
            )}

            <div className="flex-1 min-h-0">
              <Editor
                height="100%"
                theme="vs-dark"
                defaultLanguage="javascript"
                value={code}
                loading={
                  <div className="h-full w-full flex items-center justify-center bg-[#0b101b] text-slate-400 font-mono text-xs gap-2">
                    <span className="w-2 h-2 rounded-full bg-teal-400 animate-ping" />
                    <span>Loading Monaco Editor...</span>
                  </div>
                }
                options={{
                  fontSize: 13,
                  lineHeight: 20,
                  fontFamily:
                    '"JetBrains Mono", "Cascadia Code", "Fira Code", ui-monospace, monospace',
                  minimap: { enabled: false },
                  wordWrap: 'on',
                  lineNumbers: 'on',
                  glyphMargin: true,
                  padding: { top: 12, bottom: 12 },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  renderLineHighlight: 'none',
                }}
                onMount={handleEditorDidMount}
                onChange={handleEditorChange}
              />
            </div>
          </div>

          {/* Console Output Card */}
          <div className="h-44 lg:h-48 bg-[#0b101b]/95 border border-white/10 rounded-2xl p-3.5 font-mono text-xs flex flex-col shadow-xl flex-shrink-0">
            <div className="flex justify-between items-center border-b border-white/8 pb-2 mb-2 flex-shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-teal-400 font-bold">&gt;_</span>
                <span className="text-[11px] text-slate-300 font-bold uppercase tracking-wider">
                  Console Output
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 bg-white/5 px-2 py-0.5 rounded-full border border-white/8">
                  {consoleEntries.length} {consoleEntries.length === 1 ? 'entry' : 'entries'}
                </span>
                {consoleEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyLogs}
                    className="text-[10px] text-slate-400 hover:text-teal-300 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/8 transition cursor-pointer"
                  >
                    {copiedLogs ? 'Copied ✓' : 'Copy'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {consoleEntries.map((entry, idx) => {
                const badgeStyle =
                  entry.type === 'error'
                    ? 'text-red-300 border-red-500/40 bg-red-500/5'
                    : entry.type === 'warn'
                      ? 'text-amber-300 border-amber-500/40 bg-amber-500/5'
                      : entry.type === 'info'
                        ? 'text-sky-300 border-sky-500/40 bg-sky-500/5'
                        : 'text-teal-300 border-teal-500/30 bg-white/[0.02]';

                return (
                  <div
                    key={`${idx}-${entry.message}`}
                    className={`flex items-start justify-between gap-2 border-l-2 pl-2.5 pr-2 py-1 rounded-r-md ${badgeStyle}`}
                  >
                    <div className="min-w-0 break-words">
                      <span className="text-slate-500 mr-2 select-none">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span>{entry.message}</span>
                    </div>
                    {entry.line > 0 && (
                      <span className="text-[9px] text-slate-500 flex-shrink-0 pt-0.5">
                        L{entry.line}
                      </span>
                    )}
                  </div>
                );
              })}

              {consoleEntries.length === 0 && (
                <div className="text-slate-500 italic py-4 text-center text-[11px]">
                  No console output at this step yet — advance frames to watch logs stream in.
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT PANE: EVENT LOOP ENGINE, PLAYBACK DECK & RUNTIME QUEUES */}
        <section className="w-full lg:w-[56%] flex flex-col gap-3.5 min-h-0">
          {/* Live Event Loop Core & Narration */}
          <EventLoopRing
            state={currentState}
            stepIndex={safeStepIndex}
            totalSteps={timeline.length}
            isPlaying={isPlaying}
          />

          {/* Playback & Timeline Scrubber Deck */}
          <div className="bg-[#0c111d]/90 border border-white/10 rounded-2xl px-4 py-3 flex flex-col gap-2.5 shadow-lg backdrop-blur-md flex-shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Play & Speed Pills */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={timeline.length <= 1}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-30 ${
                    isPlaying
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                  }`}
                  title="Play / Pause (Space)"
                >
                  {isPlaying ? (
                    <>
                      <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="currentColor">
                        <path d="M5.75 3a.75.75 0 00-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 00.75-.75V3.75A.75.75 0 007.25 3h-1.5zm7 0a.75.75 0 00-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 00.75-.75V3.75a.75.75 0 00-.75-.75h-1.5z" />
                      </svg>
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="currentColor">
                        <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                      </svg>
                      <span>{safeStepIndex >= timeline.length - 1 ? 'Replay' : 'Play'}</span>
                    </>
                  )}
                </button>

                <div className="flex items-center bg-slate-950/80 border border-white/10 rounded-xl p-0.5">
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setPlaySpeed(opt.ms)}
                      className={`text-[10px] font-mono px-2 py-1 rounded-lg transition cursor-pointer ${
                        playSpeed === opt.ms
                          ? 'bg-white/12 text-teal-300 font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step Buttons */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setStepIndex(0);
                  }}
                  disabled={safeStepIndex === 0 || timeline.length === 0}
                  className="bg-white/5 hover:bg-white/10 border border-white/8 disabled:opacity-30 font-mono text-[11px] px-2.5 py-1.5 rounded-lg transition cursor-pointer"
                  title="First Step (Home)"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setStepIndex((prev) => Math.max(0, prev - 1));
                  }}
                  disabled={safeStepIndex === 0 || timeline.length === 0}
                  className="bg-white/5 hover:bg-white/10 border border-white/8 disabled:opacity-30 font-semibold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer"
                  title="Previous Step (Left Arrow)"
                >
                  ◀ Prev
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setStepIndex((prev) => Math.min(timeline.length - 1, prev + 1));
                  }}
                  disabled={safeStepIndex >= timeline.length - 1 || timeline.length === 0}
                  className="bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-30 font-bold text-xs px-3.5 py-1.5 rounded-lg transition cursor-pointer"
                  title="Next Step (Right Arrow)"
                >
                  Next ▶
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setStepIndex(Math.max(0, timeline.length - 1));
                  }}
                  disabled={safeStepIndex >= timeline.length - 1 || timeline.length === 0}
                  className="bg-white/5 hover:bg-white/10 border border-white/8 disabled:opacity-30 font-mono text-[11px] px-2.5 py-1.5 rounded-lg transition cursor-pointer"
                  title="Last Step (End)"
                >
                  ⏭
                </button>
              </div>
            </div>

            {/* Scrubber Bar */}
            <div className="flex items-center gap-3">
              <span className="text-[10px] text-slate-500 font-mono w-8">
                #{safeStepIndex + 1}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, timeline.length - 1)}
                value={safeStepIndex}
                disabled={timeline.length <= 1}
                onChange={(e) => {
                  setIsPlaying(false);
                  setStepIndex(Number(e.target.value));
                }}
                className="flex-1 accent-teal-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg disabled:opacity-30"
                aria-label="Execution step timeline"
              />
              <span className="text-[10px] text-slate-400 font-mono w-10 text-right">
                {progressPct}%
              </span>
            </div>
          </div>

          {/* 2x2 RUNTIME ARCHITECTURE GRID */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-2 md:grid-rows-2 gap-3.5 min-h-0 lg:overflow-y-auto">
            <CallStack frames={currentState.callStack} />
            <WebApiBox tasks={currentState.webAPIs} />
            <QueueBox
              title="Microtask Queue"
              tasks={currentState.microtaskQueue}
              type="microtask"
              emptyMessage="Microtask Queue Clean"
            />
            <QueueBox
              title="Macrotask Queue"
              tasks={currentState.macrotaskQueue}
              type="macrotask"
              emptyMessage="Macrotask Queue Clean"
            />
          </div>
        </section>
      </div>

      <ChatBot
        code={code}
        currentState={currentState}
        stepIndex={safeStepIndex}
        totalSteps={timeline.length}
      />
    </main>
  );
}
