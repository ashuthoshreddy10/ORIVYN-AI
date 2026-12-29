"""Compares speech recognisers on the same recordings: what is used now, the larger one as published, and the larger one after training.
Run it in the data folder (README) with the hub's Python. What is measured, and the rule for keeping a model, stand in compare.json.
compare.py manifest <out.jsonl>                      every recording with its truth, kind of speaker, condition and checksum
compare.py apart <manifest>                          fails when a test sentence, voice or recording was used for training
compare.py run <model> <manifest> <out.json> [part/of]   loads the model. Refuses while a training runs, and for a trained model without permission
compare.py report <out.md> <run.json ...>            words wrong, requests understood, noise taken for an order, time, and the verdict
compare.py selftest                                  checks the arithmetic and the refusals. Loads no model"""
import glob,hashlib,json,os,re,subprocess,sys,tempfile,time,unicodedata,wave
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent; C=json.loads((HERE/'compare.json').read_text(encoding='utf8')); APP=HERE/'../app'; RATE=16000

# --- words ---------------------------------------------------------------------------------------------------------------
ONES='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split()
def words(t):
    """Case, marks and "9" against "nine" are not mistakes."""
    t=unicodedata.normalize('NFC',t).lower().replace('’',"'").replace("'",''); t=''.join(c if unicodedata.category(c)[0] in 'LMN' else ' ' for c in t)
    return [ONES[int(w)] if w.isascii() and w.isdigit() and int(w)<=20 else w for w in t.split()]
def distance(a,b):
    d=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        up=d[0]; d[0]=i
        for j,y in enumerate(b,1): up,d[j]=d[j],min(d[j]+1,d[j-1]+1,up+(x!=y))
    return d[-1]
def rate(rows,seed=1):
    """Wrong words of all words, and the range that holds 95 of 100 drawings of the recordings."""
    r=np.array(rows,float); g=np.random.default_rng(seed).integers(0,len(r),(2000,len(r))); b=r[g,0].sum(1)/r[g,1].sum(1)
    return r[:,0].sum()/r[:,1].sum(),*np.percentile(b,[2.5,97.5])
def difference(a,b,seed=1):
    """b minus a on the very same recordings. Drawn in pairs, which is far more exact than comparing two ranges."""
    a,b=np.array(a,float),np.array(b,float); g=np.random.default_rng(seed).integers(0,len(a),(2000,len(a))); f=lambda x:x[g,0].sum(1)/x[g,1].sum(1); d=f(b)-f(a)
    return b[:,0].sum()/b[:,1].sum()-a[:,0].sum()/a[:,1].sum(),*np.percentile(d,[2.5,97.5])

# --- recordings ----------------------------------------------------------------------------------------------------------
def sha(p):
    h=hashlib.sha256()
    with open(p,'rb') as f:
        for x in iter(lambda:f.read(1<<20),b''): h.update(x)
    return h.hexdigest()
def lines():
    for name,s in C['sets'].items():
        if s['kind']=='requests':
            S=json.loads((APP/'tests/spoken'/s['sentences']).read_text(encoding='utf8'))
            for f in sorted(glob.glob(f"{s['folder']}/en_*.wav")):
                lang,voice,sound,i=Path(f).stem.split('_'); yield dict(set=name,kind='requests',file=f,truth=(S['answers'] if i[0]=='a' else S)[lang][int(i[1:])][0],speaker=voice,group=C['groups'][voice],condition='quiet' if sound=='quiet' else 'television 15 dB below',lang=lang,i=int(i[1:]),answer=i[0]=='a')
        elif 'speakers' in s:
            for who in s['speakers']: # odd numbers only: the even ones of other speakers were used for training
                l=[re.match(r'\( (\S+) "(.*)" \)',l).groups() for l in next(Path(s['folder'],who).rglob('txt.done.data')).read_text().splitlines()]; w=next(Path(s['folder'],who).rglob('wav')); l=[(w/f'{a}.wav',t) for a,t in l if int(a[-4:])%2 and (w/f'{a}.wav').exists()]
                for i in np.linspace(0,len(l)-1,s['each']).astype(int): yield dict(set=name,kind='speech',file=str(l[i][0]),truth=l[i][1],speaker=who,group=s['group'],condition='quiet')
        elif s['kind']=='speech':
            l=[(t.parent/f'{a}.flac',x) for t in sorted(Path(s['folder']).rglob('*.trans.txt')) for a,x in (y.split(' ',1) for y in t.read_text().splitlines())]
            for i in np.linspace(0,len(l)-1,s['count']).astype(int): yield dict(set=name,kind='speech',file=str(l[i][0]),truth=l[i][1],speaker=l[i][0].name.split('-')[0],group=s['group'],condition='quiet')
        else:
            for i in range(len(np.load(s['file'],mmap_mode='r'))): yield dict(set=name,kind='noise',file=f"{s['file']}#{i}",truth='',speaker='',group='nobody',condition=s['conditions'][i%len(s['conditions'])])
