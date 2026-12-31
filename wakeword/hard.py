"""Second stage: goes on from a first network and keeps looking through hours of ordinary sound for what still fools it.
hard.py <start from> <out> <steps> [threads] [weight of false alarms]"""
import sys,glob,time,numpy as np,torch,torch.nn.functional as F
src,out,steps=sys.argv[1],sys.argv[2],int(sys.argv[3]); torch.set_num_threads(int(sys.argv[4]) if len(sys.argv)>4 else 9); WN=float(sys.argv[5]) if len(sys.argv)>5 else 2.
from net import Net
torch.manual_seed(2); rng=np.random.default_rng(2); T=300
sh=sorted(glob.glob('mix/F*.npy')); X=[np.load(f,mmap_mode='r') for f in sh];Y=[np.load(f.replace('F','Y')) for f in sh];V=[np.load(f.replace('F','V')) for f in sh]
T=X[0].shape[1]; hold=600; idx=np.array([(a,i) for a,x in enumerate(X) for i in range(len(x)-(hold if a==0 else 0))]); held=np.array([(0,i) for i in range(len(X[0])-hold,len(X[0]))])
B=[np.load(f,mmap_mode='r') for f in sorted(glob.glob('bulk/B*.npy'))]; size=np.array([len(b) for b in B]); often=size*np.where(size<np.median(size)/2,3,1); chance=often/often.sum() # the short parts are television, and count three times
print('bulk',round(size.sum()/360000,1),'h',flush=True)
def mixed(ix): return np.stack([X[a][i] for a,i in ix]).astype(np.float32),np.stack([Y[a][i] for a,i in ix]).astype(np.int64),np.stack([V[a][i] for a,i in ix])[:,::2].astype(np.float32)
def window(b,s): return np.asarray(B[b][s:s+T],dtype=np.float32)
def loss_of(o,y,v):
    w,s=o[:,0],o[:,1]; t=torch.arange(w.shape[1])[None]*2; pos=y[:,1]>=0; e=y[:,1:2]
    inside=pos[:,None]&(t>=e-10)&(t<=e+24); grey=pos[:,None]&(((t>=e-26)&(t<e-10))|((t>e+24)&(t<e+60)))
    lp=F.softplus(-w.masked_fill(~inside,-20)[pos].topk(3,1).values.mean(1)).mean()
    q=w.masked_fill(inside|grey,-20); ln=F.softplus(q.topk(6,1).values.mean(1)+1.).mean()+F.softplus(q).mean() # the margin asks for more than just below the limit
    k=v>=0; lv=F.binary_cross_entropy_with_logits(s[k],v[k]); return lp+WN*ln+.2*lv,(lp.item(),ln.item(),lv.item())
net=Net(); net.load_state_dict(torch.load(src)); opt=torch.optim.AdamW(net.parameters(),1e-3,weight_decay=1e-3); sch=torch.optim.lr_scheduler.OneCycleLR(opt,1.2e-3,steps,pct_start=.08)
pool=[]  # (score, features)
def search(hours):
    """Looks at random stretches and keeps the worst moments."""
    global pool
    net.eval(); found=[]; n=int(hours*60); fires=0
    with torch.no_grad():
        for _ in range(0,n,12):
            bs=rng.choice(len(B),12,p=chance); ss=[rng.integers(0,size[b]-6000) for b in bs]; x=np.stack([np.asarray(B[b][s:s+6000],dtype=np.float32) for b,s in zip(bs,ss)])
            o=net(torch.from_numpy(x).transpose(1,2))[:,0,60:].numpy()
            for j in range(12):
                w=o[j].copy()
                for _ in range(5):
                    i=int(w.argmax()); v=float(w[i])
                    if v<-1.5: break
                    fires+=v>.4; at=(i+60)*2-rng.integers(60,T-20); at=min(max(0,at),6000-T); found.append((v,x[j,at:at+T].astype(np.float16))); w[max(0,i-75):i+75]=-99
    pool=sorted(pool,key=lambda z:-z[0])[:5000]; pool=[pool[i] for i in rng.permutation(len(pool))[:3500]]+found; net.train(); return fires/hours,len(pool)
t0=time.time()
best=1e9
for st in range(steps):
    if st%150==0: f,n=search(6 if st else 10); print(st,round(time.time()-t0),'false wakes per hour at .6:',round(f,1),'pool',n,flush=True)
    x,y,v=mixed(idx[rng.integers(0,len(idx),112)]); bs=rng.choice(len(B),40,p=chance); extra=[window(b,rng.integers(0,size[b]-T)) for b in bs]
    if pool: extra+=[pool[i][1].astype(np.float32) for i in rng.integers(0,len(pool),56)]
    k=len(extra); x=np.concatenate([x,np.stack(extra)]); y=np.concatenate([y,np.full((k,2),-1,np.int64)]); v=np.concatenate([v,np.full((k,v.shape[1]),-1,np.float32)])
    x,y,v=torch.from_numpy(x).transpose(1,2).contiguous(),torch.from_numpy(y),torch.from_numpy(v)
    b=rng.integers(0,35);x[:,b:b+rng.integers(1,5)]=0
    l,p=loss_of(net(x),y,v); opt.zero_grad();l.backward();torch.nn.utils.clip_grad_norm_(net.parameters(),3);opt.step();sch.step()
    if st%200==199 or st==steps-1:
        net.eval(); hx,hy,hv=mixed(held)
        with torch.no_grad(): o=net(torch.from_numpy(hx).transpose(1,2)); m=o[:,0,5:].max(1).values.numpy(); P=hy[:,1]>=0; k=hv>=0; a=((o[:,1].numpy()>0)==(hv>.5))[k].mean()
        print(st+1,round(time.time()-t0),[round(q,3) for q in p],'found at .6:',round(float((m[P]>.4).mean()),3),'others that wake',round(float((m[~P]>.4).mean()),3),'speech',round(float(a),3),flush=True); torch.save(net.state_dict(),out); net.train()
