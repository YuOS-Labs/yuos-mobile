/**
 * todoStore — Zustand store for native todos with optimistic UI.
 *
 * Manages tasks and lists from the computer's Calendar app, with rollback.
 */
import { create } from 'zustand';
import {
  getTodos as apiGetTodos,
  getTodoLists as apiGetTodoLists,
  createTodo as apiCreateTodo,
  updateTodo as apiUpdateTodo,
  deleteTodo as apiDeleteTodo,
  toggleTodo as apiToggleTodo,
  type Todo,
  type TodoList,
  type TodoCreatePayload,
  type TodoUpdatePayload,
} from '../services/todoApi';

interface TodoState {
  todos: Todo[];
  lists: TodoList[];
  selectedListId: string | null;  // null = all lists
  isLoading: boolean;
  error: string | null;
  lastFetched: number | null;

  setSelectedList: (id: string | null) => void;

  // Todos
  fetchTodos: () => Promise<void>;
  createTodo: (data: TodoCreatePayload) => Promise<Todo | null>;
  updateTodo: (id: string, data: TodoUpdatePayload) => Promise<Todo | null>;
  deleteTodo: (id: string) => Promise<boolean>;
  toggleTodo: (id: string) => Promise<boolean>;

  // Lists
  fetchLists: () => Promise<void>;

  // Derived
  pendingTodos: () => Todo[];
  completedTodos: () => Todo[];
  todosForList: (listId: string | null) => Todo[];
}

export const useTodoStore = create<TodoState>((set, get) => ({
  todos: [],
  lists: [],
  selectedListId: null,
  isLoading: false,
  error: null,
  lastFetched: null,

  setSelectedList: (id) => set({ selectedListId: id }),

  // ── Todos ──────────────────────────────────────────────────────────────

  fetchTodos: async () => {
    set({ isLoading: true, error: null });
    try {
      const [todosResp, listsResp] = await Promise.all([
        apiGetTodos(),
        apiGetTodoLists(),
      ]);
      set({
        todos: todosResp.todos,
        lists: listsResp.lists,
        isLoading: false,
        lastFetched: Date.now(),
      });
    } catch (e: unknown) {
      // NEVER surface raw backend/network messages to UI — this `error`
      // string is rendered directly in todos.tsx error state.
      if (__DEV__) console.warn('[todoStore] fetchTodos failed:', e);
      set({
        isLoading: false,
        error: "We couldn't load your todos. Pull to refresh or try again.",
      });
    }
  },

  createTodo: async (data) => {
    const tempId = `temp_${Date.now()}`;
    const optimistic: Todo = {
      id: tempId,
      title: data.title,
      notes: data.notes ?? null,
      due_date: data.due_date ?? null,
      due_time: data.due_time ?? null,
      priority: data.priority ?? 0,
      is_completed: false,
      completed_at: null,
      list_id: data.list_id ?? null,
      reminders: [],
      created_at: new Date().toISOString(),
    };
    set((s) => ({ todos: [optimistic, ...s.todos] }));

    try {
      const resp = await apiCreateTodo(data);
      set((s) => ({
        todos: s.todos.map((t) => (t.id === tempId ? resp.todo : t)),
      }));
      return resp.todo;
    } catch {
      set((s) => ({ todos: s.todos.filter((t) => t.id !== tempId) }));
      return null;
    }
  },

  updateTodo: async (id, data) => {
    const prev = get().todos.find((t) => t.id === id);
    if (!prev) return null;

    set((s) => ({
      todos: s.todos.map((t) => (t.id === id ? { ...t, ...data } : t)),
    }));

    try {
      const resp = await apiUpdateTodo(id, data);
      set((s) => ({
        todos: s.todos.map((t) => (t.id === id ? resp.todo : t)),
      }));
      return resp.todo;
    } catch {
      set((s) => ({
        todos: s.todos.map((t) => (t.id === id ? prev : t)),
      }));
      return null;
    }
  },

  deleteTodo: async (id) => {
    const prev = get().todos.find((t) => t.id === id);
    set((s) => ({ todos: s.todos.filter((t) => t.id !== id) }));

    try {
      await apiDeleteTodo(id);
      return true;
    } catch {
      if (prev) set((s) => ({ todos: [...s.todos, prev] }));
      return false;
    }
  },

  toggleTodo: async (id) => {
    const prev = get().todos.find((t) => t.id === id);
    if (!prev) return false;

    // Optimistic toggle
    set((s) => ({
      todos: s.todos.map((t) =>
        t.id === id
          ? {
              ...t,
              is_completed: !t.is_completed,
              completed_at: !t.is_completed ? new Date().toISOString() : null,
            }
          : t,
      ),
    }));

    try {
      const resp = await apiToggleTodo(id, !prev.is_completed);
      set((s) => ({
        todos: s.todos.map((t) => (t.id === id ? resp.todo : t)),
      }));
      return true;
    } catch {
      set((s) => ({
        todos: s.todos.map((t) => (t.id === id ? prev : t)),
      }));
      return false;
    }
  },

  // ── Lists ──────────────────────────────────────────────────────────────

  fetchLists: async () => {
    try {
      const resp = await apiGetTodoLists();
      set({ lists: resp.lists });
    } catch {
      // silent
    }
  },

  // ── Derived ────────────────────────────────────────────────────────────

  pendingTodos: () => get().todos.filter((t) => !t.is_completed),
  completedTodos: () => get().todos.filter((t) => t.is_completed),
  todosForList: (listId) => {
    const todos = get().todos;
    if (!listId) return todos;
    return todos.filter((t) => t.list_id === listId);
  },
}));
