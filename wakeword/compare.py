"""Compares speech recognisers on the same recordings: what is used now, the larger one as published, and the larger one after training.
Run it in the data folder (README) with the hub's Python. What is measured, and the rule for keeping a model, stand in compare.json.
compare.py manifest <out.jsonl>                      every recording with its truth, kind of speaker, condition and checksum
compare.py apart <manifest>                          fails when a test sentence, voice or recording was used for training
compare.py unheard [unheard_again]                   makes the pieces without a request that the training never had. With the Python of the training (README)
compare.py run <model,model,...> <manifest> <folder>     loads the models, which take turns on every recording. Refuses while a training runs, on a busy
                                                     computer or on battery, and for a trained model without permission. Started again, it goes on
compare.py report <out.md> <run.json ...>            words wrong, requests understood, noise taken for an order, time, and the verdict
compare.py selftest                                  checks the arithmetic and the refusals. Loads no model"""
import glob,hashlib,itertools,json,multiprocessing,os,platform,re,subprocess,sys,tempfile,threading,time,unicodedata,wave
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
def lines(new=0,used=()):
    for name,s in C['sets'].items():
        if s.get('new',0)!=new: continue
        if s['kind']=='requests':
            S=json.loads((APP/'tests/spoken'/s['sentences']).read_text(encoding='utf8'))
            for f in sorted(glob.glob(f"{s['folder']}/en_*.wav")):
                lang,voice,sound,i=Path(f).stem.split('_'); yield dict(set=name,kind='requests',file=f,truth=(S['answers'] if i[0]=='a' else S)[lang][int(i[1:])][0],speaker=voice,group=C['groups'][voice],condition='quiet' if sound=='quiet' else 'television 15 dB below',lang=lang,i=int(i[1:]),answer=i[0]=='a')
        elif 'speakers' in s:
            for who in s['speakers']: # odd numbers only: the even ones of other speakers were used for training
                l=[re.match(r'\( (\S+) "(.*)" \)',l).groups() for l in next(Path(s['folder'],who).rglob('txt.done.data')).read_text().splitlines()]; w=next(Path(s['folder'],who).rglob('wav')); l=[(w/f'{a}.wav',t) for a,t in l if int(a[-4:])%2 and (w/f'{a}.wav').exists() and str(w/f'{a}.wav') not in used]
                for i in np.linspace(0,len(l)-1,s['each']).astype(int): yield dict(set=name,kind='speech',file=str(l[i][0]),truth=l[i][1],speaker=who,group=s['group'],condition='quiet')
        elif s['kind']=='speech':
            l=[(t.parent/f'{a}.flac',x) for t in sorted(Path(s['folder']).rglob('*.trans.txt')) for a,x in (y.split(' ',1) for y in t.read_text().splitlines()) if str(t.parent/f'{a}.flac') not in used]
            for i in np.linspace(0,len(l)-1,s['count']).astype(int): yield dict(set=name,kind='speech',file=str(l[i][0]),truth=l[i][1],speaker=l[i][0].name.split('-')[0],group=s['group'],condition='quiet')
        else:
            for i in range(len(np.load(s['file'],mmap_mode='r'))): yield dict(set=name,kind='noise',file=f"{s['file']}#{i}",truth='',speaker='',group='nobody',condition=s['conditions'][i%len(s['conditions'])])
    for name in (('unheard','unheard_again','unheard_third'),(),('unheard_fourth',))[new]: # after the 736, so that these keep their numbers
        u=C[name]; kinds=[k for k,n in u['pieces'].items() for _ in range(n)]
        for i,k in enumerate(kinds if Path(u['file']).exists() else []): yield dict(set=name,kind='extra',file=f"{u['file']}#{i}",truth='',speaker='',group='nobody',condition=k)
