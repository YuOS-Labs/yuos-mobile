import type { ReactElement } from 'react';
import type { SettingsSection } from './SettingsSidebar.web';
import { GeneralSection } from './sections/GeneralSection.web';
import { NotificationsSection } from './sections/NotificationsSection.web';
import { PrivacySection } from './sections/PrivacySection.web';
import { HelpSection } from './sections/HelpSection.web';

const SECTIONS: Record<SettingsSection, () => ReactElement> = {
  general: GeneralSection,
  notifications: NotificationsSection,
  privacy: PrivacySection,
  help: HelpSection,
};

export function SettingsContent({ activeSection }: { activeSection: SettingsSection }) {
  const Section = SECTIONS[activeSection];
  return (
    <div
      className="flex-1 overflow-y-auto px-10 py-8 rounded-r-2xl"
      role="tabpanel"
      aria-labelledby={`tab-${activeSection}`}
    >
      <Section />
    </div>
  );
}
