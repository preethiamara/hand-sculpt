// Pure gesture classifier. Works on MediaPipe *world* landmarks (3D, metres, hand-centred),
// so it is not fooled by fingers pointing toward the camera the way 2D image landmarks are.
//
// Gestures:  pinch · mpinch (thumb+middle) · fist · point · peace · rock (🤘) · pinky (🤙) · three · open · relaxed

export const PINCH_ON = 0.32, PINCH_OFF = 0.46;
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]]; // [mcp, pip, tip] for index..pinky
const EXT_COS = 0.6;  // finger counts as straight when its bend is under ~53°
const CURL_COS = 0.2; // ...and as curled when its bend is over ~78° (in between: keep the previous state)

const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dist = (a, b) => len(sub(a, b));

export function fingerStates(W, prev = [true, true, true, true]) {
  return FINGERS.map(([m, p, t], k) => {
    const a = sub(W[p], W[m]), b = sub(W[t], W[p]);
    const c = dot(a, b) / (len(a) * len(b) || 1);
    // Folded: the fingertip has come back toward the wrist past its middle joint.
    const folded = dist(W[t], W[0]) < dist(W[p], W[0]) * 1.08;
    if (c > EXT_COS && !folded) return true;
    if (c < CURL_COS || folded) return false;
    // Half-bent: lean on how far the tip reaches out from the knuckle rather than the old state,
    // so a lazily tucked ring/pinky still counts as down for ✌️ and ☝️.
    const reach = dist(W[t], W[m]) / (dist(W[p], W[m]) + dist(W[t], W[p]) || 1);
    if (reach > 0.9) return true;
    if (reach < 0.8) return false;
    return prev[k];
  });
}

// W: world landmarks (3D) for finger shapes. img + ar: image landmarks and aspect ratio for the pinch gap,
// because MediaPipe's 2D fingertips are more precise than its 3D ones when two tips touch.
export function classify(W, prev = { gesture: 'relaxed', ext: [true, true, true, true] }, img = W, ar = 1) {
  const d = (a, b) => dist(W[a], W[b]);
  const d2 = (a, b) => Math.hypot((img[a].x - img[b].x) * ar, img[a].y - img[b].y);
  const palm = d(0, 9) || 1e-3, palm2 = d2(0, 9) || 1e-3;
  const ri = Math.min(d(4, 8) / palm, d2(4, 8) / palm2);   // thumb–index gap (smaller of 3D and 2D)
  const rm = Math.min(d(4, 12) / palm, d2(4, 12) / palm2); // thumb–middle gap
  const ext = fingerStates(W, prev.ext);
  const allCurled = !ext[0] && !ext[1] && !ext[2] && !ext[3];
  // A fist can bring the thumb tip next to a folded finger: don't call that a pinch.
  const fistLike = allCurled && d(8, 0) < d(5, 0) * 0.85;
  // Pointing rests the thumb on the folded middle finger: a folded middle finger is never a middle pinch.
  const middleFolded = d(12, 0) < d(9, 0) * 0.85;
  const indexAway = d(4, 8) / palm > 0.5;

  let gesture;
  if (ri < (prev.gesture === 'pinch' ? PINCH_OFF : PINCH_ON) && !fistLike) gesture = 'pinch';
  else if (rm < (prev.gesture === 'mpinch' ? PINCH_OFF : PINCH_ON) && indexAway && !middleFolded) gesture = 'mpinch';
  else {
    const [i, m, r, p] = ext;
    if (!i && !m && !r && !p) gesture = 'fist';
    else if (i && !m && !r && !p) gesture = 'point';
    else if (i && m && !r && !p) gesture = 'peace';
    else if (i && !m && !r && p) gesture = 'rock';
    else if (!i && !m && !r && p) gesture = 'pinky'; // 🤙 only the little finger up (thumb can be out)
    else if (i && m && r && !p) gesture = 'three';
    else if (i && m && r && p) gesture = 'open';
    else gesture = 'relaxed';
  }
  return { gesture, ext, ri, rm };
}

export const GESTURE_LABEL = {
  open: '✋ open', relaxed: '🖐 relaxed', pinch: '🤏 pinch', mpinch: '👌 thumb+middle',
  fist: '✊ fist', point: '☝️ point', peace: '✌️ two fingers', rock: '🤘 rock', pinky: '🤙 pinky', three: '3 fingers',
};
