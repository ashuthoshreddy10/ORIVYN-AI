"""The second, larger network. The small one listens all the time; this one looks once more at the last 1.5 s whenever the small one reacts.
check.py <small weights> <out> <steps> [threads] [go on from these weights]      It learns only from moments at which the small one reacts."""
import sys,glob,time,numpy as np,torch,torch.nn.functional as F
from net import Net,BLOCKS
CH=160; WINDOW=149; GATE=.3; AGAIN=6; TIMES=3    # Wake.kt and Wake.swift use the same numbers
class Check(Net):
    def __init__(s,drop=.1,ch=CH): super().__init__(ch,drop)
    def forward(s,x):                              # batch, 40, WINDOW -> batch
        x=F.relu(s.bn0(s.first(x)))
        for (k,d),dw,b1,pw,b2 in zip(BLOCKS,s.dw,s.b1,s.pw,s.b2): x=F.relu(x[:,:,(k-1)*d:]+s.drop(b2(pw(F.relu(b1(dw(x)))))))
        return s.out(x)[:,0,0]
def moments(p,gate=GATE):
    """Steps at which the check runs: when the small network passes the gate, and twice more while it stays above."""
    at=[];up=0
    for i,v in enumerate(p):
        up=up+1 if v>=gate else 0
        if up and (up-1)%AGAIN==0 and (up-1)//AGAIN<TIMES: at.append(i)
    return at
def window(f,step):
    """The last WINDOW frames that the small network had seen at this step."""
    e=2*step+1; w=np.zeros((WINDOW,40),np.float32); n=min(e,WINDOW); w[WINDOW-n:]=f[e-n:e]; return w
def load(kind,file):
    """Weights know how wide their network is."""
    w=torch.load(file); n=kind(ch=w['bn0.bias'].shape[0]); n.load_state_dict(w); return n.eval()
def cascade(small,check,f,raw=False):
    """What the engine in the app says at every step. `raw` adds what the small network said."""
    with torch.no_grad():
        o=torch.sigmoid(small(torch.from_numpy(f.T[None])))[0].numpy(); p=o[0]; at=moments(p); out=np.zeros_like(p)
        if at:
            v=torch.sigmoid(check(torch.from_numpy(np.stack([window(f,i) for i in at])).transpose(1,2))).numpy(); m=dict(zip(at,v)); cur=0.
            for i in range(len(p)):
                if p[i]<GATE: continue
                cur=m.get(i,cur); out[i]=cur
    return (out,o[1],p) if raw else (out,o[1])
