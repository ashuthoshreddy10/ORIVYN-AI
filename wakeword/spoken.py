"""Requests spoken by synthetic voices, written down by the speech recognition that the hub and the phone use.
spoken.py speak <folder>           needs piper-tts for the pronunciation (only for this test, GPL-3.0, never part of the app). Run it in the data folder.
spoken.py hear <folder> <way> <out.json> [part/of]   with the hub's Python. Ways: hub, hub-hint, and with the models of the phone base, tiny, base-hint, tiny-hint
spoken.py join <out.json> <part.json ...>
The sentences are in app/tests/spoken/sentences.json (or SENTENCES=fresh.json), app/tests/voice-spoken.test.ts judges what comes out."""
import sys,json,os,glob,re
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent; S=json.loads((HERE/'../app/tests/spoken'/os.environ.get('SENTENCES','sentences.json')).read_text(encoding='utf8'))
VOICES={'en':['libritts:7','vctk:11','libritts:23','indian-rohan','indian-meera'],'hi':['pratham','priyamvada','rohan'],'te':['maya','padmavathi','venkatesh']}
# English as many speak it in India: r with the tip of the tongue, v for w, t and d further back, th as a stop
INDIAN=[('ɹ','ɾ'),('ɚ','ər'),('w','ʋ'),('v','ʋ'),('θ','t̪'),('ð','d̪'),('æ','ɛ'),('ʌ','ə'),('eɪ','eː'),('oʊ','oː'),('ɑː','aː'),('ɔː','ɔː'),('t','ʈ'),('d','ɖ'),('ᵻ','ɪ'),('ʲ','')]
def items(lang):
    for i,(t,_) in enumerate(S[lang]): yield i,False,t
    for i,(t,_) in enumerate(S['answers'][lang]): yield i,True,t
def speak(folder):
    sys.path.insert(0,str(HERE)); sys.argv=sys.argv[:1]
    import random,soundfile as sf
    from scipy.signal import resample_poly
    from piper.phonemize_espeak import EspeakPhonemizer
    from say import Piper
    import mix
    P=EspeakPhonemizer(); Path(folder).mkdir(parents=True,exist_ok=True); R=random.Random(4)
    talk=[mix.load(f) for f in R.sample(sorted(glob.glob('LibriSpeech/dev-clean/*/*/*.flac')),40)]; mu=[mix.load(f,16000*30) for f in sorted(glob.glob('musan/music/**/*.wav',recursive=True))[::4][:8]]; rir=[mix.load(f) for f in R.sample(sorted(glob.glob('RIRS_NOISES/simulated_rirs/**/*.wav',recursive=True)),25)]
    for lang,vs in VOICES.items():
        for v in vs:
            name=v.replace('indian-','').split(':')[0]; sid=int(v.split(':')[1]) if ':' in v else 0
            d={'libritts':'vits-piper-en_US-libritts_r-medium','vctk':'vits-piper-en_GB-vctk-medium','meera':'vits-piper-ml_IN-meera-medium','maya':'vits-piper-te_IN-maya-medium','padmavathi':'vits-piper-te_IN-padmavathi-medium','venkatesh':'vits-piper-te_IN-venkatesh-medium'}.get(name,f'vits-piper-hi_IN-{name}-medium'); tts=Piper(d)
            for i,a,t in items(lang):
                p=''.join(''.join(x)+' ' for x in P.phonemize({'en':'en-gb-x-rp' if name=='vctk' else 'en-us'}.get(lang,lang),t)).strip()
                if v.startswith('indian-'):
                    for x,y in INDIAN: p=p.replace(x,y)
                x=tts(p,sid,1.,R); g=np.gcd(tts.sr,16000); x=resample_poly(x,16000//g,tts.sr//g).astype(np.float32); x=x/max(1e-4,np.abs(x).max())*.4
                x=np.concatenate([np.zeros(4000,np.float32),x,np.zeros(9000,np.float32)])
                for sound in ('quiet','room, TV 15 dB'):
                    y=x
                    if sound!='quiet': y=mix.room(R,x,rir)*.7+x*.3; b=mix.tv(R,len(y),talk,mu,rir); y=y+b*(mix.rms(y)/mix.rms(b))*10**(-15/20)
                    y=y+np.random.default_rng(i).normal(0,3e-4,len(y)); sf.write(f"{folder}/{lang}_{v.replace(':','')}_{'tv' if sound!='quiet' else 'quiet'}_{'a' if a else 's'}{i:02d}.wav",np.clip(y,-1,1),16000,subtype='PCM_16')
            print(lang,v,flush=True)
def hear(folder,way,out,part='0/1'):
    sys.path.insert(0,str(HERE)); from compare import sound as sound_of # any format, as a phone records it
    HUB=HERE/'../hub'; sys.path.insert(0,str(HUB)); from orivyn import parse
    M=HERE/'../.local/models'; k,n=(int(x) for x in part.split('/')); cache={}; R=[]
    def load(p):
        from pywhispercpp.model import Model
        return cache.setdefault(str(p),None) or cache.__setitem__(str(p),Model(str(p),n_threads=int(os.environ.get('THREADS','3')),redirect_whispercpp_logs_to=None)) or cache[str(p)]
    for f in sorted(x for e in ('wav','m4a','mp3','ogg','flac') for x in glob.glob(f'{folder}/*.{e}'))[k::n]:
        if len(p:=Path(f).stem.split('_'))!=4: continue # x.wav, notes, and what a person named otherwise
        lang,voice,sound,id=p
        if lang not in os.environ.get('LANGS','en,hi,te').split(','): continue
        x=sound_of(dict(file=f))
        if way.startswith('hub'):
            kw={'hint':True} if way=='hub-hint' else {}
            text=' '.join(s['text'] for s in parse.transcribe(x,str(M/'ggml-base-q5_1.bin'),load,lang,**kw)[0])
        else: text=' '.join(s.text.strip() for s in load(M/f"ggml-{way.split('-')[0]}-q5_1.bin").transcribe(np.pad(x,(0,max(0,19200-len(x)))),language=lang,no_context=True,initial_prompt=parse.prompt(lang,way.endswith('-hint')))); text='' if re.fullmatch(r'\s*[\[(].*[\])]\s*',text) else text
        R.append(dict(lang=lang,i=int(id[1:]),answer=id[0]=='a',voice=voice,way=way,sound='quiet' if sound=='quiet' else 'TV 15 dB',text=text))
    json.dump(R,open(out,'w',encoding='utf8'),ensure_ascii=False)
def join(out,*parts):
    R=[x for p in parts for x in json.load(open(p,encoding='utf8'))]; R.sort(key=lambda r:(r['way'],r['lang'],r['sound'],r['voice'],r['answer'],r['i'])); json.dump(dict(least={},heard=R),open(out,'w',encoding='utf8'),ensure_ascii=False,indent=0)
if __name__=='__main__': {'speak':speak,'hear':hear,'join':join}[sys.argv[1]](*sys.argv[2:])
