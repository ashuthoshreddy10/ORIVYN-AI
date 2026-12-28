import type { ExpoConfig } from 'expo/config';

// Plain http only inside the user's own network, the same list as isPrivate() in core/hub.ts. iOS allows .local names by itself.
const OWN_NETWORK = Object.fromEntries(['lan', 'home.arpa', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'].map((x) => [x, { NSExceptionAllowsInsecureHTTPLoads: true, NSIncludesSubdomains: !x.includes('/') }]));
// The iOS share extension needs an app group, which breaks when the app is signed by a sideloading tool. Files can still be
// sent to ORIVYN from the share sheet; links and text need the extension. Set ORIVYN_IOS_SHARE=1 when signing with your own team.
const shareExtension = process.env.ORIVYN_IOS_SHARE === '1';

const config: ExpoConfig = {
  name: 'ORIVYN',
  slug: 'orivyn',
  version: '0.1.0',
  scheme: 'orivyn',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  backgroundColor: '#F6F7F5',
  android: {
    package: 'app.orivyn',
    versionCode: 4,
    adaptiveIcon: { foregroundImage: './assets/icon-fg.png', monochromeImage: './assets/icon-mono.png', backgroundColor: '#0F3D36' },
    allowBackup: false, // private data must not end up in a cloud backup the user did not ask for
    softwareKeyboardLayoutMode: 'resize',
    permissions: ['RECORD_AUDIO', 'CAMERA', 'POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'USE_BIOMETRIC'],
    blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_AUDIO',
      'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.WRITE_CALENDAR'],
  },
  ios: {
    bundleIdentifier: 'app.orivyn',
    supportsTablet: false,
    buildNumber: '1',
    infoPlist: {
      NSSpeechRecognitionUsageDescription: 'Turns what you say to Orivy into words, on this phone.',
      NSLocalNetworkUsageDescription: 'ORIVYN connects to the hub you run on your own network.',
      NSCalendarsUsageDescription: 'Used when you add a task to your calendar, and to show your events in Today when you turn that on.',
      NSCalendarsFullAccessUsageDescription: 'Used to show your events in Today when you turn that on. They are read on this phone and not stored.',
      NSCalendarsWriteOnlyAccessUsageDescription: 'Used when you add a task to your calendar.',
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true, NSExceptionDomains: OWN_NETWORK },
      LSSupportsOpeningDocumentsInPlace: false, // iOS hands over a copy, never the original
      CFBundleDocumentTypes: [{
        CFBundleTypeName: 'Documents, photos and recordings', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate',
        LSItemContentTypes: ['com.adobe.pdf', 'public.image', 'public.audio', 'public.plain-text', 'public.html', 'net.daringfireball.markdown',
          'org.openxmlformats.wordprocessingml.document', 'org.openxmlformats.spreadsheetml.sheet', 'org.openxmlformats.presentationml.presentation'],
      }],
    },
  },
  plugins: [
    './plugins/with-orivyn',
    ['expo-router', { root: './src/app' }],
    ['expo-sqlite', { useSQLCipher: true, enableFTS: true }],
    ['expo-audio', { microphonePermission: 'For recordings you start, for what you say to Orivy, and to listen for “Hey Orivy” if you turn that on. The phrase is looked for on this phone.', enableBackgroundRecording: true }],
    ['expo-camera', { cameraPermission: 'Used to scan paper documents and receipts.', recordAudioAndroid: false }],
    ['expo-image-picker', { photosPermission: 'Used to add the photos you pick.' }],
    ['expo-notifications', { icon: './assets/icon-mono.png', color: '#0F6B5C' }],
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: 'Unlock ORIVYN with Face ID.' }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock ORIVYN with Face ID.' }],
    ['expo-share-intent', { disableIOS: !shareExtension, androidIntentFilters: ['text/*', 'image/*', '*/*'], androidMultiIntentFilters: ['image/*', '*/*'] }],
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 120, backgroundColor: '#F6F7F5', dark: { image: './assets/splash-dark.png', backgroundColor: '#0E1213' } }],
    'expo-background-task',
    'expo-font',
    'expo-image',
    'expo-sharing',
    'expo-web-browser',
  ],
  experiments: { typedRoutes: false, reactCompiler: true },
};
export default config;
