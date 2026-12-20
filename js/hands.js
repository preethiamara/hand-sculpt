// Hand tracking with MediaPipe HandLandmarker.
// For each physical hand (left / right) reports:
//   x, y      – palm-centre cursor (0..1 of the screen), stable across gestures
//   gesture   – see gestures.js
//   palmSize  – apparent palm size; grows as the hand comes toward the camera (used for depth)
//   roll      – wrist roll angle (unwrapped radians)
import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
import { classify } from './gestures.js?v=10';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const PALM = [0, 5, 9, 13, 17];

// Fraction of the camera frame that maps onto the full screen, so the edges are easy to reach.
const MARGIN_X = 0.16, MARGIN_Y = 0.14;
const IDENTITY_MEMORY = 0.4; // seconds a lost hand keeps its identity
const CALIB_KEY = 'handSculpt.calibration.v1';
const CALIB_FRAMES = 30;     // ~1 s of one steady hand
const LABEL_TRUST = 0.75;    // handedness score above which a single hand's label is trusted
const ENTER_FRAMES = { pinch: 2, mpinch: 2, default: 3 }; // a new gesture must hold this many frames

class OneEuro {
  constructor(minCutoff = 1.4, beta = 6, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff }); this.reset(); }
  reset() { this.x = null; this.dx = 0; this.t = null; }
  static alpha(dt, cutoff) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max(1e-3, t - this.t);
    const ad = OneEuro.alpha(dt, this.dCutoff);
    this.dx = ad * ((x - this.x) / dt) + (1 - ad) * this.dx;
    const a = OneEuro.alpha(dt, this.minCutoff + this.beta * Math.abs(this.dx));
    this.x = a * x + (1 - a) * this.x; this.t = t;
    return this.x;
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const newSlot = () => ({
  f: { x: new OneEuro(), y: new OneEuro(), tx: new OneEuro(), ty: new OneEuro(), size: new OneEuro(0.6, 2), roll: new OneEuro(1.0, 0.5) },
  gesture: 'relaxed', ext: [true, true, true, true], cand: null, candN: 0,
  last: null, lastT: -10, rollPrev: null, rollUnwrapped: 0,
});

export class HandTracker {
  constructor(video, overlay) {
    this.video = video;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.ready = false;
    this.swap = false; // only used for skeleton colors here
    this.slots = { left: newSlot(), right: newSlot() };
    // Calibration: which MediaPipe label your RIGHT hand gets on this camera, and which half of the raw frame it was in.
    try { this.calib = JSON.parse(localStorage.getItem(CALIB_KEY) || 'null'); } catch { this.calib = null; }
    this.calibrating = false;
    this.calibRun = null;
    this.onCalib = () => {};
    this.lastVideoTime = -1;
    this.state = { left: null, right: null };
  }

