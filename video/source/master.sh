# Loudness to -14 LUFS with a true-peak ceiling of -1 dB, measured before and after.
F="$1"; IN="$F/out/mix.wav"
I=$(ffmpeg -hide_banner -i "$IN" -af ebur128=peak=true -f null - 2>&1 | grep -E "^ +I:" | tail -1 | awk '{print $2}')
G=$(awk -v i="$I" -v t="${2:--14}" 'BEGIN{print t-i+0.6}')
ffmpeg -v error -y -i "$IN" -af "aresample=192000,volume=${G}dB,alimiter=limit=0.86:attack=4:release=90:level=false,aresample=48000" -c:a pcm_s24le "$F/out/master.wav"
echo "in $I LUFS, gain $G dB"; ffmpeg -hide_banner -i "$F/out/master.wav" -af ebur128=peak=true -f null - 2>&1 | grep -E "^ +(I|LRA|Peak):" 
