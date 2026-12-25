import { useEffect, useRef } from 'react';
import { Text, View } from 'react-native';
import { useApprovalsStore } from '../../stores/approvalsStore';
import { Sheet, SheetTitle } from '../ui/Sheet';
import { Button } from '../ui/button';
import { Appear } from '../ui/motion';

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

  // Still there while the sheet leaves.
  const shown = useRef(enrollment);
  if (enrollment) shown.current = enrollment;
  if (!shown.current) return null;
  const { code, ended } = shown.current;

  return (
    <Sheet open={!!enrollment} onClose={cancelEnrollment}>
      <SheetTitle>{ended ? 'Not confirmed' : 'Confirm on your computer'}</SheetTitle>
      {!ended && (
        <>
          <Text className="px-6 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
            Allow this phone if your computer shows the same code.
          </Text>
          <View className="flex-row justify-center py-9" accessible accessibilityLabel={code.split('').join(' ')}>
            {code.split('').map((letter, i) => (
              <Appear key={i} index={i} from={18}>
                <Text className="text-[36px] font-semibold text-ink-primary dark:text-dark-ink-primary" style={{ width: letter === '-' ? 22 : 34, textAlign: 'center' }}>
                  {letter}
                </Text>
              </Appear>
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
