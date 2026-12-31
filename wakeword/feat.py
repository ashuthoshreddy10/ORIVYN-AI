"""The sound front end. The Kotlin and Swift versions must give the same numbers (checked with test vectors)."""
import numpy as np
from scipy.signal import lfilter
SR=16000;WIN=400;HOP=160;NFFT=512;BANDS=40;LOW=60.;HIGH=7600.
mel=lambda f:1127*np.log(1+f/700); inv=lambda m:700*(np.exp(m/1127)-1)
def bank():
    e=inv(np.linspace(mel(LOW),mel(HIGH),BANDS+2)); f=np.arange(NFFT//2+1)*SR/NFFT; W=np.zeros((BANDS,len(f)),np.float32)
    for b in range(BANDS): W[b]=np.maximum(0,np.minimum((f-e[b])/(e[b+1]-e[b]),(e[b+2]-f)/(e[b+2]-e[b+1])))
    return W
W=bank(); H=np.hanning(WIN+1)[:WIN].astype(np.float32)
S,A,D,Rr,EPS=.03,.96,2.,.5,1e-7
def energies(x):
    """x float in -1..1 -> frames x bands"""
    n=1+(len(x)-WIN)//HOP
    f=np.lib.stride_tricks.as_strided(x,(n,WIN),(x.strides[0]*HOP,x.strides[0]))*H
    p=np.abs(np.fft.rfft(f,NFFT))**2/WIN
    return (p@W.T).astype(np.float32)
def pcen(E):
    """Automatic gain per band: a loud and a quiet voice look alike, and steady noise fades out."""
    M,_=lfilter([S],[1,-(1-S)],E,axis=0,zi=(1-S)*E[:1]); return ((E/(EPS+M)**A+D)**Rr-D**Rr).astype(np.float32)
def features(x): return pcen(energies(x))