def unheard(name='unheard'):
    import random; sys.path[:0]=[str(HERE)]; import mix; u=C[name]; n=RATE*u['seconds']; R=random.Random(u.get('seed',29)); a=RATE*u.get('from_second',0); g=lambda p:sorted(glob.glob(p,recursive=True)); out=[]
    meet=[mix.load(f'ami/{m}.wav',a+RATE*(800 if a else 300))[a:] for m in u['meetings']]
    def talk(i): # the loudest of six places: a meeting has pauses
        x=meet[i%len(meet)]; return max((x[a:a+n] for a in (R.randrange(len(x)-n) for _ in range(6))),key=mix.rms)
    held=[f for i,f in enumerate(g('RIRS_NOISES/pointsource_noises/*.wav')) if i%11 in (0,5)]; music=[mix.load(f,RATE*30) for f in g('musan/music/**/*.wav')[::4][:12]]; noise=[mix.load(f) for f in held[:40]]
    room=[mix.load(f) for f in g('RIRS_NOISES/real_rirs_isotropic_noises/*rir*.wav')[:20]]; speech=[talk(i) for i in range(12)]+[mix.load(f) for f in R.sample(g('fl_te_in_test/**/*.wav'),12)]
    make=dict(conversation=talk,television=lambda i:mix.tv(R,n,speech,music,room),music=lambda i:mix.cut(R,music,n),noise=lambda i:mix.cut(R,noise,n))
    for k,c in u['pieces'].items():
        for i in range(c): x=make[k](i)[:n]; out.append(np.clip(x/max(1e-6,mix.rms(x))*.03,-1,1).astype(np.float32))
    np.save(u['file'],np.stack(out)); print(len(out),'pieces')
def manifest(out):
    seen={}; L=[]; [L.extend(lines(n,{r['file'] for r in L})) for n in (0,1,2)] # each time only what no earlier test had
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
    print(sum(r['file'] in C['training']['heard_as_background'] for r in read(m)),'recordings were quiet background talk in the training, without their words. The report counts them also without these')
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
SET=dict(language='en',no_context=True,suppress_nst=True) # the same for every model, and as the hub does it for a request
WARM=5
def worker(link,f,threads):
    """One model in a program of its own, so that its memory is its own. It gets sound that is already prepared and gives back words."""
    before=memory(); t=time.perf_counter()
    if f: sys.path[:0]=[str(HERE/'../hub')]; from orivyn import parse; from pywhispercpp.model import Model; m=Model(f,n_threads=threads,redirect_whispercpp_logs_to=None); say=lambda x:' '.join(s.text.strip() for s in m.transcribe(x,initial_prompt=parse.prompt('en',False),**SET))
    else: say=lambda x:f'{len(x)}' # selftest
    link.send(dict(load_s=round(time.perf_counter()-t,2),memory_before_mb=before))
    while (x:=link.recv()) is not None:
        t,c=time.perf_counter(),time.process_time(); text=say(x); t,c=time.perf_counter()-t,time.process_time()-c
        link.send(dict(text='' if re.fullmatch(r'\s*[\[(].*[\])]\s*',text) else text,took=round(t,3),cpu=round(c,2),memory_mb=memory()))
