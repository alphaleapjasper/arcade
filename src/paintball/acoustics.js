// Distances are in arena metres. Yaw zero faces -Z, and positive yaw turns left.
const unit = x => Math.min(1, Math.max(0, x));
function smooth(t) {
  t = unit(t);
  return t*t*(3 - 2*t);
}

export function environment(x, z) {
  const hall = smooth((-x - 8) / 9);
  const dock = smooth((x - 8) / 9);
  // Both open-ended shipping containers have a low steel roof.
  const container = smooth(2.1 - Math.abs(x - Math.sign(z)*6)) * smooth((3.95 - Math.abs(Math.abs(z) - 8.75)) * 1.5);
  return { hall, dock, yard: 1 - hall - dock, container };
}

export function direction(dx, dz, yaw) {
  const d = Math.max(.1, Math.hypot(dx, dz));
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { pan: (dx*c - dz*s)/d, behind: unit((dx*s + dz*c)/d) };
}

// A ray only for sounds that are close enough to be audible. Distinct cutoffs
// for the acoustic shadow of the listener's head and for a wall between players.
export function localize(match, e, reach) {
  const p = match.soldiers[0];
  const [x, y, z] = match.eyePos(p);
  const dx = e.x - x, dz = e.z - z;
  const distance = Math.hypot(dx, e.y - y, dz);
  if (distance >= reach) return null;
  const { pan, behind } = direction(dx, dz, p.yaw);
  const blocked = distance > 1.1 && !match.hasLineOfSight(x, y, z, e.x, e.y, e.z);
  const direct = 1 / (1 + (distance / (reach * .19)) ** 1.65);
  return {
    distance, delay: distance / 343,
    level: direct * smooth((1 - distance / reach)*3) * (blocked ? .4 : 1),
    pan: pan * (blocked ? .58 : .9),
    cutoff: (blocked ? 1350 : 18500 / (1 + distance*.038)) * (1 - .45*behind),
  };
}

// Short stereo early reflections plus diffuse late energy. The two returns
// are built once, then mixed continuously as the listener crosses a doorway.
export function roomImpulse(ctx, seconds, taps) {
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(2, Math.ceil(sr*seconds), sr);
  for (let side = 0; side < 2; side++) {
    const channel = buffer.getChannelData(side);
    let noise = 0, energy = 0;
    for (let i = Math.floor(.026*sr); i < channel.length; i++) {
      noise = noise * .58 + (Math.random() - .5);
      channel[i] = noise * Math.exp(-6.8*i/channel.length);
      energy += channel[i] ** 2;
    }
    const scale = .82 / Math.sqrt(energy);
    for (let i = 0; i < channel.length; i++) channel[i] *= scale;
    for (const [left, right, level] of taps) channel[Math.round(sr * (side ? right : left))] += level;
  }
  return buffer;
}
