"""Measures a trained network on voices, rooms and recordings that were not used for training. test.py <small weights> <check weights> [full]"""
import sys,glob,random,json,time,numpy as np,torch,soundfile as sf
from concurrent.futures import ThreadPoolExecutor
from net import Net; from check import Check,cascade; from feat import *; import mix
torch.set_num_threads(2); torch.manual_seed(0); n=Net(); n.load_state_dict(torch.load(sys.argv[1])); n.eval(); c2=Check(); c2.load_state_dict(torch.load(sys.argv[2])); c2.eval()
def score(x): return cascade(n,c2,features(x.astype(np.float32)))[0]
def fires(p,th):
    """The rule of the app: two steps in a row above the limit, then two seconds of rest."""
    c=0;i=1;at=[]
    while i<len(p):
        if p[i]>=th and p[i-1]>=th: at.append(i); i+=100
        i+=1
    return at
TH=[.3,.4,.45,.5,.6,.7,.8]; R=random.Random(5); out={}
noise=[mix.load(f) for f in sorted(glob.glob('RIRS_NOISES/pointsource_noises/*.wav'))[::11]]; music=[mix.load(f,SR*60) for f in sorted(glob.glob('musan/music/**/*.wav',recursive=True))[::4][:20]]
rir=[mix.load(f) for f in sorted(glob.glob('RIRS_NOISES/real_rirs_isotropic_noises/*rir*.wav'))[:40]]
talk=[mix.load(f) for f in sorted(glob.glob('LibriSpeech/dev-clean/*/*/*.flac'))[::60]]
def place(c,how,rr):
    x=np.zeros(SR*3+len(c),np.float32); x[SR*3//2:SR*3//2+len(c)]=c
    if how in('room','room, noise 10 dB','room, TV 10 dB','room, music 10 dB'): x=mix.room(rr,x,rir)
    ref=mix.rms(x[SR*3//2:SR*3//2+len(c)]); d={'noise 5 dB':(noise,5),'music 5 dB':(music,5),'room, noise 10 dB':(noise,10),'room, music 10 dB':(music,10),'room, TV 10 dB':(talk,10)}.get(how)
    if d: b=mix.cut(rr,d[0],len(x)); x=x+b*(ref/mix.rms(b))*10**(-d[1]/20)
    x=x/max(1e-4,np.abs(x).max())*(.008 if how=='very quiet' else .4); return (np.round(np.clip(x+np.random.default_rng(1).normal(0,3e-4,len(x)),-1,1)*32767)/32768)
HOW=['clean','very quiet','room','noise 5 dB','music 5 dB','room, noise 10 dB','room, music 10 dB','room, TV 10 dB']
def clips(f):
    z=np.load(f); a=z['audio'].astype(np.float32)/32768;o=np.concatenate([[0],np.cumsum(z['len'])]); return [(a[o[i]:o[i+1]],bool(z['pos'][i]),str(z['text'][i])) for i in range(len(z['pos']))]
def one(f):
    C=clips(f); name=f.split('test_')[1][:-6]; res={}
    for h in HOW:
        rr=random.Random(3); S=[score(place(c,h,rr)) for c,p,_ in C if p][:70]; res[h]=[round(float(np.mean([len(fires(s,t))>0 for s in S])),3) for t in TH]; res[h+' twice']=[int(sum(len(fires(s,t))>1 for s in S)) for t in TH]
    N=[(score(place(c,'clean',rr)),t) for c,p,t in C if not p]; res['look-alikes that wake']=[round(float(np.mean([len(fires(s,t))>0 for s,_ in N])),3) for t in TH]; res['which at .6']=[t for s,t in N if fires(s,.6)][:8]
    return name,res
def hours(name,fs,lim):
    k=0;tot=0;hit=np.zeros(len(TH));P=[]
    for f in fs:
        x=mix.load(f); x=x/max(.05,np.abs(x).max())*.4; tot+=len(x)/SR/3600; s=score(x); hit+=[len(fires(s,t)) for t in TH]
        if tot>=lim: break
    return name,{'hours':round(tot,2),'false wakes per hour':[round(float(v)/tot,2) for v in hit]}
t0=time.time(); full='full' in sys.argv; q=1 if full else .34
jobs=[lambda f=f:one(f) for f in sorted(glob.glob('clips/test_*.npz'))]
D=sorted(glob.glob('LibriSpeech/dev-clean/*/*/*.flac')); random.Random(2).shuffle(D)
jobs+=[lambda:hours('English read aloud',D[:len(D)//2],2.7*q),lambda:hours('English read aloud 2',D[len(D)//2:],2.7*q),lambda:hours('Meetings',[f for f in sorted(glob.glob('ami/*.wav')) if any(t in f for t in mix.TEST_AMI)],3 if full else .8),
 lambda:hours('Hindi',sorted(glob.glob('fl_hi_in_test/**/*.wav',recursive=True)),1.5*q),lambda:hours('Telugu',sorted(glob.glob('fl_te_in_test/**/*.wav',recursive=True)),1.5*q),lambda:hours('Music',sorted(glob.glob('musan/music/**/*.wav',recursive=True))[::4],4*q)]
with ThreadPoolExecutor(5) as ex:
    for name,r in ex.map(lambda j:j(),jobs):
        out[name]=r; print('==',name,flush=True)
        for k,v in r.items():
            if 'twice' not in k or any(v): print('  ',k.ljust(24),v)
print('limits',TH,round(time.time()-t0),'s'); json.dump({'limits':TH,**out},open(sys.argv[2].replace('.pt','.json'),'w'),indent=1)
