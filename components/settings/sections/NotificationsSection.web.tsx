import { NotificationInbox, useInbox } from '../../notifications/NotificationInbox';
import { Button } from '../../ui/button';
import { SectionHeader } from '../SettingsFormGroup.web';

export function NotificationsSection() {
  const inbox = useInbox();
  return (
    <div>
      <SectionHeader title="Notifications" />
      {inbox.unread && <Button variant="secondary" size="sm" onPress={inbox.markAllRead}>Mark all read</Button>}
      <NotificationInbox inbox={inbox} />
    </div>
  );
}
