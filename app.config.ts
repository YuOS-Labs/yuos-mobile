import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const cloudServer = process.env.YUOS_CLOUD_SERVER?.trim().replace(/\/+$/, '');
  if (cloudServer && !/^https?:\/\//i.test(cloudServer)) {
    throw new Error('YUOS_CLOUD_SERVER must be an HTTP(S) URL.');
  }

  return {
    ...config,
    name: config.name!,
    slug: config.slug!,
    extra: {
      ...config.extra,
      ...(cloudServer ? { cloudServer } : {}),
    },
  };
};
