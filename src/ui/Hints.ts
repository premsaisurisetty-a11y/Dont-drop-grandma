import { TUNING as T } from '../config/tuning';
import { crossingGap, moverPose } from '../maps/Movers';
import { CROSSWALK_HALF_WIDTH, ROAD_HALF_WIDTH } from '../maps/Neighborhood';
import { roadAhead } from '../sim/Danger';
import type { Simulation } from '../sim/Simulation';

export interface Hint {
  /** stable id for styling and tests: a tutorial step, or what is wrong */
  id: string;
  html: string;
}

/**
 * The single line at the bottom of the screen: the tutorial's current lesson, otherwise the most
 * urgent problem and what fixes it. Only ever one at a time. Pure (reads sim state, returns text).
 */
export function currentHint(sim: Simulation, touch: boolean): Hint | null {
  if (sim.phase !== 'playing') return null;
  const me = sim.human;
  const E = touch ? '<b>GRAB</b>' : '<b>E</b>';
  const Q = touch ? '<b>STEADY</b>' : '<b>Q</b>';
  const J = touch ? '<b>JUMP</b>' : '<b>SPACE</b>';
  const move = touch ? '<b>joystick</b>' : '<b>W A S D</b>';
  const together = sim.carriers().length >= Math.min(2, sim.players.length);
  const h = (id: string, html: string): Hint => ({ id, html });

  // knocked away from the chair? the button only works beside a handle, so say to walk first
  const p = me.body.translation();
  const far = !me.handle && T.chair.handles.every((q) => {
    const w = sim.handleWorld(q.id);
    return Math.hypot(w.x - p.x, w.z - p.z) > T.player.grabRange + T.player.reach;
  });
  const back = h('back', 'Run back to a handle!');

  const t = sim.tutorial;
  if (t) {
    if (sim.grandma.emergency) return h('catch', `She’s slipping! Hold ${Q} until she sits back`);
    if (t.step === 'approach') return h('approach', touch ? `Push the ${move} to walk to the arrow` : `Walk to the arrow with ${move}`);
    if (far) return back;
    if (!me.handle) return h('grab', touch ? `Tap ${E} to take the handle` : `Press ${E} to take the handle`);
    if (!together) return h('team', 'Your teammate is grabbing on…');
    switch (t.step) {
      case 'team':
        return h('team', touch ? 'Push <b>forward</b> — you carry her together' : 'Hold <b>W</b> — you carry her together');
      case 'turn':
        return h('turn', `Turn round the ${sim.course === 'story' ? 'sofa' : 'planter'}: ${touch ? 'steer with the <b>joystick</b>' : 'steer with <b>A</b> and <b>D</b>'}`);
      case 'steady':
        return h('steady', `Hold ${Q} to steady the chair`);
      case 'obstacle': {
        const z = sim.chairTrack.p.z;
        if (z > t.marks.obstacleZ + 5) return h('obstacle', 'Keep going: there’s a toy truck ahead');
        if (z < t.marks.obstacleZ - 1.5) return h('obstacle', '<b>Keep going!</b> All the way across');
        const truck = sim.movers.find((m) => m.def.model === 'truck');
        if (truck) {
          const p = moverPose(truck.def, sim.moverTime, sim.trafficScale);
          if (Math.abs(p.p.x) > 1.6 && Math.sign(p.p.x) === Math.sign(p.v.x)) return h('obstacle', '<b>Now!</b> Walk across behind the truck');
        }
        return h('obstacle', 'Toy truck: <b>wait</b> for it to roll past');
      }
      default:
        return h('catch', 'Lovely carrying. Keep her level…');
    }
  }

  if (sim.grandma.emergency) return me.handle ? h('emergency', `Hold ${Q} and stand still!`) : far ? back : h('emergency', `Get back on a handle: ${E}`);
  if (far) return back;
  if (!me.handle) return me.regrabLock > 0 ? null : h('grab', touch ? `Tap ${E} at a glowing handle` : `Press ${E} at a glowing handle`);
  if (!together) return h('waiting', 'Waiting for your teammates to grab…');
  if (me.grip < T.feedback.lowGrip) return h('lowGrip', me.input.sprint ? 'Your grip is going! <b>Stop sprinting</b>' : `Your grip is going! Slow down, hold ${Q}`);
  if (sim.tiltDeg > 14 || sim.grandma.slip > 0.45) return h('tilt', `She’s tipping! Hold ${Q}`);
  const weak = sim.players.find((p) => p !== me && p.handle && p.grip < T.feedback.lowGrip);
  if (weak) return h('teamGrip', `${weak.name} is losing grip — <b>slow down</b>`);

  const z = sim.chairTrack.p.z;
  const road = roadAhead(sim);
  if (road) {
    if (z < road.z + ROAD_HALF_WIDTH) return h('road', 'Keep moving across the road');
    if (Math.abs(sim.chairTrack.p.x) > CROSSWALK_HALF_WIDTH) return h('road', 'Line up on the marked crossing');
    if (crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds) return h('road', '<b>Gap in traffic</b> · Cross together');
    return h('road', '<b>Traffic</b> · Wait behind the line');
  }
  const pz = me.body.translation().z;
  if (sim.level.hurdles.some((hz) => Math.abs(pz - (hz + 0.25)) < 2.2)) return h('hurdle', `Baskets! ${J} to jump`);
  if (sim.onSlippery(me.body.translation())) return h('milk', 'Spilled milk: small steps');
  return null;
}
