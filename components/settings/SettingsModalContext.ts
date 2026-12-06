import { createContext, useContext } from 'react';

interface SettingsModalContextValue {
  isModal: boolean;
  onClose: () => void;
}

export const SettingsModalContext = createContext<SettingsModalContextValue>({
  isModal: false,
  onClose: () => {},
});

export function useSettingsModal() {
  return useContext(SettingsModalContext);
}
