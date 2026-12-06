import { Redirect } from 'expo-router';

/** Native-only page — redirect to settings index on web. */
export default function SecurityWebPage() {
  return <Redirect href="/(tabs)/settings" />;
}
