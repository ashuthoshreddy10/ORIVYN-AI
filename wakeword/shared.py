"""Which recordings of the background streams are also in the television that the rules were tuned on (choose-Television).
bench.py mixes that television from recordings of its own half, so the streams are not apart by their names alone.
shared.py <folder of the streams>    run in the data folder of README.md. tsv/<hi|te>_in.tsv: the lists of the FLEURS test part, for the numbers of the sentences"""
import sys,glob,json,os,random,re
from bench import pick,files
slash=lambda l:[x.replace('\\','/') for x in l]
def television(split):
    """The same draw as ready() in bench.py."""
    R=random.Random(9); f=[x for s in pick(files('LibriSpeech/dev-clean/*'),split) for x in files(s+'/*/*.flac')]; R.shuffle(f); t=f[:90]
    for l in('hi','te'): g=pick(files(f'fl_{l}_in_test/**/*.wav'),split); R.shuffle(g); t+=g[:45]
    return set(slash(t))
SID={(l,c[1]):c[0] for l in('hi','te') for c in (x.split('\t') for x in open(f'tsv/{l}_in.tsv',encoding='utf8'))}
def sentence(f): m=re.match(r'fl_(hi|te)_in_test',f); return m and (m[1],SID[(m[1],os.path.basename(f))])
if __name__=='__main__':
    tuned=television('choose'); said={sentence(f) for f in tuned}-{None}; tuned|=set(slash(pick(files('musan/music/**/*.wav')[::4],'choose')[:20]))
    for p in files(sys.argv[1]+'/choose-*.json')+files(sys.argv[1]+'/final-*.json'):
        d=json.load(open(p,encoding='utf8'))
        if d['name'] in('choose-Television','choose-Meetings'): continue
        at=[x[0] for x in d['files']]+[int(d['hours']*3600*16000)]; long=lambda pred:[(at[i+1]-at[i])/16000/3600 for i,x in enumerate(d['files']) if pred(x[1])]
        a,b=long(lambda x:x in tuned),long(lambda x:x not in tuned and sentence(x) in said)
        print(f"{d['name']}: {d['hours']} h, {len(d['files'])} recordings; {len(a)} are in the tuning television ({sum(a):.2f} h), {len(b)} more are one of its sentences, read by somebody else ({sum(b):.2f} h)")
    print('final television:',len(television('choose')&television('final')),'recordings and',len(({sentence(f) for f in television('final')}-{None})&said),'sentences shared')
