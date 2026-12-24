import type { ExpoConfig } from 'expo/config';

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
    versionCode: 1,
    adaptiveIcon: { foregroundImage: './assets/icon-fg.png', monochromeImage: './assets/icon-mono.png', backgroundColor: '#0F3D36' },
    allowBackup: false, // private data must not end up in a cloud backup the user did not ask for
    softwareKeyboardLayoutMode: 'resize',
    permissions: ['RECORD_AUDIO', 'CAMERA', 'POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'USE_BIOMETRIC'],
    blockedPermissions: ['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_AUDIO',
      'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_CALENDAR', 'android.permission.WRITE_CALENDAR'],
  },
  ios: {
    bundleIdentifier: 'app.orivyn',
    supportsTablet: false,
    infoPlist: { NSLocalNetworkUsageDescription: 'ORIVYN connects to the hub you run on your own network.' },
  },
  plugins: [
    './plugins/with-orivyn',
    ['expo-router', { root: './src/app' }],
    ['expo-sqlite', { useSQLCipher: true, enableFTS: true }],
    ['expo-audio', { microphonePermission: 'ORIVYN records only while the recording screen shows that it is recording.', enableBackgroundRecording: true }],
    ['expo-camera', { cameraPermission: 'Used to scan paper documents and receipts.', recordAudioAndroid: false }],
    ['expo-image-picker', { photosPermission: 'Used to add the photos you pick.' }],
    ['expo-notifications', { icon: './assets/icon-mono.png', color: '#0F6B5C' }],
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: 'Unlock ORIVYN with Face ID.' }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock ORIVYN with Face ID.' }],
    ['expo-share-intent', { androidIntentFilters: ['text/*', 'image/*', '*/*'], androidMultiIntentFilters: ['image/*', '*/*'] }],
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
