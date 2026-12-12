// utils/interpreter.ts
import { parse } from 'acorn';
import { ConsoleEntry, ExecutionPhase, VisualizerState, WebTask } from '../types/visualizer';

interface AstLoc {
  start: { line: number; column: number };
  end: { line: number; column: number };
}

interface AstNode {
  type: string;
  start: number;
  end: number;
  loc?: AstLoc;
  id?: AstNode | null;
  name?: string;
  key?: AstNode;
  value?: AstNode;
  params?: AstNode[];
  body?: AstNode;
  async?: boolean;
  generator?: boolean;
  method?: boolean;
  expression?: boolean;
  init?: AstNode | null;
  test?: AstNode | null;
  update?: AstNode | null;
  left?: AstNode;
  consequent?: AstNode | AstNode[];
  alternate?: AstNode | null;
  callee?: AstNode;
  object?: AstNode;
  property?: AstNode;
  arguments?: AstNode[];
  argument?: AstNode;
  [key: string]: unknown;
}

interface SourceEdit {
  start: number;
  end: number;
  text: string;
  seq: number;
}

interface MicrotaskItem {
  id: string;
  name: string;
  cb: (...args: unknown[]) => unknown;
  line: number;
}

interface MacrotaskItem {
  id: string;
  name: string;
  cb: (...args: unknown[]) => unknown;
  args: unknown[];
  delay: number;
  dueTime: number;
  order: number;
  apiId?: string;
  line: number;
}

interface PendingWebTimer {
  id: number;
  apiId: string;
  name: string;
  delay: number;
  dueTime: number;
  order: number;
  isInterval: boolean;
  intervalCount: number;
  cancelled: boolean;
  cb: (...args: unknown[]) => unknown;
  args: unknown[];
  line: number;
}

const STATEMENT_TYPES = new Set([
  'ExpressionStatement',
  'VariableDeclaration',
  'IfStatement',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'SwitchStatement',
  'ReturnStatement',
  'TryStatement',
  'ThrowStatement',
  'BreakStatement',
  'ContinueStatement',
]);

const LOOP_TYPES = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

const MAX_STEPS = 1500;
const MAX_LOOP_ITERATIONS = 500;
const MAX_EVENT_LOOP_CYCLES = 100;
const MAX_INTERVAL_TICKS = 4;

function formatRuntimeValue(value: unknown, ancestors = new WeakSet<object>()): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'bigint') return `${value.toString()}n`;
  if (typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') {
    return `[Function: ${value.name || 'anonymous'}]`;
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  if (typeof value === 'object') {
    if (ancestors.has(value)) return '"[Circular]"';
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        return `[${value.map((v) => formatRuntimeValue(v, ancestors)).join(', ')}]`;
      }
      const entries = Object.entries(value).map(([k, v]) => {
        const formatted = typeof v === 'string' ? JSON.stringify(v) : formatRuntimeValue(v, ancestors);
        return `${JSON.stringify(k)}:${formatted}`;
      });
      return `{${entries.join(',')}}`;
    } catch {
      return String(value);
    } finally {
      ancestors.delete(value);
    }
  }
  return String(value);
}

function isAstNode(val: unknown): val is AstNode {
  return typeof val === 'object' && val !== null && typeof (val as AstNode).type === 'string';
}

export class DynamicInterpreter {
  private rawCode: string;

  constructor(code: string) {
    this.rawCode = code;
  }

  public async generateAllSteps(): Promise<VisualizerState[]> {
    return this.generateSteps();
  }

