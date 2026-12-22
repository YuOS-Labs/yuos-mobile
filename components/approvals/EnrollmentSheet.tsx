import { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Dialog, DialogDescription, DialogTitle } from '../ui/dialog';
import { Button } from '../ui/button';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useApprovalsStore } from '../../stores/approvalsStore';

/** Shows the code the computer must also show before it trusts this phone. */
export function EnrollmentSheet() {
  const colors = useThemeColors();
  const enrollment = useApprovalsStore((s) => s.enrollment);
  const { enroll, pollEnrollment, cancelEnrollment } = useApprovalsStore.getState();
  const waiting = !!enrollment && !enrollment.ended;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(pollEnrollment, 2000);
    return () => clearInterval(timer);
  }, [waiting, pollEnrollment]);

  if (!enrollment) return null;

  return (
    <Dialog open onClose={cancelEnrollment}>
      <View className="items-center">
        <DialogTitle>{waiting ? 'Confirm on your computer' : 'Not confirmed'}</DialogTitle>
        {waiting ? (
          <>
            <Text
              className="my-6 text-[34px] font-semibold text-ink-primary dark:text-dark-ink-primary"
              style={{ letterSpacing: 3, fontVariant: ['tabular-nums'] }}
              adjustsFontSizeToFit
              numberOfLines={1}
              accessibilityLabel={enrollment.code.split('').join(' ')}
            >
              {enrollment.code}
            </Text>
            <DialogDescription className="text-center">
              Allow this phone if your computer shows the same code.
            </DialogDescription>
            <ActivityIndicator className="mt-5" color={colors.ink.tertiary} />
          </>
        ) : null}
      </View>
      <View className="mt-6 flex-row gap-3">
        <Button variant="secondary" className="flex-1" onPress={cancelEnrollment}>
          {waiting ? 'Cancel' : 'Close'}
        </Button>
        {waiting ? null : (
          <Button className="flex-1" onPress={enroll}>
            Try again
          </Button>
        )}
      </View>
    </Dialog>
  );
}
