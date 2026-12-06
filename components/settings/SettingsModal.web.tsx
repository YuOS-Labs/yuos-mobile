import { useEffect, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'expo-router';
import { X } from '../ui/symbols';
import { useSettingsStore } from '../../stores/settingsStore';
import { useAuthStore } from '../../stores/authStore';
import { SettingsModalContext } from './SettingsModalContext';
import { SettingsSidebar } from './SettingsSidebar.web';
import { SettingsContent } from './SettingsContent.web';
import type { SettingsSection } from './SettingsSidebar.web';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SettingsModal() {
  const isOpen = useSettingsStore((s) => s.isSettingsModalOpen);
  const closeModal = useSettingsStore((s) => s.closeSettingsModal);
  const disconnect = useAuthStore((s) => s.disconnect);
  const pathname = usePathname();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [activeSection, setActiveSection] = useState<SettingsSection>('general');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // Close on route change
  useEffect(() => {
    if (isOpen) closeModal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Keyboard: Escape to close + focus trap
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showLogoutConfirm) {
          setShowLogoutConfirm(false);
        } else {
          closeModal();
        }
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    },
    [closeModal, showLogoutConfirm],
  );

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement;
    requestAnimationFrame(() => {
      const firstFocusable = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE);
      firstFocusable?.focus();
    });

    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
      previousFocusRef.current?.focus();
    };
  }, [isOpen, handleKeyDown]);

  const handleLogout = async () => {
    try {
      await disconnect();
    } catch { /* ignore — logout clears state regardless */ }
    setShowLogoutConfirm(false);
    closeModal();
  };

  if (!isOpen) return null;

  return createPortal(
    <SettingsModalContext.Provider value={{ isModal: true, onClose: closeModal }}>
      {/* Backdrop */}
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div
          className="fixed inset-0 bg-black/40 dark:bg-black/60 backdrop-blur-sm transition-opacity duration-100"
          onClick={closeModal}
          aria-hidden="true"
        />

        {/* Panel — sidebar + content */}
        <div
          ref={panelRef}
          className="relative z-10 flex bg-surface-raised dark:bg-dark-surface-raised rounded-2xl shadow-xl transition-all duration-150"
          style={{ width: '90vw', maxWidth: '1024px', height: '90vh', maxHeight: '800px' }}
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
        >
          {/* Close button */}
          <button
            onClick={closeModal}
            className="absolute top-4 right-4 z-10 p-1.5 rounded-lg text-ink-tertiary dark:text-dark-ink-tertiary hover:text-ink-primary dark:hover:text-dark-ink-primary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors"
            aria-label="Close settings"
          >
            <X size={20} />
          </button>

          {/* Sidebar */}
          <SettingsSidebar
            activeSection={activeSection}
            onSectionChange={setActiveSection}
            onLogout={() => setShowLogoutConfirm(true)}
          />

          {/* Content */}
          <SettingsContent activeSection={activeSection} />
        </div>
      </div>

      {/* Logout confirmation dialog */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setShowLogoutConfirm(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-sm mx-4 p-6 rounded-2xl bg-surface-raised dark:bg-dark-surface-raised shadow-xl">
            <h3 className="text-lg font-semibold text-ink-primary dark:text-dark-ink-primary">Disconnect?</h3>
            <p className="mt-1 text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
              You'll need to pair with your computer again to use Yu.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-surface-sunken dark:bg-dark-surface-sunken text-ink-primary dark:text-dark-ink-primary border border-border dark:border-dark-border hover:bg-surface-page transition-colors"
                autoFocus
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2 text-sm font-medium rounded-lg text-status-error hover:bg-status-error hover:text-white transition-colors"
              >
                Disconnect
              </button>
            </div>
          </div>
        </div>
      )}
    </SettingsModalContext.Provider>,
    document.body,
  );
}
