# How far each spoken word stands above music and effects, in the band where speech is understood.
import numpy as np, sys, json
F=sys.argv[1]; P=np.load(F+'/out/parts.npy'); SR=48000
def band(y,a,b): X=np.fft.rfft(y); f=np.fft.rfftfreq(len(y),1/SR); X[(f<a)|(f>b)]=0; return np.fft.irfft(X,len(y))
v=band(P[2].mean(1),500,4000); o=band((P[0]+P[1]).mean(1),500,4000); db=lambda q:20*np.log10(np.sqrt((q**2).mean())+1e-9)
low=[(round(float(db(v[int(a*SR):int(b*SR)])-db(o[int(a*SR):int(b*SR)])),1),w,a) for w,a,b in json.load(open(F+'/vo/words.json'))]
print('lowest words:', sorted(low)[:8]); print('median', np.median([q[0] for q in low]))
