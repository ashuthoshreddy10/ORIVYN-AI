import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { Share2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, PixelRatio, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { fileType } from '@core/documents';
import { originalUri } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { space, useTheme } from '@/lib/theme';
import { Button, IconButton, Notice, problem, Screen, T } from '@/ui/kit';
import native from '@native';

interface Page { key: string; uri: string; pdf: number | null }
export default function Viewer() {
  const { id, page } = useLocalSearchParams<{ id: string; page?: string }>(), files = useQuery((r) => r.list('attachment', 'item_id = ?', [id], 'ORDER BY ord'), ['attachment'], [id]);
  const [pages, setPages] = useState<Page[] | null>(null), [error, setError] = useState<string | null>(null), [at, setAt] = useState(Number(page ?? 1)), { width } = useWindowDimensions();
  useEffect(() => {
    if (!files) return;
    void (async () => {
      const out: Page[] = [];
      for (const f of files) {
        const type = fileType(f.name, f.mime);
        if (type !== 'pdf' && type !== 'image') continue;
        const uri = await originalUri(f.id);
        if (type === 'image') out.push({ key: f.id, uri, pdf: null }); else { const n = await native.pdfPageCount(uri); for (let i = 0; i < n; i++) out.push({ key: `${f.id}:${i}`, uri, pdf: i }); }
      }
      setPages(out);
    })().catch((e: unknown) => setError(e instanceof Error ? e.message : 'This file could not be opened.'));
  }, [files]);
  const share = async () => { try { if (files?.[0]) await Sharing.shareAsync(await originalUri(files[0].id), { mimeType: files[0].mime || undefined, dialogTitle: files[0].name }); } catch (e) { problem(e); } };
  const first = Math.min(Math.max(Number(page ?? 1) - 1, 0), Math.max(0, (pages?.length ?? 1) - 1));
  return (
    <Screen testID="viewer" title={pages && pages.length > 1 ? `Page ${at} of ${pages.length}` : files?.[0]?.name ?? ''} scroll={false} right={<IconButton icon={Share2} label="Share the original" onPress={() => void share()} />}>
      {error ? <View style={{ paddingHorizontal: space.l + 4 }}><Notice tone="bad">{error}</Notice></View> : !pages ? <ActivityIndicator style={{ marginTop: 60 }} /> : !pages.length ? (
        <View style={{ padding: space.l + 4, gap: space.m }}><T tone="soft">This type of file has no preview here. You can open it in another app.</T><Button title="Open in another app" kind="quiet" onPress={share} /></View>
      ) : <FlatList data={pages} keyExtractor={(p) => p.key} initialScrollIndex={first} getItemLayout={(_, i) => ({ length: width * 1.42 + space.m, offset: (width * 1.42 + space.m) * i, index: i })} windowSize={5} removeClippedSubviews
        onScroll={(e) => setAt(Math.min(pages.length, Math.max(1, Math.round(e.nativeEvent.contentOffset.y / (width * 1.42 + space.m)) + 1)))} scrollEventThrottle={100} renderItem={({ item, index }) => <PageView page={item} n={index + 1} width={width} />} />}
    </Screen>
  );
}

function PageView({ page, n, width }: { page: Page; n: number; width: number }) {
  const t = useTheme(), [image, setImage] = useState(page.pdf === null ? page.uri : null), made = useRef<string | null>(null);
  useEffect(() => {
    if (page.pdf === null) return;
    let live = true;
    void native.renderPdfPage(page.uri, page.pdf, Math.round(Math.min(2200, width * PixelRatio.get() * 1.5))).then((u) => { if (live) { made.current = u; setImage(u); } else new File(u).delete(); }, () => undefined);
    return () => { live = false; if (made.current) { const f = new File(made.current); if (f.exists) f.delete(); } };
  }, [page, width]);
  const scale = useSharedValue(1), base = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), ox = useSharedValue(0), oy = useSharedValue(0);
  const height = width * 1.42, reset = () => { 'worklet'; scale.value = withTiming(1); x.value = withTiming(0); y.value = withTiming(0); base.value = 1; ox.value = 0; oy.value = 0; };
  const pinch = Gesture.Pinch().onUpdate((e) => { scale.value = Math.min(5, Math.max(1, base.value * e.scale)); }).onEnd(() => { base.value = scale.value; if (scale.value < 1.05) reset(); });
  const pan = Gesture.Pan().minPointers(1).manualActivation(true).onTouchesMove((_, m) => { if (scale.value > 1.05) m.activate(); else m.fail(); })
    .onUpdate((e) => { const mx = (width * (scale.value - 1)) / 2, my = (height * (scale.value - 1)) / 2; x.value = Math.min(mx, Math.max(-mx, ox.value + e.translationX)); y.value = Math.min(my, Math.max(-my, oy.value + e.translationY)); }).onEnd(() => { ox.value = x.value; oy.value = y.value; });
  const twice = Gesture.Tap().numberOfTaps(2).onEnd(() => { if (scale.value > 1.05) reset(); else { scale.value = withTiming(2.4); base.value = 2.4; } });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }] }));
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, twice)}>
      <View style={{ width, height, marginBottom: space.m, overflow: 'hidden', backgroundColor: t.sunk, alignItems: 'center', justifyContent: 'center' }}>
        {image ? <Animated.View style={[{ width, height }, style]}><Image accessibilityLabel={`Page ${n}`} source={image} style={{ width, height }} contentFit="contain" /></Animated.View> : <ActivityIndicator color={t.accent} />}
      </View>
    </GestureDetector>
  );
}
