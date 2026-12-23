/**
 * Lets the app rotate on Android tablets while phones keep the portrait
 * orientation from app.json. iPads already rotate: iOS has its own list for them.
 */
const { withMainActivity } = require('expo/config-plugins');
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

module.exports = (config) =>
  withMainActivity(config, (c) => {
    c.modResults.contents = mergeContents({
      tag: 'yu-tablet-rotation',
      src: c.modResults.contents,
      newSrc: [
        '    if (resources.configuration.smallestScreenWidthDp >= 600) {',
        '      requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER',
        '    }',
      ].join('\n'),
      anchor: /super\.onCreate\(/,
      offset: 1,
      comment: '//',
    }).contents;
    return c;
  });
