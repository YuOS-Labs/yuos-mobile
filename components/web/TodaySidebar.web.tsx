/**
 * TodaySidebar — Web-only Today sidebar (320px, left of chat) with a summary
 * of upcoming events, pending to-dos and today's reminders.
 */
import { Calendar, Bell, RefreshCw, CheckSquare } from '../ui/symbols';
import useTodayData from '../../hooks/today/useTodayData';

function SummaryCard({ icon: Icon, color, primary, secondary }: { icon: typeof Calendar; color: string; primary: string; secondary: string }) {
  return (
    <div className="rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised p-3 min-h-[72px] flex flex-col justify-between">
      <Icon size={16} style={{ color }} />
      <div className="mt-1.5">
        <p className="text-sm font-semibold leading-tight truncate text-ink-primary dark:text-dark-ink-primary">{primary}</p>
        <p className="text-xs text-ink-tertiary dark:text-dark-ink-tertiary truncate">{secondary}</p>
      </div>
    </div>
  );
}

// ─── Loading Skeleton ───

function TodaySkeleton() {
  return (
    <div className="p-3 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-[72px] rounded-xl bg-surface-muted dark:bg-dark-surface-muted animate-pulse"
          />
        ))}
      </div>
      <div className="space-y-2 mt-4">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-12 rounded-xl bg-surface-muted dark:bg-dark-surface-muted animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}

export function TodaySidebar() {
  const { events, todos, reminders, isLoading, error, refresh, isRefreshing } = useTodayData();

  return (
    <aside className="flex flex-col w-[320px] h-full border-r border-border dark:border-dark-border bg-surface-page dark:bg-dark-surface-page flex-shrink-0">
      <header className="flex items-center justify-between h-12 px-4 border-b border-border-subtle dark:border-dark-border-subtle flex-shrink-0">
        <h2 className="text-sm font-semibold text-ink-primary dark:text-dark-ink-primary">Today</h2>
        <button
          onClick={refresh}
          disabled={isRefreshing}
          className="w-7 h-7 flex items-center justify-center rounded-md text-ink-muted dark:text-dark-ink-muted hover:bg-surface-muted dark:hover:bg-dark-surface-muted transition-colors disabled:opacity-40"
          aria-label="Refresh"
          title="Refresh"
        >
          <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto sidebar-scroll">
        {isLoading ? (
          <TodaySkeleton />
        ) : error ? (
          <p className="p-6 text-center text-sm text-ink-tertiary dark:text-dark-ink-tertiary">{error}</p>
        ) : (
          <div className="p-3 grid grid-cols-2 gap-2">
            <SummaryCard icon={Calendar} color="#059669" primary={`${events.length} upcoming`} secondary={events[0]?.title ?? 'No events'} />
            <SummaryCard icon={CheckSquare} color="#3B82F6" primary={`${todos.length} pending`} secondary="To-Do" />
            <SummaryCard icon={Bell} color="#8B5CF6" primary={`${reminders.length} today`} secondary={reminders[0]?.todo.title ?? 'Reminders'} />
          </div>
        )}
      </div>
    </aside>
  );
}
