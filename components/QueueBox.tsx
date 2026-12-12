// components/QueueBox.tsx
"use client";

import React from 'react';

interface QueueBoxProps {
  title: string;
  tasks: string[];
  type: 'microtask' | 'macrotask';
  emptyMessage: string;
}

export default function QueueBox({
  title,
  tasks,
  type,
  emptyMessage,
}: QueueBoxProps) {
  const isMicro = type === 'microtask';

  const theme = isMicro
    ? {
        iconBg: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
        titleText: 'text-rose-300',
        subtitle: 'P1 · Promises & queueMicrotask',
        pill: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
        itemBg: 'bg-rose-950/25 border-rose-500/20 text-rose-100',
        headBg: 'bg-gradient-to-r from-rose-500/20 to-pink-500/10 border-rose-400/45 text-rose-50 shadow-md shadow-rose-950/30',
        nextBadge: 'bg-rose-500/25 text-rose-200 border-rose-400/30',
      }
    : {
        iconBg: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
        titleText: 'text-sky-300',
        subtitle: 'P2 · Timers & I/O Callbacks',
        pill: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
        itemBg: 'bg-sky-950/25 border-sky-500/20 text-sky-100',
        headBg: 'bg-gradient-to-r from-sky-500/20 to-cyan-500/10 border-sky-400/45 text-sky-50 shadow-md shadow-sky-950/30',
        nextBadge: 'bg-sky-500/25 text-sky-200 border-sky-400/30',
      };

  return (
    <div className="bg-[#0c111d]/90 border border-white/10 rounded-2xl p-4 flex flex-col shadow-xl h-full min-h-[175px] lg:min-h-0 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/8 pb-3 mb-3 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.iconBg}`}>
            {isMicro ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M8 10h8M8 14h5" />
              </svg>
            )}
          </div>
          <div>
            <h3 className={`text-xs font-bold uppercase tracking-wider ${theme.titleText}`}>
              {title}
            </h3>
            <p className="text-[10px] text-slate-500 font-mono">{theme.subtitle}</p>
          </div>
        </div>
        <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold border font-mono ${theme.pill}`}>
          Size: {tasks.length}
        </span>
      </div>

      <div className="flex-1 flex flex-col gap-2 overflow-y-auto pr-1">
        {tasks.map((task, i) => {
          const isHead = i === 0;
          return (
            <div
              key={`${i}-${task}`}
              className={`animate-fade-slide-up font-mono text-xs px-3 py-2.5 rounded-xl border transition-all duration-200 ${
                isHead ? `${theme.headBg} font-semibold` : theme.itemBg
              }`}
            >
              <div className="flex justify-between items-center gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] text-slate-400 font-bold flex-shrink-0">
                    #{i + 1}
                  </span>
                  <span className="truncate">{task}</span>
                </div>
                {isHead && (
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded border font-bold uppercase tracking-wider flex-shrink-0 ${theme.nextBadge}`}
                  >
                    Next Up
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {tasks.length === 0 && (
          <div className="my-auto py-6 flex flex-col items-center justify-center text-center gap-1.5 text-slate-500">
            <div className="w-8 h-8 rounded-full border border-dashed border-slate-700 flex items-center justify-center text-slate-600 font-mono text-xs">
              ∅
            </div>
            <span className="font-mono text-xs text-slate-400">{emptyMessage}</span>
            <span className="text-[10px] text-slate-600">
              {isMicro ? 'Drains completely after each stack frame' : 'FIFO — 1 task per event loop turn'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
