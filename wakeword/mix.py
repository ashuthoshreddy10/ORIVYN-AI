"""Training examples: phrases and look-alikes in rooms, noise, music and other people's talk. mix.py <part> <count> [voice] [share of the phrase] [share over a television] [share through a cheap microphone]"""
import sys,glob,random,numpy as np,soundfile as sf
from scipy.signal import fftconvolve,resample_poly
from feat import *
L=SR*3+240; T=1+(L-WIN)//HOP
def load(f,lim=None):
    x,sr=sf.read(f,dtype='float32',frames=lim or -1)
    if x.ndim>1:x=x[:,0]
    if sr!=SR: g=np.gcd(sr,SR);x=resample_poly(x,SR//g,sr//g).astype(np.float32)
    return x
def spare(l,k=11,at=(0,5)): return [x for i,x in enumerate(l) if i%k not in at]   # bench.py tests with the others
def tv(R,n,sp,mu,rr):
    """A television: compressed speech without a pause, music under it, a small loudspeaker, the room."""
    x=cut(R,sp,n); e=np.sqrt(np.convolve(x*x,np.ones(3200)/3200,'same'))+.01; x=x/e**.6; x=x/rms(x)
    if R.random()<.6: m=cut(R,mu,n); x=x+m/rms(m)*10**(-R.uniform(8,20)/20)
    from scipy.signal import butter,lfilter
    b,a=butter(2,[R.uniform(120,250)/8000,R.uniform(5000,7500)/8000],'band'); return room(R,lfilter(b,a,x).astype(np.float32),rr)
TEST_AMI=('EN2002b','IS1008b','TS3007b','ES2011a')
def pools(seed):
    R=random.Random(seed); talk=[]
    fl=sorted(glob.glob('LibriSpeech/test-clean/*/*/*.flac')); R.shuffle(fl)
    talk+=[load(f) for f in fl[:260]]
    for l in ('hi_in','te_in'):
        f=sorted(glob.glob(f'fl_{l}_dev/**/*.wav',recursive=True)); R.shuffle(f); talk+=[load(x) for x in f[:110]]
    more=sorted(glob.glob('more/**/*.flac',recursive=True)); talk+=[load(f) for f in R.sample(more,min(400,len(more)))]
    ami=[f for f in sorted(glob.glob('ami/*.wav')) if not any(t in f for t in TEST_AMI)]
    meet=[]
    for f in ami:
        n=sf.info(f).frames; s=R.randrange(0,max(1,n-SR*180)); x,_=sf.read(f,start=s,frames=SR*180,dtype='float32'); meet.append(x/max(.02,np.abs(x).max())*.5)
    nz=spare(sorted(glob.glob('RIRS_NOISES/pointsource_noises/*.wav'))); R.shuffle(nz); noise=[load(f) for f in nz[:250]]
    mu=[f for i,f in enumerate(sorted(glob.glob('musan/music/**/*.wav',recursive=True))) if i%4]; R.shuffle(mu); music=[load(f,SR*60) for f in mu[:45]]
    rr=sorted(glob.glob('RIRS_NOISES/simulated_rirs/**/*.wav',recursive=True))+sorted(glob.glob('RIRS_NOISES/real_rirs_isotropic_noises/*rir*.wav'))[120:]; R.shuffle(rr); rir=[load(f) for f in rr[:250]]
    return talk,meet,noise,music,rir
def cut(R,p,n):
    x=R.choice(p)
    if len(x)<=n: x=np.tile(x,n//len(x)+1)
    s=R.randrange(0,len(x)-n+1); return x[s:s+n].copy()
rms=lambda x:float(np.sqrt(np.mean(x*x))+1e-6)
def colour(R,x):
    """Phones and rooms change the tone: a random gentle tilt."""
    a=R.uniform(-.35,.35); return np.concatenate([x[:1],x[1:]+a*x[:-1]]).astype(np.float32)
def cheap(R,x,seed):
    """A cheap microphone or a headset: few lows, a dull top, its own hiss."""
    from scipy.signal import butter,lfilter
    b,a=butter(R.choice([1,2]),[R.uniform(120,450)/8000,R.uniform(2600,6000)/8000],'band'); x=lfilter(b,a,x).astype(np.float32); return x+np.random.default_rng(seed).normal(0,rms(x)*10**(-R.uniform(8,26)/20),len(x)).astype(np.float32)
def room(R,x,rir):
    h=R.choice(rir); k=int(np.argmax(abs(h))); h=h[k:k+SR//2]/max(1e-4,abs(h).max()); return fftconvolve(x,h)[:len(x)].astype(np.float32)
PS,HARD,MIC=.42,0.,0.
# PS: how many of the clips are the phrase. HARD: how many of them are said over a television or other people
def main(part,n):
    R=random.Random(1000+part); talk,meet,noise,music,rir=pools(part)
    clips=[]
    for f in glob.glob(f'clips/train_{sys.argv[3] if len(sys.argv)>3 else ""}*.npz'):
        z=np.load(f); au=z['audio']; ps=z['pos']; o=np.concatenate([[0],np.cumsum(z['len'])]); clips+=[(au,o[i],o[i+1],bool(ps[i])) for i in range(len(ps))]
    P=[c for c in clips if c[3]];N=[c for c in clips if not c[3]]
    F=np.zeros((n,T,BANDS),np.float16);Y=np.full((n,2),-1,np.int16);V=np.full((n,T),-1,np.int8)
    for i in range(n):
        k=R.random(); x=np.zeros(L,np.float32); vad=np.zeros(L,np.int8); known=True
        if k<.62:
            a,s,e,pos=R.choice(P if k<PS else N); c=a[s:e].astype(np.float32)/32768
            if R.random()<.3: # pitch and tempo together
                q=R.choice([(9,10),(11,10),(19,20),(21,20),(8,9)]); c=resample_poly(c,*q).astype(np.float32)
            at=R.randrange(SR//4,max(SR//4+1,L-len(c)-SR//3)) if len(c)<L-SR else SR//4
            c=c[:L-at]; x[at:at+len(c)]=c; end=at+len(c)-400
            if R.random()<.45: # the request follows at once
                g=end+R.randrange(0,SR//2);
                if g<L-800: t=cut(R,talk,L-g); x[g:]+=t*(rms(c)/rms(t))*R.uniform(.5,1.2)
            if R.random()<.2 and at>4000: t=cut(R,talk,at-1600); x[:at-1600]+=t*(rms(c)/rms(t))*R.uniform(.5,1.1)
            if pos: Y[i]=(at//HOP,end//HOP)
        elif k<.86: x=cut(R,talk,L)
        elif k<.95: x=cut(R,meet,L);known=False
        else: x=cut(R,music if R.random()<.5 else noise,L)*.5;
        if known and k<.86:
            e=np.abs(x);w=np.convolve(e,np.ones(480)/480,'same'); vad=(w>.06*np.percentile(w,97)).astype(np.int8)
        if R.random()<.55: x=room(R,x,rir)*R.uniform(.5,1)+x*R.choice([0,.5,1])
        ref=rms(x); hard=k<.62 and R.random()<HARD
        if hard:
            c0=c.astype(np.float32); ref=rms(x[at:at+len(c0)]); b=tv(R,L,talk,music,rir) if R.random()<.7 else cut(R,meet if R.random()<.6 else talk,L)
            x=x+b*(ref/rms(b))*10**(-R.uniform(-1,15)/20); known=False
        elif R.random()<.8:
            r=R.random(); b=cut(R,noise if r<.45 else music if r<.7 else talk if r<.85 else meet,L)
            snr=R.uniform(-2,25) if k<.62 else R.uniform(0,30)
            x=x+b*(ref/rms(b))*10**(-snr/20); known=known and (r<.7 or snr>12)
        if R.random()<MIC: x=cheap(R,x,i)
        x=colour(R,x); x=x/max(1e-4,np.abs(x).max())*10**(R.uniform(-38,0)/20)
        x=x+np.random.default_rng(i).normal(0,10**(R.uniform(-90,-62)/20),L).astype(np.float32)
        if R.random()<.08: x=np.clip(x*R.uniform(1,4),-1,1)
        x=(np.round(np.clip(x,-1,1)*32767)/32768).astype(np.float32)
        F[i]=features(x)
        if known: V[i]=vad[WIN//2::HOP][:T]
    np.save(f'mix/F{part}.npy',F);np.save(f'mix/Y{part}.npy',Y);np.save(f'mix/V{part}.npy',V);print(part,n,'positives',(Y[:,1]>=0).sum())
if __name__=='__main__':
    if len(sys.argv)>4: PS=float(sys.argv[4])
    if len(sys.argv)>5: HARD=float(sys.argv[5])
    if len(sys.argv)>6: MIC=float(sys.argv[6])
    import os;os.makedirs('mix',exist_ok=True);main(int(sys.argv[1]),int(sys.argv[2]))