if __name__=='__main__':
    src,out,steps=sys.argv[1],sys.argv[2],int(sys.argv[3]); torch.set_num_threads(int(sys.argv[4]) if len(sys.argv)>4 else 9)
    torch.manual_seed(3); rng=np.random.default_rng(3); small=Net(); small.load_state_dict(torch.load(src)); small.eval(); LOW=.06; t0=time.time()
    B=[np.load(f,mmap_mode='r') for f in sorted(glob.glob('bulk/B*.npy'))]
    def before(n):
        b=B[rng.integers(len(B))]; s=rng.integers(0,len(b)-n); return np.asarray(b[s:s+n],dtype=np.float16)
    LONG=WINDOW+31                                 # a little more than needed, so that it can be stretched
    def grab(x,step):
        """A window, with ordinary sound in front where the example does not reach back far enough."""
        e=2*step+1; w=np.empty((LONG,40),np.float16); n=min(e,LONG); w[LONG-n:]=x[e-n:e]
        if n<LONG: w[:LONG-n]=before(LONG-n)
        return w
    P=[];N=[];HP=[];HN=[]
    with torch.no_grad():
        for f in sorted(glob.glob('mix/F*.npy')):
            X=np.load(f,mmap_mode='r'); Y=np.load(f.replace('F','Y')).astype(int)
            for s in range(0,len(X),256):
                x=np.asarray(X[s:s+256],dtype=np.float32); p=torch.sigmoid(small(torch.from_numpy(x).transpose(1,2)))[:,0].numpy()
                for j in range(len(x)):
                    e=Y[s+j,1]; last=len(X)-600<=s+j and f.endswith('F0.npy'); m=moments(p[j],LOW)
                    if e>=0:
                        m=[i for i in m if e-10<=2*i<=e+40]
                        if m: (HP if last else P).append(grab(x[j],m[rng.integers(len(m))]))
                        if len(m)>1 and not last and rng.random()<.5: P.append(grab(x[j],m[0]))
                    else:
                        for i in m[:3]: (HN if last else N).append(grab(x[j],i))
        mixed=len(N)
        for b in B:
            for s in range(0,len(b)-6000,5700):
                x=np.asarray(b[s:s+6000],dtype=np.float32); p=torch.sigmoid(small(torch.from_numpy(x.T[None])))[0,0].numpy(); p[:150]=0
                for i in moments(p,LOW):
                    w=grab(x,i)
                    if rng.random()<.35: k=rng.integers(1,100); w[:k]=before(k)      # so that a seam tells nothing
                    N.append(w)
    P,N,HP,HN=(np.stack(v) for v in (P,N,HP,HN)); hold=rng.permutation(len(N)-mixed)[:1500]+mixed; HB=N[hold]; keep=np.ones(len(N),bool); keep[hold]=False; N=N[keep]
    print('examples',len(P),len(N),'of these from mixes',mixed,round(time.time()-t0),'s',flush=True)
    def vary(x):
        """Other voices out of the same ones: bands moved up or down as by a longer or shorter throat, and slower or faster speech."""
        n=len(x); f=torch.from_numpy(rng.uniform(.88,1.14,n).astype(np.float32)); t=torch.from_numpy(rng.uniform(.84,1.2,n).astype(np.float32)); d=torch.from_numpy(rng.uniform(-1.2,1.2,n).astype(np.float32))
        at=(LONG-1)-(WINDOW-1-torch.arange(WINDOW,dtype=torch.float32))[None]*t[:,None]; band=torch.arange(40,dtype=torch.float32)[None]*f[:,None]+d[:,None]
        g=torch.stack([(band/19.5-1)[:,None,:].expand(n,WINDOW,40),(at/((LONG-1)/2)-1)[:,:,None].expand(n,WINDOW,40)],-1)
        return F.grid_sample(torch.from_numpy(x)[:,None],g,padding_mode='border',align_corners=True)[:,0]
    net=Check(.15); rate=2e-3
    if len(sys.argv)>5: net.load_state_dict(torch.load(sys.argv[5])); rate=8e-4
    opt=torch.optim.AdamW(net.parameters(),rate,weight_decay=1e-2); sch=torch.optim.lr_scheduler.OneCycleLR(opt,rate,steps,pct_start=.1)
    # The network that is kept is the running mean of the one that learns: steadier on sound it has not met.
    mean=Check(0.); mean.load_state_dict(net.state_dict()); mean.eval(); worst=np.zeros(0,int)
    def say(x,net=mean):
        with torch.no_grad(): return torch.sigmoid(torch.cat([net(torch.from_numpy(x[i:i+500,-WINDOW:].astype(np.float32)).transpose(1,2)) for i in range(0,len(x),500)])).numpy()
    for st in range(steps):
        if st%250==0:      # what fools it most among 12,000 others is shown to it more often
            look=np.unique(np.concatenate([worst,rng.integers(0,len(N),12000)])); v=say(N[look]); worst=look[np.argsort(-v)[:1500]]; print(st,'hardest others',np.round(np.sort(v)[::-1][[0,100,400,1499]],2),flush=True)
        net.train(); x=np.concatenate([P[rng.integers(0,len(P),88)],N[rng.integers(0,len(N),80)],N[worst[rng.integers(0,len(worst),40)]]]).astype(np.float32); y=torch.cat([torch.ones(88),torch.zeros(120)]); x=vary(x).numpy()
        for j in range(len(x)):
            if rng.random()<.5: b=rng.integers(0,35); x[j,:,b:b+rng.integers(1,6)]=0
            if rng.random()<.3: k=rng.integers(0,60); x[j,:k]=x[rng.integers(len(x)),:k]                 # other talk before it
        o=net(torch.from_numpy(x).transpose(1,2)); l=F.binary_cross_entropy_with_logits(o,y,weight=2-y); opt.zero_grad();l.backward();torch.nn.utils.clip_grad_norm_(net.parameters(),3);opt.step();sch.step()
        with torch.no_grad():
            for a,b in zip(mean.state_dict().values(),net.state_dict().values()): a.copy_(b) if not a.is_floating_point() else a.lerp_(b,max(.004,1/(st+2)))
        if st%200==199 or st==steps-1:
            a,b,c=say(HP),say(HN),say(HB); print(st+1,round(time.time()-t0),round(l.item(),3),*[f'at {t}: phrase {np.mean(a>=t):.3f} look-alikes {np.mean(b>=t):.3f} talk {np.mean(c>=t):.3f} |' for t in(.5,.7,.9)],flush=True); torch.save(mean.state_dict(),out)
