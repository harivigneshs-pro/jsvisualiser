// components/CallStack.tsx
"use client";

import React from 'react';

interface CallStackProps {
  frames: string[];
}

export default function CallStack({ frames }: CallStackProps) {
  return (
    <div className="bg-[#0c111d]/90 border border-white/10 rounded-2xl p-4 flex flex-col shadow-xl h-full min-h-[175px] lg:min-h-0 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/8 pb-3 mb-3 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3L3 8l9 5 9-5-9-5z" />
              <path d="M3 13l9 5 9-5" />
              <path d="M3 18l9 5 9-5" />
            </svg>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Call Stack
            </h3>
            <p className="text-[10px] text-slate-500 font-mono">LIFO · Single-threaded</p>
          </div>
        </div>
        <span className="text-[11px] bg-amber-500/10 text-amber-300 px-2.5 py-0.5 rounded-full font-semibold border border-amber-500/25 font-mono">
          Depth: {frames.length}
        </span>
      </div>

      <div className="flex-1 flex flex-col-reverse justify-start gap-2 overflow-y-auto pr-1">
        {frames.map((frame, i) => {
          const isTop = i === frames.length - 1;
          return (
            <div
              key={`${i}-${frame}`}
              className={`animate-fade-slide-up font-mono text-xs px-3 py-2.5 rounded-xl border transition-all duration-200 ${
                isTop
                  ? 'bg-gradient-to-r from-amber-500/25 via-orange-500/20 to-amber-500/10 text-amber-100 font-semibold border-amber-400/50 shadow-md shadow-amber-950/30'
                  : 'bg-slate-900/80 text-slate-300 border-white/8'
              }`}
            >
              <div className="flex justify-between items-center gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[10px] text-slate-500 font-bold w-4 flex-shrink-0">
                    {String(i).padStart(2, '0')}
                  </span>
                  <span className="truncate">{frame}</span>
                </div>
                {isTop && (
                  <span className="inline-flex items-center gap-1 text-[9px] bg-amber-400/20 text-amber-200 border border-amber-400/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider flex-shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
                    Top
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {frames.length === 0 && (
          <div className="my-auto py-6 flex flex-col items-center justify-center text-center gap-1.5 text-slate-500">
            <div className="w-8 h-8 rounded-full border border-dashed border-slate-700 flex items-center justify-center text-slate-600 font-mono text-xs">
              ∅
            </div>
            <span className="font-mono text-xs text-slate-400">Call Stack Idle</span>
            <span className="text-[10px] text-slate-600">Event loop can now pull from queues</span>
          </div>
        )}
      </div>
    </div>
  );
}
