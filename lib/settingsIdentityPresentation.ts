import type { Computer } from '../stores/authStore';

export interface SettingsIdentityPresentation {
  displayName: string;
  statusLabel: string;
}

export function getSettingsIdentityPresentation(
  computer?: Computer | null,
): SettingsIdentityPresentation {
  if (!computer) return { displayName: 'Not connected', statusLabel: '' };
  const details = [computer.model, computer.baseUrl].filter(Boolean).join(' · ');
  return { displayName: computer.hostname || computer.baseUrl, statusLabel: details };
}
