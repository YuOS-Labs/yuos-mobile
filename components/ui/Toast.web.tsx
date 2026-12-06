import { useToastStore, type Toast as ToastItem, type ToastType } from '../../stores/toastStore';
import {
  CheckCircle,
  AlertTriangle,
  AlertCircle,
  Info,
  X,
} from './symbols';

const ICONS: Record<ToastType, React.ComponentType<{ size: number; className?: string }>> = {
  success: CheckCircle,
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

const TYPE_CLASSES: Record<ToastType, string> = {
  error: 'bg-status-error-bg dark:bg-dark-status-error-bg border-status-error-border dark:border-dark-status-error-border text-status-error dark:text-dark-status-error',
  success: 'bg-status-success-bg dark:bg-dark-status-success-bg border-status-success-border dark:border-dark-status-success-border text-status-success dark:text-dark-status-success',
  warning: 'bg-status-warning-bg dark:bg-dark-status-warning-bg border-status-warning-border dark:border-dark-status-warning-border text-status-warning dark:text-dark-status-warning',
  info: 'bg-status-info-bg dark:bg-dark-status-info-bg border-status-info-border dark:border-dark-status-info-border text-status-info dark:text-dark-status-info',
};

function SingleToast({ toast }: { toast: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const Icon = ICONS[toast.type];

  return (
    <div
      className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border shadow-md text-sm font-medium mb-2 animate-toast-in ${TYPE_CLASSES[toast.type]}`}
      role="alert"
    >
      <Icon size={16} className="flex-shrink-0" />
      <span className="flex-1">{toast.message}</span>
      <button
        onClick={() => dismiss(toast.id)}
        className="p-0.5 rounded hover:opacity-70 transition-opacity flex-shrink-0"
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  );
}

/** Render once at the web app root */
export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-full max-w-md px-4 pointer-events-auto">
      {toasts.map((t) => (
        <SingleToast key={t.id} toast={t} />
      ))}
    </div>
  );
}
