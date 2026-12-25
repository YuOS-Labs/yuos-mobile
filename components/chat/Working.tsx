import ReAnimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { Roll, Shiny } from '../ui/motion';
import { YuMark } from '../ui/YuMark';

/** Stands at the end of the conversation while the computer works on a reply. */
export function Working({ label }: { label?: string | null }) {
  return (
    <ReAnimated.View
      entering={FadeIn.duration(DURATION.slow)}
      exiting={FadeOut.duration(DURATION.fast)}
      style={{ height: 32, flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <YuMark size={22} thinking />
      {!!label && (
        <Roll id={label}>
          <Shiny style={{ fontSize: 15, lineHeight: 20 }}>{label}</Shiny>
        </Roll>
      )}
    </ReAnimated.View>
  );
}
