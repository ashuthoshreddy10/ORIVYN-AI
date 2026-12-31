"""The benchmark of "Hey Orivy": the same sounds every time, so that two models can be compared.
bench.py <choose|final> <out.json> <small weights> <check weights> [more pairs]
  choose   the half to try things out on: levels, models, training.
  final    other speakers, other television, other hours. Only for the number that is reported.
Needs clips/<split>_*.npz (say.py) and the data folders of README.md. Prints missed calls with 95 % ranges, false wakes per hour, and the delay."""
import sys,glob,json,random,time,hashlib,os
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from feat import *
import mix
TH=[.3,.4,.5,.6,.7,.75,.8,.85,.9]; PER=45
def pick(l,split,k=2): return l[(0 if split=='choose' else 1)::k]
def files(p): return sorted(glob.glob(p,recursive=True))
def fires(p,th):
    """The rule of the app: two steps in a row above the limit, then two seconds of rest."""
    at=[];i=1
    while i<len(p):
        if p[i]>=th and p[i-1]>=th: at.append(i); i+=100
        i+=1
    return at
def wilson(k,n):
    if not n: return [0,1]
    z=1.96;p=k/n;d=1+z*z/n;c=(p+z*z/2/n)/d;h=z*np.sqrt(p*(1-p)/n+z*z/4/n/n)/d; return [round(float(max(0,c-h)),3),round(float(min(1,c+h)),3)]
def poisson(k,h):
    from scipy.stats import chi2
    return [round(float(chi2.ppf(.025,2*k)/2/h) if k else 0.,2),round(float(chi2.ppf(.975,2*k+2)/2/h),2)]
# how the phrase is heard: room, what disturbs, and how much louder the phrase is
HOW={'quiet':(0,None,0),'very quiet voice':(0,'low',0),'room':(1,None,0),'room, noise 10 dB':(1,'noise',10),'room, noise 5 dB':(1,'noise',5),'room, music 10 dB':(1,'music',10),'room, music 5 dB':(1,'music',5),
     'TV 15 dB':(1,'tv',15),'TV 10 dB':(1,'tv',10),'TV 5 dB':(1,'tv',5),'TV 0 dB':(1,'tv',0),'people talking 10 dB':(1,'people',10),'people talking 5 dB':(1,'people',5),'small microphone':(1,'mic',12)}
W={}; tv=mix.tv
def ready(split,pairs):
    import torch; torch.set_num_threads(1)
    from net import Net; from check import Check,load
    W['m']=[(load(Net,a),load(Check,b)) for a,b in pairs]; W['split']=split
    sp=[s for s in sorted(glob.glob('LibriSpeech/dev-clean/*'))]; me=pick(sp,split); R=random.Random(9)
    f=[x for s in me for x in files(s+'/*/*.flac')]; R.shuffle(f); talk=[mix.load(x) for x in f[:90]]
    for l in('hi','te'): g=pick(files(f'fl_{l}_in_test/**/*.wav'),split); R.shuffle(g); talk+=[mix.load(x) for x in g[:45]]
    R.shuffle(talk); W['speech']=[np.concatenate([t/max(.02,np.abs(t).max()) for t in talk[i::12]]) for i in range(12)]
    W['music']=[mix.load(x,SR*40) for x in pick(files('musan/music/**/*.wav')[::4],split)[:20]]
    W['noise']=[mix.load(x) for x in files('RIRS_NOISES/pointsource_noises/*.wav')[0 if split=='choose' else 5::11]]
    W['rir']=[mix.load(x) for x in pick(files('RIRS_NOISES/real_rirs_isotropic_noises/*rir*.wav'),split)[:60]]
    W['people']=[]
    for x in pick([x for x in files('ami/*.wav') if any(t in x for t in mix.TEST_AMI)],split): import soundfile as sf; W['people'].append(sf.read(x,start=SR*120,frames=SR*400,dtype='float32')[0])