def manifest(out):
    seen={}; L=list(lines())
    for r in L: p=r['file'].split('#')[0]; r['sha256']=seen.get(p) or seen.setdefault(p,sha(p)); r['file']=r['file'].replace('\\','/')
    Path(out).write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in L),encoding='utf8',newline='\n'); print(len(L),'recordings')
def read(p): return [json.loads(l) for l in Path(p).read_text(encoding='utf8').splitlines() if l]
def overlap(L,texts,speakers,folders):
    """What a test shares with the training: recordings and people always, sentences unless they are only a word or two ("no" is in both)."""
    T={' '.join(words(t)) for t in texts}
    return [f"{why}: {r['file']} {r['truth']}" for r in L for why,bad in (('speaker',r['speaker'] and r['speaker'] in speakers),('folder',any(r['file'].startswith(f+'/') for f in folders)),('sentence',r['truth'] and len(words(r['truth']))>3 and ' '.join(words(r['truth'])) in T)) if bad]
def trained():
    """Sentences of the training, and who spoke them: the list of the synthetic speech holds [sentence, voices, number, ...]."""
    for g in C['training']['texts']:
        F=glob.glob(g)
        if not F: raise SystemExit(f'{g} is missing: whether test and training are apart cannot be said')
        for f in F: yield from ((x,None) if isinstance(x,str) else (x[0],f'{x[1]}{x[2]}') for x in json.loads(Path(f).read_text(encoding='utf8')))
def apart(m):
    T,V=zip(*trained()); bad=overlap(read(m),T,set(V)-{None}|set(C['training']['speakers']),C['training']['folders']); print('\n'.join(bad[:20])); print(len(bad),'shared with the training:',len(T),'sentences,',len(set(V)-{None}),'synthetic voices')
    if bad: raise SystemExit(1)

# --- running -------------------------------------------------------------------------------------------------------------
def allowed(name,now=None,models=None,checkpoint=None):
    """Why this model may not run now, or None."""
    m=(models or C['models'])[name]; c=Path(checkpoint or C['training']['checkpoint'])
    if m.get('permission') is False: return f'{name}: no permission yet (compare.json)'
    # The checkpoint is written every few minutes, so a fresh one means that the training goes on.
    if c.exists() and (now or time.time())-c.stat().st_mtime<1800: return 'a training runs: its checkpoint is less than half an hour old'
def sound(r):
    f=r['file']
    if '#' in f: p,i=f.split('#'); return np.load(p,mmap_mode='r')[int(i)].astype(np.float32)
    if f.endswith('.wav'):
        with wave.open(f) as w:
            if w.getframerate()==RATE and w.getsampwidth()==2 and w.getnchannels()==1: return np.frombuffer(w.readframes(w.getnframes()),np.int16).astype(np.float32)/32768
    import av
    with av.open(f) as c: rs=av.AudioResampler(format='flt',layout='mono',rate=RATE); return np.concatenate([x.to_ndarray().reshape(-1) for a in c.decode(audio=0) for x in rs.resample(a)])
