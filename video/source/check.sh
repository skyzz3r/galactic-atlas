# Checks the finished film file. $1 = film folder, $2 = the file
F="$1"; V="$2"; PY="C:/Program Files/Blender Foundation/Blender 4.5/4.5/python/bin/python.exe"
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,profile,width,height,r_frame_rate,nb_frames,pix_fmt,color_range,color_space,sample_rate,channels,duration -of default=nw=1 "$V" | tr '\n' ' '; echo
( ffmpeg -v error -threads 4 -i "$V" -vf "scale=480:-2,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-" -an -f null - | grep YDIF | sed 's/.*=//' > "$F/out/ydif.txt"; "$PY" "$F/jumps.py" "$F/out/ydif.txt" 0 ) &
( ffmpeg -v error -threads 3 -y -i "$V" -vf "select='not(mod(n,40))',scale=384:-2,tile=6x7" -frames:v 1 -q:v 3 "$F/out/final.jpg" ) &
( ffmpeg -hide_banner -i "$V" -vn -af ebur128=peak=true -f null - 2>&1 | grep -E "^ +(I|LRA|Peak):" | tr '\n' ' '; echo
  ffmpeg -v error -y -i "$V" -vn -ac 1 -ar 24000 -f f32le "$F/out/aac.f32"; ffmpeg -v error -y -i "$F/vo/vo_cut.wav" -ac 1 -ar 24000 -f f32le "$F/out/vo.f32"
  "$PY" - "$F" <<'P'
import numpy as np, sys
F=sys.argv[1]; a=np.fromfile(F+'/out/aac.f32','<f4'); v=np.fromfile(F+'/out/vo.f32','<f4'); n=min(len(a),len(v)); N=1<<21
c=np.fft.irfft(np.fft.rfft(a[:n],N)*np.conj(np.fft.rfft(v[:n],N)),N); k=int(np.argmax(np.abs(c))); k=k-N if k>N//2 else k; print(f'voice in the file is {k/24:.1f} ms from the cut voice; sound lasts {len(a)/24000:.3f} s')
P
) &
wait
