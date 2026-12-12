// components/TemplateSelector.tsx
"use client";

import React, { useEffect, useRef, useState } from 'react';

export interface CodeTemplate {
  id: string;
  name: string;
  badge: string;
  description: string;
  code: string;
}

const TEMPLATES: CodeTemplate[] = [
  {
    id: 'basic',
    name: 'Event Loop Basics',
    badge: 'Core',
    description: 'Sync Call Stack vs Microtasks (Promise) vs Macrotasks (setTimeout)',
    code: `console.log("1: Synchronous start");

setTimeout(() => {
  console.log("2: Timeout (macrotask) callback");
}, 0);

Promise.resolve().then(() => {
  console.log("3: Promise (microtask) callback");
});

console.log("4: Synchronous end");`,
  },
  {
    id: 'async-await',
    name: 'Async / Await & Fetch',
    badge: 'ES2017+',
    description: 'How async functions suspend at await and resume in the Microtask Queue',
    code: `async function loadUser() {
  console.log("2: Inside loadUser (before await)");
  const res = await fetch("https://api.example.com/user");
  const data = await res.json();
  console.log("5: Async resumed ->", data.data);
}

console.log("1: Script start");
loadUser();

setTimeout(() => {
  console.log("6: setTimeout macrotask");
}, 0);

Promise.resolve().then(() => {
  console.log("4: Promise.then microtask");
});

console.log("3: Script end");`,
  },
  {
    id: 'chaining',
    name: 'Promise Chaining',
    badge: 'Microtasks',
    description: 'Sequential microtask resolution and nested Promise scheduling',
    code: `console.log("Start");

setTimeout(() => {
  console.log("Timeout 1");
}, 0);

Promise.resolve()
  .then(() => {
    console.log("Promise 1");
    return "Promise 1 Chain";
  })
  .then((res) => {
    console.log(res);
    Promise.resolve().then(() => {
      console.log("Nested Promise");
    });
  });

setTimeout(() => {
  console.log("Timeout 2");
}, 0);

console.log("End");`,
  },
  {
    id: 'delays',
    name: 'Timer Delays & Ordering',
    badge: 'Web APIs',
    description: 'How setTimeout delay timings determine Web API completion order',
    code: `console.log("Start");

setTimeout(() => {
  console.log("Timeout (100ms) callback");
}, 100);

setTimeout(() => {
  console.log("Timeout (0ms) callback");
}, 0);

Promise.resolve().then(() => {
  console.log("Promise callback");
});

console.log("End");`,
  },
  {
    id: 'apis',
    name: 'Fetch & queueMicrotask',
    badge: 'Web APIs',
    description: 'Combining fetch network callbacks with queueMicrotask priority',
    code: `console.log("Start");

fetch("https://api.example.com/data")
  .then(res => res.json())
  .then(data => {
    console.log("Fetch success:", data.data);
  });

queueMicrotask(() => {
  console.log("queueMicrotask callback");
});

setTimeout(() => {
  console.log("setTimeout callback");
}, 0);

console.log("End");`,
  },
  {
    id: 'custom-class',
    name: 'Custom EventLoop Class',
    badge: 'Simulation',
    description: 'Instrumented custom EventLoopSimulation class implementation',
    code: `class EventLoopSimulation {
  constructor() {
    this.microtaskQueue = [];
    this.macrotaskQueue = [];
    this.executionLog = [];
  }

  log(message) {
    this.executionLog.push(message);
    console.log(\`[LOG]: \${message}\`);
  }

  queueMacrotask(callback) {
    this.macrotaskQueue.push(callback);
  }

  queueMicrotask(callback) {
    this.microtaskQueue.push(callback);
  }

  createPromise(executor) {
    let thenCallbacks = [];
    let isResolved = false;
    let resolvedData = null;

    const resolve = (data) => {
      isResolved = true;
      resolvedData = data;
      while (thenCallbacks.length > 0) {
        const cb = thenCallbacks.shift();
        this.queueMicrotask(() => cb(resolvedData));
      }
    };

    executor(resolve);

    return {
      then: (onFulfilled) => {
        if (isResolved) {
          this.queueMicrotask(() => onFulfilled(resolvedData));
        } else {
          thenCallbacks.push(onFulfilled);
        }
      }
    };
  }

  runEngine() {
    while (this.microtaskQueue.length > 0 || this.macrotaskQueue.length > 0) {
      while (this.microtaskQueue.length > 0) {
        const microtask = this.microtaskQueue.shift();
        microtask();
      }
      if (this.macrotaskQueue.length > 0) {
        const macrotask = this.macrotaskQueue.shift();
        macrotask();
      }
    }
  }
}

const runtime = new EventLoopSimulation();

runtime.log("1: Start");

const delayPromise = runtime.createPromise((resolve) => {
  runtime.queueMacrotask(() => {
    runtime.log("2: Timeout 1 trigger");
    resolve("3: Resolved data");
  });
});

delayPromise.then((data) => {
  runtime.log(data);
  runtime.queueMicrotask(() => {
    runtime.log("4: Microtask inside resolved promise");
  });
});

runtime.queueMacrotask(() => {
  runtime.log("5: Timeout 2 trigger");
});

runtime.queueMicrotask(() => {
  runtime.log("6: Instant microtask");
});

runtime.log("7: End");

runtime.runEngine();`,
  },
];

interface TemplateSelectorProps {
  onSelect: (code: string) => void;
  currentTemplateId: string;
  setCurrentTemplateId: (id: string) => void;
}

export default function TemplateSelector({
  onSelect,
  currentTemplateId,
  setCurrentTemplateId,
}: TemplateSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentTemplate = TEMPLATES.find((t) => t.id === currentTemplateId) || TEMPLATES[0];

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex items-center justify-between gap-3 bg-[#0c111d] hover:bg-slate-900 border border-white/12 hover:border-teal-500/40 rounded-xl px-3.5 py-2 text-left transition-all cursor-pointer min-w-[230px] shadow-sm"
        aria-expanded={isOpen}
      >
        <div className="min-w-0">
          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
            Preset Scenario
          </div>
          <div className="text-xs font-semibold text-slate-100 truncate flex items-center gap-2">
            <span>{currentTemplate.name}</span>
            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-teal-500/15 text-teal-300 border border-teal-500/25">
              {currentTemplate.badge}
            </span>
          </div>
        </div>
        <svg
          viewBox="0 0 20 20"
          className={`w-4 h-4 text-slate-400 transition-transform duration-200 flex-shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {isOpen && (
        <div className="animate-fade-slide-up absolute right-0 mt-2 w-80 z-50 bg-[#0b101b]/95 border border-white/12 rounded-2xl shadow-2xl shadow-black/60 backdrop-blur-xl p-1.5">
          <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500 border-b border-white/6 mb-1">
            Select Runtime Scenario
          </div>
          <div className="max-h-80 overflow-y-auto space-y-1">
            {TEMPLATES.map((t) => {
              const isSelected = t.id === currentTemplateId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCurrentTemplateId(t.id);
                    onSelect(t.code);
                    setIsOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition-all cursor-pointer border ${
                    isSelected
                      ? 'bg-teal-500/12 border-teal-500/35 text-slate-100'
                      : 'bg-transparent border-transparent hover:bg-white/5 text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{t.name}</span>
                    <span
                      className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                        isSelected
                          ? 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                          : 'bg-slate-800/80 text-slate-400 border-white/8'
                      }`}
                    >
                      {t.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    {t.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export { TEMPLATES };
