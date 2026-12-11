// Turns MediaPipe pose landmarks into a jump / duck signal a small child can
// actually trigger. Kept out of main.js so the decision logic can be checked
// with synthetic landmark streams instead of a live camera.
//
// The old inline version in main.js compared raw landmark y values against a
// baseline that followed the body at 0.06 per frame. Standing close to the
// camera made the shoulder-to-hip distance small, so ordinary head bobbing was
// divided by a tiny torso and read as a duck, while the chasing baseline pulled
// the reference up with every jump, so a real jump never counted as a rise.
// The result was a label flickering between "up" and "down" and no real action.

const JUMP_RISE = 0.16;    // shoulder rise, in torso heights
const DUCK_DROP = 0.09;    // body drop, in torso heights
const CONFIRM_FRAMES = 2;  // frames in a row before an action counts
const SMOOTH = 0.45;       // landmark smoothing per frame
const CALM_BAND = 0.11;    // baseline only follows the body inside this band
const CALM_RATE = 0.035;   // and only this fast
const REFRACTORY_MS = 380; // no baseline drift right after an action
const FRAMING_JUMP = 0.3;  // torso size change that means "the child moved"
const PEAK_HOLD_MS = 700;  // how long a peak rise or drop stays valid
const RELIABLE_VIS = 0.4;  // below this the body is not being tracked well

const vis = (lms, i) => {
  const p = lms[i];
  return p && typeof p.visibility === 'number' ? p.visibility : 1;
};

export function createPoseTracker() {
  let base = null;      // { sh, nose, hip, torso } reference pose
  let ready = false;
  let sSh = 0, sNose = 0, sHip = 0, sAnkle = 0;
  let prev = 'stand';
  let lastJumpAt = 0, lastDuckAt = 0, lastActionAt = 0;
  let jumpFrames = 0, duckFrames = 0;
  let peakRise = 0, peakDrop = 0, peakAt = 0;

  function reset() {
    base = null;
    ready = false;
    prev = 'stand';
    lastJumpAt = 0;
    lastDuckAt = 0;
    lastActionAt = 0;
    jumpFrames = 0;
    duckFrames = 0;
    peakRise = 0;
    peakDrop = 0;
    peakAt = 0;
  }

  function step(lms, now) {
    if (!lms || lms.length < 25 || !lms[0] || !lms[11] || !lms[12] || !lms[23] || !lms[24]) return null;

    const sh = (lms[11].y + lms[12].y) / 2;
    const hip = (lms[23].y + lms[24].y) / 2;
    const nose = lms[0].y;
    const hasAnkle = !!(lms[27] && lms[28]);
    const ankle = hasAnkle ? (lms[27].y + lms[28].y) / 2 : 1.4;

    if (!ready) { sSh = sh; sNose = nose; sHip = hip; sAnkle = ankle; ready = true; }
    else {
      sSh += (sh - sSh) * SMOOTH;
      sNose += (nose - sNose) * SMOOTH;
      sHip += (hip - sHip) * SMOOTH;
      sAnkle += (ankle - sAnkle) * SMOOTH;
    }

    const torso = Math.max(0.06, sHip - sSh);
    const bodyVis = Math.min(vis(lms, 11), vis(lms, 12), vis(lms, 23), vis(lms, 24));
    const legVis = Math.min(vis(lms, 27), vis(lms, 28));

    // can the camera actually see the whole child? feet below the frame, hips
    // off the bottom or shoulders missing all mean "step back"
    let framing = 'good';
    if (sAnkle > 1.01 || sHip > 0.98 || (hasAnkle && legVis < 0.35)) framing = 'close';
    if (bodyVis < 0.4) framing = framing === 'close' ? 'close' : 'partial';

    if (!base) {
      base = { sh: sSh, nose: sNose, hip: sHip, torso };
    } else if (Math.abs(torso - base.torso) / Math.max(0.02, base.torso) > FRAMING_JUMP) {
      // the child stepped back or came closer: start the reference again
      base = { sh: sSh, nose: sNose, hip: sHip, torso };
    }

    // a jump lifts the shoulders and the head, and on a phone one of the two is
    // often noisy, so take whichever moved more: a real jump clears the bar on
    // at least one of them
    const rise = Math.max((base.sh - sSh) / torso, (base.nose - sNose) / torso);
    // ducking drops the head and the shoulders, same reasoning
    const drop = Math.max((sNose - base.nose) / torso, (sSh - base.sh) / torso);

    // the peak of the last PEAK_HOLD_MS, so one clean frame of a real jump is
    // enough and the action never has to be held
    if (rise > peakRise) { peakRise = rise; peakAt = now; }
    if (drop > peakDrop) { peakDrop = drop; peakAt = now; }
    if (now - peakAt > PEAK_HOLD_MS) {
      peakRise = Math.max(0, peakRise - 0.03);
      peakDrop = Math.max(0, peakDrop - 0.03);
    }

    if (rise > JUMP_RISE) jumpFrames++; else jumpFrames = 0;
    if (drop > DUCK_DROP) duckFrames++; else duckFrames = 0;

    let action = 'stand';
    if (jumpFrames >= CONFIRM_FRAMES) action = 'jump';
    else if (duckFrames >= CONFIRM_FRAMES) action = 'duck';

    if (action === 'jump' && prev !== 'jump') { lastJumpAt = now; lastActionAt = now; }
    if (action === 'duck' && prev !== 'duck') { lastDuckAt = now; lastActionAt = now; }
    prev = action;

    // let the reference drift with the child, but slowly, and never while an
    // action is in progress or just finished
    if (Math.abs(rise) < CALM_BAND && Math.abs(drop) < CALM_BAND && now - lastActionAt > REFRACTORY_MS) {
      base.sh += (sSh - base.sh) * CALM_RATE;
      base.nose += (sNose - base.nose) * CALM_RATE;
      base.hip += (sHip - base.hip) * CALM_RATE;
      base.torso += (torso - base.torso) * CALM_RATE;
    }

    return {
      visible: true,
      action,
      jumpAmt: rise,
      duckAmt: drop,
      rise,
      drop,
      peakRise,
      peakDrop,
      // was the body tracked well enough on this frame to believe it?
      reliable: bodyVis >= RELIABLE_VIS && torso >= 0.045,
      lastJumpAt,
      lastDuckAt,
      at: now,
      framing,
      confidence: bodyVis,
      torso,
      y: sSh
    };
  }

  return { step, reset };
}
