import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  /** Auto-dismiss duration in ms. 0 = persistent until manually dismissed. */
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, type?: ToastType, duration?: number) => void;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

/** Monotonic counter for toast IDs. No reset needed — IDs are ephemeral. */
let nextId = 0;

const MAX_TOASTS = 5;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],

  show: (message, type = 'info', duration = 4000) => {
    const id = `toast-${++nextId}`;
    set((s) => ({
      toasts: [...s.toasts.slice(-(MAX_TOASTS - 1)), { id, message, type, duration }],
    }));

    if (duration > 0) {
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, duration);
    }
  },

  dismiss: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  dismissAll: () => set({ toasts: [] }),
}));
