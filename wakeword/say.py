"""Synthetic speech from explicit phonemes. say.py <engine> <split> <part> <count> <pos-share>"""
import sys,random,os,json,re,numpy as np,onnxruntime as ort,soundfile as sf
from scipy.signal import resample_poly
LEX={}
for l in open('kokoro-int8-multi-lang-v1_0/lexicon-us-en.txt',encoding='utf8'):
    w,_,p=l.strip().partition(' ')
    if w and w not in LEX: LEX[w]=p.replace(' ','')
WIDE={'I':'aɪ','A':'eɪ','O':'oʊ','W':'aʊ','Y':'ɔɪ','ʤ':'dʒ','ʧ':'tʃ','ᵊ':'ə','Q':'əʊ','T':'ɾ'}
wide=lambda p:''.join(WIDE.get(c,c) for c in p)
# Every way people are likely to say it: OR-iv-ee, o-RIV-ee, o-REE-vee, OR-ee-vee, British, clipped, and o-RYE-vee.
NAME=[('ˈɔɹɪvi',6),('ˈɔːɹɪvi',3),('ˈɔɹəvi',4),('ˈɔɹivi',5),('oʊɹˈɪvi',5),('oʊɹˈivi',5),('ɔɹˈivi',5),('əɹˈɪvi',2),('ˈɒɹɪvi',2),('ˈoʊɹɪvi',4),('ˈoʊɹivi',4),('ɔɹˈiːviː',3),('ˈoʊɾivi',2),('oʊɾˈiʋi',2),('oʊɹˈaɪvi',1)]
HEY=[('hˈeɪ',8),('heɪ',5),('hˈɛ',2),('hˈaɪ',.5)]
def pick(R,L): return R.choices([a for a,_ in L],[b for _,b in L])[0]
def positive(R): return pick(R,HEY)+R.choice([' ',' ',' ',', ','',' '])+pick(R,NAME)+R.choice(['','.','!','?',','])
CLOSE="""hey siri|hey olivia|hey oliver|hey livy|hey ivy|hey or if he|hey sorry we|hey everybody|hey rory|hey harvey|hey are you there|hey orange|hey over here|okay ivory|ivory|they arrived|hey horace|hey a river|hey google|hey already|hey aubrey|hey aurora|the ivory key|for every day|hey orion|hey avery|hey ruby|hey corey we|a story|hey where is he|hey irving|hey jarvis|hey alexa|hey buddy|hey mary|hey glory be|hey or even|he or eve|a oriental|hey audrey|hey ollie|hey levi|hey ravi|hey robbie|hey rivers|hey arrive|they are ivy|hey story|hey worry|hey sorry|hey lorry|hey jury|hey florida|a favorite|hey forty|a victory|hey over|hey or it|say every|they arrive|day or evening|weigh every|hey elevate|hey privy|hey i really|hey oh really|hey ali|hey avi|hey very|hey three|hey oh we|hey or we|gray river|hey of it|hey oh reef|pay or leave|stay arriving|hey hurry|hey orville|hey origami|hey origin|hey original|hey oreo|hey ordinary|hey orphan|orbit|hey orbit|hey or be|hey ori|orivy|a relief|hey believe|hey maury|hey siri remind me""".split('|')
EX={'orivy':'ˈɔɹɪvi','ori':'ˈɔɹi','siri':'sˈɪɹi','alexa':'əlˈɛksə','avi':'ˈɑvi','ravi':'ɹˈɑvi','livy':'lˈɪvi','maury':'mˈɔɹi','orville':'ˈɔɹvɪl','jarvis':'dʒˈɑɹvɪs'}
def words(t): return [EX.get(w) or (wide(LEX[w]) if w in LEX else None) for w in re.findall(r"[a-z']+",t.lower())]
FILL='the of and a to in is you that it he was for on are as with his they at be this have from or one had by word but not what all were we when your can said there use an each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see number no way could people my than first water been call who oil its now find long down day did get come made may part over every river ivory hey hello morning evening money remind task email doctor report meeting'.split()
def negative(R):
    k=R.random()
    if k<.55: p=words(R.choice(CLOSE))
    elif k<.65: return pick(R,HEY)
    elif k<.75: return pick(R,NAME)                    # the name alone is not the phrase
    elif k<.85: return pick(R,HEY)+' '+pick(R,NAME)[:-R.choice([2,3,4])] # broken off
    else: p=words(' '.join(R.choice(FILL) for _ in range(R.randint(2,6))))
    return ' '.join(x for x in p if x)
class Piper:
    def __init__(s,d):
        f=[x for x in os.listdir(d) if x.endswith('.onnx')][0]; c=json.load(open(f'{d}/{f}.json',encoding='utf8'))
        o=ort.SessionOptions(); o.intra_op_num_threads=1; o.inter_op_num_threads=1
        s.m=ort.InferenceSession(f'{d}/{f}',o); s.id=c['phoneme_id_map']; s.sr=c['audio']['sample_rate']; s.n=max(1,c['num_speakers'])
    def __call__(s,p,sid,speed,R):
        ids=[1,0]
        for c in p:
            if c in s.id: ids+=s.id[c]+[0]
        ids+=[2]
        f={'input':np.array([ids],np.int64),'input_lengths':np.array([len(ids)],np.int64),'scales':np.array([R.uniform(.5,.95),1/speed,R.uniform(.6,1.1)],np.float32)}
        if s.n>1: f['sid']=np.array([sid],np.int64)
        return s.m.run(None,f)[0].squeeze()
