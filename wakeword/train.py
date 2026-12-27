import sys,glob,time,numpy as np,torch,torch.nn.functional as F
from net import Net
torch.manual_seed(1);torch.set_num_threads(int(sys.argv[4]) if len(sys.argv)>4 else 8); rng=np.random.default_rng(1)
steps,out,init=int(sys.argv[1]),sys.argv[2],sys.argv[3] if len(sys.argv)>3 else '-'
sh=sorted(glob.glob('mix/F*.npy')); X=[np.load(f,mmap_mode='r') for f in sh];Y=[np.load(f.replace('F','Y')) for f in sh];V=[np.load(f.replace('F','V')) for f in sh]
hold=600; idx=np.array([(a,i) for a,x in enumerate(X) for i in range(len(x)-(hold if a==0 else 0))]); held=np.array([(0,i) for i in range(len(X[0])-hold,len(X[0]))])
wt=np.array([3. if sh[a].find('F9')>=0 else 1. for a,_ in idx]);wt/=wt.sum()
def batch(ix):
    x=np.stack([X[a][i] for a,i in ix]).astype(np.float32); y=np.stack([Y[a][i] for a,i in ix]);v=np.stack([V[a][i] for a,i in ix])
    return torch.from_numpy(x).transpose(1,2),torch.from_numpy(y.astype(np.int64)),torch.from_numpy(v[:,::2].astype(np.float32))
def loss_of(o,y,v):
    w,s=o[:,0],o[:,1]; T=w.shape[1]; t=torch.arange(T)[None]*2; pos=y[:,1]>=0; e=y[:,1:2]
    inside=pos[:,None]&(t>=e-10)&(t<=e+24); grey=pos[:,None]&(((t>=e-26)&(t<e-10))|((t>e+24)&(t<e+60)))
    lp=torch.tensor(0.)
    if pos.any(): m=w.masked_fill(~inside,-20)[pos]; lp=F.softplus(-m.topk(3,1).values.mean(1)).mean()
    q=w.masked_fill(inside|grey,-20); ln=F.softplus(q.topk(8,1).values).mean()+F.softplus(q).mean()
    k=v>=0; lv=F.binary_cross_entropy_with_logits(s[k],v[k])
    return lp+1.5*ln+.3*lv,(lp.item(),ln.item(),lv.item())
net=Net()
if init!='-': net.load_state_dict(torch.load(init))
lr=2e-3 if init=='-' else 8e-4; opt=torch.optim.AdamW(net.parameters(),lr,weight_decay=1e-3); sch=torch.optim.lr_scheduler.OneCycleLR(opt,lr,steps,pct_start=.1)
hx,hy,hv=batch(held); t0=time.time()
for st in range(steps):
    net.train(); x,y,v=batch(idx[rng.choice(len(idx),192,p=wt)])
    for _ in range(2): # hide a few bands and moments, so that it does not lean on any single one
        b=rng.integers(0,34);x[:,b:b+rng.integers(1,6)]=0; f=rng.integers(0,270);x[:,:,f:f+rng.integers(1,14)]=0
    l,p=loss_of(net(x),y,v); opt.zero_grad();l.backward();torch.nn.utils.clip_grad_norm_(net.parameters(),3);opt.step();sch.step()
    if st%200==199 or st==steps-1:
        net.eval()
        with torch.no_grad(): o=net(hx);_,q=loss_of(o,hy,hv);m=o[:,0,5:].max(1).values;P=hy[:,1]>=0;thr=torch.quantile(m[~P],.99);k=hv>=0;acc=((o[:,1]>0)==(hv>.5))[k].float().mean()
        print(st+1,round(time.time()-t0),'train',[round(a,3) for a in p],'held',[round(a,3) for a in q],'recall@1%FA',round((m[P]>thr).float().mean().item(),3),'vad',round(acc.item(),3),flush=True); torch.save(net.state_dict(),out)
print('parameters',sum(p.numel() for p in net.parameters()))
