// types/visualizer.ts

export interface WebTask {
  id: string;
  name: string;
  timer: number;
  kind?: 'timeout' | 'interval' | 'fetch' | 'other';
  status?: 'running' | 'completed';
}

export type ExecutionPhase =
  | 'idle'
  | 'sync'
  | 'webapi'
  | 'microtask'
  | 'macrotask'
  | 'complete'
  | 'error';

export interface ConsoleEntry {
  type: 'log' | 'warn' | 'error' | 'info';
  message: string;
  line: number;
}

export interface VisualizerState {
  callStack: string[];
  webAPIs: WebTask[];
  microtaskQueue: string[];
  macrotaskQueue: string[];
  consoleLogs: string[];
  consoleEntries?: ConsoleEntry[];
  currentLine: number;
  phase?: ExecutionPhase;
  description?: string;
  error?: string | null;
}
