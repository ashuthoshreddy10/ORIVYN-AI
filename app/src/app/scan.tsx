import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Flashlight, FlashlightOff, Sparkles, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { saveFiles } from '@/lib/capture';
import { radius, space } from '@/lib/theme';
import { Button, confirm, IconButton, problem, Screen, success, T } from '@/ui/kit';
import native from '@native';

export default function Scan() {
  const router = useRouter(), inset = useSafeAreaInsets(), camera = useRef<CameraView>(null), [permission, ask] = useCameraPermissions();
  const [pages, setPages] = useState<string[]>([]), [torch, setTorch] = useState(false), [busy, setBusy] = useState(false);
  const save = async (uris: string[]) => {
    const id = await saveFiles('document', uris.map((uri, i) => ({ uri, name: `Page ${i + 1}.jpg`, mime: 'image/jpeg' })), `Scan, ${new Date().toLocaleDateString([], { day: 'numeric', month: 'long' })}`);
    success();
    router.replace(`/item/${id}`);
  };
  const guided = async () => {
    setBusy(true);
    try { const found = await native.scanDocument(20); if (found.length) await save([...pages, ...found]); } catch (e) { problem(e, 'The guided scanner could not start'); } finally { setBusy(false); }
  };
  const shoot = async () => {
    if (busy) return;
    setBusy(true);
    try { const p = await camera.current?.takePictureAsync({ quality: 0.92, skipProcessing: false }); if (p) setPages((x) => [...x, p.uri]); } catch (e) { problem(e, 'The photo was not taken'); } finally { setBusy(false); }
  };
  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) return (
    <Screen testID="scan" title="Scan">
      <View style={{ gap: space.m, paddingTop: space.xl }}>
        <T as="title">Scan with the camera</T>
        <T tone="soft">ORIVYN needs the camera to photograph pages. Pictures go only into ORIVYN, not into your gallery.</T>
        <Button title={permission.canAskAgain ? 'Allow the camera' : 'Open system settings'} onPress={() => (permission.canAskAgain ? ask() : Linking.openSettings())} />
      </View>
    </Screen>
  );
  return (
    <View testID="scan" style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={camera} style={{ flex: 1 }} facing="back" enableTorch={torch} autofocus="on" />
      <View style={{ position: 'absolute', top: inset.top + 4, left: 8, right: 8, flexDirection: 'row', justifyContent: 'space-between' }}>
        <Dark><IconButton icon={X} label="Close" onPress={() => { if (!pages.length) router.back(); else void confirm('Discard these pages?', `${pages.length} ${pages.length === 1 ? 'page has' : 'pages have'} not been saved.`, 'Discard').then((y) => y && router.back()); }} /></Dark>
        <Dark><IconButton icon={torch ? Flashlight : FlashlightOff} label={torch ? 'Turn light off' : 'Turn light on'} onPress={() => setTorch(!torch)} /></Dark>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: inset.bottom + space.l, paddingTop: space.l, backgroundColor: 'rgba(0,0,0,0.55)', gap: space.l }}>
        {pages.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: space.l }}>{pages.map((p, i) => <Pressable key={p} accessibilityRole="button" accessibilityLabel={`Page ${i + 1}. Remove`} onPress={() => void confirm(`Remove page ${i + 1}?`, 'You can photograph it again.', 'Remove').then((y) => y && setPages(pages.filter((x) => x !== p)))}><Image source={p} style={{ width: 54, height: 72, borderRadius: radius.s }} contentFit="cover" /></Pressable>)}</ScrollView>}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.l }}>
          <Button title="Guided" icon={Sparkles} kind="quiet" disabled={busy} onPress={() => void guided()} style={{ width: 112 }} />
          <Pressable accessibilityRole="button" accessibilityLabel="Take a picture of the page" onPress={() => void shoot()} style={({ pressed }) => ({ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: busy || pressed ? 0.5 : 1 })}><View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' }} /></Pressable>
          <Button title={pages.length ? `Save ${pages.length}` : 'Save'} disabled={!pages.length || busy} onPress={() => save(pages)} style={{ width: 112 }} />
        </View>
      </View>
    </View>
  );
}
const Dark = ({ children }: { children: React.ReactNode }) => <View style={{ borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.86)' }}>{children}</View>;
