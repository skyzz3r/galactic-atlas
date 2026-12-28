# Joins the drawn parts frame by frame, adds the sound, and encodes the finished film. $1 = film folder, $2 = file to write
O="$1/out"
# part, first picture inside it, how many
PARTS="A0:0:180 A:180:114 A3:0:84 A:378:372 B1:0:42 B5:0:33 B1:75:51 B3:0:48 B1:174:90 B4:0:183 B1:447:43 B2:0:248 E:0:12"
echo "$PARTS" | tr ' ' '\n' | awk -F: '{n+=$3} END{ if (n!=1500) { print "pictures: " n; exit 1 } }' || exit 1
for p in $PARTS; do IFS=: read c a k <<< "$p"; ffmpeg -v error -nostdin -threads 3 -i "$O/$c.mp4" -vf "trim=start_frame=$a:end_frame=$((a+k)),setpts=PTS-STARTPTS" -f rawvideo -pix_fmt yuv420p - ; done |
ffmpeg -v error -stats -y -f rawvideo -pix_fmt yuv420p -s 1920x1080 -r 60 -color_range tv -i - -i "$O/master.wav" -map 0:v -map 1:a \
 -c:v libx264 -preset slow -crf 17 -maxrate 45M -bufsize 60M -aq-mode 3 -threads 8 -rc-lookahead 40 -g 60 -pix_fmt yuv420p \
 -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -c:a aac -b:a 320k -ar 48000 -movflags +faststart -metadata title="Galactic Atlas" "$2" 2>&1 | tr '\r' '\n' | tail -1
