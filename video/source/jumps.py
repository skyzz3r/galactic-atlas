import sys,numpy as np
y=np.array([float(l) for l in open(sys.argv[1])]); t0=float(sys.argv[2]); med=np.array([np.median(y[max(0,i-6):i+7]) for i in range(len(y))])
r=y/(med+.6); i=[k for k in np.argsort(-r)[:14] if r[k]>1.8]; print('jumps', sorted((round(t0+k/60,3),round(float(y[k]),1),round(float(med[k]),1)) for k in i))
