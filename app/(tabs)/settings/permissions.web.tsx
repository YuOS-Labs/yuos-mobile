import { Redirect } from 'expo-router';

/** Native-only page — redirect to settings index on web. */
export default function PermissionsWebPage() {
  return <Redirect href="/(tabs)/settings" />;
}
