# Hand Sculpt

Shape a 3D object with your hands. Webcam + MediaPipe hand tracking, rendered with Three.js; no build step.

## Run

```bash
cd hand-sculpt && python3 serve.py
```

Open http://localhost:5173 in Chrome, click **Start hand tracking**, and allow camera access.
`serve.py` tells the browser not to cache, so a reload always runs the latest code. The version you're running is shown next to the title. (Plain `python3 -m http.server` works too, but Chrome may keep running old copies of the code after you update it.)
(The camera needs `localhost` or HTTPS; opening `index.html` directly from disk won't work.)

## Two hands, two jobs

**Blue hand (left by default): chooses from the menu**

| Gesture | Action |
|---|---|
| ✋ Open hand | Point at the menus; hover ~0.65s on a tool, shape, view or display button to press it |
| 🤏 Pinch on a button | Press it right away. Undo, Reset and OBJ only respond to a pinch, so they can't be hit by accident |
| 🤏 Pinch + drag in space | Rotate: sideways turns around the vertical axis, up/down tips it. It stops where you let go, and settles onto the nearest 90° angle if you're within 12° (the readout shows the X/Y/Z angles) |
| 🤏 Pinch + turn wrist | Roll around the view axis |
| 🤙 Pinky up, other fingers folded (hold a moment) | Select Grab |
| ✌️ Two fingers up (hold a moment) | Select Inflate |
| ☝️ Index finger up (hold a moment) | Select Dent |
| 🤘 Index + pinky up (hold a moment) | Select Smooth |
| Three fingers up: index, middle, ring (hold a moment) | Select Flatten |
| ✊ Fist over the object | **Pick up and place.** Put your open hand over the object, close your fist to pick it up (it glows blue), move left/right/up/down, push toward or pull away from the camera for depth, then open your hand to put it down. A dashed line to a ring on the floor shows where it is; a fist away from the object does nothing |

**Orange hand (right by default): does everything to the clay**

| Gesture | Action |
|---|---|
| 🤏 Pinch on the clay | Use the selected tool (Inflate, Dent, Smooth, Flatten…); hold to keep going, move to sweep. Pinch + drag for Morph, Twist, Taper, Bend (← →), Scale, Color |
| ✊ Fist on the surface | Grab the clay and pull it |
| 👌 Thumb + middle + drag | ← → brush radius, ↑ ↓ strength |
| ✋ Open hand | Hover only |

Brushes act at your fingertip (or between thumb and index when pinching), not the palm. The right hand never presses menu buttons. The camera preview shows the gesture detected for each hand; bright fingertip dots mean "extended".
**Which hand is which:** your left hand is always blue (**L** in the camera preview) and your right hand orange (**R**). With both hands up, the app goes by where they are (your right hand is the one on your right), so the colours can't swap mid-session. If they're ever wrong, press **X** (or *Swap hands* in the help or calibration card) and it's remembered.

**Calibration:** every time you start the camera, the app asks you to raise only your right hand for about a second. That teaches it which hand is which on your camera. If you've calibrated before, you can press **Skip** (or Esc) to keep the last result. Redo it any time with **✋ Calibrate** in the left menu.

**Display:** **▦ Wire** shows the mesh's wireframe over the surface; **◆ Flat / ● Smooth** switches between faceted and smooth shading.

The camera preview shows each hand's gesture and its pinch `gap`; a pinch registers below 0.32 (`PINCH_ON` in `gestures.js`).

**Mouse fallback:** left drag = tool · right drag = rotate · Shift-drag = move (scroll while dragging = Z) · Alt-drag = brush size · scroll = zoom.
Keyboard: 1–5 brushes, M T Y B S C tools, `[` `]` brush size, W wireframe, F shading, ⌘/Ctrl+Z undo, H help.

## Files

- `js/gestures.js`: gesture classifier (finger bend angles from MediaPipe's 3D world landmarks)
- `js/hands.js`: MediaPipe tracking, left/right identity, palm-centre cursor (One Euro filter), palm-size depth cue, wrist roll
- `js/morph.js`: shared-vertex mesh, shape morph targets, deformers, sculpt brushes, OBJ export
- `js/main.js`: scene, per-hand operations, menus, readouts

Tuning: `EXT_COS`/`CURL_COS`, `PINCH_ON`/`PINCH_OFF` in `gestures.js`; `MARGIN_X`/`MARGIN_Y` in `hands.js`; `DEPTH_GAIN`, `DWELL_MS`, `ROT_PER_PX`, `ROLL_DEADZONE`, `SNAP_DEG`, `RELEASE_ROLLBACK_MS` in `main.js`.
`window.handSculpt` exposes the tracker and mesh in the console for debugging.