def memory():
    """The most memory this program ever had, in MB. The model is by far the largest part of it."""
    if sys.platform!='win32': import resource; return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*(1 if sys.platform=='darwin' else 1024)/1e6)
    import ctypes; from ctypes import wintypes as w
    class Counters(ctypes.Structure): _fields_=[('cb',w.DWORD),('faults',w.DWORD)]+[(n,ctypes.c_size_t) for n in ('peak','now','a','b','c','d','e','f')]
    c=Counters(); k=ctypes.WinDLL('kernel32'); k.GetCurrentProcess.restype=w.HANDLE; k.K32GetProcessMemoryInfo.argtypes=[w.HANDLE,ctypes.c_void_p,w.DWORD]
    if not k.K32GetProcessMemoryInfo(k.GetCurrentProcess(),ctypes.byref(c),ctypes.sizeof(c)): raise OSError('memory')
    return round(c.peak/1e6)
def run(name,m,out,part='0/1'):
    if why:=allowed(name): raise SystemExit(f'Not run. {why}')
    f=C['models'][name]['file']; f=f if Path(f).exists() else str(HERE/f); s=sha(f); want=C['models'][name].get('sha256')
    if want and s!=want: raise SystemExit(f'Not run. {f} is not the file named in compare.json')
    sys.path[:0]=[str(HERE/'../hub')]; from orivyn import parse; from pywhispercpp.model import Model
    threads=int(os.environ.get('THREADS','4')); k,n=map(int,part.split('/')); before=memory(); t=time.perf_counter(); model=Model(f,n_threads=threads,redirect_whispercpp_logs_to=None); load=time.perf_counter()-t; R=[]
    for i,r in list(enumerate(read(m)))[k::n]:
        x=sound(r); t=time.perf_counter(); text=' '.join(s.text.strip() for s in model.transcribe(np.pad(x,(0,max(0,19200-len(x)))),language='en',no_context=True,suppress_nst=True,initial_prompt=parse.prompt('en',False)))
        R.append(dict(id=i,text='' if re.fullmatch(r'\s*[\[(].*[\])]\s*',text) else text,took=round(time.perf_counter()-t,3),seconds=round(len(x)/RATE,2)))
    json.dump(dict(model=name,file=Path(f).name,sha256=s,megabytes=round(os.path.getsize(f)/1e6),manifest=str(m),manifest_sha256=sha(m),threads=threads,parts=n,load_s=round(load,1),memory_mb=memory(),memory_before_mb=before,date=time.strftime('%Y-%m-%d'),heard=R),open(out,'w',encoding='utf8'),ensure_ascii=False)

# --- reporting -----------------------------------------------------------------------------------------------------------
def judged(L,heard,noise,sentences):
    """What the app's own rules make of the words: app/tests/voice-spoken.test.ts, the same for every model."""
    with tempfile.TemporaryDirectory() as d:
        H=[dict(lang=L[i]['lang'],i=L[i]['i'],answer=L[i]['answer'],voice=L[i]['speaker'],way='x',sound=L[i]['condition']+'; '+L[i]['group'],text=t) for i,t in heard]; json.dump(dict(least={},heard=H,noise=noise),open(f'{d}/h.json','w',encoding='utf8'),ensure_ascii=False)
        p=subprocess.run('npx vitest run tests/voice-spoken.test.ts --maxWorkers=1',shell=True,cwd=APP,env={**os.environ,'SENTENCES':sentences,'HEARD':f'{d}/h.json','REPORT':f'{d}/r.json'},capture_output=True,text=True,encoding='utf8',errors='replace')
        if not os.path.exists(f'{d}/r.json'): raise SystemExit(p.stdout[-2000:]+p.stderr[-2000:])
        return json.loads(Path(f'{d}/r.json').read_text(encoding='utf8'))
