// Runs one React hook without a renderer. It covers what a hook needs that
// keeps refs and state, runs effects and reads stores: the hook is called once,
// its effects run, and it is called again when a store it reads or a state it
// holds changes. There is no tree, no context provider and no batching.
import React from 'react';

// Where React looks up the hook implementations of whoever is rendering.
const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
if (!internals || !('H' in internals)) throw new Error('tests/support/hooks.mjs does not know this version of React');

const changed = (before, after) => !before || !after || before.length !== after.length || after.some((value, i) => !Object.is(value, before[i]));

/**
 * Mounts `useHook(...args)`. Returns `{ current, renders, unmount() }`:
 * `current` is what the hook returned last.
 */
export function mount(useHook, ...args) {
  const cells = [];
  const pending = [];
  const view = { current: undefined, renders: 0, unmount };
  let at = 0;
  let mounted = true;
  let queued = false;

  const cell = (create) => (cells[at] ??= create(), cells[at++]);
  function schedule() {
    if (!mounted || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (mounted) render(); });
  }
  function effect(run, deps) {
    const c = cell(() => ({ effect: true }));
    if (deps !== undefined && !changed(c.deps, deps)) return;
    c.deps = deps;
    pending.push(() => {
      c.cleanup?.();
      const cleanup = run();
      c.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    });
  }
  function memo(make, deps) {
    const c = cell(() => ({}));
    if (changed(c.deps, deps)) { c.value = make(); c.deps = deps; }
    return c.value;
  }
  function reducer(reduce, first, init) {
    const c = cell(() => ({ value: init ? init(first) : first }));
    c.dispatch ??= (action) => {
      const next = reduce(c.value, action);
      if (Object.is(next, c.value)) return;
      c.value = next;
      schedule();
    };
    return [c.value, c.dispatch];
  }
  const hooks = {
    useRef: (value) => cell(() => ({ current: value })),
    useState: (first) => reducer((value, next) => (typeof next === 'function' ? next(value) : next), undefined, () => (typeof first === 'function' ? first() : first)),
    useReducer: reducer,
    useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: effect,
    useLayoutEffect: effect,
    useInsertionEffect: effect,
    useSyncExternalStore(subscribe, read) {
      const c = cell(() => ({ store: true }));
      c.read = read;
      c.value = read();
      if (c.subscribe !== subscribe) {
        c.cleanup?.();
        c.subscribe = subscribe;
        c.cleanup = subscribe(() => { if (!Object.is(c.read(), c.value)) schedule(); });
      }
      return c.value;
    },
    useDebugValue() {},
    useContext: (context) => context._currentValue,
    useId: () => cell(() => ({ id: `:t${cells.length}:` })).id,
  };
  const dispatcher = new Proxy(hooks, {
    get(target, name) {
      if (name in target || typeof name !== 'string') return target[name];
      throw new Error(`tests/support/hooks.mjs has no ${name}; add it there or use another hook`);
    },
  });

  function render() {
    at = 0;
    const before = internals.H;
    internals.H = dispatcher;
    try {
      view.current = useHook(...args);
    } finally {
      internals.H = before;
    }
    view.renders += 1;
    for (const run of pending.splice(0)) run();
  }
  function unmount() {
    mounted = false;
    for (const c of cells) c?.cleanup?.();
  }

  render();
  return view;
}
