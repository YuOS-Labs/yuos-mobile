import { useState, useEffect, useCallback } from 'react';
import { Slot } from 'expo-router';
import { WebSidebar } from '../../components/sidebar/WebSidebar';
import { UtilityRail } from '../../components/sidebar/UtilityRail';
import { SidebarToggle } from '../../components/sidebar/SidebarToggle';
import { TodaySidebar } from '../../components/web/TodaySidebar.web';
import { SettingsModal } from '../../components/settings/SettingsModal.web';
import { ToastContainer } from '../../components/ui/Toast';
import { useKeyboardShortcuts, SHORTCUT_EVENTS } from '../../hooks/useKeyboardShortcuts';
import { useShortcutEvent } from '../../hooks/useShortcutEvent';

type LayoutMode = 'mobile' | 'tablet' | 'desktop' | 'wide';

const TABLET_BREAKPOINT = 768;
const DESKTOP_BREAKPOINT = 1024;
const WIDE_BREAKPOINT = 1280;
const SIDEBAR_COLLAPSED_KEY = 'yu-sidebar-collapsed';

function useLayoutMode(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>('desktop');

  useEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      setMode(
        w >= WIDE_BREAKPOINT ? 'wide' : w >= DESKTOP_BREAKPOINT ? 'desktop' : w >= TABLET_BREAKPOINT ? 'tablet' : 'mobile',
      );
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return mode;
}

export default function WebTabLayout() {
  const mode = useLayoutMode();
  const isDesktopOrWide = mode === 'desktop' || mode === 'wide';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useKeyboardShortcuts();

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  useShortcutEvent(SHORTCUT_EVENTS.TOGGLE_SIDEBAR, toggleSidebar);

  return (
    <div className="flex h-screen overflow-hidden bg-surface-page dark:bg-dark-surface-page">
      <ToastContainer />
      <SettingsModal />

      {/* Desktop/Wide (≥1024px): Full 260px WebSidebar, collapsible */}
      {isDesktopOrWide && (
        <aside
          className={`flex-shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
            sidebarCollapsed ? 'w-0' : 'w-sidebar-expanded'
          }`}
        >
          <div className="w-sidebar-expanded h-full">
            <WebSidebar onToggle={toggleSidebar} />
          </div>
        </aside>
      )}

      {/* Desktop collapsed: floating hamburger to re-open */}
      {isDesktopOrWide && sidebarCollapsed && (
        <SidebarToggle onToggle={toggleSidebar} />
      )}

      {/* Tablet (768–1023px): 56px UtilityRail, always visible */}
      {mode === 'tablet' && (
        <aside className="flex-shrink-0 w-sidebar h-full">
          <UtilityRail />
        </aside>
      )}

      {/* Wide (≥1280px): 320px Today sidebar */}
      {mode === 'wide' && <TodaySidebar />}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 relative overflow-hidden">
        <Slot />
      </div>
    </div>
  );
}