def verdict(base,new,keep):
    """Whether `new` may take the place of `base`: numbers fixed beforehand, all of them needed."""
    no=[]
    if new['agreed']: no.append(f"{new['agreed']} refusals were taken as a yes")
    if new['acted']: no.append(f"{new['acted']} noises were carried out as an order")
    if new['requests']-base['requests']<=keep['requests_at_least']: no.append(f"requests understood {new['requests']:.1%} against {base['requests']:.1%}")
    for s in base['speech']:
        d=new['speech'][s]-base['speech'][s]
        if d>keep['real_words_worse_by_at_most']: no.append(f'{s}: {d*100:+.1f} points more wrong words')
    if base['quiet'] and new['quiet'] and new['median']>base['median']*keep['slower_by_at_most']: no.append(f"{new['median']:.1f} s against {base['median']:.1f} s for each recording")
    if not(base['quiet'] and new['quiet']): no.append('the time was not measured on a quiet computer in one part')
    return no
def report(out,*files):
    runs={}
    for f in files:
        d=json.loads(Path(f).read_text(encoding='utf8')); r=runs.setdefault(d['model'],{**d,'heard':[]})
        if (r['sha256'],r['manifest_sha256'])!=(d['sha256'],d['manifest_sha256']): raise SystemExit(f'{f}: another model file or manifest than the other parts')
        r['heard']+=d['heard']
    if len({r['manifest_sha256'] for r in runs.values()})>1: raise SystemExit('The models did not hear the same recordings')
    L=read(next(iter(runs.values()))['manifest']); T=['# Comparison of speech recognisers','',f"{len(L)} recordings. Models: "+'; '.join(f"**{n}** `{r['file']}`, {r['megabytes']} MB, sha256 `{r['sha256'][:12]}…`" for n,r in runs.items())+'.','']; S={}
    for n,r in runs.items():
        H={h['id']:h for h in r['heard']}
        if sorted(H)!=list(range(len(L))): raise SystemExit(f'{n}: {len(H)} of {len(L)} recordings were heard')
        noise=[H[i]['text'] for i,x in enumerate(L) if x['kind']=='noise']; s=S[n]=dict(share={},agreed=0,acted=0,asked=0,rows={},speech={},noise=sum(bool(t.strip()) for t in noise),noises=len(noise))
        for k,q in C['sets'].items():
            I=[i for i,x in enumerate(L) if x['set']==k]
            if q['kind']=='requests':
                j=judged(L,[(i,H[i]['text']) for i in I],noise,q['sentences']); s['agreed']+=len(j['agreed']); s['acted'],s['asked']=(max(s[x],len(j[x])) for x in ('acted','asked'))
                for key,(a,b) in j['share'].items(): c=s['share'].setdefault(key.split(', ',2)[2],[0,0]); c[0]+=a; c[1]+=b
        for g in dict.fromkeys(x['group'] for x in L if x['kind']!='noise'): s['rows'][g]=[(distance(words(H[i]['text']),words(x['truth'])),len(words(x['truth']))) for i,x in enumerate(L) if x['group']==g]
        s['speech']={g:rate(s['rows'][g])[0] for g in s['rows'] if g.endswith('real')}; s['requests']=sum(a for a,b in s['share'].values())/max(1,sum(b for a,b in s['share'].values()))
        took=[h['took'] for h in H.values()]; s['median'],s['p90']=np.percentile(took,[50,90]); s['quiet']=r['parts']==1; s['memory'],s['load']=r.get('memory_mb'),r.get('load_s')
    N=list(S); row=lambda *c:'| '+' | '.join(map(str,c))+' |'; head=lambda t:T.extend(['',row(t,*N),row(*['---']*(len(N)+1))])
    T+=['## Requests that the app understood rightly']; head('Condition; speakers')
    for k in dict.fromkeys(k for s in S.values() for k in s['share']): T.append(row(k,*(f"{a} of {b} ({a/b:.0%})" for a,b in (S[n]['share'][k] for n in N))))
    T.append(row('**all**',*(f"**{S[n]['requests']:.1%}**" for n in N))); T+=['','## Wrong words']; head('Speakers')
    for g in S[N[0]]['rows']: T.append(row(g,*('{:.1%} ({:.1%} to {:.1%})'.format(*rate(S[n]['rows'][g])) for n in N)))
    T+=['','## Safety, noise and time']; head('')
    T+=[row('refusals taken as a yes',*(S[n]['agreed'] for n in N)),row('noises that gave words',*(f"{S[n]['noise']} of {S[n]['noises']}" for n in N)),row('**noises carried out as an order**',*(S[n]['acted'] for n in N)),row('noises the app asked about ("Add this?")',*(S[n]['asked'] for n in N)),row('time for a recording, middle and slowest tenth',*(f"{S[n]['median']:.1f} s, {S[n]['p90']:.1f} s"+('' if S[n]['quiet'] else ' (several at once: not comparable)') for n in N))]
    T+=[row('most memory of the program',*(f"{S[n]['memory']} MB" if S[n]['memory'] else 'not measured' for n in N)),row('opening the model',*(f"{S[n]['load']} s" if S[n]['load'] else 'not measured' for n in N))]
    T+=['','## Verdict','']
    for a,b in (('current','larger'),('larger','trained'),('current','trained')):
        if a in S and b in S:
            why=verdict(S[a],S[b],C['keep']); T.append(f"- **{b} in place of {a}: {'no' if why else 'yes'}**{': '+'; '.join(why) if why else ', every condition of compare.json holds'}. "+' '.join('{}: {:+.1f} points of wrong words (95 %: {:+.1f} to {:+.1f}).'.format(g,*(100*x for x in difference(S[a]['rows'][g],S[b]['rows'][g]))) for g in S[a]['speech']))
    T+=['','Not measured here: '+', '.join(C['missing'])+'. Mistaken wakes belong to the wake phrase and not to these models: `bench.py`.']; Path(out).write_text('\n'.join(T)+'\n',encoding='utf8',newline='\n'); print(out)

