import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const cloudServer = process.env.YUOS_CLOUD_SERVER?.trim().replace(/\/+$/, '');
  if (cloudServer && !/^https?:\/\//i.test(cloudServer)) {
    throw new Error('YUOS_CLOUD_SERVER must be an HTTP(S) URL.');
  }
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  if (teamId && !/^[A-Z0-9]{10}$/.test(teamId)) {
    throw new Error('APPLE_TEAM_ID must be a 10-character Apple team ID.');
  }

  const { keychainGroup: _ignored, ...extra } = config.extra ?? {};
  return {
    ...config,
    name: config.name!,
    slug: config.slug!,
    extra: {
      ...extra,
      ...(cloudServer ? { cloudServer } : {}),
      ...(teamId ? { keychainGroup: `${teamId}.${config.ios!.bundleIdentifier}.notifications` } : {}),
    },
  };
};