def place(c,how,seed):
    room_,kind,snr=HOW[how]; R=random.Random(seed); x=np.zeros(SR*3+len(c),np.float32); a=SR*2; x[a:a+len(c)]=c
    if room_: x=mix.room(R,x,W['rir'])
    ref=mix.rms(x[a:a+len(c)]); b=None
    if kind=='tv': b=tv(R,len(x),W['speech'],W['music'],W['rir'])
    elif kind in('noise','music','people'): b=mix.cut(R,W[kind],len(x))
    elif kind=='mic':
        # Cheap microphones: no lows, a dull top, own hiss, sometimes too loud.
        from scipy.signal import butter,lfilter
        p,q=butter(1,[R.uniform(200,400)/8000,R.uniform(3000,4500)/8000],'band'); x=lfilter(p,q,x).astype(np.float32); ref=mix.rms(x[a:a+len(c)]); b=np.random.default_rng(seed).normal(0,1,len(x)).astype(np.float32)
    if b is not None: x=x+b*(ref/mix.rms(b))*10**(-snr/20)
    x=x/max(1e-4,np.abs(x).max())*(.008 if kind=='low' else 1.6 if kind=='mic' and seed%3==0 else .4)
    return (np.round(np.clip(x+np.random.default_rng(1).normal(0,3e-4,len(x)),-1,1)*32767)/32768).astype(np.float32),a+len(c)-400