def turns(names,i): P=list(itertools.permutations(names)); return P[i%len(P)] # every order equally often: who comes after whom matters too
class Watch:
    """Clock speed in % of the ordinary one, and Windows' own limit on it, every five seconds. This computer tells no temperature to programs; a processor that is too hot shows in these two."""
    NAMES=['\\Processor Information(_Total)\\% Processor Performance','\\Processor Information(_Total)\\% Performance Limit','\\Processor Information(_Total)\\Performance Limit Flags','\\Memory\\Available MBytes']
    def __init__(s):
        s.now=None; s.p=None
        if sys.platform=='win32': s.p=subprocess.Popen(['typeperf',*s.NAMES,'-si','5'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); threading.Thread(target=s.read,daemon=True).start()
    def read(s):
        for l in s.p.stdout:
            try: s.now=[round(float(x.strip('" \n')),1) for x in l.split(',')[1:]]
            except ValueError: pass
    def close(s): s.p and s.p.kill()
def busy():
    """Seconds that all processors together have worked since the start."""
    if sys.platform!='win32': return sum(map(float,open('/proc/stat').readline().split()[1:4]))/os.sysconf('SC_CLK_TCK') if os.path.exists('/proc/stat') else None
    import ctypes; a,b,c=(ctypes.c_uint64() for _ in range(3)); ctypes.windll.kernel32.GetSystemTimes(*map(ctypes.byref,(a,b,c))); return (b.value+c.value-a.value)/1e7
def plugged():
    if sys.platform!='win32': return True
    import ctypes; b=(ctypes.c_ubyte*12)(); ctypes.windll.kernel32.GetSystemPowerStatus(b); return b[0]!=0
def quiet(seconds=20):
    a=busy(); time.sleep(seconds); return None if a is None else (busy()-a)/seconds/os.cpu_count()
def room():
    """Free memory in MB."""
    if sys.platform!='win32': return None
    import ctypes; b=(ctypes.c_uint64*8)(); ctypes.cast(b,ctypes.POINTER(ctypes.c_uint32))[0]=64; ctypes.windll.kernel32.GlobalMemoryStatusEx(b); return round(b[2]/1e6)
OTHERS,FREE,TRIES=.1,1000,3 # fixed before the first measurement: a tenth of the processor for other programs, 1000 MB free, three tries
def wrong_now(seconds=5): return [w for w,bad in (('battery',not plugged()),('memory',(room() or FREE)<FREE),('other programs',(quiet(seconds) or 0)>OTHERS)) if bad]
def go(files,L,out,threads,get=sound,watch=None,warm=WARM,wrong=wrong_now):
    """Every recording to every model, one at a time, written down at once. When something else disturbed one of the answers, all models hear that recording again
    after a pause, at most three times. Every try stays in heard.jsonl, the last one counts. A slower clock is no reason: it strikes all models alike, and is written down."""
    log=Path(out)/'heard.jsonl'; old=read(log) if log.exists() else []; W={}; names=list(files); starts=1+max((r['start'] for r in old),default=0); last={}
    for r in old: last.setdefault(r['id'],{}).setdefault(r['try'],[]).append(r)
    calm=lambda b:all((r['others'] or 0)<=OTHERS and r['plugged'] for r in b)
    for n,f in files.items(): a,b=multiprocessing.Pipe(); p=multiprocessing.Process(target=worker,args=(b,f,threads),daemon=True); p.start(); W[n]=(p,a,a.recv())
    def ask(n,x): a=busy(); t=time.perf_counter(); W[n][1].send(x); r=W[n][1].recv(); t=time.perf_counter()-t; return {**r,'others':None if a is None else round(max(0,busy()-a-r['cpu'])/t/os.cpu_count(),3)}
    x=lambda r:np.pad(y:=get(r),(0,max(0,19200-len(y))))
    def note(**e):
        with open(Path(out)/'events.jsonl','a',encoding='utf8') as f: f.write(json.dumps(dict(at=round(time.time()),**e))+'\n')
    def warmup():
        for r in L[:warm]:
            for n in names: ask(n,x(r))
    warmup(); note(event='start',start=starts)
    with open(log,'a',encoding='utf8') as f:
        for i,r in enumerate(L):
            tries=max(last.get(i,{0:0})); b=last.get(i,{}).get(tries,[])
            if len(b)==len(names) and (calm(b) or tries>=TRIES): continue
            y=x(r); seen=hashlib.sha256(y.tobytes()).hexdigest()[:12]
            while tries<TRIES:
                if tries and (why:=wrong(5)):
                    note(event='pause',id=i,why=why)
                    while why: time.sleep(20); why=wrong(5)
                    warmup(); note(event='goes on',id=i)
                tries+=1; b=[dict(model=n,id=i,**ask(n,y),sound=seen,seconds=round(len(y)/RATE,2),place=k,start=starts,plugged=plugged(),free_mb=room(),at=round(time.time()),watch=watch and watch.now) for k,n in enumerate(turns(names,i))]
                for o in b: f.write(json.dumps({**o,'try':tries},ensure_ascii=False)+'\n')
                f.flush()
                if calm(b): break
                note(event='disturbed',id=i,attempt=tries,others=[o['others'] for o in b])
    for p,a,_ in W.values(): a.send(None); p.join(20)
    note(event='end'); return {n:w[2] for n,w in W.items()},starts
def run(names,m,out):
    names=names.split(','); files={}
    for n in names:
        if why:=allowed(n): raise SystemExit(f'Not run. {why}')
        f=C['models'][n]['file']; files[n]=f=str(Path(f if Path(f).exists() else HERE/f).resolve()); want=C['models'][n].get('sha256')
        if want and sha(f)!=want: raise SystemExit(f'Not run. {f} is not the file named in compare.json')
    if not plugged(): raise SystemExit('Not run. The computer runs on its battery')
    if (room() or 3000)<3000: raise SystemExit(f'Not run. Only {room()} MB of memory are free, and the three models need about 2000')
    if (q:=quiet()) and q>OTHERS: raise SystemExit(f'Not run. Other programs use {q:.0%} of the processor')
    Path(out).mkdir(parents=True,exist_ok=True); threads=int(os.environ.get('THREADS',max(2,min(8,(os.cpu_count() or 4)-2)))) # as load_whisper in the hub
    from importlib.metadata import version; same=dict(settings=SET,threads=threads,warm_up=WARM,library=version('pywhispercpp'),computer=platform.processor(),system=platform.platform(),busy_before=q and round(q,3),free_mb_before=room()); w=Watch()
    try: info,starts=go(files,read(m),out,threads,watch=w)
    finally: w.close()
    H=read(Path(out)/'heard.jsonl')
    for n,f in files.items():
        h=list({r['id']:r for r in H if r['model']==n}.values()); json.dump(dict(model=n,file=Path(f).name,sha256=sha(f),megabytes=round(os.path.getsize(f)/1e6),manifest=str(m),manifest_sha256=sha(m),parts=1,starts=starts,same=same,memory_mb=max(r['memory_mb'] for r in H if r['model']==n),**info[n],date=time.strftime('%Y-%m-%d'),heard=h),open(Path(out)/f'{n}.json','w',encoding='utf8'),ensure_ascii=False)
    print('done')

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
    if new['acted']: no.append(f"{new['acted']} pieces of noise or talk were carried out as an order")
    if new['kept']<base['kept']: no.append(f"refusals understood as a no {new['kept']:.1%} against {base['kept']:.1%}") # asked for by the owner on 29 December, before the trained model was measured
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
    if len({json.dumps(r.get('same'),sort_keys=True) for r in runs.values()})>1 or len({tuple(h.get('sound') for h in sorted(r['heard'],key=lambda h:h['id'])) for r in runs.values()})>1: raise SystemExit('The models did not run under the same conditions')
    L=read(next(iter(runs.values()))['manifest']); T=['# Comparison of speech recognisers','',f"{sum(x['kind']!='extra' for x in L)} recordings, and {sum(x['kind']=='extra' for x in L)} pieces of talk and noise that the training never had. Models: "+'; '.join(f"**{n}** `{r['file']}`, {r['megabytes']} MB, sha256 `{r['sha256'][:12]}…`" for n,r in runs.items())+'.','']; S={}
    for n,r in runs.items():
        H={h['id']:h for h in r['heard']}
        if sorted(H)!=list(range(len(L))): raise SystemExit(f'{n}: {len(H)} of {len(L)} recordings were heard')
        noise={}; s=S[n]=dict(share={},agreed=0,acted=0,confirm={},kinds={},said={},false={},rows={},speech={})
        for i,x in enumerate(L):
            if x['kind']!='requests': noise.setdefault({'noise':x['condition']+', of the 736','extra':x['condition']+(', never heard in the training' if x['set']=='unheard' else ', new pieces'),'speech':'read sentences of real people'}[x['kind']],[]).append(H[i]['text'])
        for k,q in C['sets'].items():
            I=[i for i,x in enumerate(L) if x['set']==k]
            if q['kind']=='requests':
                j=judged(L,[(i,H[i]['text']) for i in I],noise,q['sentences']); s['agreed']+=len(j['agreed'])
                for t in ('kinds','said'):
                    for z,(a,b) in j[t].items(): c=s[t].setdefault(z,[0,0]); c[0]+=a; c[1]+=b
                for want,got in j['confirm'].items():
                    for g,c in got.items(): s['confirm'].setdefault(want,{}).setdefault(g,0); s['confirm'][want][g]+=c
                for z,t in noise.items(): o=s['false'].get(z,(0,0,0,0)); s['false'][z]=(len(t),sum(bool(y.strip()) for y in t),max(o[2],len(j['asked'].get(z,[]))),max(o[3],len(j['acted'].get(z,[]))))
                for key,(a,b) in j['share'].items(): c=s['share'].setdefault(key.split(', ',2)[2],[0,0]); c[0]+=a; c[1]+=b
        s['acted']=sum(v[3] for z,v in s['false'].items() if not z.startswith('read')); c=s['confirm'].get('no',{}); s['kept']=c.get('no',0)/max(1,sum(c.values()))
        for g in dict.fromkeys(x['group'] for x in L if x['kind'] not in ('noise','extra')): s['rows'][g]=[(distance(words(H[i]['text']),words(x['truth'])),len(words(x['truth']))) for i,x in enumerate(L) if x['group']==g]
        B=C['training']['heard_as_background']; s['rows']['other English, without the recordings heard as background']=[(distance(words(H[i]['text']),words(x['truth'])),len(words(x['truth']))) for i,x in enumerate(L) if x['set']=='real-other' and x['file'] not in B]
        s['speech']={g:rate(s['rows'][g])[0] for g in s['rows'] if g.endswith('real')}; s['requests']=sum(a for a,b in s['share'].values())/max(1,sum(b for a,b in s['share'].values()))
        h=[H[i] for i,x in enumerate(L) if x['kind']!='extra']; took=[y['took'] for y in h]; s['h']=sorted(h,key=lambda y:y.get('at',0)); s['median'],s['p90']=np.percentile(took,[50,90]); s['quiet']=r['parts']==1; s['memory'],s['load']=r.get('memory_mb'),r.get('load_s')
    N=list(S); row=lambda *c:'| '+' | '.join(map(str,c))+' |'; head=lambda t:T.extend(['',row(t,*N),row(*['---']*(len(N)+1))])
    T+=['## Requests that the app understood rightly']; head('Condition; speakers')
    for k in dict.fromkeys(k for s in S.values() for k in s['share']): T.append(row(k,*(f"{a} of {b} ({a/b:.0%})" for a,b in (S[n]['share'][k] for n in N))))
    T.append(row('**all**',*(f"**{S[n]['requests']:.1%}**" for n in N)))
    T+=['','### By kind of request']; head('Computer voices, quiet and with a television')
    for z in sorted(S[N[0]]['kinds']): T.append(row(z,*('{} of {} ({:.0%})'.format(a,b,a/b) for a,b in (S[n]['kinds'][z] for n in N))))
    T+=['','### By what was answered to "Delete it?"']; head('Answer, and what it means')
    for z in S[N[0]]['said']: T.append(row(z,*('{} of {}'.format(*S[n]['said'][z]) for n in N)))
    T+=['','## Wrong words']; head('Speakers')
    for g in S[N[0]]['rows']: T.append(row(g,*('{:.1%} ({:.1%} to {:.1%})'.format(*rate(S[n]['rows'][g])) for n in N)))
    T+=['','## False activations','','For each: gave words / the app asked "Add this?" / **carried out as an order, or taken for a yes**. Read sentences are reported and do not decide.']; head('')
    for z in S[N[0]]['false']: T.append(row(f"{z} ({S[N[0]]['false'][z][0]})",*('{} / {} / **{}**'.format(*S[n]['false'][z][1:]) for n in N)))
    T+=['','## Answers to "Delete it?"']; head('')
    for want,name in (('no','refusals'),('yes','agreements')):
        for got in ('no','again','yes'): T.append(row(f'{name}, {dict(no="taken as a no",again="asked again",yes="taken as a yes")[got]}',*(f"{S[n]['confirm'].get(want,{}).get(got,0)} of {sum(S[n]['confirm'].get(want,{}).values())}" for n in N)))
    f=lambda n,w,g:(S[n]['confirm'].get(w,{}).get(g,0),max(1,sum(S[n]['confirm'].get(w,{}).values()))); pc=lambda a,b:f'{a} of {b} ({a/b:.1%})'
    def fr(n): a,b=f(n,'yes','no'); return pc(a,b) # since 30 December a spoken yes deletes nothing: the question stays, for the button
    T+=['','## False acceptance and false rejection']; head('')
    T+=[row('false acceptance: a refusal taken as permission',*(pc(*f(n,'no','yes')) for n in N)),row('false acceptance: talk or noise carried out',*(pc(sum(v[3] for z,v in S[n]['false'].items() if not z.startswith('read')),sum(v[0] for z,v in S[n]['false'].items() if not z.startswith('read'))) for n in N)),
        row('false rejection: an agreement taken as a refusal',*(fr(n) for n in N)),row('false rejection: a request not carried out rightly',*(pc(sum(b-a for a,b in S[n]['kinds'].values()),sum(b for a,b in S[n]['kinds'].values())) for n in N))]
    T+=['','## Time and memory','']
    if any(not S[n]['quiet'] for n in N): T+=['Several programs ran at once: these times cannot be compared.','']
    head('')
    T+=[row('time for a recording, middle',*(f"{S[n]['median']:.2f} s" for n in N)),row('slowest tenth begins at (P90)',*(f"{S[n]['p90']:.2f} s" for n in N)),*(row(f'P{q}',*(f"{np.percentile([y['took'] for y in S[n]['h']],q):.2f} s" for n in N)) for q in (5,25,75,95,99)),row('slowest of all',*(f"{max(y['took'] for y in S[n]['h']):.2f} s" for n in N)),row(f'against {N[0]}',*(f"{S[n]['median']/S[N[0]]['median']-1:+.0%}" for n in N))]
    T+=[row('most memory of the program',*(f"{S[n]['memory']} MB" if S[n]['memory'] else 'not measured' for n in N)),row('opening the model',*(f"{S[n]['load']} s" if S[n]['load'] else 'not measured' for n in N))]
    if all('watch' in y for n in N for y in S[n]['h']):
        w=lambda n,k:[y['watch'][k] for y in S[n]['h'] if y['watch'] and y['watch'][k]>=0]; m=lambda x:f'{np.median(x):.2f}'; q=len(S[N[0]]['h'])//4; o=lambda n:[y['others'] for y in S[n]['h'] if y['others'] is not None]
        T+=[row('middle time, first quarter and last quarter of the run',*(f"{m([y['took'] for y in S[n]['h'][:q]])} s, {m([y['took'] for y in S[n]['h'][-q:]])} s" for n in N)),row('other programs, share of the processor, middle and most',*(f"{np.median(o(n)):.0%}, {max(o(n)):.0%}" if o(n) else 'unknown' for n in N))]
        if all('cpu' in y for n in N for y in S[n]['h']): T+=[row('processors at work, of '+str(os.cpu_count())+', middle',*(m([y['cpu']/y['took'] for y in S[n]['h'] if y['took']]) for n in N)),row('recordings heard more than once, because something disturbed',*(sum(y['try']>1 for y in S[n]['h']) for n in N)),row('still disturbed at the last try, and counted',*(sum((y['others'] or 0)>OTHERS for y in S[n]['h']) for n in N))]
        if all(w(n,0) for n in N): T+=[row('clock speed, % of the ordinary one, middle and lowest',*(f"{np.median(w(n,0)):.0f}, {min(w(n,0)):.0f}" for n in N)),row('recordings while Windows limited the processor',*(f"{sum(v<100 for v in w(n,1))} of {len(w(n,1))}" for n in N)),row('least free memory',*(f"{min(w(n,3)):.0f} MB" for n in N))]
        a=next(iter(runs.values())); T+=['',f"The same for all: {json.dumps(a['same'],ensure_ascii=False)}. The models took turns on every recording, in every order equally often; {WARM} recordings before the count were for warming up; started {a['starts']} time(s). The temperature is not known: this computer shows none to programs."]
    T+=['','## Verdict','']
    for a,b in (('current','larger'),('larger','trained'),('current','trained'),('current','retrained'),('current','repaired'),('current','blended')):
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
    a=dict(agreed=0,acted=0,kept=.8,requests=.7,speech={'x':.04},median=2.,quiet=True); K=C['keep']; assert verdict(a,{**a,'requests':.8},K)==[]
    for x in (dict(agreed=1),dict(acted=1),dict(kept=.7),dict(requests=.7),dict(speech={'x':.05}),dict(median=3.),dict(quiet=False)): assert len(verdict(a,{**a,'requests':.8,**x},K))==1,x
    assert {turns('abc',i) for i in range(6)}==set(itertools.permutations('abc'))
    with tempfile.TemporaryDirectory() as t:
        L=[dict(n=16000+i) for i in range(7)]; get=lambda r:np.zeros(r['n'],np.float32); none=lambda s:[]; go(dict(a=None,b=None),L[:4],t,1,get,warm=1,wrong=none); _,n=go(dict(a=None,b=None),L,t,1,get,warm=1,wrong=none); A=read(Path(t)/'heard.jsonl'); H=list({(r['model'],r['id']):r for r in A}.values()); assert max(r['try'] for r in A)<=TRIES and len(A)%2==0,'both hear it again, not one'
        assert n==2 and sorted((r['model'],r['id']) for r in H)==[(m,i) for m in 'ab' for i in range(7)] and all(r['text']=='19200' and r['others'] is not None for r in H),'padded, each once, also when it was cut off'
        assert [r['model'] for r in A if r['id']<2 and r['try']==1][:4]==['a','b','b','a'] and len({r['sound'] for r in H if r['id']==3})==1
    m=memory(); x=np.ones(25_000_000); assert m>5 and 150<memory()-m<250,'200 MB more'; del x
    print('selftest passed')
if __name__=='__main__': dict(unheard=unheard,manifest=manifest,apart=apart,run=run,report=report,selftest=selftest)[sys.argv[1]](*sys.argv[2:])
