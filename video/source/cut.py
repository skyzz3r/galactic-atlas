# Cuts the chosen take into phrases, sets each on the film's clock, and says when every word lands.
import sys,json,wave,numpy as np
from voice import load
from align import feats,dtw,HOP
d=sys.argv[1]; x,sr=load(f'{d}/z3.wav'); y,_=load(f'{d}/ref.wav')
W=[l.split('\t') for l in open(f'{d}/ref.txt',encoding='utf8').read().split('\n') if '\t' in l]; T=[float(a)*2/3 for a,_ in W]+[len(y)/sr]  # reported at 16 kHz, written at 24
SAY="Could you find Tatooine on a map? It's way out here, and this is the rest of the galaxy. The map's called Galactic Atlas, and there are over fourteen hundred worlds on it. Type one in and you'll jump straight there. Or follow a trade route, all the way from the Core to the Outer Rim. It's free, and it runs in your browser. So, where are you going first?".split()
assert len(SAY)==len(W)
#  from   to     words    film
P=[(.27,1.73,0,7,.42),(2.37,4.14,7,11,2.50),(4.34,6.40,11,19,4.47),(7.17,8.94,19,24,6.85),(9.04,11.55,24,33,8.72),(12.45,14.55,33,41,11.60),(15.06,15.38,41,42,14.92),(15.98,16.77,42,46,15.42),(16.88,18.97,46,56,16.32),(19.47,20.06,56,58,19.00),(20.18,21.04,58,64,19.71),(21.74,21.95,64,65,21.25),(22.48,23.19,65,70,21.76)]
# What is cut out whole: from real pause to real pause, and by how much each piece moves.
CLIP=[(.22,1.82,.15),(2.33,6.47,.13),(7.13,11.64,-.32),(12.42,14.60,-.85),(15.00,15.62,-.14),(15.95,19.02,-.56),(19.44,21.08,-.47),(21.71,21.96,-.49),(22.46,23.25,-.72)]
out=np.zeros(int(25*sr)); words=[]
for a,b,o in CLIP:
    s=x[int(a*sr):int(b*sr)].copy(); f=int(.012*sr); s[:f]*=np.linspace(0,1,f); s[-f*4:]*=np.linspace(1,0,f*4)**2; k=int((a+o)*sr); out[k:k+len(s)]+=s
for a,b,i,j,t in P:
    # The reference ends its last word before its own pause does.
    r0=T[i]; r1=min(T[j],T[j-1]+.75); e=np.abs(y[int(r0*sr):int(r1*sr)]); q=np.where(e>.02)[0]; r1=r0+q[-1]/sr+.03
    A=feats(y[int((r0-.03)*sr):int(r1*sr)],sr); B=feats(x[int((a-.03)*sr):int(b*sr)],sr); path=dtw(A,B)
    for w in range(i,j):
        m=path[path[:,0]==min(int((T[w]-r0+.03)*sr/HOP),path[-1,0])][:,1]; words.append([SAY[w],round(t+max(0,float(np.median(m))*HOP/sr-.03),3),round(t+b-a,3)])
for n,(w,s,e) in enumerate(words): words[n][2]=min(e,words[n+1][1]) if n+1<len(words) else e
json.dump(words,open(f'{d}/words.json','w'))
o=wave.open(f'{d}/vo_cut.wav','w'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr); o.writeframes((np.clip(out,-1,1)*32767).astype(np.int16).tobytes()); o.close()
for w,s,e in words: print(f'{s:6.2f} {e-s:.2f} {w}')
print('peak',np.abs(out).max().round(2))