def said(job):
    from check import cascade
    f,how,m=job; z=np.load(f); a=z['audio'].astype(np.float32)/32768; o=np.concatenate([[0],np.cumsum(z['len'])]); P=np.where(z['pos'])[0][:PER]; hit=np.zeros(len(TH),int); late=[]; gate=0
    small,check=W['m'][m]; miss=[]
    for i in P:
        x,end=place(a[o[i]:o[i+1]],how,int(i)*31+7); F=features(x); p,_,raw=cascade(small,check,F,True); lo=max(0,(end-SR*6//10)//320); p[:lo]=0; gate+=raw[lo:].max()>=.3
        for j,t in enumerate(TH):
            g=fires(p,t); hit[j]+=bool(g)
            if g and t==.5: late.append((2*g[0]*HOP+WIN-end)/SR*1000)
            if not g and t==.5: miss.append(str(z['text'][i]))
    return m,'said',os.path.basename(f).split('_')[1],how,len(P),hit.tolist(),int(gate),late,miss
def other(job):
    from check import cascade
    f,_,m=job; z=np.load(f); a=z['audio'].astype(np.float32)/32768; o=np.concatenate([[0],np.cumsum(z['len'])]); N=np.where(~z['pos'])[0][:150]; hit=np.zeros(len(TH),int)
    for i in N:
        x,_e=place(a[o[i]:o[i+1]],'quiet',int(i)); p=cascade(*W['m'][m],features(x))[0]; hit+=[bool(fires(p,t)) for t in TH]
    return m,'other',os.path.basename(f).split('_')[1],'look-alikes',len(N),hit.tolist(),0,[],[]
def hours(job):
    from check import cascade
    name,fs,m=job; n=0;hit=np.zeros(len(TH),int); R=random.Random(name)
    for f in fs:
        if name=='Television': x=tv(random.Random(f),SR*300,W['speech'],W['music'],W['rir'])
        else: x=mix.load(f)
        x=x/max(.05,np.abs(x).max())*.4; n+=len(x)
        for s in range(0,len(x),SR*75):
            y=x[max(0,s-SR*2):s+SR*75]
            if len(y)<SR: continue
            p=cascade(*W['m'][m],features(y))[0]; hit+=[len(fires(p,t)) for t in TH]
    return m,'hours',name,'',n/SR/3600,hit.tolist(),0,[],[]
def talk(split):
    """Ordinary sound in which nobody says the phrase: 17.4 hours in both halves together."""
    return {'English, read aloud':[x for s in pick(files('LibriSpeech/dev-clean/*'),split) for x in files(s+'/*/*.flac')],'Meetings':pick([x for x in files('ami/*.wav') if any(t in x for t in mix.TEST_AMI)],split),
       'Indian English':[x for v in({'choose':('aup','gka'),'final':('slp','axb')}[split]) for x in files(f'arctic/{v}/**/*.wav')],
       'Hindi':pick(files('fl_hi_in_test/**/*.wav'),split),'Telugu':pick(files('fl_te_in_test/**/*.wav'),split),'Music':pick(files('musan/music/**/*.wav')[::4],split)[:14],'Television':[f'{split}{i}' for i in range(18)]}
def work(j): return {'said':said,'other':other,'hours':hours}[j[0]](j[1])
def main():
    split,out=sys.argv[1:3]; pairs=list(zip(sys.argv[3::2],sys.argv[4::2])); t0=time.time(); C=files(f'clips/{split}_*.npz'); J=[]; H=talk(split)
    for m in range(len(pairs)):
        J+=[('said',(f,h,m)) for f in C for h in HOW]+[('other',(f,'',m)) for f in C]
        for n,fs in H.items(): k=1 if n in('Meetings',) else 6; J+=[('hours',(n,fs[i::k],m)) for i in range(k) if fs[i::k]]
    random.Random(1).shuffle(J)
    with ProcessPoolExecutor(int(os.environ.get('JOBS','4')),initializer=ready,initargs=(split,pairs)) as ex: res=list(ex.map(work,J,chunksize=2))
    mark=hashlib.sha256('|'.join(f'{os.path.basename(f)}:{os.path.getsize(f)}' for f in C+sum(([x for x in v if os.path.exists(x)] for v in H.values()),[])).encode()).hexdigest()[:12]
    report={'split':split,'sounds':mark,'levels':TH,'models':[]}
    for m,pr in enumerate(pairs):
        r={'small':os.path.basename(pr[0]),'check':os.path.basename(pr[1]),'sha':hashlib.sha256(b''.join(open(x,'rb').read() for x in pr)).hexdigest()[:12],'by_condition':{},'by_voice':{},'false':{}}; mine=[x for x in res if x[0]==m]; late=[]; five=TH.index(.5)
        def add(d,k,n,h,g):
            e=d.setdefault(k,{'calls':0,'found':[0]*len(TH),'gate':0}); e['calls']+=n; e['found']=[a+b for a,b in zip(e['found'],h)]; e['gate']+=g
        for _,kind,name,how,n,h,g,l,ms in mine:
            if kind=='said': add(r['by_condition'],how,n,h,g); add(r['by_voice'],name,n,h,g); late+=l
            elif kind=='other': add(r['by_condition'],'look-alikes',n,h,0)
            else: e=r['false'].setdefault(name,{'hours':0,'wakes':[0]*len(TH)}); e['hours']+=n; e['wakes']=[a+b for a,b in zip(e['wakes'],h)]
        print(f"\n### {r['small']} + {r['check']}  ({r['sha']}), {split}, sounds {mark}\nlevel".ljust(28),*[f'{t:>6}' for t in TH],'  missed at .5, range    never past the first network')
        for k in [*HOW,'look-alikes']:
            e=r['by_condition'][k]; b=e['calls']-e['found'][five]; print(k.ljust(26),*[f"{v/e['calls']:6.3f}" for v in e['found']],f"  {b/e['calls']:.3f} {wilson(b,e['calls'])}  {1-e['gate']/e['calls']:.3f}" if k!='look-alikes' else '  (woken by)')
        for k,e in sorted(r['by_voice'].items()): print(('voice '+k).ljust(26),*[f"{v/e['calls']:6.3f}" for v in e['found']])
        T=0;K=np.zeros(len(TH),int)
        for k,e in sorted(r['false'].items()): T+=e['hours'];K+=e['wakes']; e['hours']=round(e['hours'],2); print(f"{k} {e['hours']:.1f} h".ljust(26),*[f"{v/e['hours']:6.2f}" for v in e['wakes']],'  false wakes per hour',poisson(e['wakes'][five],e['hours']))
        r['false']['all']={'hours':round(T,2),'wakes':K.tolist()}; print(f'all {T:.1f} h'.ljust(26),*[f'{v/T:6.2f}' for v in K],'                      ',poisson(int(K[five]),T))
        r['delay_ms']={q:round(float(np.percentile(late,q))) for q in(5,50,95)}; print('after the end of the phrase, ms',r['delay_ms']); report['models'].append(r)
    report['seconds']=round(time.time()-t0); json.dump(report,open(out,'w'),indent=1); print(report['seconds'],'s')
if __name__=='__main__': main()
