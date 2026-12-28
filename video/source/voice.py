# Pitch, pauses and pace of a voice take.
import sys,wave,numpy as np
def load(p):
    w=wave.open(p); a=np.frombuffer(w.readframes(w.getnframes()),np.int16).astype(np.float32)/32768
    return a.reshape(-1,w.getnchannels()).mean(1),w.getframerate()
def pitch(x,sr,hop=240,win=800,lo=65,hi=450):
    # YIN: the first deep dip in the difference function, so no octave slips.
    L0,L1=int(sr/hi),int(sr/lo); n=(len(x)-win-L1)//hop; out=np.zeros(n); e=np.zeros(n)
    for i in range(n):
        s=x[i*hop:i*hop+win+L1]; w=s[:win]; e[i]=np.sqrt((w**2).mean())
        if e[i]<.006: continue
        c=np.concatenate([[0],np.cumsum(s**2)]); r=np.fft.irfft(np.fft.rfft(s,4096)*np.conj(np.fft.rfft(w,4096)))[:L1]
        d=c[win]+(c[win:win+L1]-c[:L1])-2*r; d[0]=0
        m=np.ones(L1); m[1:]=d[1:]*np.arange(1,L1)/np.maximum(np.cumsum(d[1:]),1e-9)
        k=np.where(m[L0:]<.14)[0]
        if len(k):
            j=L0+k[0]
            while j+1<L1 and m[j+1]<m[j]: j+=1
        else:
            j=L0+m[L0:].argmin()
            if m[j]>.32: continue
        if 0<j<L1-1:
            a_,b_,c_=m[j-1:j+2]; q=a_-2*b_+c_; j=j+(.5*(a_-c_)/q if q>1e-9 else 0)
        out[i]=sr/j
    # Lone frames far from their neighbours are noise.
    for i in range(2,n-2):
        k=out[i-2:i+3]; k=k[k>0]
        if out[i] and (len(k)<3 or abs(np.log2(out[i]/np.median(k)))>.35): out[i]=0
    return out,e
if __name__=='__main__':
    for p in sys.argv[1:]:
        x,sr=load(p); f,e=pitch(x,sr); v=f>0; st=12*np.log2(np.where(v,f,1)/100)
        # Speech where the level is up; a gap under 90 ms belongs to the word.
        up=e>max(.008,e.max()*.035); seg=[]
        for i,u in enumerate(up):
            if u:
                if seg and (i-seg[-1][1])*.01<.13: seg[-1][1]=i
                else: seg.append([i,i])
        seg=[(a*.01+.0,b*.01+.05) for a,b in seg if b-a>4]
        gaps=[round(seg[i+1][0]-seg[i][1],2) for i in range(len(seg)-1)]
        talk=sum(b-a for a,b in seg); d=np.abs(np.diff(st))[v[1:]&v[:-1]]; d=d[d<3]
        def tail(b): k=[i for i in range(int((b-.45)*100),int(b*100)) if 0<=i<len(f) and f[i]>0]; return f'{st[k[-6:]].mean()-st[k[:8]].mean():+.1f}' if len(k)>14 else '?'
        lev=20*np.log10(e[up]+1e-9)
        print(f"{p.split('/')[-1][:-4]:10} len {len(x)/sr:.1f} talk {talk:.1f} | median {np.median(f[v]):.0f} Hz, range {np.percentile(st[v],90)-np.percentile(st[v],10):.1f} st, movement {d.mean()*100:.0f} st/s | level spread {np.percentile(lev,90)-np.percentile(lev,20):.0f} dB\n   gaps {gaps}\n   phrases {[(round(a,2),round(b,2)) for a,b in seg]}\n   ends {[tail(b) for a,b in seg]}")
