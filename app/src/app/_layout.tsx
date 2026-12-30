import { HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold, useFonts } from '@expo-google-fonts/hanken-grotesk';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import { Stack, usePathname, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { LockKeyhole } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, LogBox, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getRepo, start, trouble, useApp, watchLifecycle } from '@/lib/app';
import { registerBackground } from '@/lib/background';
import { saveIncoming, saveLink, saveNote } from '@/lib/capture';
import { handleResponse, setupNotifications } from '@/lib/notify';
import { useQuickActions } from '@/lib/quick';
import { request, setAppLocked, setOpener, startVoice } from '@/lib/voice';
import { clearWork, openedFile } from '@/lib/storage';
import { space, useTheme } from '@/lib/theme';
import { Boundary, Sorry } from '@/ui/boundary';
import { Button, problem, T } from '@/ui/kit';
import { VoicePanel } from '@/ui/voice';

void SplashScreen.preventAutoHideAsync();
LogBox.ignoreAllLogs(); // the banner covers the buttons at the bottom; warnings are still in the log

/** Every other route. One that is missing here could be opened before the introduction is done (tests/routes.test.ts checks). */
const SCREENS = ['note', 'drafts', 'item/[id]', 'viewer/[id]', 'chat/[id]', 'conversations', 'task/[id]', 'review/index', 'review/[id]', 'calendar', 'money', 'expense/[id]', 'subscription/[id]', 'search', 'graph', 'entity/[id]', 'compare', 'settings/index', 'settings/hub', 'settings/models', 'settings/briefing', 'settings/data', 'settings/health', 'settings/quick', 'week', 'reminders', 'voice', 'settings/voice'];

// An error outside of drawing a screen, for example in a button. It is noted first; then React Native does what it always does.
const system = ErrorUtils.getGlobalHandler();
ErrorUtils.setGlobalHandler((e, fatal) => { trouble(fatal ? 'app, stopped' : 'app', e); system(e, fatal); });

/** The last net, for a failure outside of any screen. It shows no saved content, and trying again starts behind the lock. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { trouble('app frame', error); void SplashScreen.hideAsync(); }, [error]);
  return <Sorry onRetry={retry} />;
}

export default function Root() {
  const [fonts] = useFonts({ HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold });
  const phase = useApp((s) => s.phase), t = useTheme();
  useEffect(() => { clearWork(); void start().catch(() => undefined); }, []);
  const up = fonts && phase !== 'starting';
  useEffect(() => { if (up) void SplashScreen.hideAsync(); }, [up]);
  useEffect(() => { void SystemUI.setBackgroundColorAsync(t.paper); }, [t.paper]);
  if (!up) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.paper }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <StatusBar style={t.dark ? 'light' : 'dark'} />
          {phase === 'broken' ? <Broken /> : <ShareIntentProvider options={{ resetOnBackground: false }}><Main /></ShareIntentProvider>}
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Broken() {
  const error = useApp((s) => s.error);
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.m }}>
      <T as="title">ORIVYN could not open its data</T>
      <T tone="soft">{error} Nothing has been deleted. Close the app completely and open it again.</T>
      <Button title="Try again" onPress={() => start()} />
    </View>
  );
}

function Main() {
  const t = useTheme(), router = useRouter(), onboarded = useApp((s) => s.settings.onboarded), lock = useApp((s) => s.settings.lock), session = useApp((s) => !!s.session), morning = useApp((s) => s.settings.morning);
  const locked = useLock(lock && onboarded);
  useEffect(() => { void setupNotifications(); return watchLifecycle(); }, []);
  useEffect(() => { void registerBackground().catch(() => undefined); }, [session, morning]);

  const response = Notifications.useLastNotificationResponse(), handled = useRef<string | null>(null);
  useEffect(() => {
    if (!response || !onboarded || locked) return;
    const id = `${response.notification.request.identifier}:${response.actionIdentifier}`;
    if (handled.current === id) return;
    handled.current = id;
    void handleResponse(getRepo(), response, (r) => router.push(r as '/')).catch(problem);
  }, [response, onboarded, locked, router]);

  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext(), sharing = useRef(false);
  useEffect(() => {
    if (!hasShareIntent || !onboarded || locked || sharing.current) return;
    sharing.current = true;
    void (async () => {
      try {
        let last: string | null = null;
        for (const f of shareIntent.files ?? []) last = await saveIncoming({ uri: f.path.startsWith('file:') || f.path.startsWith('content:') ? f.path : `file://${f.path}`, name: f.fileName || 'Shared file', mime: f.mimeType });
        if (!last && shareIntent.webUrl) { const rest = (shareIntent.text ?? '').replace(shareIntent.webUrl, '').trim(); last = await saveLink(shareIntent.webUrl, rest); } else if (!last && shareIntent.text) last = await saveNote(shareIntent.meta?.title ?? '', shareIntent.text);
        resetShareIntent();
        if (last) router.push((shareIntent.files?.length ?? 0) > 1 ? '/memory' : `/item/${last}`);
      } catch (e) { problem(e, 'This could not be saved'); resetShareIntent(); } finally { sharing.current = false; }
    })();
  }, [hasShareIntent, shareIntent, onboarded, locked, resetShareIntent, router]);

  useQuickActions(onboarded && !locked, usePathname(), (r) => router.push(r as '/'), (text) => void request(text).catch(problem));
  useEffect(() => { setAppLocked(!!locked); }, [locked]);
  useEffect(() => { if (!onboarded) return; setOpener((r) => router.push(r as '/')); void startVoice().catch((e: unknown) => trouble('voice', e)); return () => setOpener(null); }, [onboarded, router]);
  useOpenedFiles(onboarded && !locked, (id) => router.push(`/item/${id}`));

  return (
    <View style={{ flex: 1 }}>
      {/* Taken out of the layout, not just covered: accessibility services could read covered content while locked. */}
      <View style={{ flex: 1, display: locked ? 'none' : 'flex' }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.paper }, animation: 'slide_from_right' }}
          screenLayout={({ children, route, navigation }) => <Boundary where={route.name} onLeave={navigation.canGoBack() ? () => navigation.goBack() : undefined}>{children}</Boundary>}>
          <Stack.Protected guard={!onboarded}><Stack.Screen name="onboarding" /></Stack.Protected>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="record" options={{ gestureEnabled: false, animation: 'slide_from_bottom' }} />
            <Stack.Screen name="scan" options={{ animation: 'fade' }} />
            {SCREENS.map((name) => <Stack.Screen key={name} name={name} />)}
          </Stack.Protected>
        </Stack>
        {onboarded && <VoicePanel />}
      </View>
      {locked && <Locked onUnlock={locked} />}
    </View>
  );
}

