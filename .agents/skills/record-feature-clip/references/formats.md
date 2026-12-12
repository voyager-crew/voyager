# Trim and convert a local recording

Use a fresh output path for each command. Check the source for private data before conversion. Replace the example start and duration in seconds with the exact interval that preserves the interaction. Skip trimming for a finished replica MP4.

```sh
ffmpeg -n -ss 0.4 -i output/raw.mov -t 4 -an -map_metadata -1 \
  -vf "fps=30,scale='trunc(min(1440,iw)/2)*2':-2:flags=lanczos,format=yuv420p" \
  -c:v libx264 -crf 18 -movflags +faststart output/feature.mp4
```

For an inline loop, create an optimized GIF. For animated WebP, also run the second command with libwebp's `gif2webp`. Prefer the MP4 for timing evidence. These lower frame rates are for previews.

```sh
ffmpeg -n -i output/feature.mp4 -an -map_metadata -1 \
  -vf "fps=15,scale='min(960,iw)':-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer" \
  -loop 0 output/preview.gif
test ! -e output/preview.webp && gif2webp -mixed -q 82 output/preview.gif -o output/preview.webp
```

Check the final file and play it in its intended viewer. For animated WebP, use `webpmux -info` to read the canvas and frame durations. Keep each file at most 12 seconds and 1,500,000 bytes. Reduce the region, duration or preview resolution if it exceeds either limit.

```sh
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,r_frame_rate:format=duration,size -of compact output/feature.mp4
wc -c output/preview.gif output/preview.webp
```
