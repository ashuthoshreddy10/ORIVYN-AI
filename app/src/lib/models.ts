/** Optional models that let the phone work without a hub. Pinned to a revision and verified before first use. */
import { File } from 'expo-file-system';
import native from '@native';
import { modelsDir } from './storage';

export type ModelRole = 'embed' | 'speech' | 'chat';
export interface ModelInfo { id: string; role: ModelRole; name: string; about: string; bytes: number; sha256: string; url: string; licence: string; needsMb: number }
const hf = (repo: string, rev: string, file: string) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`;

export const MODELS: ModelInfo[] = [
  { id: 'embed', role: 'embed', name: 'Search by meaning', about: 'Finds things even when you use different words. English only.', bytes: 36_685_152, needsMb: 150, licence: 'MIT',
    sha256: 'f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804', url: hf('ggml-org/bge-small-en-v1.5-Q8_0-GGUF', 'f2068edd9b54f2a369549ccc71f70ed273a2a801', 'bge-small-en-v1.5-q8_0.gguf') },
  { id: 'speech-tiny', role: 'speech', name: 'Transcription, fast', about: 'Quick drafts. Makes more mistakes with names and noise.', bytes: 32_152_673, needsMb: 300, licence: 'MIT',
    sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7', url: hf('ggerganov/whisper.cpp', '5359861c739e955e79d9a303bcbc70fb988958b1', 'ggml-tiny-q5_1.bin') },
  { id: 'speech-base', role: 'speech', name: 'Transcription, better', about: 'More accurate, about twice as slow.', bytes: 59_707_625, needsMb: 420, licence: 'MIT',
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898', url: hf('ggerganov/whisper.cpp', '5359861c739e955e79d9a303bcbc70fb988958b1', 'ggml-base-q5_1.bin') },
  { id: 'chat', role: 'chat', name: 'Answers and summaries', about: 'A small language model. Needs a recent phone; a hub gives better answers.', bytes: 563_036_064, needsMb: 1100, licence: 'Apache-2.0',
    sha256: '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf', url: hf('ggml-org/Qwen3.5-0.8B-GGUF', '1c0b5292de5ccd62235595d1557c0d70d46c3d9d', 'Qwen3.5-0.8B-Q4_0.gguf') },
];

const fileOf = (m: ModelInfo) => new File(modelsDir(), `${m.id}-${m.sha256.slice(0, 8)}.model`);
const partOf = (m: ModelInfo) => new File(modelsDir(), `${m.id}.part`);
/** llama.cpp, which runs the search and language models, has no 32-bit version. Transcription does. */
export const runsLlama = native.is64Bit?.() ?? true;
export const usableModels = MODELS.filter((m) => runsLlama || m.role === 'speech');
export const installedModels = (): string[] => usableModels.filter((m) => fileOf(m).exists).map((m) => m.id);
export const modelPath = (role: ModelRole): { model: ModelInfo; uri: string } | null => {
  const m = [...usableModels].reverse().find((x) => x.role === role && fileOf(x).exists); // the better of two, when both are there
  return m ? { model: m, uri: fileOf(m).uri } : null;
};

export async function downloadModel(m: ModelInfo, onProgress: (share: number) => void, signal: AbortSignal): Promise<void> {
  const part = partOf(m);
  if (part.exists) part.delete();
  try {
    await File.downloadFileAsync(m.url, part, { idempotent: true, signal, onProgress: (p) => onProgress(Math.min(0.99, p.bytesWritten / m.bytes)) });
    await acceptModel(m, part);
    // A fresh object: `move` makes the old one point at the finished model, which must not be deleted here.
  } finally { const rest = partOf(m); if (rest.exists) rest.delete(); }
}
/** Only a file with exactly the expected contents becomes a usable model. */
export async function acceptModel(m: ModelInfo, file: File): Promise<void> {
  if (file.size !== m.bytes || (await file.digest('SHA-256')).toLowerCase() !== m.sha256) throw new Error('The download did not match the expected file, so it was discarded.');
  const to = fileOf(m);
  if (to.exists) to.delete();
  await file.move(to);
}
export function removeModel(m: ModelInfo): void { const f = fileOf(m); if (f.exists) f.delete(); }
