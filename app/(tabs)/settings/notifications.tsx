import ReAnimated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import { BarButton, Page } from '../../../components/layout/Page';
import { NotificationInbox, useInbox } from '../../../components/notifications/NotificationInbox';
import { DURATION } from '../../../constants/motion';

export default function NotificationsScreen() {
  const inbox = useInbox();
  return (
    <Page
      title="Notifications"
      back="/(tabs)/settings"
      actions={inbox.unread && (
        <ReAnimated.View entering={ZoomIn.duration(DURATION.base)} exiting={ZoomOut.duration(DURATION.fast)}>
          <BarButton icon="check" label="Mark all read" onPress={inbox.markAllRead} />
        </ReAnimated.View>
      )}
      onRefresh={inbox.load}
    >
      <NotificationInbox inbox={inbox} />
    </Page>
  );
}
