#!/bin/sh
# Contact sheet of preview renders: big on light and dark, plus at the ~72px they're seen at.
#   sheet.sh DIR OUT.png type [type…]
dir=$1; out=$2; shift 2
n=0; in=""; f=""
for t in "$@"; do for v in hero iso; do in="$in -i $dir/$t.$v.webp"; n=$((n+1)); done; done
h=$(( (n / 2) * 380 )); i=0
f="[0]crop=760:$h:0:0[l];[1]crop=880:$h:0:0[d];[l][d]hstack[b0]"
while [ $i -lt $n ]; do
  y=$(( (i / 2) * 380 )); x=$(( (i % 2) * 380 ))
  k=$((i+2)); a=$((i*2)); b=$((a+1)); c=$((a+2))
  f="$f;[$k]split=3[p$i][q$i][s$i];[p$i]scale=370:-1:flags=lanczos[P$i];[q$i]scale=370:-1:flags=lanczos[Q$i];[s$i]scale=72:-1:flags=lanczos[S$i]"
  f="$f;[b$i]null[z$i];[z$i][P$i]overlay=$x:$y[y$i];[y$i][Q$i]overlay=$((x+760)):$y[x$i];[x$i][S$i]overlay=1540:$((y+60+(i%2)*130))[b$((i+1))]"
  i=$((i+1))
done
ffmpeg -v error -y -f lavfi -i color=0xf5f7fa:s=1640x$h -f lavfi -i color=0x0f1319:s=1640x$h $in -filter_complex "$f" -map "[b$n]" -frames:v 1 "$out"