/** iOS: files sent here with "Open in ORIVYN" or from the share sheet. They wait while the app is locked. */
function useOpenedFiles(ready: boolean, show: (item: string) => void): void {
  const [waiting, setWaiting] = useState<string[]>([]), busy = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const take = (url?: string | null) => { if (url?.startsWith('file:')) setWaiting((x) => (x.includes(url) ? x : [...x, url])); };
    void Linking.getInitialURL().then(take);
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const [url] = waiting;
    if (!url || !ready || busy.current) return;
    busy.current = true;
    void (async () => {
      const file = openedFile(url);
      try { if (file) show(await saveIncoming({ uri: file.uri, name: file.name, mime: file.type || 'application/octet-stream' })); } catch (e) { problem(e, 'This could not be saved'); } finally {
        if (file?.exists) file.delete();
        busy.current = false;
        setWaiting((x) => x.slice(1));
      }
    })();
  }, [waiting, ready, show]);
}

/** Covers the app after a minute away. Returns the unlock function while locked. */
function useLock(enabled: boolean): (() => Promise<void>) | null {
  const [locked, setLocked] = useState(enabled), left = useRef(0), busy = useRef(false);
  const [was, setWas] = useState(enabled);
  if (was !== enabled) { setWas(enabled); if (!enabled) setLocked(false); }
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') left.current = Date.now(); else if (s === 'active' && left.current && Date.now() - left.current > 60_000) setLocked(true); });
    return () => sub.remove();
  }, [enabled]);
  if (!locked || !enabled) return null;
  return async () => {
    if (busy.current) return;
    busy.current = true;
    try { if ((await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock ORIVYN' })).success) { left.current = 0; setLocked(false); } } finally { busy.current = false; }
  };
}
function Locked({ onUnlock }: { onUnlock: () => Promise<void> }) {
  const t = useTheme(), first = useRef(false);
  useEffect(() => { if (!first.current) { first.current = true; void onUnlock(); } }, [onUnlock]);
  return (
    <View accessibilityViewIsModal style={{ position: 'absolute', inset: 0, backgroundColor: t.paper, alignItems: 'center', justifyContent: 'center', gap: space.l, padding: space.xl }}>
      <LockKeyhole size={30} color={t.accent} />
      <T as="title">ORIVYN is locked</T>
      <Button title="Unlock" onPress={onUnlock} />
    </View>
  );
}
