// components/EventLoopRing.tsx
"use client";

import React from 'react';
import { ExecutionPhase, VisualizerState } from '../types/visualizer';

interface EventLoopRingProps {
  state: VisualizerState;
  stepIndex: number;
  totalSteps: number;
  isPlaying: boolean;
}

const PHASE_CONFIG: Record<
  ExecutionPhase,
  {
    label: string;
    ringColor: string;
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    dotColor: string;
    hint: string;
  }
> = {
  idle: {
    label: 'Ready',
    ringColor: '#64748b',
    badgeBg: 'bg-slate-500/10',
    badgeText: 'text-slate-300',
    badgeBorder: 'border-slate-500/25',
    dotColor: 'bg-slate-400',
    hint: 'Press Play or Next to step into the global execution context',
  },
  sync: {
    label: 'Sync Execution',
    ringColor: '#f59e0b',
    badgeBg: 'bg-amber-500/15',
    badgeText: 'text-amber-300',
    badgeBorder: 'border-amber-500/30',
    dotColor: 'bg-amber-400',
    hint: 'Call Stack executes synchronous frames top-to-bottom',
  },
  webapi: {
    label: 'Web API Handoff',
    ringColor: '#a855f7',
    badgeBg: 'bg-purple-500/15',
    badgeText: 'text-purple-300',
    badgeBorder: 'border-purple-500/30',
    dotColor: 'bg-purple-400',
    hint: 'Completed Web API callbacks enqueue into Macrotask Queue',
  },
  microtask: {
    label: 'Microtask Drain (P1)',
    ringColor: '#f43f5e',
    badgeBg: 'bg-rose-500/15',
    badgeText: 'text-rose-300',
    badgeBorder: 'border-rose-500/30',
    dotColor: 'bg-rose-400',
    hint: 'Microtask Queue drains completely before any Macrotask runs',
  },
  macrotask: {
    label: 'Macrotask Tick (P2)',
    ringColor: '#0ea5e9',
    badgeBg: 'bg-sky-500/15',
    badgeText: 'text-sky-300',
    badgeBorder: 'border-sky-500/30',
    dotColor: 'bg-sky-400',
    hint: 'Event Loop picks 1 Macrotask per tick, then re-checks Microtasks',
  },
  complete: {
    label: 'Complete',
    ringColor: '#10b981',
    badgeBg: 'bg-emerald-500/15',
    badgeText: 'text-emerald-300',
    badgeBorder: 'border-emerald-500/30',
    dotColor: 'bg-emerald-400',
    hint: 'Call Stack, Web APIs, and all queues are clear',
  },
  error: {
    label: 'Halted / Error',
    ringColor: '#ef4444',
    badgeBg: 'bg-red-500/15',
    badgeText: 'text-red-300',
    badgeBorder: 'border-red-500/30',
    dotColor: 'bg-red-400',
    hint: 'Execution encountered an exception or safety limit',
  },
};

export default function EventLoopRing({
  state,
  stepIndex,
  totalSteps,
  isPlaying,
}: EventLoopRingProps) {
  const phase: ExecutionPhase = state.phase || (state.callStack.length > 0 ? 'sync' : 'idle');
  const cfg = PHASE_CONFIG[phase] || PHASE_CONFIG.idle;
  const shouldSpin = isPlaying || phase === 'microtask' || phase === 'macrotask' || phase === 'webapi';

  return (
    <div className="bg-[#0c111d]/90 border border-white/10 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg backdrop-blur-md">
      <div className="flex items-center gap-3.5 min-w-0">
        {/* Animated Event Loop Orbital Indicator */}
        <div className="relative w-10 h-10 flex-shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 40 40"
            className={`w-10 h-10 ${shouldSpin ? 'animate-spin-slow' : ''}`}
            aria-hidden="true"
          >
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="2.5"
            />
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke={cfg.ringColor}
              strokeWidth="2.75"
              strokeLinecap="round"
              strokeDasharray="34 66"
            />
          </svg>
          <span
            className={`absolute w-2.5 h-2.5 rounded-full ${cfg.dotColor}`}
            style={{ boxShadow: `0 0 10px ${cfg.ringColor}` }}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${cfg.badgeBg} ${cfg.badgeText} ${cfg.badgeBorder}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotColor}`} />
              {cfg.label}
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              Frame <strong className="text-slate-200">{totalSteps > 0 ? stepIndex + 1 : 0}</strong>/{totalSteps}
              {state.currentLine > 0 && (
                <span className="ml-2 text-teal-400">· Line {state.currentLine}</span>
              )}
            </span>
          </div>
          <p className="text-xs text-slate-200 font-medium truncate mt-1" title={state.description || cfg.hint}>
            {state.description || cfg.hint}
          </p>
        </div>
      </div>

      {/* Live Queue Priority Pipeline Pill */}
      <div className="hidden xl:flex items-center gap-1.5 text-[10px] font-mono text-slate-400 bg-slate-950/70 border border-white/5 rounded-lg px-2.5 py-1.5 flex-shrink-0">
        <span className={phase === 'sync' ? 'text-amber-300 font-bold' : ''}>Stack</span>
        <span className="text-slate-600">→</span>
        <span className={phase === 'microtask' ? 'text-rose-300 font-bold' : ''}>Micro (P1)</span>
        <span className="text-slate-600">→</span>
        <span className={phase === 'macrotask' ? 'text-sky-300 font-bold' : ''}>Macro (P2)</span>
      </div>
    </div>
  );
}
