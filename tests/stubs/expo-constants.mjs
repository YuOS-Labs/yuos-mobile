// The build config the app reads at start-up. A test sets YU_TEST_CLOUD before it imports services/cloud.ts.
export default {
  expoConfig: { extra: { cloudServer: process.env.YU_TEST_CLOUD || null, keychainGroup: 'TEAMID0000.os.yu.mobile.notifications' } },
};