class Kokoro:
    def __init__(s,d):
        o=ort.SessionOptions(); o.intra_op_num_threads=2
        s.m=ort.InferenceSession(f'{d}/model.int8.onnx',o); s.id={}
        for l in open(f'{d}/tokens.txt',encoding='utf8'):
            t=l.rstrip('\n').rsplit(' ',1); s.id[t[0] or ' ']=int(t[1])
        s.v=np.fromfile(f'{d}/voices.bin',np.float32).reshape(-1,510,1,256); s.n=len(s.v); s.sr=24000; s.names=[i.name for i in s.m.get_inputs()]
    def __call__(s,p,sid,speed,R):
        for a,b in (('aɪ','I'),('eɪ','A'),('oʊ','O'),('aʊ','W'),('dʒ','ʤ'),('tʃ','ʧ')): p=p.replace(a,b)
        ids=[s.id[c] for c in p if c in s.id]
        return s.m.run(None,dict(zip(s.names,[np.array([[0,*ids,0]],np.int64),s.v[sid][len(ids)],np.array([speed],np.float32)])))[0].squeeze()
INDIA=[('ˈoːɾiʋi',4),('oːɾˈiʋi',4),('ˈɔɾɪʋi',4),('ɔɾˈiːʋiː',3),('ˈɔːɾiʋiː',2),('oːɾˈaɪʋi',.5)]
KTRAIN=[i for i in range(53) if i%2==0 or i in(31,33)]
ENG={'pratham':('vits-piper-hi_IN-pratham-medium',Piper,0),'priyamvada':('vits-piper-hi_IN-priyamvada-medium',Piper,0),'rohan':('vits-piper-hi_IN-rohan-medium',Piper,0),'meera':('vits-piper-ml_IN-meera-medium',Piper,0),'maya':('vits-piper-te_IN-maya-medium',Piper,0),'padmavathi':('vits-piper-te_IN-padmavathi-medium',Piper,0),'venkatesh':('vits-piper-te_IN-venkatesh-medium',Piper,0),'libritts':('vits-piper-en_US-libritts_r-medium',Piper,700),'vctk':('vits-piper-en_GB-vctk-medium',Piper,80),'kokoro':('kokoro-int8-multi-lang-v1_0',Kokoro,0)}
if __name__=='__main__':
    eng,split,part,n,share=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),float(sys.argv[5])
    # 'in-kokoro' and so on: the same voices with the r and v of Indian languages
    asia=eng.startswith('in-'); base=eng[3:] if asia else eng; d,cls,cut=ENG[base]; tts=cls(d); R=random.Random(f'{eng}{split}{part}'); X=[];M=[]
    ks=[i for i in range(tts.n) if (i in KTRAIN)==(split=='train') and i not in(32,34) or (split!='train' and i in (32,34))] if base=='kokoro' else None
    if ks and split in('choose','final'): ks=[k for i,k in enumerate(sorted(ks)) if i%2==(split=='final')]
    if d.startswith(('vits-piper-hi','vits-piper-ml','vits-piper-te')): NAME[:]=INDIA; HEY[:]=[('hˈeː',5),('heː',4),('hˈeɪ',2),('ɦeː',2)]
    if asia:
        NAME[:]=INDIA+[(p.replace('ʋ','v'),w) for p,w in INDIA]+[(p.replace('ʋ','w'),w/2) for p,w in INDIA]+[(p.replace('ɾ','ɹ'),w/2) for p,w in INDIA]; HEY[:]=[('hˈeː',5),('heː',4),('hˈeɪ',4),('ɦeː',2),('hˈɛː',1)]
        if ks: ks=[31,33]
    for i in range(n):
        pos=R.random()<share; p=positive(R) if pos else negative(R)
        if not p: continue
        if base=='kokoro':
            sid=R.choice(ks)
            if not asia and R.random()<.5 and (31 in ks or 32 in ks): sid=R.choice([31,33] if split=='train' else [32,34])
            if sid in(31,32,33,34) and pos and not asia: p=R.choice(['hˈeː ','heː ','hˈAʔ ','hˈeɪ '])+pick(R,INDIA+NAME[:6])
        elif cut: sid=R.randrange(0,cut) if split=='train' else R.randrange(*{'choose':(cut,(cut+tts.n)//2),'final':((cut+tts.n)//2,tts.n)}.get(split,(cut,tts.n)))
        else: sid=0
        x=tts(p,sid,R.uniform(.75,1.35),R); g=np.gcd(16000,tts.sr); x=resample_poly(x,16000//g,tts.sr//g)
        e=np.where(abs(x)>.02*abs(x).max())[0]
        if len(e)<1500: continue
        x=x[max(0,e[0]-400):e[-1]+400]; x=(x/abs(x).max()*20000).astype(np.int16)
        if len(x)>16000*3.2: continue
        X.append(x);M.append((pos,p,sid))
    os.makedirs('clips',exist_ok=True)
    np.savez(f'clips/{split}_{eng}_{part}.npz',audio=np.concatenate(X),len=np.array([len(x) for x in X]),pos=np.array([m[0] for m in M]),text=np.array([m[1] for m in M]),sid=np.array([m[2] for m in M]))
    print(eng,split,part,len(X),sum(m[0] for m in M),'median s',round(float(np.median([len(x) for x,m in zip(X,M) if m[0]]))/16000,2))
