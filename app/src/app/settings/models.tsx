import { useRef, useState } from 'react';
import { View } from 'react-native';
import { getHub, refreshModels, useApp } from '@/lib/app';
import { releaseModels } from '@/lib/device-ai';
import { downloadModel, removeModel, runsLlama, usableModels, type ModelInfo } from '@/lib/models';
import { space, useTheme } from '@/lib/theme';
import { Button, confirm, Notice, problem, Screen, T } from '@/ui/kit';
import native from '@native';

export default function Models() {
  const installed = useApp((s) => s.models), { totalMb, availableMb } = native.memory();
  return (
    <Screen testID="models" title="Models on this phone">
      <T tone="soft">These let ORIVYN work without a hub. Reading printed text in photos and PDFs already works without any of them. Models are downloaded from Hugging Face; none of your data is sent.</T>
      {!!getHub() && <Notice>Your hub already does all of this when it is reachable. Install a model only for the time you are away from it.</Notice>}
      {!runsLlama && <Notice>This phone runs a 32-bit version of Android, which the models for answers and for search by meaning do not support. Transcription works here. For the other two, connect a hub; without one, search looks for words, and questions are answered with the matching passages.</Notice>}
      {usableModels.map((m) => <Model key={m.id} m={m} installed={installed.includes(m.id)} totalMb={totalMb} />)}
      <T as="small" tone="faint" style={{ marginTop: space.xl }}>{`This phone has ${(totalMb / 1024).toFixed(1)} GB of memory, ${(availableMb / 1024).toFixed(1)} GB free right now.`}</T>
    </Screen>
  );
}
function Model({ m, installed, totalMb }: { m: ModelInfo; installed: boolean; totalMb: number }) {
  const t = useTheme(), [share, setShare] = useState<number | null>(null), stop = useRef<AbortController | null>(null), tight = totalMb < m.needsMb * 3.5;
  const get = async () => {
    stop.current = new AbortController();
    setShare(0);
    try { await downloadModel(m, setShare, stop.current.signal); refreshModels(); } catch (e) { if (!stop.current.signal.aborted) problem(e, 'The model was not installed'); } finally { setShare(null); }
  };
  const remove = async () => { if (await confirm(`Remove “${m.name}”?`, 'You can download it again at any time.', 'Remove')) { await releaseModels(); removeModel(m); refreshModels(); } };
  return (
    <View testID={`model-${m.id}`} style={{ borderTopWidth: 1, borderColor: t.line, paddingVertical: space.l, gap: 6, marginTop: space.s }}>
      <T as="head">{m.name}</T>
      <T as="small" tone="soft">{m.about}</T>
      <T as="small" tone="faint">{`${Math.round(m.bytes / 1e6)} MB, uses about ${m.needsMb} MB of memory while working, ${m.licence} licence`}</T>
      {tight && !installed && <T as="small" tone="due">This phone may be too small for it.</T>}
      {share !== null ? (
        <View style={{ gap: space.s }}><View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }} style={{ height: 6, borderRadius: 3, backgroundColor: t.sunk, marginTop: 4 }}><View style={{ height: 6, borderRadius: 3, width: `${share * 100}%`, backgroundColor: t.accent }} /></View><Button title={`${Math.round(share * 100)}%, cancel`} kind="quiet" onPress={() => stop.current?.abort()} /></View>
      ) : <Button title={installed ? 'Remove' : 'Download'} kind={installed ? 'danger' : 'quiet'} onPress={installed ? remove : () => void get()} style={{ alignSelf: 'flex-start', minHeight: 44, marginTop: 4 }} />}
    </View>
  );
}
