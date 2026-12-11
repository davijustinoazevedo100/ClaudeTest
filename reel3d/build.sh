#!/usr/bin/env bash
# Builds claude-motion-reel-3d.mp4 from source: soundtrack → frames → encode.
#
#   ./build.sh                    full quality (12 sub-frames per frame)
#   PREVIEW=1 ./build.sh          1 sub-frame per frame, for a quick look
#   SAMPLES=16 WORKERS=3 ./build.sh
#   RESUME=1 ./build.sh           keep the frames already rendered
#   CRF=18 ./build.sh             one-pass constant-quality encode (~80 MB)
#
# Needs node, python3 with numpy + scipy, ffmpeg, and xvfb-run for the default
# llvmpipe GL backend (GL=swiftshader or GL=gpu render headless instead).
set -euo pipefail
cd "$(dirname "$0")"

SAMPLES="${SAMPLES:-12}"
WORKERS="${WORKERS:-2}"
FRAMES="frames"
OUT="${OUT:-claude-motion-reel-3d.mp4}"
if [ -n "${PREVIEW:-}" ]; then
  SAMPLES=1
  FRAMES="frames-preview"
  OUT="${OUT%.mp4}-preview.mp4"
  CRF="${CRF:-20}"
fi
[ -n "${RESUME:-}" ] || rm -rf "$FRAMES"

mkdir -p audio
echo "▸ soundtrack"
python3 audio.py audio/soundtrack.wav

echo "▸ frames ($SAMPLES sub-frames per frame, $WORKERS workers)"
RUN=(node render.mjs --out "$FRAMES" --samples "$SAMPLES" --workers "$WORKERS" --resume)
if [ "${GL:-llvmpipe}" = llvmpipe ]; then
  xvfb-run -a -s "-screen 0 1920x1080x24" "${RUN[@]}"
else
  "${RUN[@]}"
fi

echo "▸ encode"
# Frames are sRGB; convert with the BT.709 matrix (swscale defaults to 601).
# Default: two passes at 12 Mb/s, YouTube's recommended rate for 1080p60 (~47 MB).
VF="scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p"
X264=(-c:v libx264 -preset slow -profile:v high -tune film
      -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv)
AAC=(-c:a aac -b:a 256k -ar 48000 -movflags +faststart -shortest)
ff() { ffmpeg -hide_banner -loglevel error -y -framerate 60 -i "$FRAMES/f%04d.png" "$@"; }
if [ -n "${CRF:-}" ]; then
  ff -i audio/soundtrack.wav -vf "$VF" "${X264[@]}" -crf "$CRF" "${AAC[@]}" "$OUT"
else
  PASSDIR="$(mktemp -d)"
  trap 'rm -rf "$PASSDIR"' EXIT
  RATE=(-b:v 12000k -maxrate 18000k -bufsize 24000k -passlogfile "$PASSDIR/x264")
  ff -vf "$VF" "${X264[@]}" "${RATE[@]}" -pass 1 -an -f null /dev/null
  ff -i audio/soundtrack.wav -vf "$VF" "${X264[@]}" "${RATE[@]}" -pass 2 "${AAC[@]}" "$OUT"
fi
echo "✓ $OUT"
