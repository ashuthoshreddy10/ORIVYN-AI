"""Windows' own voices: a synthesiser that no training clip came from. sapitest.py <small weights> <check weights>"""
import sys,glob; w,w2=sys.argv[1:3]
import numpy as np,torch,soundfile as sf
from net import Net; from check import Check,cascade; from feat import *
torch.set_num_threads(2); n=Net(); n.load_state_dict(torch.load(w)); n.eval(); c=Check(); c.load_state_dict(torch.load(w2)); c.eval()
def sc(f):
    x,_=sf.read(f,dtype='float32'); x=np.concatenate([np.zeros(24000,np.float32),x,np.zeros(8000,np.float32)])+np.random.default_rng(1).normal(0,3e-4,len(x)+32000).astype(np.float32)
    p=cascade(n,c,features(x))[0]
    return float(np.minimum(p[1:],p[:-1]).max())
for k in('pos_v1','pos_v2','hey','neg_v1','neg_v2','say'):
    r=[(round(sc(f),2),f.split('sapi')[1][1:-4]) for f in sorted(glob.glob(f'sapi/{k}_*.wav'))]; print(k,'>=.5:',sum(a>=.5 for a,_ in r),'of',len(r),r)
