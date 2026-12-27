"""Hours of ordinary sound as features, to search for what fools the network. bulk.py <part of 3>"""
import sys,time,random; part=int(sys.argv[1]); sys.argv=sys.argv[:1]
import glob,numpy as np,mix
from mix import *
R=random.Random(70+part); t0=time.time()
rir=[load(f) for f in R.sample(sorted(glob.glob('RIRS_NOISES/simulated_rirs/**/*.wav',recursive=True)),150)]
noise=[load(f) for f in R.sample(sorted(glob.glob('RIRS_NOISES/pointsource_noises/*.wav')),120)]
fs=sorted(glob.glob('more/**/*.flac',recursive=True)); random.Random(1).shuffle(fs); fs=fs[part::3]
for l in ('hi_in','te_in'): g=sorted(glob.glob(f'fl_{l}_dev/**/*.wav',recursive=True)); fs+=g[part::3]*2
mu=[f for i,f in enumerate(sorted(glob.glob('musan/music/**/*.wav',recursive=True))) if i%4]; fs+=mu[part::3][:60]
ami=[f for f in sorted(glob.glob('ami/*.wav')) if not any(t in f for t in TEST_AMI)]
R.shuffle(fs); out=[]; buf=[]; n=0
def flush():
    global buf,n
    x=np.concatenate(buf); buf=[]; n=0
    if R.random()<.4: x=mix.room(R,x,rir)*R.uniform(.5,1)+x*R.choice([0,.5])
    if R.random()<.35: b=mix.cut(R,noise,len(x)); x=x+b*(mix.rms(x)/mix.rms(b))*10**(-R.uniform(3,25)/20)
    x=mix.colour(R,x); x=x/max(1e-4,np.abs(x).max())*10**(R.uniform(-30,0)/20)+np.random.default_rng(len(out)).normal(0,10**(R.uniform(-90,-65)/20),len(x)).astype(np.float32)
    out.append(features((np.round(np.clip(x,-1,1)*32767)/32768).astype(np.float32)).astype(np.float16))
for f in fs:
    try: x=load(f,SR*90)
    except sf.LibsndfileError: print('skipped',f); continue
    buf.append(x/max(.02,np.abs(x).max())); n+=len(x)
    if n>SR*60: flush()
for f in ami[part::3]:
    N=sf.info(f).frames
    for s in range(0,N,SR*60):
        x,_=sf.read(f,start=s,frames=SR*60,dtype='float32')
        if len(x)>SR*5: buf=[x/max(.02,np.abs(x).max())]; flush()
F=np.concatenate(out); np.save(f'bulk/B{part}.npy',F); print(part,round(len(F)/360000,1),'hours',round(time.time()-t0),'s')
