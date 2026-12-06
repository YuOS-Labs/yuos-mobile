import { useEffect } from "react";
import { useSettingsStore } from "../../../stores/settingsStore";

/**
 * Web settings route — opens the settings modal overlay.
 * The actual settings UI lives in components/settings/ (sidebar-nav modal).
 * This route exists only to satisfy Expo Router; if someone navigates
 * directly to /settings, it auto-opens the modal.
 */
export default function SettingsWebPage() {
  const openModal = useSettingsStore((s) => s.openSettingsModal);

  useEffect(() => {
    openModal();
  }, [openModal]);

  return (
    <div className="flex-1 flex items-center justify-center bg-surface-page dark:bg-dark-surface-page">
      <p className="text-sm text-ink-muted dark:text-dark-ink-muted">
        Settings open in overlay…
      </p>
    </div>
  );
}
