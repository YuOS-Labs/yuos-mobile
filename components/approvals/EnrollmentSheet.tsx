import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useApprovalsStore } from '../../stores/approvalsStore';
import { Sheet, SheetTitle, useKept } from '../ui/Sheet';
import { Button } from '../ui/button';

/** Shows the code the computer must also show before it trusts this phone. */
export function EnrollmentSheet() {
  const enrollment = useApprovalsStore((s) => s.enrollment);
  const { enroll, pollEnrollment, cancelEnrollment } = useApprovalsStore.getState();
  const waiting = !!enrollment && !enrollment.ended;

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(pollEnrollment, 2000);
    return () => clearInterval(timer);
  }, [waiting, pollEnrollment]);

  useEffect(() => () => { void cancelEnrollment(); }, [cancelEnrollment]);

  const shown = useKept(enrollment);
  if (!shown) return null;
  const { code, ended } = shown;

  return (
    <Sheet open={!!enrollment} onClose={cancelEnrollment}>
      <SheetTitle>{ended ? 'Not confirmed' : 'Confirm on your computer'}</SheetTitle>
      {!ended && (
        <>
          <Text className="px-6 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
            Compare all four groups. Confirm on your computer only if they match. Otherwise, cancel.
          </Text>
          <View className="flex-row flex-wrap justify-center gap-4 px-4 py-9">
            {code.split('-').map((group, i) => (
              <Text
                key={i}
                selectable={false}
                accessibilityLabel={group.split('').join(' ')}
                className="text-[32px] font-semibold text-ink-primary dark:text-dark-ink-primary"
                style={{ maxWidth: '100%', writingDirection: 'ltr' }}
                adjustsFontSizeToFit
                numberOfLines={1}
              >
                {group}
              </Text>
            ))}
          </View>
        </>
      )}
      <View className="flex-row gap-2.5 px-5 pt-3">
        <Button variant="secondary" className="flex-1" onPress={cancelEnrollment}>
          {ended ? 'Close' : 'Cancel'}
        </Button>
        {ended && <Button className="flex-1" onPress={enroll}>Try again</Button>}
      </View>
    </Sheet>
  );
}
