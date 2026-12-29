"""When is a request over? Real recordings, alone and with a television under and after them. endpoint.py <small weights> [out.json]
Prints for each rule: how often it cuts somebody off, and how long it takes to notice the end. `None` is the rule that only asks whether anyone speaks."""
import sys,glob,random,json,numpy as np,torch
from concurrent.futures import ThreadPoolExecutor
small,out=sys.argv[1],(sys.argv[2] if len(sys.argv)>2 else None); sys.argv=sys.argv[:1]
from mix import *
from check import load as weights
from net import Net
torch.set_num_threads(1); net=weights(Net,small); R=random.Random(5); STEP=20; END=900; AFTER=8
def files():
    f=[]
    for g,n in (('LibriSpeech/dev-clean/*/*/*.flac',40),('fl_hi_in_test/**/*.wav',25),('fl_te_in_test/**/*.wav',25)): x=sorted(glob.glob(g,recursive=True)); f+=R.sample(x,min(n,len(x)))
    return f
def speech(x):
    with torch.no_grad(): return torch.sigmoid(net(torch.from_numpy(features(x).T[None])))[0,1].numpy()
def run(p,db,margin,narrow=0.,least=6.,fall=1.):
    """As Endpointer.kt does it, step by step."""
    talk=0.;voiced=quiet=0;started=False;peak=-99.;e=0.;since=0
    for i,(s,d) in enumerate(zip(p,db)):
        talk=.7*talk+.3*s; e=.9*e+.1*10**(d/10); lv=10*np.log10(e+1e-9)
        if not started:
            voiced=voiced+1 if talk>.5 else 0
            if voiced>=160/STEP: started=True;quiet=0;peak=lv;since=i
            continue
        peak=max(peak-fall*STEP/1000,lv); m=None if margin is None else max(least,margin-narrow*max(0,(i-since)*STEP/1000-3)); q=talk<.4 or (m is not None and lv<peak-m); quiet=quiet+1 if q else 0
        if quiet*STEP>=END: return i
    return None
CASES=(('quiet',None),('TV 20 dB',20),('TV 15 dB',15),('TV 10 dB',10),('TV 5 dB',5))
RULES=((None,0,0),(12,1,6),(12,1,6,.5),(12,1,6,.25),(12,1,6,0),(12,.5,6,0),(12,1,8,0),(13,1,7,0))   # margin, how much narrower with each second after the third, the least, dB a second by which the loudest moment is forgotten
def one(k,name,snr,U,talk,mu,rir):
    R=random.Random(50+k); S=[]; res={}
    for x in U:
        n=len(x)+SR*(AFTER+1); y=np.zeros(n,np.float32); y[SR//2:SR//2+len(x)]=x
        y=y+(tv(R,n,talk,mu,rir)*.05*10**(-snr/20) if snr is not None else 0)+np.random.default_rng(1).normal(0,3e-4,n); y=y.astype(np.float32)
        p=speech(y); k=min(len(p),(n-WIN)//320); db=20*np.log10([rms(y[i*320:i*320+320]) for i in range(k)]); S.append((p[:k],db,(SR//2+len(x))/SR*1000))
    for r in RULES:
        cutoff=late=0;d=[]
        for p,db,end in S:
            i=run(p,db,*r)
            if i is None: late+=1
            elif i*STEP<end-150: cutoff+=1
            else: d.append(i*STEP-end)
        res[f'{name}, {r}']=dict(cut=round(cutoff/len(S),3),never=round(late/len(S),3),median=round(float(np.median(d))) if d else None)
    return res
def main():
    more=sorted(glob.glob('LibriSpeech/dev-clean/*/*/*.flac')); talk=[load(f) for f in R.sample(more,60)]; mu=[load(f,SR*40) for f in sorted(glob.glob('musan/music/**/*.wav',recursive=True))[::4][:12]]; rir=[load(f) for f in R.sample(sorted(glob.glob('RIRS_NOISES/simulated_rirs/**/*.wav',recursive=True)),40)]
    U=[]
    for f in files():
        x=load(f); a=np.convolve(np.abs(x),np.ones(800)/800,'same'); on=np.where(a>.05*a.max())[0]
        if len(on)<SR: continue
        x=x[on[0]:min(on[-1],on[0]+SR*9)]; U.append(x/rms(x)*.05)
    res={}
    with ThreadPoolExecutor(4) as ex: got=list(ex.map(lambda c: one(c[0],c[1],c[2],U,talk,mu,rir),[(i,n,s) for i,(n,s) in enumerate(CASES)]))
    for r in got: res.update(r)
    for k,v in res.items(): print(k,v)
    print(len(U),'recordings')
    if out: json.dump(res,open(out,'w'),indent=1)
if __name__=='__main__': main()
