"""Ordinary sound for the whole of Orivy Voice: app/tests/eval/background.mts runs the app's own session, rules and answers on it, in a sandbox.
Run it in the data folder (README).
pipeline.py listen <folder>   with the Python of the training: the 17.4 hours of bench.py as streams without a gap, and what the app's engine says every 20 ms
pipeline.py words <folder>    with the hub's Python, started by background.mts: writes down pieces of the streams with the hub's own code and its present model.
                              Lines in: <stream> <first sample> <sample after the last> <language>. Lines out: JSON. What was written down once is kept in words.jsonl."""
import sys,os,json,time,functools
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent; STEP=320; WIN=400; BLOCK=12000; BEFORE=250   # steps of 20 ms: four minutes at once, after five seconds to settle
def gentle():
    """Everything else on the computer goes first."""
    if sys.platform=='win32': import ctypes; k=ctypes.WinDLL('kernel32'); k.GetCurrentProcess.restype=ctypes.c_void_p; k.SetPriorityClass(ctypes.c_void_p(k.GetCurrentProcess()),0x4000)
    else: os.nice(10)
def stream(job):
    folder,split,kind,fs=job; import bench,mix,random,torch; from check import Check,load,cascade; from net import Net; from feat import features,SR
    name=f"{split}-{kind.split(',')[0].replace(' ','_')}"; p=Path(folder,name); index=[]; n=0
    with open(f'{p}.pcm','wb') as o:
        for f in fs: # as loud as bench.py makes them
            x=bench.tv(random.Random(f),SR*300,bench.W['speech'],bench.W['music'],bench.W['rir']) if kind=='Television' else mix.load(f)
            x=x/max(.05,np.abs(x).max())*.4; index.append([n,f.replace('\\','/')]); n+=len(x); o.write(np.round(x*32767).astype('<i2').tobytes())
    y=np.memmap(f'{p}.pcm','<i2','r'); steps=(len(y)-WIN)//STEP+1; out=np.zeros((3,steps),np.float32); small,check=load(Net,HERE/'weights/small.pt'),load(Check,HERE/'weights/check.pt')
    for a in range(0,steps,BLOCK):
        b=max(0,a-BEFORE); e=min(steps,a+BLOCK); x=np.array(y[b*STEP:(e-1)*STEP+WIN],np.float32)/32768; wake,speech=cascade(small,check,features(x)); s=x[:(e-b)*STEP].reshape(-1,STEP) if len(x)>=(e-b)*STEP else x[:(e-b-1)*STEP].reshape(-1,STEP)
        db=20*np.log10(np.sqrt((s**2).mean(1))+1e-5); db=np.pad(db,(0,e-b-len(db)),'edge'); out[:,a:e]=np.stack([wake[a-b:e-b],speech[a-b:e-b],db[a-b:]])
    out.tofile(f'{p}.steps'); Path(f'{p}.json').write_text(json.dumps(dict(name=name,kind=kind,split=split,hours=round(n/SR/3600,3),steps=steps,files=index)),encoding='utf8')
    return name,round(n/SR/3600,2),len(bench.fires(out[0],.5))
def begin(split): gentle(); import bench; bench.ready(split,[])
def listen(folder):
    from concurrent.futures import ProcessPoolExecutor; import bench; Path(folder).mkdir(parents=True,exist_ok=True); t=time.time(); H=W=0
    for split in ('choose','final'):
        with ProcessPoolExecutor(int(os.environ.get('JOBS','3')),initializer=begin,initargs=(split,)) as ex:
            for n,h,w in ex.map(stream,[(folder,split,k,f) for k,f in bench.talk(split).items()]): H+=h; W+=w; print(n,h,'h',w,'mistaken wakes',flush=True)
    print(f'{H:.1f} h, {W} mistaken wakes, {time.time()-t:.0f} s')
def words(folder):
    gentle(); sys.path.insert(0,str(HERE/'../hub')); from orivyn import parse; from pywhispercpp.model import Model
    M=Path(os.environ.get('MODELS',HERE/'../.local/models'))/'ggml-base-q5_1.bin'; T=int(os.environ.get('THREADS','4')); keep=Path(folder,'words.jsonl'); known={}
    if keep.exists(): known={r['key']:r for r in map(json.loads,keep.read_text(encoding='utf8').splitlines())}
    @functools.lru_cache
    def load(p): return Model(str(p),n_threads=T,redirect_whispercpp_logs_to=None,print_progress=False)
    with open(keep,'a',encoding='utf8',newline='\n') as o:
        for line in sys.stdin:
            name,a,b,lang=line.split(); key=' '.join((name,a,b,lang))
            if key not in known:
                x=np.fromfile(Path(folder,f'{name}.pcm'),'<i2',int(b)-int(a),offset=int(a)*2).astype(np.float32)/32768; t=time.perf_counter(); text=''
                if len(x)>=4800 and float(np.sqrt(np.mean(x**2)))>=1e-3: text=' '.join(s['text'] for s in parse.transcribe(np.pad(x,(0,max(0,19200-len(x)))),str(M),load,lang,hint=True)[0]) # as in api.py
                known[key]=dict(key=key,text=text,took=round(time.perf_counter()-t,2)); o.write(json.dumps(known[key],ensure_ascii=False)+'\n'); o.flush()
            print('>'+json.dumps(known[key],ensure_ascii=False),flush=True)
if __name__=='__main__': {'listen':listen,'words':words}[sys.argv[1]](sys.argv[2])
