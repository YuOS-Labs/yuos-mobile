import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ComputerList } from '../../../components/ComputerList';
import { BackHeader } from '../../../components/ui/quiet';
import { useWide } from '../../../hooks/useWide';

export default function ComputersSettingsScreen() {
  const wide = useWide();
  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <ComputerList header={(add) => <BackHeader title="Computers" onBack={wide ? undefined : () => router.back()} actions={add} />} />
    </SafeAreaView>
  );
}
