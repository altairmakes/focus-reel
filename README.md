# Focus Reel

Screen recordings that zoom in on the action. Record your screen or drop in a video, and Focus Reel adds smooth zooms, a clean frame and a background, then saves an MP4 you can post on X.

**Live:** https://altairmakes.github.io/focus-reel/

Everything runs in the browser. The video is never uploaded. No account, no watermark.

## How to use it

1. Open the studio and press **Start recording** (computer browsers), or drop in an MP4, MOV or WebM (works on phones too).
2. Focus Reel scans the video and places zooms where the picture changes. **Calm** (default) keeps only the strongest moments, at most about one zoom per 8 seconds and never two within 3 seconds of each other. **Lively** keeps more. **Off** places none, so you can direct it yourself: click the video while it plays and it zooms right there for 3 seconds.
3. Fix anything you like: drag a zoom to move it, drag its edges to resize it, change how far it zooms, delete it, or press **Add zoom here** and click the spot it should look at. Drag the yellow handles to cut the start and end.
4. Pick a background, the space around the video, rounded corners and a shadow, and a size: 16:9, 1:1 or 9:16.
5. Press **Export video**. Chrome, Edge and Safari save MP4. Firefox saves WebM.

## How it finds the action

Web pages cannot see clicks or the cursor in other apps, so Focus Reel looks at the picture instead.

- The video is sampled every 0.1 s at 320 × 180 pixels (a fast 2× playback pass, then seeking to fill any frames the browser skipped).
- Each sample is compared with the one before. Pixels whose brightness moved by more than 22 (of 255) count as changed, and are tallied on a 32 × 18 grid.
- A grid cell that changes in more than 40% of the video's seconds is treated as noise (clocks, blinking lights, playing clips) and ignored.
- A sample where more than a third of the screen changed is a scroll or a page switch, so it is skipped.
- The rest become moments: a weighted centre and spread of the changed cells. Moments close in time (1.5 s) and place (0.3 of the screen) are grouped into one zoom. The zoom level comes from the spread, between 1.4× and 2.0×. In the editor you can also scroll the mouse wheel over the video to zoom in or out at that spot.
- Small changes that stay in one spot for a second or more are typing, so they get a zoom too. While that zoom is on, the camera follows the typing and the cursor. A cursor that just wanders does not start a zoom on its own.
- The camera follows critically damped springs, simulated at 60 steps per second, so every move eases in and out and the preview matches the export frame for frame.

## Skip the waiting

Quiet stretches are found from the same samples plus the sound: the audio track is decoded once (Web Audio, 8 kHz mono) and its loudness measured every 0.1 s. A stretch of at least about 1.5 s with no change on screen and no sound above about −36 dB plays 4× faster and silent, keeping 0.3 s of the pause at each end. The preview and the export use the same rule, so the saved file is exactly as long as the studio says.

## Export

The studio plays the video once at normal speed and records the framed canvas with `MediaRecorder`. The sound goes through Web Audio so it ends up in the file without playing out loud. A 40 second clip takes about 40 seconds to export.

## Built with

Plain HTML, CSS and JavaScript, no build step. Canvas 2D, MediaRecorder, `getDisplayMedia`, `requestVideoFrameCallback` and Web Audio. GSAP + ScrollTrigger + SplitText and Lenis for the page motion, with ideas from React Bits. Figtree font (SIL OFL). Licenses are in `licenses/` and `OFL.txt`.

Made by altairmakes.
