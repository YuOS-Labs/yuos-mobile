import { NotificationInbox } from '../../notifications/NotificationInbox';
import { SectionHeader } from '../SettingsFormGroup.web';

export function NotificationsSection() {
  return (
    <div>
      <SectionHeader title="Notifications" />
      <NotificationInbox />
    </div>
  );
}
