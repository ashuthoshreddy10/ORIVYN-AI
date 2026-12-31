"""Hours of ordinary sound as features, to search for what fools the network. bulk.py <0, 1, 2 for a third each; 3 to 6 for television, 7 and 8 for Hindi and Telugu once more in other rooms, 8 also with English from India and through cheap microphones>"""
import sys,time,random; part=int(sys.argv[1]); sys.argv=sys.argv[:1]
import glob,numpy as np,mix
from mix import *
R=random.Random(70+part); t0=time.time()
rir=[load(f) for f in R.sample(sorted(glob.glob('RIRS_NOISES/simulated_rirs/**/*.wav',recursive=True)),150)]
noise=[load(f) for f in R.sample(mix.spare(sorted(glob.glob('RIRS_NOISES/pointsource_noises/*.wav'))),120)]
if 2<part<7:
    # Television, two hours a part.
    f=sorted(glob.glob('more/**/*.flac',recursive=True)); talk=[]
    for x in R.sample(f,500):
        try: talk.append(load(x))
        except sf.LibsndfileError: print('skipped',x)
    for l in ('hi_in','te_in'): g=sorted(glob.glob(f'fl_{l}_dev/**/*.wav',recursive=True)); talk+=[load(x) for x in R.sample(g,min(90,len(g)))]
    R.shuffle(talk); talk=[np.concatenate([t/max(.02,np.abs(t).max()) for t in talk[i::20]]) for i in range(20)]
    mu=[x for i,x in enumerate(sorted(glob.glob('musan/music/**/*.wav',recursive=True))) if i%4]; music=[load(x,SR*60) for x in R.sample(mu,30)]; out=[]
    for i in range(120):
        x=mix.tv(R,SR*60,talk,music,rir); x=x/max(1e-4,np.abs(x).max())*10**(R.uniform(-30,0)/20)+np.random.default_rng(i+part*1000).normal(0,10**(R.uniform(-90,-65)/20),SR*60).astype(np.float32); out.append(features(x).astype(np.float16))
    F=np.concatenate(out); np.save(f'bulk/B{part}.npy',F); print(part,round(len(F)/360000,1),'hours',round(time.time()-t0),'s'); sys.exit()
fs=sorted(glob.glob('more/**/*.flac',recursive=True)); random.Random(1).shuffle(fs); fs=fs[part::3] if part<3 else []
for l in ('hi_in','te_in'): g=sorted(glob.glob(f'fl_{l}_dev/**/*.wav',recursive=True)); fs+=g[part::3]*2 if part<3 else g
if part==8: fs+=sorted(glob.glob('arctic/ksp/**/*.wav',recursive=True))      # bench.py tests with other speakers
if part>6: R.shuffle(fs)
mu=[f for i,f in enumerate(sorted(glob.glob('musan/music/**/*.wav',recursive=True))) if i%4]; fs+=mu[part::3][:60] if part<3 else []
ami=[f for f in sorted(glob.glob('ami/*.wav')) if not any(t in f for t in TEST_AMI)]
R.shuffle(fs); out=[]; buf=[]; n=0
def flush():
    global buf,n
    x=np.concatenate(buf); buf=[]; n=0
    if R.random()<.4: x=mix.room(R,x,rir)*R.uniform(.5,1)+x*R.choice([0,.5])
    if R.random()<.35: b=mix.cut(R,noise,len(x)); x=x+b*(mix.rms(x)/mix.rms(b))*10**(-R.uniform(3,25)/20)
    if part==8 and R.random()<.5: x=mix.cheap(R,x,len(out))
    x=mix.colour(R,x); x=x/max(1e-4,np.abs(x).max())*10**(R.uniform(-30,0)/20)+np.random.default_rng(len(out)).normal(0,10**(R.uniform(-90,-65)/20),len(x)).astype(np.float32)
    out.append(features((np.round(np.clip(x,-1,1)*32767)/32768).astype(np.float32)).astype(np.float16))
for f in fs:
    try: x=load(f,SR*90)
    except sf.LibsndfileError: print('skipped',f); continue
    buf.append(x/max(.02,np.abs(x).max())); n+=len(x)
    if n>SR*60: flush()
for f in ami[part::3] if part<3 else []:
    N=sf.info(f).frames
    for s in range(0,N,SR*60):
        x,_=sf.read(f,start=s,frames=SR*60,dtype='float32')
        if len(x)>SR*5: buf=[x/max(.02,np.abs(x).max())]; flush()
F=np.concatenate(out); np.save(f'bulk/B{part}.npy',F); print(part,round(len(F)/360000,1),'hours',round(time.time()-t0),'s')