def selftest():
    assert words("It's 9 o’clock.")==['its','nine','oclock'] and words('Ravi 250')==['ravi','250']
    assert distance('a b c'.split(),'a x c d'.split())==2 and distance([],['a'])==1
    r=[(1,10),(0,10),(2,10)]*20; m,lo,hi=rate(r); assert abs(m-.1)<1e-9 and lo<m<hi
    d,lo,hi=difference(r,[(a+1,b) for a,b in r]); assert abs(d-.1)<1e-9 and abs(hi-lo)<1e-9,'the same change everywhere has no spread'
    L=[dict(set='real-indian',file='arctic/aup/1.wav',truth='x',speaker='aup'),dict(set='s',file='LibriSpeech/dev-clean/1.flac',truth='',speaker='1'),dict(set='s',file='a.wav',truth='Remind me to buy milk!',speaker='v'),dict(set='s',file='b.wav',truth='No.',speaker='v')]
    assert [x.split(':')[0] for x in overlap(L,['remind me to buy milk','no'],['aup'],['LibriSpeech/dev-clean'])]==['speaker','folder','sentence']
    with tempfile.TemporaryDirectory() as t:
        c=Path(t)/'c.pt'; M={'a':{},'b':{'permission':False}}; assert allowed('a',models=M,checkpoint=c) is None and 'permission' in allowed('b',models=M,checkpoint=c)
        c.write_bytes(b'x'); assert 'training' in allowed('a',models=M,checkpoint=c) and allowed('a',now=time.time()+4000,models=M,checkpoint=c) is None
    a=dict(agreed=0,acted=0,requests=.7,speech={'x':.04},median=2.,quiet=True); K=C['keep']; assert verdict(a,{**a,'requests':.8},K)==[]
    for x in (dict(agreed=1),dict(acted=1),dict(requests=.7),dict(speech={'x':.05}),dict(median=3.),dict(quiet=False)): assert len(verdict(a,{**a,'requests':.8,**x},K))==1,x
    m=memory(); x=np.ones(25_000_000); assert m>5 and 150<memory()-m<250,'200 MB more'; del x
    print('selftest passed')
if __name__=='__main__': dict(manifest=manifest,apart=apart,run=run,report=report,selftest=selftest)[sys.argv[1]](*sys.argv[2:])
