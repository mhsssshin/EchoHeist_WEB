#!/usr/bin/env bash
# Encodes the recorded segments into a CrazyGames preview video: static cover as the opening frame,
# 0.5 s crossfade into 30 fps gameplay, 0.3 s crossfades between segments, H.264 yuv420p, no audio, faststart.
# usage: scripts/encode_preview.sh landscape|portrait <frames_root> <out.mp4> [portrait_dir]
#   frames_root holds c01/ c07/ rep12/ from scripts/record_preview.mjs (1920x1080 PNGs).
#   portrait: each gameplay frame is letterboxed (1080x608) into a 1080x1620 card whose background
#   (portrait_dir/bg_<seg>.png) carries the title above and a caption below; cover = portrait_dir/cover_1080x1620.png
set -euo pipefail
O=$1; FR=$2; OUT=$3; PD=${4:-/tmp/eh_port}
SEGS=(c01 c07 rep12)
mkdir -p "$(dirname "$OUT")"
dur() { python3 -c "import glob,sys;print(len(glob.glob('$FR/$1/f_*.png'))/30)"; }
if [ "$O" = landscape ]; then W=1920; H=1080; COVER=store_assets/cover_landscape_1920x1080.png; else W=1080; H=1620; COVER=$PD/cover_1080x1620.png; fi
IN=(-loop 1 -framerate 30 -t 1.1 -i "$COVER")
for s in "${SEGS[@]}"; do IN+=(-framerate 30 -pattern_type glob -i "$FR/$s/f_*.png"); done
if [ "$O" = portrait ]; then for s in "${SEGS[@]}"; do IN+=(-loop 1 -framerate 30 -i "$PD/bg_$s.png"); done; fi
F="[0:v]scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p,fps=30[c];"
for i in 0 1 2; do
  n=$((i+1)); d=$(dur ${SEGS[$i]})
  if [ "$O" = landscape ]; then F+="[$n:v]scale=${W}:${H}:flags=lanczos,setsar=1,format=yuv420p,fps=30[g$i];"
  else b=$((i+4)); F+="[$n:v]scale=1080:608:flags=lanczos,setsar=1[s$i];[$b:v][s$i]overlay=0:600:shortest=1,trim=duration=$d,setsar=1,format=yuv420p,fps=30[g$i];"; fi
done
D0=$(dur c01); D1=$(dur c07); D2=$(dur rep12)
O1=0.6; L1=$(python3 -c "print($O1+$D0)"); O2=$(python3 -c "print($L1-0.3)"); L2=$(python3 -c "print($O2+$D1)"); O3=$(python3 -c "print($L2-0.3)")
F+="[c][g0]xfade=transition=fade:duration=0.5:offset=$O1[x1];[x1][g1]xfade=transition=fade:duration=0.3:offset=$O2[x2];[x2][g2]xfade=transition=fade:duration=0.3:offset=$O3,format=yuv420p[v]"
ffmpeg -v error -y "${IN[@]}" -filter_complex "$F" -map "[v]" -an -c:v libx264 -profile:v high -preset medium -crf 18 -pix_fmt yuv420p -r 30 -movflags +faststart "$OUT"
ffprobe -v error -show_entries format=duration,size:stream=width,height,codec_name -of compact "$OUT"
