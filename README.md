# Focus Reel

[![tests](https://github.com/altairmakes/focus-reel/actions/workflows/main.yml/badge.svg)](https://github.com/altairmakes/focus-reel/actions/workflows/main.yml)

Screen recordings that zoom in on the action. Record your screen or drop in a video. Focus Reel finds where things happen, adds smooth zooms, a clean frame and a background, and saves an MP4 you can post on X.

**Live:** https://altairmakes.github.io/focus-reel/

![A sample recording: the camera zooms to the New project button, follows the typing, then the Create button](assets/demo.gif)

Everything runs in the browser. The video is never uploaded. No account, no watermark, no server.

## How to use it

1. Open the studio and press **Start recording** (computer browsers), or drop in an MP4, MOV or WebM (works on phones too).
2. Focus Reel scans the video and places zooms where the picture changes.
   - **Calm** (default) keeps only the strongest moments.
   - **Lively** keeps more.
   - **Off** places none, so you direct it yourself: click the video and it zooms right there for 3 seconds.
3. Fix anything you like:
   - drag a zoom to move it, or drag its edges to resize it;
   - scroll the mouse wheel over the video to zoom in or out;
   - press × on a zoom to delete it.
4. **Skip the waiting** plays the parts where nothing moves and nobody talks 4× faster.
5. Pick a background, padding, corners, shadow and a size: 16:9, 1:1 or 9:16.
6. Press **Export video**.
   - Chrome, Edge and Safari save MP4.
   - Firefox saves WebM.

## How it finds the action

A web page cannot see clicks or the cursor in other apps, so Focus Reel reads the picture itself.

**Sampling**
- The video is sampled every 0.1 s at 320 × 180 pixels, or 192 × 108 for videos over 100 s.
- It first plays at 2× speed, then seeks to fill any frames the browser skipped.

**Finding changes**
- Each sample is compared with the one before. A pixel whose brightness moved by more than 24 of 255 counts as changed.
- Changed pixels are tallied on a 32 × 18 grid.

**Ignoring noise**
- A grid cell with 8 or more changed pixels in over half of the video's seconds is treated as noise and ignored. Clocks, blinking lights and playing clips fall into this group.
- Video compression noise around sharp edges stays under 8 pixels, so it does not count.
- A sample where over a third of the screen changed is a scroll or a page switch. It is skipped.

**Turning changes into moments**
- The remaining changes become moments: a weighted centre and spread of the changed cells.
- A big change (a menu, a dialog, a button) starts a zoom.
- So does typing: at least 4 small changes within 1.5 s that stay in one spot (spread under 0.06 of the screen). A cursor that only moves around does not start a zoom.
- Moments within 1.8 s and 0.35 of the screen of each other become one zoom.

**Choosing zooms**
- **Calm** keeps the strongest moments only.
  - Every zoom needs 3 s of quiet around it.
  - At most one zoom per 8 s of video.
  - Zoom level from 1.4× to 1.7×.
- **Lively** keeps more, up to 2×.

**Camera movement**
- The camera follows critically damped springs at 60 steps per second, so every move eases in and out.
- A zoom on a real change holds still. A zoom on typing follows the typing and the cursor.
- The preview and the export use the same path, frame for frame.

## Skip the waiting

The audio track is decoded once (Web Audio, 8 kHz mono) and its loudness measured every 0.1 s.

A stretch plays 4× faster and silent when both of these hold:
- nothing changes on screen;
- the sound stays below about −36 dB.

The stretch keeps 0.3 s of the pause at each end and must still be 0.9 s long after that. The preview and the export use the same rule, so the saved file is exactly as long as the studio says.

## Problems I had to solve

- **Zooms jumping to random corners.** Video compression makes sharp edges flicker. The first version treated that flicker as action. Ignoring cells that change in most seconds fixed it. Counting a cell only when 8 or more of its pixels change made detection stable across repeated runs.
- **One endless zoom.** Nearby moments merged into one long zoom. Now a new spot cuts the previous zoom, and typing never cuts a zoom on a real change: it waits until that zoom ends.
- **Too many zooms.** Constant zooming is tiring to watch, so Calm became the default, with a 3 s gap and at most one zoom per 8 s. Off is there for full manual control.
- **The export had to match the preview.** The camera is a precomputed spring path that both use, and the quiet parts use one rule for preview and export. The exported file length matches the on-screen time.

## Tests

```sh
npm test        # or: node --test tests/
```

18 tests cover the engine (`engine.js`) and run on every push with GitHub Actions. No packages are needed.

- **Detection:** a dialog becomes one big event at the right spot; clocks, scrolls and the share prompt are ignored.
- **Planning:**
  - Off, Calm and Lively behave as described;
  - zooms never overlap, last at least 0.6 s and stay inside the video;
  - typing starts a follow zoom, a moving cursor does not.
- **Skip the waiting:**
  - a still, silent stretch is found with its margins;
  - talking keeps normal speed;
  - the 4× timing maths is right.
- **Camera:**
  - settles on each zoom and returns to the full view;
  - never jumps and never shows outside the video;
  - follow zooms pan after the action.
- **Frame maths:** the video fits inside the padding, and clicks map back to the right point of the recording.

## Built with

Plain HTML, CSS and JavaScript, no build step for the app.

- **App:** Canvas 2D, MediaRecorder, `getDisplayMedia`, `requestVideoFrameCallback` and Web Audio.
- **Page motion:** GSAP (ScrollTrigger, SplitText) and Lenis.
- **3D studio backdrop:** three.js, bundled into `field.js`. It shows glass panels, a spotlight that follows the pointer, a wet floor, bloom and film grain. It pauses while the studio is in use.
- **Font:** Figtree (SIL OFL).

Licenses are in `licenses/` and `OFL.txt`.

Made by altairmakes.
