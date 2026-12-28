# Word times in a take, by warping a reading with known word times onto it.
import sys,json,numpy as np
sys.path.insert(0,sys.path[0]); from voice import load
HOP=240
def feats(x,sr):
    n=(len(x)-600)//HOP; w=np.hanning(600); F=np.abs(np.fft.rfft(np.stack([x[i*HOP:i*HOP+600]*w for i in range(n)]),1024))**2
    m=lambda f:2595*np.log10(1+f/700); hz=np.fft.rfftfreq(1024,1/sr); p=np.linspace(m(90),m(7600),28); B=np.maximum(0,1-np.abs(m(hz)[None]-p[1:-1,None])/(p[1]-p[0]))
    L=np.log(F@B.T+1e-7); lev=L.mean(1); up=lev>np.percentile(lev,15)+.28*(np.percentile(lev,95)-np.percentile(lev,15))
    k=np.arange(26); C=L@np.cos(np.pi*np.arange(1,14)[:,None]*(k+.5)/26).T
    C=(C-C[up].mean(0))/C[up].std(0); d=np.gradient(C,axis=0); l=(lev-lev[up].mean())/lev[up].std()
    return np.c_[C,1.5*d,1.6*np.clip(l,-3,2)]
def dtw(a,b):
    D=np.sqrt(np.maximum(0,(a**2).sum(1)[:,None]+(b**2).sum(1)[None]-2*a@b.T)); n,m=D.shape; A=np.full((n+1,m+1),np.inf); A[0,0]=0; T=np.zeros((n+1,m+1),np.int8)
    for i in range(1,n+1):
        row=A[i-1]; cur=A[i]
        diag=row[:-1]+D[i-1]; up=row[1:]+D[i-1]*1.15
        best=np.minimum(diag,up); t=(up<diag).astype(np.int8)
        for j in range(1,m+1):
            left=cur[j-1]+D[i-1,j-1]*1.15
            if left<best[j-1]: cur[j]=left; T[i,j]=2
            else: cur[j]=best[j-1]; T[i,j]=t[j-1]
    i,j=n,m; path=[]
    while i and j:
        path.append((i-1,j-1)); s=T[i,j]
        if s==0: i-=1; j-=1
        elif s==1: i-=1
        else: j-=1
    return np.array(path[::-1])
def words(take,ref,txt):
    x,sr=load(take); y,_=load(ref); W=[l.rstrip('\n').split('\t') for l in open(txt,encoding='utf8') if '\t' in l]
    p=dtw(feats(y,sr),feats(x,sr)); out=[]
    for t,w in W:
        i=int(float(t)*2/3*sr/HOP); k=p[p[:,0]==min(max(i,0),p[-1,0])][:,1]; out.append([round(float(np.median(k))*HOP/sr,2),w])
    return out
if __name__=='__main__':
    d=sys.argv[1]
    for n in sys.argv[2:]:
        w=words(f'{d}/{n}.wav',f'{d}/ref.wav',f'{d}/ref.txt'); json.dump(w,open(f'{d}/{n}.json','w')); print(n,' '.join(f'{b}@{a}' for a,b in w))
