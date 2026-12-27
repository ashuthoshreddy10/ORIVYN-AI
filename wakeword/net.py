import torch,torch.nn as nn,torch.nn.functional as F
BLOCKS=[(5,1),(5,1),(5,2),(5,2),(5,4),(5,4),(5,4)]   # 1 step = 20 ms; sees the last 1.6 s
class Net(nn.Module):
    """Causal: each answer uses only what was already heard, so it runs live, step by step."""
    def __init__(s,ch=80,drop=.1):
        super().__init__(); s.first=nn.Conv1d(40,ch,5,stride=2,bias=False); s.bn0=nn.BatchNorm1d(ch); s.dw=nn.ModuleList();s.pw=nn.ModuleList();s.b1=nn.ModuleList();s.b2=nn.ModuleList();s.drop=nn.Dropout(drop)
        for k,d in BLOCKS: s.dw.append(nn.Conv1d(ch,ch,k,dilation=d,groups=ch,bias=False));s.b1.append(nn.BatchNorm1d(ch));s.pw.append(nn.Conv1d(ch,ch,1,bias=False));s.b2.append(nn.BatchNorm1d(ch))
        s.out=nn.Conv1d(ch,2,1)
    def forward(s,x):                       # batch, 40, frames -> batch, 2, steps; step i has heard frames 0..2i
        x=F.relu(s.bn0(s.first(F.pad(x,(4,0)))))
        for (k,d),dw,b1,pw,b2 in zip(BLOCKS,s.dw,s.b1,s.pw,s.b2): x=F.relu(x+s.drop(b2(pw(F.relu(b1(dw(F.pad(x,((k-1)*d,0)))))))))
        return s.out(x)
