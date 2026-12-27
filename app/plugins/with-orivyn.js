/* global __dirname */
/** Settings Expo has no option for. Listed first in app.config.ts, so its changes are applied after those of the other plugins. */
const { IOSConfig, withAndroidManifest, withAppBuildGradle, withDangerousMod, withEntitlementsPlist, withGradleProperties, withXcodeProject } = require('expo/config-plugins');
const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

// Plain http is refused in app code except for private addresses (core/hub.ts, checkHubUrl). The system rule has to
// permit cleartext in general because Android cannot express "any private address".
const NETWORK = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true"><trust-anchors><certificates src="system" /><certificates src="user" /></trust-anchors></base-config>
</network-security-config>
`;

module.exports = (config) => {
  // expo-notifications asks for push. ORIVYN only uses notifications made on the phone, and a free Apple ID cannot sign an app with push.
  config = withEntitlementsPlist(config, (c) => { delete c.modResults['aps-environment']; return c; });
  // Siri looks for an app's intents in the app itself, not in its libraries, so this one file becomes part of the app target.
  config = withXcodeProject(config, (c) => {
    const { platformProjectRoot, projectName } = c.modRequest, file = 'OrivyIntents.swift';
    copyFileSync(join(__dirname, file), join(platformProjectRoot, projectName, file));
    c.modResults = IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${projectName}/${file}`, groupName: projectName, project: c.modResults });
    return c;
  });
  config = withDangerousMod(config, ['android', (c) => {
    const dir = join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'network_security_config.xml'), NETWORK);
    return c;
  }]);
  config = withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0].$;
    app['android:networkSecurityConfig'] = '@xml/network_security_config';
    app['android:allowBackup'] = 'false';
    return c;
  });
  // Release builds use the owner's key when one is named in the environment, else the template's debug key.
  config = withAppBuildGradle(config, (c) => {
    if (c.modResults.contents.includes('ORIVYN_KEYSTORE')) return c;
    const before = c.modResults.contents;
    c.modResults.contents = before
      .replace(/signingConfigs \{\n/, `signingConfigs {
        if (System.getenv('ORIVYN_KEYSTORE')) {
            owner {
                storeFile file(System.getenv('ORIVYN_KEYSTORE'))
                storePassword System.getenv('ORIVYN_KEYSTORE_PASSWORD')
                keyAlias System.getenv('ORIVYN_KEY_ALIAS')
                keyPassword System.getenv('ORIVYN_KEY_PASSWORD')
            }
        }
`)
      .replace(/(release \{[^}]*?)signingConfig signingConfigs\.debug/, "$1signingConfig System.getenv('ORIVYN_KEYSTORE') ? signingConfigs.owner : signingConfigs.debug");
    if (!c.modResults.contents.includes('signingConfigs.owner')) throw new Error('The Android template changed: release signing could not be set up.');
    return c;
  });
  return withGradleProperties(config, (c) => {
    const set = (key, value) => { c.modResults = c.modResults.filter((x) => x.key !== key); c.modResults.push({ type: 'property', key, value }); };
    set('reactNativeArchitectures', process.env.ORIVYN_ABIS ?? 'arm64-v8a,x86_64');
    set('org.gradle.jvmargs', '-Xmx3g -XX:MaxMetaspaceSize=1g');
    set('android.enableMinifyInReleaseBuilds', 'false');
    return c;
  });
};