  public generateSteps(): VisualizerState[] {
    const steps: VisualizerState[] = [];
    const currentLogs: string[] = [];
    const consoleEntries: ConsoleEntry[] = [];
    const callStack: string[] = [];
    const microtaskQueue: MicrotaskItem[] = [];
    const macrotaskQueue: MacrotaskItem[] = [];
    const webAPIs: WebTask[] = [];
    const pendingTimers: PendingWebTimer[] = [];
    const activeTimers = new Map<number, PendingWebTimer>();

    let activeLine = 1;
    let activePhase: ExecutionPhase = 'sync';
    let virtualClock = 0;
    let timerCounter = 0;
    let orderCounter = 0;
    let idCounter = 0;
    let loopCounter = 0;
    let stepLimitReached = false;

    const nextId = (prefix: string) => `${prefix}_${++idCounter}`;

    const isSameState = (a: VisualizerState, b: VisualizerState): boolean => {
      if (a.currentLine !== b.currentLine) return false;
      if (a.phase !== b.phase) return false;
      if (a.error !== b.error) return false;
      if (a.callStack.length !== b.callStack.length) return false;
      if (a.webAPIs.length !== b.webAPIs.length) return false;
      if (a.microtaskQueue.length !== b.microtaskQueue.length) return false;
      if (a.macrotaskQueue.length !== b.macrotaskQueue.length) return false;
      if (a.consoleLogs.length !== b.consoleLogs.length) return false;

      for (let i = 0; i < a.callStack.length; i++) {
        if (a.callStack[i] !== b.callStack[i]) return false;
      }
      for (let i = 0; i < a.webAPIs.length; i++) {
        if (a.webAPIs[i].id !== b.webAPIs[i].id || a.webAPIs[i].name !== b.webAPIs[i].name) {
          return false;
        }
      }
      for (let i = 0; i < a.microtaskQueue.length; i++) {
        if (a.microtaskQueue[i] !== b.microtaskQueue[i]) return false;
      }
      for (let i = 0; i < a.macrotaskQueue.length; i++) {
        if (a.macrotaskQueue[i] !== b.macrotaskQueue[i]) return false;
      }
      for (let i = 0; i < a.consoleLogs.length; i++) {
        if (a.consoleLogs[i] !== b.consoleLogs[i]) return false;
      }
      return true;
    };

    const snap = (
      line: number = activeLine,
      phase: ExecutionPhase = 'sync',
      description?: string,
      error: string | null = null
    ) => {
      if (stepLimitReached) return;
      if (steps.length >= MAX_STEPS) {
        stepLimitReached = true;
        const limitMsg = `Visualization truncated at ${MAX_STEPS} steps to keep UI responsive.`;
        currentLogs.push(limitMsg);
        consoleEntries.push({ type: 'warn', message: limitMsg, line });
        steps.push({
          callStack: [...callStack],
          webAPIs: webAPIs.map((w) => ({ ...w })),
          microtaskQueue: microtaskQueue.map((t) => t.name),
          macrotaskQueue: macrotaskQueue.map((t) => t.name),
          consoleLogs: [...currentLogs],
          consoleEntries: consoleEntries.map((e) => ({ ...e })),
          currentLine: line,
          phase: 'error',
          description: limitMsg,
          error: limitMsg,
        });
        return;
      }

      if (line > 0) {
        activeLine = line;
      }

      const nextState: VisualizerState = {
        callStack: [...callStack],
        webAPIs: webAPIs.map((w) => ({ ...w })),
        microtaskQueue: microtaskQueue.map((t) => t.name),
        macrotaskQueue: macrotaskQueue.map((t) => t.name),
        consoleLogs: [...currentLogs],
        consoleEntries: consoleEntries.map((e) => ({ ...e })),
        currentLine: line,
        phase,
        description,
        error,
      };

      const prev = steps[steps.length - 1];
      if (prev && isSameState(prev, nextState)) {
        if (description) {
          prev.description = description;
        }
        return;
      }

      steps.push(nextState);
    };

    const currentPhaseFromStack = (): ExecutionPhase => {
      if (callStack.length === 0) return 'idle';
      return activePhase;
    };

    const recordConsole = (type: ConsoleEntry['type'], args: unknown[]) => {
      const rawMessage = args.map((arg) => formatRuntimeValue(arg)).join(' ');
      const cleanMsg = rawMessage.startsWith('[LOG]: ') ? rawMessage.slice(7) : rawMessage;
      const label = `console.${type}("${cleanMsg.length > 28 ? `${cleanMsg.slice(0, 28)}...` : cleanMsg}")`;

      callStack.push(label);
      currentLogs.push(cleanMsg);
      consoleEntries.push({ type, message: cleanMsg, line: activeLine });
      snap(activeLine, currentPhaseFromStack(), `Console ${type}: "${cleanMsg}"`);
      callStack.pop();
      snap(activeLine, currentPhaseFromStack(), `Returned from console.${type}()`);
    };

    const isInstrumentedFn = (fn: unknown): boolean => {
      if (typeof fn !== 'function') return false;
      const src = Function.prototype.toString.call(fn);
      return src.includes('__pushStack') || src.includes('__async');
    };

    const invokeCallback = (
      fn: (...args: unknown[]) => unknown,
      args: unknown[],
      fallbackName: string,
      phase: ExecutionPhase,
      fallbackLine: number,
      skipFallbackFrame = false
    ): unknown => {
      const prevPhase = activePhase;
      activePhase = phase;
      const instrumented = skipFallbackFrame || isInstrumentedFn(fn);
      if (!instrumented) {
        callStack.push(fallbackName);
        snap(fallbackLine, phase, `Executing ${fallbackName}`);
      }
      try {
        return fn(...args);
      } finally {
        if (!instrumented) {
          callStack.pop();
          snap(activeLine, phase, `Finished ${fallbackName}`);
        }
        activePhase = prevPhase;
      }
    };

    const enqueueMicrotask = (
      cb: (...args: unknown[]) => unknown,
      name = 'microtask callback',
      skipFallbackFrame = false
    ): ((...args: unknown[]) => unknown) => {
      const id = nextId('micro');
      const registeredLine = activeLine;

      const wrapped = (...args: unknown[]) => {
        const idx = microtaskQueue.findIndex((t) => t.id === id);
        if (idx !== -1) microtaskQueue.splice(idx, 1);
        return invokeCallback(cb, args, name, 'microtask', registeredLine, skipFallbackFrame);
      };

      microtaskQueue.push({ id, name, cb: wrapped, line: registeredLine });
      snap(
        registeredLine,
        currentPhaseFromStack(),
        `Queued "${name}" in Microtask Queue`
      );
      return wrapped;
    };

    // Immediate macrotask helper for custom simulation classes like EventLoopSimulation.queueMacrotask
    const wrapCustomMacrotask = (
      cb: (...args: unknown[]) => unknown,
      name = 'macrotask callback'
    ): ((...args: unknown[]) => unknown) => {
      const id = nextId('macro');
      const apiId = nextId('api');
      const registeredLine = activeLine;

      const wrapped = (...args: unknown[]) => {
        const mqIdx = macrotaskQueue.findIndex((t) => t.id === id);
        if (mqIdx !== -1) macrotaskQueue.splice(mqIdx, 1);

        const waIdx = webAPIs.findIndex((w) => w.id === apiId);
        if (waIdx !== -1) webAPIs.splice(waIdx, 1);

        return invokeCallback(cb, args, name, 'macrotask', registeredLine);
      };

      webAPIs.push({ id: apiId, name, timer: 0, kind: 'other', status: 'running' });
      macrotaskQueue.push({
        id,
        name,
        cb: wrapped,
        args: [],
        delay: 0,
        dueTime: virtualClock,
        order: ++orderCounter,
        apiId,
        line: registeredLine,
      });
      snap(registeredLine, currentPhaseFromStack(), `Scheduled "${name}" in Macrotask Queue`);
      return wrapped;
    };

    const scheduleWebTimer = (
      cb: (...args: unknown[]) => unknown,
      delay: number,
      args: unknown[],
      isInterval: boolean,
      customName?: string,
      kind: WebTask['kind'] = isInterval ? 'interval' : 'timeout'
    ): number => {
      const numericId = ++timerCounter;
      const apiId = nextId('webapi');
      const registeredLine = activeLine;
      const safeDelay = Number.isFinite(delay) && delay > 0 ? Math.round(delay) : 0;
      const name =
        customName ||
        (isInterval ? `setInterval (${safeDelay}ms)` : `setTimeout (${safeDelay}ms)`);

      const timerTask: PendingWebTimer = {
        id: numericId,
        apiId,
        name,
        delay: safeDelay,
        dueTime: virtualClock + safeDelay,
        order: ++orderCounter,
        isInterval,
        intervalCount: 0,
        cancelled: false,
        cb,
        args,
        line: registeredLine,
      };

      pendingTimers.push(timerTask);
      activeTimers.set(numericId, timerTask);
      webAPIs.push({ id: apiId, name, timer: safeDelay, kind, status: 'running' });
      snap(
        registeredLine,
        currentPhaseFromStack(),
        `Registered ${name} in Web APIs`
      );
      return numericId;
    };

    const clearWebTimer = (id: unknown) => {
      const numericId = Number(id);
      if (!Number.isFinite(numericId)) return;

      const timerTask = activeTimers.get(numericId);
      if (!timerTask) return;

      timerTask.cancelled = true;
      activeTimers.delete(numericId);

      const pendingIdx = pendingTimers.findIndex((t) => t.id === numericId);
      if (pendingIdx !== -1) {
        pendingTimers.splice(pendingIdx, 1);
      }

      const waIdx = webAPIs.findIndex((w) => w.id === timerTask.apiId);
      if (waIdx !== -1) webAPIs.splice(waIdx, 1);

      const mqIdx = macrotaskQueue.findIndex((m) => m.apiId === timerTask.apiId);
      if (mqIdx !== -1) macrotaskQueue.splice(mqIdx, 1);

      snap(activeLine, currentPhaseFromStack(), `Cleared timer #${numericId} (${timerTask.name})`);
    };

    const promoteTimerToMacrotask = (timerTask: PendingWebTimer) => {
      if (timerTask.cancelled) return;

      const waIdx = webAPIs.findIndex((w) => w.id === timerTask.apiId);
      if (waIdx !== -1) {
        webAPIs.splice(waIdx, 1);
      }

      const macroId = nextId('macro');
      const wrapped = (...callArgs: unknown[]) => {
        const mqIdx = macrotaskQueue.findIndex((m) => m.id === macroId);
        if (mqIdx !== -1) macrotaskQueue.splice(mqIdx, 1);

        const result = invokeCallback(
          timerTask.cb,
          callArgs.length > 0 ? callArgs : timerTask.args,
          timerTask.name,
          'macrotask',
          timerTask.line
        );

        // Re-schedule interval up to MAX_INTERVAL_TICKS unless cleared
        if (timerTask.isInterval && !timerTask.cancelled) {
          timerTask.intervalCount += 1;
          if (timerTask.intervalCount < MAX_INTERVAL_TICKS) {
            const nextApiId = nextId('webapi');
            timerTask.apiId = nextApiId;
            timerTask.dueTime = virtualClock + timerTask.delay;
            timerTask.order = ++orderCounter;
            pendingTimers.push(timerTask);
            webAPIs.push({
              id: nextApiId,
              name: timerTask.name,
              timer: timerTask.delay,
              kind: 'interval',
              status: 'running',
            });
            snap(
              activeLine,
              'webapi',
              `Re-armed ${timerTask.name} in Web APIs (tick ${timerTask.intervalCount + 1}/${MAX_INTERVAL_TICKS})`
            );
          } else {
            activeTimers.delete(timerTask.id);
            const stopMsg = `Interval "${timerTask.name}" paused after ${MAX_INTERVAL_TICKS} demo ticks.`;
            currentLogs.push(stopMsg);
            consoleEntries.push({ type: 'info', message: stopMsg, line: activeLine });
          }
        } else {
          activeTimers.delete(timerTask.id);
        }

        return result;
      };

      macrotaskQueue.push({
        id: macroId,
        name: timerTask.name,
        cb: wrapped,
        args: timerTask.args,
        delay: timerTask.delay,
        dueTime: timerTask.dueTime,
        order: timerTask.order,
        apiId: timerTask.apiId,
        line: timerTask.line,
      });

      snap(
        activeLine,
        'webapi',
        `${timerTask.name} completed in Web APIs -> moved to Macrotask Queue`
      );
    };

    const promoteDueTimers = (includeZeroOnly: boolean) => {
      if (pendingTimers.length === 0) return;

      pendingTimers.sort((a, b) => a.dueTime - b.dueTime || a.order - b.order);

      if (includeZeroOnly) {
        const dueZero: PendingWebTimer[] = [];
        for (let i = pendingTimers.length - 1; i >= 0; i--) {
          if (pendingTimers[i].dueTime <= virtualClock) {
            dueZero.unshift(pendingTimers.splice(i, 1)[0]);
          }
        }
        dueZero.sort((a, b) => a.dueTime - b.dueTime || a.order - b.order);
        dueZero.forEach(promoteTimerToMacrotask);
        return;
      }

      // Advance virtual clock to the earliest pending timer and promote all timers at that timestamp
      const nextDue = pendingTimers[0].dueTime;
      if (nextDue > virtualClock) {
        virtualClock = nextDue;
      }

      const ready: PendingWebTimer[] = [];
      while (pendingTimers.length > 0 && pendingTimers[0].dueTime <= virtualClock) {
        const item = pendingTimers.shift();
        if (item) ready.push(item);
      }
      ready.forEach(promoteTimerToMacrotask);
    };

    type ResolveFn = (value?: unknown) => void;
    type RejectFn = (reason?: unknown) => void;
    type ThenCallback = ((value: unknown) => unknown) | undefined | null;
    type CatchCallback = ((reason: unknown) => unknown) | undefined | null;

    interface Reaction {
      cb: (arg: unknown) => unknown;
      resolve: ResolveFn;
      reject: RejectFn;
      label: string;
    }

    const isThenable = (val: unknown): val is { then: (onFulfilled: ResolveFn, onRejected: RejectFn) => unknown } =>
      (typeof val === 'object' || typeof val === 'function') &&
      val !== null &&
      typeof (val as { then?: unknown }).then === 'function';

    const unhandledRejections: Array<{ reason: unknown; handled: boolean }> = [];

    class SandboxPromise {
      private state: 'pending' | 'fulfilled' | 'rejected' = 'pending';
      private value: unknown = undefined;
      private onFulfilledCallbacks: Reaction[] = [];
      private onRejectedCallbacks: Reaction[] = [];
      private rejectionRecord: { reason: unknown; handled: boolean } | null = null;

      constructor(executor: (resolve: ResolveFn, reject: RejectFn) => void) {
        let settled = false;

        const fulfill = (val: unknown) => {
          this.state = 'fulfilled';
          this.value = val;
          const reactions = this.onFulfilledCallbacks.splice(0);
          this.onRejectedCallbacks.length = 0;

          reactions.forEach(({ cb, resolve: res, reject: rej, label }) => {
            const cbInstrumented = isInstrumentedFn(cb);
            enqueueMicrotask(() => {
              try {
                const result = cb(this.value);
                res(result);
              } catch (err) {
                rej(err);
              }
            }, label, cbInstrumented);
          });
        };

        const rejectInternal = (reason: unknown) => {
          this.state = 'rejected';
          this.value = reason;
          const reactions = this.onRejectedCallbacks.splice(0);
          this.onFulfilledCallbacks.length = 0;

          if (reactions.length === 0) {
            const record = { reason, handled: false };
            this.rejectionRecord = record;
            unhandledRejections.push(record);
          }

          reactions.forEach(({ cb, resolve: res, reject: rej, label }) => {
            const cbInstrumented = isInstrumentedFn(cb);
            enqueueMicrotask(() => {
              try {
                const result = cb(this.value);
                res(result);
              } catch (err) {
                rej(err);
              }
            }, label, cbInstrumented);
          });
        };

        const resolve: ResolveFn = (val?: unknown) => {
          if (settled) return;
          settled = true;

          if (val === this) {
            rejectInternal(new TypeError('Chaining cycle detected for promise'));
            return;
          }

          if (isThenable(val)) {
            let thenCalled = false;
            try {
              val.then(
                (y?: unknown) => {
                  if (thenCalled) return;
                  thenCalled = true;
                  if (isThenable(y)) {
                    settled = false;
                    resolve(y);
                  } else {
                    fulfill(y);
                  }
                },
                (r?: unknown) => {
                  if (thenCalled) return;
                  thenCalled = true;
                  rejectInternal(r);
                }
              );
            } catch (err) {
              if (!thenCalled) {
                rejectInternal(err);
              }
            }
            return;
          }

          fulfill(val);
        };

        const reject: RejectFn = (reason?: unknown) => {
          if (settled) return;
          settled = true;
          rejectInternal(reason);
        };

        try {
          executor(resolve, reject);
        } catch (err) {
          reject(err);
        }
      }

      then(
        onFulfilled?: ThenCallback,
        onRejected?: CatchCallback,
        customLabel?: string
      ): SandboxPromise {
        if (this.rejectionRecord && typeof onRejected === 'function') {
          this.rejectionRecord.handled = true;
        }
        return new SandboxPromise((resolve, reject) => {
          const fulfilledReaction: Reaction = {
            cb: typeof onFulfilled === 'function' ? onFulfilled : (v: unknown) => v,
            resolve,
            reject,
            label: customLabel || 'Promise.then callback',
          };

          const rejectedReaction: Reaction = {
            cb:
              typeof onRejected === 'function'
                ? onRejected
                : (err: unknown) => {
                    throw err;
                  },
            resolve,
            reject,
            label: customLabel || 'Promise.catch callback',
          };

          if (this.state === 'fulfilled') {
            const cbInstrumented = isInstrumentedFn(fulfilledReaction.cb);
            enqueueMicrotask(() => {
              try {
                const result = fulfilledReaction.cb(this.value);
                resolve(result);
              } catch (err) {
                reject(err);
              }
            }, fulfilledReaction.label, cbInstrumented);
          } else if (this.state === 'rejected') {
            if (this.rejectionRecord) {
              this.rejectionRecord.handled = true;
            }
            const cbInstrumented = isInstrumentedFn(rejectedReaction.cb);
            enqueueMicrotask(() => {
              try {
                const result = rejectedReaction.cb(this.value);
                resolve(result);
              } catch (err) {
                reject(err);
              }
            }, rejectedReaction.label, cbInstrumented);
          } else {
            this.onFulfilledCallbacks.push(fulfilledReaction);
            this.onRejectedCallbacks.push(rejectedReaction);
          }
        });
      }

      catch(onRejected?: CatchCallback): SandboxPromise {
        return this.then(undefined, onRejected);
      }

      finally(onFinally?: (() => unknown) | null): SandboxPromise {
        if (typeof onFinally !== 'function') {
          return this.then(onFinally as undefined, onFinally as undefined);
        }
        return this.then(
          (val) => SandboxPromise.resolve(onFinally()).then(() => val),
          (err) =>
            SandboxPromise.resolve(onFinally()).then(() => {
              throw err;
            })
        );
      }

      static resolve(val?: unknown): SandboxPromise {
        if (val instanceof SandboxPromise) return val;
        return new SandboxPromise((resolve) => resolve(val));
      }

      static reject(reason?: unknown): SandboxPromise {
        return new SandboxPromise((_, reject) => reject(reason));
      }

      static all(iterable: Iterable<unknown>): SandboxPromise {
        return new SandboxPromise((resolve, reject) => {
          const items = Array.from(iterable);
          if (items.length === 0) {
            resolve([]);
            return;
          }
          const results: unknown[] = new Array(items.length);
          let completed = 0;
          items.forEach((item, idx) => {
            SandboxPromise.resolve(item).then(
              (val) => {
                results[idx] = val;
                completed++;
                if (completed === items.length) {
                  resolve(results);
                }
              },
              (err) => reject(err)
            );
          });
        });
      }

      static race(iterable: Iterable<unknown>): SandboxPromise {
        return new SandboxPromise((resolve, reject) => {
          for (const item of iterable) {
            SandboxPromise.resolve(item).then(resolve, reject);
          }
        });
      }

      static allSettled(iterable: Iterable<unknown>): SandboxPromise {
        return new SandboxPromise((resolve) => {
          const items = Array.from(iterable);
          if (items.length === 0) {
            resolve([]);
            return;
          }
          const results: unknown[] = new Array(items.length);
          let completed = 0;
          items.forEach((item, idx) => {
            SandboxPromise.resolve(item).then(
              (value) => {
                results[idx] = { status: 'fulfilled', value };
                completed++;
                if (completed === items.length) resolve(results);
              },
              (reason) => {
                results[idx] = { status: 'rejected', reason };
                completed++;
                if (completed === items.length) resolve(results);
              }
            );
          });
        });
      }

      static any(iterable: Iterable<unknown>): SandboxPromise {
        return new SandboxPromise((resolve, reject) => {
          const items = Array.from(iterable);
          if (items.length === 0) {
            reject(new Error('AggregateError: All promises were rejected'));
            return;
          }
          const errors: unknown[] = new Array(items.length);
          let rejectedCount = 0;
          items.forEach((item, idx) => {
            SandboxPromise.resolve(item).then(
              (val) => resolve(val),
              (err) => {
                errors[idx] = err;
                rejectedCount++;
                if (rejectedCount === items.length) {
                  reject(new Error(`AggregateError: All promises were rejected (${errors.length})`));
                }
              }
            );
          });
        });
      }

      static withResolvers(): { promise: SandboxPromise; resolve: ResolveFn; reject: RejectFn } {
        let resolve!: ResolveFn;
        let reject!: RejectFn;
        const promise = new SandboxPromise((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      }
    }

    // Async/await generator runner using SandboxPromise
    const runAsyncGenerator = (
      fnName: string,
      fnLine: number,
      genFn: () => Generator<unknown, unknown, unknown>
    ): SandboxPromise => {
      return new SandboxPromise((resolve, reject) => {
        const gen = genFn();

        const step = (method: 'next' | 'throw', arg: unknown) => {
          callStack.push(fnName);
          snap(
            fnLine,
            currentPhaseFromStack(),
            method === 'next' ? `Running async ${fnName}` : `Throwing error into async ${fnName}`
          );

          let res: IteratorResult<unknown, unknown>;
          try {
            res = method === 'next' ? gen.next(arg) : gen.throw(arg);
          } catch (err) {
            callStack.pop();
            snap(activeLine, currentPhaseFromStack(), `Async ${fnName} rejected`);
            reject(err);
            return;
          }

          if (res.done) {
            callStack.pop();
            snap(activeLine, currentPhaseFromStack(), `Async ${fnName} resolved`);
            resolve(res.value);
            return;
          }

          callStack.pop();
          snap(
            activeLine,
            currentPhaseFromStack(),
            `Async ${fnName} suspended at await -> yielded to microtask`
          );

          SandboxPromise.resolve(res.value).then(
            (val) => step('next', val),
            (err) => step('throw', err),
            `await resume (${fnName})`
          );
        };

        step('next', undefined);
      });
    };

    const instrumentCode = (
      source: string
    ): { code: string; syntaxError: string | null } => {
      let ast: AstNode;
      try {
        ast = parse(source, {
          ecmaVersion: 'latest',
          sourceType: 'script',
          locations: true,
        }) as unknown as AstNode;
      } catch (error) {
        return { code: source, syntaxError: formatRuntimeValue(error) };
      }

      const edits: SourceEdit[] = [];
      let seq = 0;

      const addEdit = (start: number, end: number, text: string) => {
        edits.push({ start, end, text, seq: ++seq });
      };

      const getFunctionName = (node: AstNode, parent?: AstNode): string => {
        if (node.type === 'FunctionDeclaration' && node.id?.name) {
          return node.id.name;
        }
        if (parent) {
          if (parent.type === 'VariableDeclarator' && parent.id?.type === 'Identifier' && parent.id.name) {
            return parent.id.name;
          }
          if (parent.type === 'AssignmentExpression' && parent.left) {
            if (parent.left.type === 'Identifier' && parent.left.name) return parent.left.name;
            if (
              parent.left.type === 'MemberExpression' &&
              parent.left.property?.type === 'Identifier' &&
              parent.left.property.name
            ) {
              return parent.left.property.name;
            }
          }
          if ((parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && parent.key) {
            if (parent.key.type === 'Identifier' && parent.key.name) return parent.key.name;
            if (parent.key.type === 'PrivateIdentifier' && parent.key.name) return `#${parent.key.name}`;
          }
          if (parent.type === 'Property' && parent.key) {
            if (parent.key.type === 'Identifier' && parent.key.name) return parent.key.name;
          }
          if (parent.type === 'CallExpression' && parent.callee) {
            const calleeName =
              parent.callee.name ||
              (parent.callee.property && parent.callee.property.name) ||
              '';
            if (calleeName === 'setTimeout') return 'setTimeout callback';
            if (calleeName === 'setInterval') return 'setInterval callback';
            if (calleeName === 'then') return 'Promise.then callback';
            if (calleeName === 'catch') return 'Promise.catch callback';
            if (calleeName === 'finally') return 'Promise.finally callback';
            if (calleeName === 'queueMicrotask') return 'queueMicrotask callback';
          }
        }
        return 'anonymous function';
      };

      const isCustomQueueCall = (callNode: AstNode): 'macro' | 'micro' | null => {
        const firstArg = callNode.arguments?.[0];
        if (
          !firstArg ||
          (firstArg.type !== 'ArrowFunctionExpression' &&
            firstArg.type !== 'FunctionExpression' &&
            firstArg.type !== 'Identifier')
        ) {
          return null;
        }
        if (callNode.callee?.type === 'MemberExpression') {
          const objName = callNode.callee.object?.name || '';
          const isGlobalObj =
            objName === 'window' || objName === 'globalThis' || objName === 'global';
          if (!isGlobalObj) {
            const propName = callNode.callee.property?.name || '';
            if (propName === 'queueMacrotask') return 'macro';
            if (propName === 'queueMicrotask') return 'micro';
          }
        }
        return null;
      };

      const visit = (node: AstNode, parent?: AstNode) => {
        if (!isAstNode(node)) return;

        let pendingCustomQueueClose: (() => void) | null = null;
        let pendingFunctionClose: (() => void) | null = null;
        let pendingAwaitClose: (() => void) | null = null;
        let pendingNonBlockClose: (() => void) | null = null;

        // 1. Statement-level snapshots & non-block body wrapping (including loop guard)
        const isStatement = STATEMENT_TYPES.has(node.type);
        if (isStatement && node.loc && typeof node.start === 'number') {
          let skipSnap = false;
          if (parent) {
            if (
              parent.type === 'ForStatement' &&
              (parent.init === node || parent.test === node || parent.update === node)
            ) {
              skipSnap = true;
            }
            if ((parent.type === 'ForInStatement' || parent.type === 'ForOfStatement') && parent.left === node) {
              skipSnap = true;
            }
            if (parent.type === 'LabeledStatement') {
              skipSnap = true;
            }
          }

          if (!skipSnap) {
            const isLoopBody = Boolean(parent && LOOP_TYPES.has(parent.type) && parent.body === node);
            const isIfBranch = Boolean(
              parent &&
                parent.type === 'IfStatement' &&
                (parent.consequent === node || parent.alternate === node)
            );
            const isNonBlockBody = (isLoopBody || isIfBranch) && node.type !== 'BlockStatement';

            if (isNonBlockBody) {
              const prefix = isLoopBody
                ? `{ __tickLoop(); __snap(${node.loc.start.line}); `
                : `{ __snap(${node.loc.start.line}); `;
              addEdit(node.start, node.start, prefix);
              pendingNonBlockClose = () => addEdit(node.end, node.end, ` }`);
            } else {
              addEdit(node.start, node.start, `__snap(${node.loc.start.line});\n`);
            }
          }
        }

        // Loop guard for BlockStatement loop bodies
        if (
          node.type === 'BlockStatement' &&
          parent &&
          LOOP_TYPES.has(parent.type) &&
          parent.body === node
        ) {
          addEdit(node.start + 1, node.start + 1, `\n__tickLoop();\n`);
        }

        // 2. Custom EventLoopSimulation queueMacrotask / queueMicrotask wrappers
        if (node.type === 'CallExpression') {
          const queueKind = isCustomQueueCall(node);
          const firstArg = node.arguments?.[0];
          if (queueKind && firstArg) {
            if (queueKind === 'macro') {
              addEdit(firstArg.start, firstArg.start, `__wrapMacro(`);
              pendingCustomQueueClose = () =>
                addEdit(firstArg.end, firstArg.end, `, "cb_timeout")`);
            } else {
              addEdit(firstArg.start, firstArg.start, `__wrapMicro(`);
              pendingCustomQueueClose = () =>
                addEdit(firstArg.end, firstArg.end, `, "cb_microtask")`);
            }
          }
        }

        // 3. AwaitExpression -> (yield (arg))
        if (node.type === 'AwaitExpression' && node.argument) {
          addEdit(node.start, node.argument.start, `(yield (`);
          pendingAwaitClose = () => addEdit(node.end, node.end, `))`);
        }

        // 4. Function instrumentation (sync stack vs async generator)
        const isFunction =
          node.type === 'FunctionDeclaration' ||
          node.type === 'FunctionExpression' ||
          node.type === 'ArrowFunctionExpression';

        if (isFunction && node.body && node.loc) {
          const isQueueArg =
            parent?.type === 'CallExpression' && isCustomQueueCall(parent) !== null;

          if (!isQueueArg) {
            const name = getFunctionName(node, parent);
            const startLine = node.loc.start.line;
            const endLine = node.loc.end.line;

            if (node.async && !node.generator) {
              // Strip `async` keyword
              if (
                parent &&
                (parent.type === 'MethodDefinition' ||
                  (parent.type === 'Property' && parent.method)) &&
                parent.key
              ) {
                const headerSlice = source.slice(parent.start, parent.key.start);
                const match = /\basync\b\s*/.exec(headerSlice);
                if (match) {
                  addEdit(
                    parent.start + match.index,
                    parent.start + match.index + match[0].length,
                    ''
                  );
                }
              } else if (source.slice(node.start, node.start + 5) === 'async') {
                const afterAsync = source.slice(node.start + 5);
                const wsMatch = /^\s*/.exec(afterAsync);
                const wsLen = wsMatch ? wsMatch[0].length : 0;
                addEdit(node.start, node.start + 5 + wsLen, '');
              }

              if (node.body.type === 'BlockStatement') {
                addEdit(
                  node.body.start + 1,
                  node.body.start + 1,
                  `\nreturn __async(${JSON.stringify(name)}, ${startLine}, function* () {\n`
                );
                pendingFunctionClose = () =>
                  addEdit(node.body!.end - 1, node.body!.end - 1, `\n}.bind(this));\n`);
              } else {
                const arrowIdx = source.lastIndexOf('=>', node.body.start - 1);
                const insertStart = arrowIdx !== -1 ? arrowIdx + 2 : node.body.start;
                addEdit(
                  insertStart,
                  insertStart,
                  ` { return __async(${JSON.stringify(name)}, ${startLine}, function* () { return `
                );
                pendingFunctionClose = () =>
                  addEdit(node.end, node.end, `; }.bind(this)); }`);
              }
            } else {
              if (node.body.type === 'BlockStatement') {
                addEdit(
                  node.body.start + 1,
                  node.body.start + 1,
                  `\n__pushStack(${JSON.stringify(name)}, ${startLine});\ntry {\n`
                );
                pendingFunctionClose = () =>
                  addEdit(
                    node.body!.end - 1,
                    node.body!.end - 1,
                    `\n} finally {\n__popStack(${endLine});\n}\n`
                  );
              } else {
                const arrowIdx = source.lastIndexOf('=>', node.body.start - 1);
                const insertStart = arrowIdx !== -1 ? arrowIdx + 2 : node.body.start;
                addEdit(
                  insertStart,
                  insertStart,
                  ` { __pushStack(${JSON.stringify(name)}, ${startLine}); try { return `
                );
                pendingFunctionClose = () =>
                  addEdit(
                    node.end,
                    node.end,
                    `; } finally { __popStack(${endLine}); } }`
                  );
              }
            }
          }
        }

        // Visit children in AST key order
        Object.keys(node).forEach((key) => {
          if (key === 'loc') return;
          const child = node[key];
          if (Array.isArray(child)) {
            child.forEach((item) => {
              if (isAstNode(item)) visit(item, node);
            });
          } else if (isAstNode(child)) {
            visit(child, node);
          }
        });

        // Push closing edits in reverse nesting order (innermost first)
        if (pendingFunctionClose) pendingFunctionClose();
        if (pendingAwaitClose) pendingAwaitClose();
        if (pendingCustomQueueClose) pendingCustomQueueClose();
        if (pendingNonBlockClose) pendingNonBlockClose();
      };

      visit(ast);

      edits.sort((a, b) => {
        if (b.start !== a.start) return b.start - a.start;
        if (b.end !== a.end) return b.end - a.end;
        return b.seq - a.seq;
      });

      const transformed = edits.reduce(
        (acc, edit) => acc.slice(0, edit.start) + edit.text + acc.slice(edit.end),
        source
      );

      return { code: transformed, syntaxError: null };
    };

    const sandbox: Record<string, unknown> = {
      __snap: (line: number) => {
        snap(line, currentPhaseFromStack(), `Executing line ${line}`);
      },
      __tickLoop: () => {
        loopCounter++;
        if (loopCounter > MAX_LOOP_ITERATIONS) {
          throw new Error(
            `Infinite loop protection: exceeded ${MAX_LOOP_ITERATIONS} loop iterations.`
          );
        }
      },
      __pushStack: (name: string, line: number) => {
        callStack.push(name);
        snap(line, currentPhaseFromStack(), `Pushed "${name}" onto Call Stack`);
      },
      __popStack: (line: number) => {
        const phaseBeforePop = currentPhaseFromStack();
        const popped = callStack.pop();
        snap(
          line,
          phaseBeforePop,
          popped ? `Popped "${popped}" from Call Stack` : 'Popped frame from Call Stack'
        );
      },
      __async: runAsyncGenerator,
      __wrapMacro: (cb: (...args: unknown[]) => unknown, name = 'macrotask') =>
        wrapCustomMacrotask(cb, name),
      __wrapMicro: (cb: (...args: unknown[]) => unknown, name = 'microtask') =>
        enqueueMicrotask(cb, name),
      console: {
        log: (...args: unknown[]) => recordConsole('log', args),
        info: (...args: unknown[]) => recordConsole('info', args),
        warn: (...args: unknown[]) => recordConsole('warn', args),
        error: (...args: unknown[]) => recordConsole('error', args),
        clear: () => {
          currentLogs.length = 0;
          consoleEntries.length = 0;
          snap(activeLine, currentPhaseFromStack(), 'Cleared console');
        },
      },
      setTimeout: (cb: (...args: unknown[]) => unknown, delay = 0, ...args: unknown[]) => {
        if (typeof cb !== 'function') return 0;
        const delayMs = typeof delay === 'number' && !Number.isNaN(delay) ? delay : 0;
        return scheduleWebTimer(cb, delayMs, args, false);
      },
      clearTimeout: (id: unknown) => {
        clearWebTimer(id);
      },
      setInterval: (cb: (...args: unknown[]) => unknown, delay = 0, ...args: unknown[]) => {
        if (typeof cb !== 'function') return 0;
        const delayMs = typeof delay === 'number' && !Number.isNaN(delay) ? delay : 0;
        return scheduleWebTimer(cb, delayMs, args, true);
      },
      clearInterval: (id: unknown) => {
        clearWebTimer(id);
      },
      queueMicrotask: (cb: (...args: unknown[]) => unknown) => {
        if (typeof cb !== 'function') return;
        enqueueMicrotask(cb, 'queueMicrotask callback');
      },
      requestAnimationFrame: (cb: (...args: unknown[]) => unknown) => {
        if (typeof cb !== 'function') return 0;
        return scheduleWebTimer(
          () => cb(virtualClock),
          16,
          [],
          false,
          'requestAnimationFrame (16ms)',
          'timeout'
        );
      },
      cancelAnimationFrame: (id: unknown) => {
        clearWebTimer(id);
      },
      performance: {
        now: () => virtualClock,
      },
      Math,
      JSON,
      Date,
      Array,
      Object,
      Map,
      Set,
      WeakMap,
      WeakSet,
      RegExp,
      Error,
      TypeError,
      RangeError,
      Number,
      String,
      Boolean,
      Symbol,
      BigInt,
      parseInt,
      parseFloat,
      isNaN,
      isFinite,
      Promise: SandboxPromise,
      fetch: (url: unknown) => {
        const urlStr = String(url);
        const fetchLabel = `fetch ("${urlStr}")`;
        const registeredLine = activeLine;

        return new SandboxPromise((resolve) => {
          scheduleWebTimer(
            () => {
              resolve({
                ok: true,
                status: 200,
                url: urlStr,
                json: () => SandboxPromise.resolve({ data: 'mock payload', url: urlStr }),
                text: () => SandboxPromise.resolve('mock payload text'),
              });
            },
            0,
            [],
            false,
            fetchLabel,
            'fetch'
          );
          activeLine = registeredLine;
        });
      },
    };

    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.global = sandbox;
    sandbox.self = sandbox;

    // Initial idle step before script runs
    if (!this.rawCode.trim()) {
      snap(0, 'idle', 'Editor is empty — write JavaScript to trace execution');
      return steps;
    }

    snap(1, 'idle', 'Program loaded and ready to execute');

    const { code: instrumentedSource, syntaxError } = instrumentCode(this.rawCode);
    if (syntaxError) {
      currentLogs.push(`Syntax Error: ${syntaxError}`);
      consoleEntries.push({ type: 'error', message: `Syntax Error: ${syntaxError}`, line: 1 });
      snap(1, 'error', `Syntax Error: ${syntaxError}`, syntaxError);
      return steps;
    }

    let runner: (sb: Record<string, unknown>) => unknown;
    try {
      runner = new Function('sandbox', `with (sandbox) {\n${instrumentedSource}\n}`) as (
        sb: Record<string, unknown>
      ) => unknown;
    } catch (compileError) {
      const msg = formatRuntimeValue(compileError);
      currentLogs.push(`Compilation Error: ${msg}`);
      consoleEntries.push({ type: 'error', message: `Compilation Error: ${msg}`, line: 1 });
      snap(1, 'error', `Compilation Error: ${msg}`, msg);
      return steps;
    }

    callStack.push('main (global)');
    snap(1, 'sync', 'Pushed global execution context (main) onto Call Stack');

    try {
      runner(sandbox);
    } catch (runtimeError) {
      const msg = formatRuntimeValue(runtimeError);
      currentLogs.push(`Runtime Error: ${msg}`);
      consoleEntries.push({ type: 'error', message: `Runtime Error: ${msg}`, line: activeLine });
      snap(activeLine, 'error', `Runtime Error: ${msg}`, msg);
    }

    if (callStack.length > 0) {
      callStack.pop();
    }
    snap(activeLine, 'sync', 'Global script (main) finished and popped from Call Stack');

    // Promote 0ms Web API tasks that completed while synchronous script ran
    promoteDueTimers(true);

    // Virtual Event Loop
    let cycles = 0;
    while (
      (microtaskQueue.length > 0 || macrotaskQueue.length > 0 || pendingTimers.length > 0) &&
      cycles < MAX_EVENT_LOOP_CYCLES &&
      !stepLimitReached
    ) {
      cycles++;

      // 1. Drain ALL microtasks before moving to any macrotask
      while (microtaskQueue.length > 0 && !stepLimitReached) {
        const microtask = microtaskQueue[0];
        try {
          microtask.cb();
        } catch (err) {
          const msg = `Uncaught Error in microtask: ${formatRuntimeValue(err)}`;
          currentLogs.push(msg);
          consoleEntries.push({ type: 'error', message: msg, line: activeLine });
          if (microtaskQueue[0]?.id === microtask.id) {
            microtaskQueue.shift();
          }
          snap(activeLine, 'error', msg, msg);
        }
        // Any 0ms timers still in Web APIs can complete if already due
        promoteDueTimers(true);
      }

      // 2. If Macrotask Queue is empty, advance virtual clock to next Web API timer
      if (macrotaskQueue.length === 0 && pendingTimers.length > 0 && !stepLimitReached) {
        promoteDueTimers(false);
      }

      // 3. Execute ONE Macrotask per event loop tick
      if (macrotaskQueue.length > 0 && !stepLimitReached) {
        macrotaskQueue.sort((a, b) => a.dueTime - b.dueTime || a.order - b.order);
        const macrotask = macrotaskQueue[0];
        try {
          macrotask.cb(...macrotask.args);
        } catch (err) {
          const msg = `Uncaught Error in macrotask: ${formatRuntimeValue(err)}`;
          currentLogs.push(msg);
          consoleEntries.push({ type: 'error', message: msg, line: activeLine });
          if (macrotaskQueue[0]?.id === macrotask.id) {
            macrotaskQueue.shift();
          }
          if (macrotask.apiId) {
            const apiIdx = webAPIs.findIndex((w) => w.id === macrotask.apiId);
            if (apiIdx !== -1) webAPIs.splice(apiIdx, 1);
          }
          snap(activeLine, 'error', msg, msg);
        }
      }
    }

    if (cycles >= MAX_EVENT_LOOP_CYCLES && !stepLimitReached) {
      const haltMsg = `Execution safety limit: halted after ${MAX_EVENT_LOOP_CYCLES} event loop cycles.`;
      currentLogs.push(haltMsg);
      consoleEntries.push({ type: 'warn', message: haltMsg, line: activeLine });
      snap(activeLine, 'error', haltMsg, haltMsg);
    }

    for (const rec of unhandledRejections) {
      if (!rec.handled) {
        const msg = `UnhandledPromiseRejection: ${formatRuntimeValue(rec.reason)}`;
        currentLogs.push(msg);
        consoleEntries.push({ type: 'warn', message: msg, line: activeLine });
      }
    }

    callStack.length = 0;
    if (!stepLimitReached) {
      snap(0, 'complete', 'Execution complete — Call Stack, Web APIs, and all queues are empty');
    }

    return steps;
  }
}
