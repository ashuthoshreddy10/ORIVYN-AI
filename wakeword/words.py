"""Word error rate of the hub's speech recognition on public recordings of many speakers. words.py <en|en-in|hi|te> <count> [given] [hint]
Run it in the data folder with the hub's Python and HUB=<path of hub/>. "given" tells the recogniser the language, as the app does.
"hint" also gives it the words that are usual in requests (HINT in orivyn/parse.py): that must not make other speech worse.
"en-in" is real English from India: CMU ARCTIC, arctic/<speaker>/. tsv/<lang>_in.tsv is the test.tsv of the same FLEURS language."""
import os
import csv, json, re, sys, time, unicodedata, wave
from pathlib import Path
import numpy as np
HUB = Path(os.environ.get('HUB', '../hub')); sys.path[:0] = [str(HUB), str(HUB / 'tests')]
from evaluate import distance
from orivyn.parse import transcribe
def load_whisper(p):  # with few threads, so that several of these can run side by side; the words are the same
    from pywhispercpp.model import Model
    return Model(str(p), n_threads=int(os.environ.get('THREADS', '3')), redirect_whispercpp_logs_to=None)
K = Path('.'); M = HUB / '../.local/models'
what, count, given, hint = sys.argv[1], int(sys.argv[2]), 'given' in sys.argv, 'hint' in sys.argv; lang = what[:2]
def norm(t):
    t = unicodedata.normalize('NFC', t).lower().replace('\u200c', '').replace('\u200d', '').replace('-', ' ')
    return ''.join(c if unicodedata.category(c)[0] in 'LMN' or c == ' ' else ' ' if c != "'" else '' for c in t).split()
if what == 'en-in':
    pairs = []
    for who in ('aup', 'gka', 'slp', 'axb', 'ksp'):
        for l in next((K / 'arctic' / who).rglob('txt.done.data')).read_text().splitlines():
            n, t = re.match(r'\( (\S+) "(.*)" \)', l).groups(); f = next((K / 'arctic' / who).rglob('wav')) / f'{n}.wav'
            if f.exists(): pairs.append((f, t))
elif lang == 'en':
    import av
    pairs = []
    for t in sorted((K / 'LibriSpeech/dev-clean').rglob('*.trans.txt')):
        for l in t.read_text().splitlines():
            n, s = l.split(' ', 1); pairs.append((t.parent / f'{n}.flac', s))
else:
    pairs = [(K / f'fl_{lang}_in_test/test/{r[1]}', r[2]) for r in csv.reader(open(K / f'tsv/{lang}_in.tsv', encoding='utf8'), delimiter='\t', quoting=csv.QUOTE_NONE)]
pick = [pairs[i] for i in np.linspace(0, len(pairs) - 1, count).astype(int)]
def sound(p):
    import av
    with av.open(str(p)) as c:
        rs = av.AudioResampler(format='flt', layout='mono', rate=16000)
        return np.concatenate([f.to_ndarray().reshape(-1) for fr in c.decode(audio=0) for f in rs.resample(fr)])
cache = {}
def load(p): return cache.setdefault(str(p), None) or cache.__setitem__(str(p), load_whisper(p)) or cache[str(p)]
rows = []
for p, said in pick:
    a = sound(p); t0 = time.perf_counter(); segs, found = transcribe(a, M / 'ggml-base-q5_1.bin', load, lang if given else None, hint); dt = time.perf_counter() - t0
    w, g = norm(said), norm(' '.join(s['text'] for s in segs)); rows.append((distance(g, w), len(w), len(a) / 16000, dt, found, distance(list(''.join(g)), list(''.join(w))), len(''.join(w))))
r = np.array([(x[0], x[1], x[2], x[3], x[5], x[6]) for x in rows]); B = np.random.default_rng(1); boot = [r[i, 0].sum() / r[i, 1].sum() for i in B.integers(0, len(r), (2000, len(r)))]
print(json.dumps(dict(speech=what, given=given, hint=hint, recordings=len(r), words=int(r[:, 1].sum()), wer=round(r[:, 0].sum() / r[:, 1].sum(), 3), range95=[round(float(x), 3) for x in np.percentile(boot, [2.5, 97.5])], letters_wrong=round(r[:, 4].sum() / r[:, 5].sum(), 3), language_right=sum(x[4] == lang for x in rows), audio_s=round(r[:, 2].sum()), work_s=round(r[:, 3].sum()))))
