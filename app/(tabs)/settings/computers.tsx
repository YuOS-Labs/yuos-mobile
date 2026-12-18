import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ComputerList } from '../../../components/ComputerList';
import { BackHeader } from '../../../components/ui/quiet';

export default function ComputersSettingsScreen() {
  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <ComputerList header={(add) => <BackHeader title="Computers" onBack={() => router.back()} actions={add} />} />
    </SafeAreaView>
  );
}
