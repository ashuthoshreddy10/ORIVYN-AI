"""Writes the two trained networks as one small file with batch norm folded in, and test vectors that Kotlin and Swift must reproduce.
export.py <small weights> <check weights> <model out> <vectors out>"""
import sys,struct,json,numpy as np,torch
from net import Net,BLOCKS
from check import Check,cascade
from feat import features
n=Net(); n.load_state_dict(torch.load(sys.argv[1])); n.eval(); c=Check(); c.load_state_dict(torch.load(sys.argv[2])); c.eval()
def fold(conv,bn):
    k=(bn.weight/torch.sqrt(bn.running_var+bn.eps)).detach(); return (conv.weight*k[:,None,None]).detach().numpy(),(bn.bias-bn.running_mean*k).detach().numpy()
def fused(n):
    w,b=fold(n.first,n.bn0); out=[('first',w.transpose(0,2,1),b)]      # channel, time, band
    for dw,b1,pw,b2 in zip(n.dw,n.b1,n.pw,n.b2):
        w,b=fold(dw,b1); out.append(('deep',w[:,0],b)); w,b=fold(pw,b2); out.append(('point',w[:,:,0],b))
    out.append(('out',n.out.weight.detach().numpy()[:,:,0],n.out.bias.detach().numpy())); return out
f=b''
for net in(n,c):
    f+=struct.pack('<5i',0x4b57524f,1,net.first.out_channels,5,len(BLOCKS))+b''.join(struct.pack('<2i',k,d) for k,d in BLOCKS)
    for _,w,b in fused(net): f+=np.ascontiguousarray(w,dtype='<f4').tobytes()+b.astype('<f4').tobytes()
open(sys.argv[3],'wb').write(f)
if len(sys.argv)>4:
    # Tones and noise, then the phrase by a synthetic voice that is not in the training (LibriTTS-R, CC BY 4.0).
    z=np.load('clips/test_libritts_0.npz'); o=np.concatenate([[0],np.cumsum(z['len'])]); i=int(np.where(z['pos'])[0][3]); clip=z['audio'][o[i]:o[i+1]].astype(np.float32)/32768
    R=np.random.default_rng(7); t=np.arange(16000)/16000; x=np.concatenate([.2*np.sin(2*np.pi*(200+900*t)*t),np.zeros(4000),clip/abs(clip).max()*.6,np.zeros(8000)]); x=x+.002*R.standard_normal(len(x))
    x=(np.round(np.clip(x,-1,1)*32767)).astype(np.int16); F=features((x/32768).astype(np.float32))
    o=cascade(n,c,F)
    x.astype('<i2').tofile(sys.argv[4]+'.pcm'); json.dump({'frame50':[round(float(v),5) for v in F[50]],'wake':[round(float(v),5) for v in o[0]],'speech':[round(float(v),5) for v in o[1]]},open(sys.argv[4]+'.json','w'))
print(len(f),'bytes')