  async init(onStatus = () => {}) {
    onStatus('Requesting camera…');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();
    onStatus('Loading hand model…');
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numHands: 2,
      minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
    });
    try { this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
    catch { this.landmarker = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }
    this.ready = true;
    onStatus('Tracking');
  }

  update(nowMs) {
    const v = this.video;
    if (!this.ready || v.readyState < 2 || v.currentTime === this.lastVideoTime) return this.state;
    this.lastVideoTime = v.currentTime;
    const res = this.landmarker.detectForVideo(v, nowMs);
    this._process(res, nowMs / 1000);
    this._draw();
    return this.state;
  }

  startCalibration() { this.calibrating = true; this.calibRun = null; }
  cancelCalibration() { this.calibrating = false; this.calibRun = null; }

  _calibrate(hands, labels) {
    if (hands.length !== 1 || !labels[0]) { this.calibRun = null; this.onCalib({ progress: 0, hands: hands.length }); return; }
    const r = this.calibRun;
    if (r && r.label === labels[0].name) r.n++;
    else this.calibRun = { label: labels[0].name, n: 1, xs: 0 };
    this.calibRun.xs += hands[0][9].x;
    const progress = this.calibRun.n / CALIB_FRAMES;
    this.onCalib({ progress, hands: 1 });
    if (this.calibRun.n >= CALIB_FRAMES) {
      const meanX = this.calibRun.xs / this.calibRun.n;
      this.calib = { rightLabel: this.calibRun.label, rightRawSide: meanX < 0.5 ? -1 : 1 };
      localStorage.setItem(CALIB_KEY, JSON.stringify(this.calib));
      this.calibrating = false;
      this.onCalib({ done: true, calib: this.calib });
    }
  }

  // Decide which detected hand is the user's left and which is the right.
  _assign(hands, labels, t) {
    // Defaults assume a normal (unmirrored) webcam: MediaPipe calls your right hand "Left", and it sits in the
    // left half of the raw frame. Calibration replaces both guesses with what this camera actually does.
    const rightLabel = this.calib?.rightLabel ?? 'Left';
    const rightRawSide = this.calib?.rightRawSide ?? -1;
    const isRightLabel = (l) => l.name === rightLabel;

    if (hands.length >= 2) {
      const [a, b] = [labels[0], labels[1]];
      if (a && b && a.name !== b.name) { // labels disagree with each other → trust them
        const r = isRightLabel(a) ? 0 : 1;
        return { right: r, left: 1 - r };
      }
      // Same label on both: fall back to position (hands rarely cross)
      const r = (hands[0][9].x - hands[1][9].x) * rightRawSide > 0 ? 0 : 1;
      return { right: r, left: 1 - r };
    }
    if (hands.length === 1) {
      const l = labels[0];
      if (l && l.score >= LABEL_TRUST) return isRightLabel(l) ? { right: 0, left: -1 } : { left: 0, right: -1 };
      // Unsure label: keep the identity of a hand that was just seen nearby
      const pos = { x: 1 - hands[0][9].x, y: hands[0][9].y };
      const recent = ['left', 'right'].filter((k) => t - this.slots[k].lastT < IDENTITY_MEMORY && this.slots[k].last);
      if (recent.length) {
        const dist = (k) => Math.hypot(this.slots[k].last.x - pos.x, this.slots[k].last.y - pos.y);
        const k = recent.sort((x, y) => dist(x) - dist(y))[0];
        return k === 'left' ? { left: 0, right: -1 } : { right: 0, left: -1 };
      }
      const isRight = l ? isRightLabel(l) : (hands[0][9].x - 0.5) * rightRawSide > 0;
      return isRight ? { right: 0, left: -1 } : { left: 0, right: -1 };
    }
    return { left: -1, right: -1 };
  }

  _process(res, t) {
    const hands = res.landmarks || [];
    const world = res.worldLandmarks || [];
    const labels = (res.handedness || []).map((h) => (h?.[0] ? { name: h[0].categoryName, score: h[0].score } : null));
    if (this.calibrating) this._calibrate(hands, labels);
    const idx = this.calibrating && hands.length === 1 ? { right: 0, left: -1 } : this._assign(hands, labels, t);
    for (const k of ['left', 'right']) {
      const slot = this.slots[k];
      const i = idx[k];
      if (i >= 0) {
        if (t - slot.lastT > IDENTITY_MEMORY) { // fresh appearance: reset filters and gesture
          Object.values(slot.f).forEach((f) => f.reset());
          slot.gesture = 'relaxed'; slot.cand = null; slot.rollPrev = null;
        }
        this.state[k] = this._read(hands[i], world[i] || hands[i], slot, t);
        slot.last = { x: 1 - hands[i][9].x, y: hands[i][9].y };
        slot.lastT = t;
      } else {
        this.state[k] = null;
      }
    }
  }

  _read(lm, W, slot, t) {
    // Gesture, with a few frames of agreement before switching
    const ar = (this.video.videoWidth || 640) / (this.video.videoHeight || 480);
    const c = classify(W, { gesture: slot.gesture, ext: slot.ext }, lm, ar);
    slot.ext = c.ext;
    if (c.gesture === slot.gesture) slot.cand = null;
    else {
      if (slot.cand === c.gesture) slot.candN++; else { slot.cand = c.gesture; slot.candN = 1; }
      if (slot.candN >= (ENTER_FRAMES[c.gesture] || ENTER_FRAMES.default)) { slot.gesture = c.gesture; slot.cand = null; }
    }

    // Palm-centre cursor: does not jump when the fingers change shape
    let px = 0, py = 0;
    for (const i of PALM) { px += lm[i].x; py += lm[i].y; }
    px /= PALM.length; py /= PALM.length;
    const x = slot.f.x.filter(clamp01((1 - px - MARGIN_X) / (1 - 2 * MARGIN_X)), t);
    const y = slot.f.y.filter(clamp01((py - MARGIN_Y) / (1 - 2 * MARGIN_Y)), t);

    // Fingertip point used by the brushes: the index tip, or the spot between thumb and index when pinching
    const tipSrc = slot.gesture === 'pinch'
      ? { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 } : lm[8];
    const tip = {
      x: slot.f.tx.filter(clamp01((1 - tipSrc.x - MARGIN_X) / (1 - 2 * MARGIN_X)), t),
      y: slot.f.ty.filter(clamp01((tipSrc.y - MARGIN_Y) / (1 - 2 * MARGIN_Y)), t),
    };

    // Apparent palm size (image space) → depth cue
    const d2 = (a, b) => Math.hypot((lm[a].x - lm[b].x) * ar, lm[a].y - lm[b].y);
    const palmSize = slot.f.size.filter((d2(0, 5) + d2(0, 17) + d2(5, 17)) / 3, t);

    // Wrist roll: angle of the knuckle line on screen, unwrapped so it is continuous
    const raw = Math.atan2(lm[17].y - lm[5].y, ((1 - lm[17].x) - (1 - lm[5].x)) * ar);
    if (slot.rollPrev !== null) {
      const dr = raw - slot.rollPrev;
      slot.rollUnwrapped += Math.atan2(Math.sin(dr), Math.cos(dr));
    }
    slot.rollPrev = raw;
    const roll = slot.f.roll.filter(slot.rollUnwrapped, t);

    return { x, y, tip, gesture: slot.gesture, ext: slot.ext, palmSize, roll, pinchRatio: c.ri, midRatio: c.rm, lm };
  }

  _draw() {
    const c = this.overlay, ctx = this.ctx;
    if (c.width !== c.clientWidth) { c.width = c.clientWidth; c.height = c.clientHeight; }
    ctx.clearRect(0, 0, c.width, c.height);
    const NAV = '#4fa3ff', SCULPT = '#ff8a1f';
    const draw = (h, color) => {
      if (!h) return;
      const P = (i) => [(1 - h.lm[i].x) * c.width, h.lm[i].y * c.height];
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) { const [x1, y1] = P(a), [x2, y2] = P(b); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
      ctx.stroke();
      // Extended fingertips get a bright dot, curled ones a dim dot
      [8, 12, 16, 20].forEach((tip, k) => {
        const [x, y] = P(tip);
        ctx.beginPath(); ctx.arc(x, y, h.ext[k] ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = h.ext[k] ? '#fff' : 'rgba(255,255,255,.35)'; ctx.fill();
      });
      let cx = 0, cy = 0;
      for (const i of PALM) { const [x, y] = P(i); cx += x; cy += y; }
      ctx.beginPath(); ctx.arc(cx / 5, cy / 5, 6, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill();
    };
    draw(this.state.left, this.swap ? SCULPT : NAV);
    draw(this.state.right, this.swap ? NAV : SCULPT);
  }
}
