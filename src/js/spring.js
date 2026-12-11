// A spring in Apple's terms: dampingRatio (1 = no overshoot) and response
// (seconds; lower = snappier). Re-targeting keeps the current value and
// velocity, so motion can be grabbed and redirected at any moment.

export class Spring {
  constructor(value = 0, { dampingRatio = 1, response = 0.4 } = {}) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.configure({ dampingRatio, response });
  }

  configure({ dampingRatio = this.dampingRatio, response = this.response } = {}) {
    this.dampingRatio = dampingRatio;
    this.response = response;
    this.stiffness = (2 * Math.PI / response) ** 2;
    this.damping = (4 * Math.PI * dampingRatio) / response;
    return this;
  }

  /** Move toward a new target, optionally handing over a release velocity (units/s). */
  to(target, velocity) {
    this.target = target;
    if (velocity !== undefined) this.velocity = velocity;
    return this;
  }

  /** Jump without animation (reduced motion, direct manipulation). */
  set(value) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    return this;
  }

  get settled() {
    return Math.abs(this.value - this.target) < 1e-4 && Math.abs(this.velocity) < 1e-3;
  }

  step(dt) {
    // Fixed sub-steps keep the integration stable for any frame rate.
    let remaining = Math.min(dt, 0.064);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 240);
      const force = -this.stiffness * (this.value - this.target) - this.damping * this.velocity;
      this.velocity += force * h;
      this.value += this.velocity * h;
      remaining -= h;
    }
    if (this.settled) { this.value = this.target; this.velocity = 0; }
    return this.value;
  }
}

/** Apple's momentum projection: where a flick would come to rest. */
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Progressive resistance past a boundary. */
export function rubberband(overshoot, dimension, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Tracks recent pointer samples to estimate release velocity (units per second). */
export class VelocityTracker {
  constructor() { this.samples = []; }
  reset() { this.samples.length = 0; }
  add(value, time = performance.now()) {
    this.samples.push({ value, time });
    while (this.samples.length > 2 && time - this.samples[0].time > 100) this.samples.shift();
  }
  velocity() {
    const s = this.samples;
    if (s.length < 2) return 0;
    const a = s[0], b = s[s.length - 1];
    const dt = (b.time - a.time) / 1000;
    if (dt <= 0 || performance.now() - b.time > 80) return 0; // finger rested before lifting
    return (b.value - a.value) / dt;
  }
}
