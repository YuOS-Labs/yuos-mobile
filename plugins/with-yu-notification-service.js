/**
 * Adds the Notification Service Extension that decrypts Yu pushes, and shares
 * only a dedicated keychain group with it. Safe to run on every prebuild.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withEntitlementsPlist, withXcodeProject } = require('expo/config-plugins');

const TARGET = 'YuNotificationService';
const SOURCES = ['NotificationService.swift', 'Info.plist'];

const entitlements = (group) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>keychain-access-groups</key>
  <array>
    <string>${group}</string>
  </array>
</dict>
</plist>
`;

module.exports = function withYuNotificationService(config) {
  const bundleId = config.ios.bundleIdentifier;
  const appGroup = `$(AppIdentifierPrefix)${bundleId}`;
  const notificationGroup = `${appGroup}.notifications`;

  config = withEntitlementsPlist(config, (c) => {
    c.modResults['keychain-access-groups'] = [appGroup, notificationGroup];
    return c;
  });

  config = withDangerousMod(config, [
    'ios',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(dir, { recursive: true });
      for (const file of SOURCES) {
        fs.copyFileSync(path.join(__dirname, 'notification-service', file), path.join(dir, file));
      }
      fs.writeFileSync(path.join(dir, `${TARGET}.entitlements`), entitlements(notificationGroup));
      return c;
    },
  ]);

  return withXcodeProject(config, (c) => {
    const project = c.modResults;
    const targets = Object.values(project.pbxNativeTargetSection());
    if (targets.some((t) => t.name?.replace(/"/g, '') === TARGET)) return c;

    const objects = project.hash.project.objects;
    objects.PBXTargetDependency = objects.PBXTargetDependency || {};
    objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};

    const group = project.addPbxGroup([...SOURCES, `${TARGET}.entitlements`], TARGET, TARGET);
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);

    const target = project.addTarget(TARGET, 'app_extension', TARGET, `${bundleId}.${TARGET}`);
    project.addBuildPhase(['NotificationService.swift'], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

    const configurations = project.pbxXCBuildConfigurationSection();
    for (const entry of Object.values(configurations)) {
      if (entry.buildSettings?.PRODUCT_NAME !== `"${TARGET}"`) continue;
      Object.assign(entry.buildSettings, {
        CODE_SIGN_ENTITLEMENTS: `${TARGET}/${TARGET}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        CURRENT_PROJECT_VERSION: c.ios?.buildNumber ?? '1',
        INFOPLIST_FILE: `${TARGET}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: '15.1',
        MARKETING_VERSION: c.version,
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1,2"',
      });
    }
    return c;
  });
};
