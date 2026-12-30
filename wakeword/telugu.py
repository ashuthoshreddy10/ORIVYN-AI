"""Does cutting Telugu speech into shorter pieces lose fewer words? telugu.py <out.json>, or telugu.py check
Run it in the data folder with the hub's Python and HUB=<path of hub/>. FLEURS, Telugu, the test part; the published model was trained on the train and dev parts.
The sentences of words.py and those on which the 7 seconds were chosen are left out by their number, so that no sentence is in both, whoever reads it.
What counts, and when the change is taken, is in docs/ORIVY_VOICE_TELUGU_SEGMENTATION.md, written before the run."""
import csv,json,os,sys,time,unicodedata; from pathlib import Path; import numpy as np
HUB=Path(os.environ.get('HUB','../hub')); sys.path[:0]=[str(HUB)]
WAYS={'14 s':(14,6),'7 s':(7,3)}   # at most, and cut after at least
def norm(t): # as in words.py
    t=unicodedata.normalize('NFC',t).lower().replace('\u200c','').replace('\u200d','').replace('-',' ')
    return ''.join(c if unicodedata.category(c)[0] in 'LMN' or c==' ' else ' ' if c!="'" else '' for c in t).split()
def align(heard,said):
    """Wrong words, and for every word that was said whether anything was written for it."""
    n,m=len(heard),len(said); d=np.zeros((n+1,m+1),int); d[:,0]=range(n+1); d[0]=range(m+1)
    for i in range(1,n+1):
        for j in range(1,m+1): d[i,j]=min(d[i-1,j-1]+(heard[i-1]!=said[j-1]),d[i-1,j]+1,d[i,j-1]+1)
    i,j,there=n,m,[False]*m
    while i or j: # a wrong word before a missing one, so that lost words are not counted too often
        if i and j and d[i,j]==d[i-1,j-1]+(heard[i-1]!=said[j-1]): i-=1; j-=1; there[j]=True
        elif j and d[i,j]==d[i,j-1]+1: j-=1
        else: i-=1
    return int(d[n,m]),there
def lost(there):
    """The longest run of words for which nothing was written."""
    best=run=0
    for t in there: run=0 if t else run+1; best=max(best,run)
    return best
def unseen(rows):
    used={rows[i][0] for i in np.linspace(0,len(rows)-1,40).astype(int)}; rest=sorted({r[0] for r in rows}-used); tuned=set(rest[::3]); first={}
    for r in rows:
        if r[0] not in used|tuned: first.setdefault(r[0],r)
    assert not set(first)&(used|tuned) and not {r[2] for r in first.values()}&{r[2] for r in rows if r[0] in used|tuned}
    return list(first.values()),used,tuned
def check():
    assert align('a b c'.split(),'a b c d e'.split())==(2,[True]*3+[False]*2) and lost([True,False,False,True,False])==2 and align([],['a'])==(1,[False]) and align('a x c'.split(),'a b c'.split())==(1,[True]*3)
def main(out):
    from orivyn import parse; from pywhispercpp.model import Model; import _pywhispercpp as low, av; from pipeline import gentle; gentle()
    rows=list(csv.reader(open('tsv/te_in.tsv',encoding='utf8'),delimiter='\t',quoting=csv.QUOTE_NONE)); P,used,tuned=unseen(rows); P=P[:int(os.environ.get('N',len(P)))]
    m=Model(str(Path(os.environ.get('MODELS',HUB/'../.local/models'))/'whisper-small-te-q8_0.bin'),n_threads=int(os.environ.get('THREADS','4')),redirect_whispercpp_logs_to=None,print_progress=False); whole=parse.pieces; done=[]
    class Count: # how much was written for each piece; Whisper stops at about 220
        def transcribe(s,a,**k): r=m.transcribe(a,**k); s.n.append(sum(low.whisper_full_n_tokens(m._ctx,i) for i in range(low.whisper_full_n_segments(m._ctx)))); return r
    def sound(p):
        with av.open(p) as c: rs=av.AudioResampler(format='flt',layout='mono',rate=16000); return np.concatenate([f.to_ndarray().reshape(-1) for fr in c.decode(audio=0) for f in rs.resample(fr)])
    for k,r in enumerate(P):
        a=sound(f'fl_te_in_test/test/{r[1]}'); said=norm(r[2]); row=dict(id=r[0],file=r[1],said=r[2],seconds=round(len(a)/16000,2),ways={}); cuts={w:whole(a,x*16000,y*16000) for w,(x,y) in WAYS.items()}
        for w in list(WAYS)[::1 if k%2 else -1]: # in turns, so that neither always runs on the warmer computer
            c=Count(); c.n=[]; parse.pieces=lambda _,w=w:cuts[w]; t=time.perf_counter(); g=norm(' '.join(s['text'] for s in parse.transcribe_plain(a,'te',c))); t=time.perf_counter()-t; e,there=align(g,said); el,_=align(list(''.join(g)),list(''.join(said)))
            row['ways'][w]=dict(heard=' '.join(g),wrong=e,words=len(said),wrong_letters=el,letters=len(''.join(said)),lost=lost(there),end=there[::-1].index(True) if any(there) else len(there),pieces=len(cuts[w]),tokens=c.n,took=round(t,2))
        done.append(row); json.dump(dict(used=len(used),tuned=len(tuned),rows=done),open(out,'w',encoding='utf8'),ensure_ascii=False,indent=0); print(k+1,len(P),row['seconds'],{w:(v['wrong'],v['lost'],v['took']) for w,v in row['ways'].items()},flush=True)
    report(done)
def report(R):
    I=np.random.default_rng(1).integers(0,len(R),(10000,len(R))); share={}
    for w in WAYS:
        v=[r['ways'][w] for r in R]; q=np.array([[x['wrong'],x['words'],x['wrong_letters'],x['letters'],x['lost']>=3,x['end']>=3,max(x['tokens'],default=0)>=220,x['took']] for x in v],float); s=q.sum(0); share[w]=1-q[I,0].sum(1)/q[I,1].sum(1); lo,hi=np.percentile(share[w],[2.5,97.5])
        print(f"{w}: words right {1-s[0]/s[1]:.1%} ({lo:.1%} to {hi:.1%}), letters right {1-s[2]/s[3]:.1%}, cut short {int(s[4])} of {len(v)} = {s[4]/len(v):.1%}, of these at the end {int(s[5])}, at the limit {int(s[6])}, time {s[7]:.0f} s for {sum(r['seconds'] for r in R):.0f} s, middle {np.median(q[:,7]):.2f} s")
    d=share['7 s']-share['14 s']; lo,hi=np.percentile(d,[2.5,97.5]); print(f'difference {lo:.1%} to {hi:.1%}')
    for n,g in (('at most 7 s',[r for r in R if r['seconds']<=7]),('7 to 14 s',[r for r in R if 7<r['seconds']<=14]),('longer',[r for r in R if r['seconds']>14])):
        if g: print(n,len(g),{w:f"{1-sum(r['ways'][w]['wrong'] for r in g)/sum(r['ways'][w]['words'] for r in g):.1%} in {sum(r['ways'][w]['took'] for r in g):.0f} s" for w in WAYS})
if __name__=='__main__': check(); sys.argv[1]=='check' or (report(json.load(open(sys.argv[1],encoding='utf8'))['rows']) if 'report' in sys.argv else main(sys.argv[1]))
