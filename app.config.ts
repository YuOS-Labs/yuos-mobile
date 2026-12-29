import { ExpoConfig, ConfigContext } from 'expo/config';

function cloudServerUrl(value?: string): string | undefined {
  const address = value?.trim();
  if (!address) return undefined;

  const invalid = new Error('YUOS_CLOUD_SERVER must be a valid HTTPS URL with a host.');
  // URL can silently repair missing slashes, backslashes and whitespace.
  if (!/^https:\/\/[^/]/i.test(address) || /[\s\\\x00-\x1f\x7f]|%(?![\da-f]{2})/i.test(address)) {
    throw invalid;
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    // The parser error can include the supplied address.
    throw invalid;
  }
  if (!url.hostname) throw invalid;
  return address.replace(/^https:/i, 'https:').replace(/\/+$/, '');
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const cloudServer = cloudServerUrl(process.env.YUOS_CLOUD_SERVER);
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  if (teamId && !/^[A-Z0-9]{10}$/.test(teamId)) {
    throw new Error('APPLE_TEAM_ID must be a 10-character Apple team ID.');
  }

  const { keychainGroup: _keychainGroup, cloudServer: _cloudServer, ...extra } = config.extra ?? {};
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
