// components/WebApiBox.tsx
"use client";

import React from 'react';
import { WebTask } from '../types/visualizer';

interface WebApiBoxProps {
  tasks: WebTask[];
}

export default function WebApiBox({ tasks }: WebApiBoxProps) {
  return (
    <div className="bg-[#0c111d]/90 border border-white/10 rounded-2xl p-4 flex flex-col shadow-xl h-full min-h-[175px] lg:min-h-0 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/8 pb-3 mb-3 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path d="M3.6 9h16.8M3.6 15h16.8" />
              <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
            </svg>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-purple-300">
              Web APIs
            </h3>
            <p className="text-[10px] text-slate-500 font-mono">Timers · Network · Host Env</p>
          </div>
        </div>
        <span className="text-[11px] bg-purple-500/10 text-purple-300 px-2.5 py-0.5 rounded-full font-semibold border border-purple-500/25 font-mono">
          Active: {tasks.length}
        </span>
      </div>

      <div className="flex-1 flex flex-col gap-2 overflow-y-auto pr-1">
        {tasks.map((task, i) => {
          const lower = task.name.toLowerCase();
          const kind =
            task.kind ||
            (lower.includes('fetch')
              ? 'fetch'
              : lower.includes('interval')
                ? 'interval'
                : lower.includes('timeout')
                  ? 'timeout'
                  : 'other');

          const badgeLabel =
            kind === 'fetch'
              ? 'NET'
              : kind === 'interval'
                ? 'INT'
                : kind === 'timeout'
                  ? 'TMR'
                  : 'API';

          return (
            <div
              key={task.id || `${i}-${task.name}`}
              className="animate-fade-slide-up bg-purple-950/25 border border-purple-500/25 text-purple-100 font-mono text-xs px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 hover:bg-purple-950/35 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 flex-shrink-0">
                  {badgeLabel}
                </span>
                <span className="truncate font-medium">{task.name}</span>
              </div>
              <div className="flex gap-1.5 items-center flex-shrink-0">
                {(kind === 'timeout' || kind === 'interval') && (
                  <span className="text-[10px] text-purple-200 bg-purple-900/50 border border-purple-500/30 px-1.5 py-0.5 rounded font-mono font-semibold">
                    {task.timer}ms
                  </span>
                )}
                <span className="text-[9px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wide">
                  Pending
                </span>
              </div>
            </div>
          );
        })}

        {tasks.length === 0 && (
          <div className="my-auto py-6 flex flex-col items-center justify-center text-center gap-1.5 text-slate-500">
            <div className="w-8 h-8 rounded-full border border-dashed border-slate-700 flex items-center justify-center text-slate-600 font-mono text-xs">
              ∅
            </div>
            <span className="font-mono text-xs text-slate-400">No Active Web APIs</span>
            <span className="text-[10px] text-slate-600">Timers and fetch requests appear here</span>
          </div>
        )}
      </div>
    </div>
  );
}
