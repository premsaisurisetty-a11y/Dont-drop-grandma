import { TUNING as T } from '../config/tuning';
import { crossingGap, moverPose } from '../maps/Movers';
import { CROSSWALK_HALF_WIDTH, ROAD_HALF_WIDTH } from '../maps/Neighborhood';
import { roadAhead } from '../sim/Danger';
import type { Simulation } from '../sim/Simulation';
import { toysClear } from '../maps/Toys';
import { FERRY, PLATFORMS, TRAMP, platformTop } from '../maps/Platforms';
import type { Lesson } from './MachineCoach';
import { MACHINES, beltState, beltTurnsIn, beltVelocity, cannonState, clearToCross, type MachineFamily } from '../maps/Machines';

export interface Hint {
  /** stable id for styling and tests: a tutorial step, or what is wrong */
  id: string;
  html: string;
}

/** First meetings with a hammer, a belt or a water cannon: what to do, at the moment it matters. */
function machineTip(sim: Simulation, Q: string, teaches: (family: MachineFamily) => boolean): Hint | null {
  const z = sim.chairTrack.p.z;
  const zone = sim.machineForces.zoneAt(z, 2.5);
  if (!zone) return null;
  const { family } = MACHINES[zone.kind];
  const h = (html: string): Hint => ({ id: `machine-${family}`, html });
  const t = sim.moverTime;
  // the countdown is a warning, not a lesson: it is there every time
  const turning = sim.machines.belts.find((b) => b.reverse && b.name.startsWith(zone.name));
  const beats = turning ? beltTurnsIn(turning, t, sim.beltScale) : 0;
  if (beats > 0) return h(`It turns round in <b>${Math.ceil(beats)}</b>`);
  if (!teaches(family)) return null;
  if (family === 'belt') {
    const b = sim.machines.belts.find((x) => x.name.startsWith(zone.name))!;
    const { warn } = beltState(b, t, sim.beltScale);
    if (warn > 0) return h('Lamp flashing: it is about to <b>turn round</b>!');
    if (zone.kind === 'beltForward' || (zone.kind === 'beltReverse' && beltVelocity(b, t, sim.beltScale).z < 0)) return h('It carries you along: <b>small steps</b>');
    if (zone.kind === 'beltSplit') return h('Two belts! Keep everyone on <b>one side</b>');
    return h('Walk <b>against</b> the belt!');
  }
  const inside = z < zone.z0 - 1.4;
  if (family === 'hammer') {
    if (inside) return h('<b>Keep going!</b>');
    return h(clearToCross(sim.machines, t, sim.machineScale, zone.x, z, zone.z1) ? '<b>Now!</b> Right behind the hammer' : 'Wait for the hammer to pass!');
  }
  if (sim.machineForces.waterThreat(z, 3, 1.4)) return h(`Brace before the water hits! Hold ${Q}`);
  if (inside) return h('<b>Keep going!</b>');
  const does = (phase: string) => sim.machines.cannons.some((c) => c.name.startsWith(zone.name) && cannonState(c, t, sim.machineScale).phase === phase);
  // a jet may still be running when it is right to set off: say so, or the words contradict the picture
  if (clearToCross(sim.machines, t, sim.machineScale, zone.x, z, zone.z1)) return h(does('spray') ? '<b>Now!</b> It ends before you get there' : '<b>Now!</b> While the water is off');
  return h(does('pressure') ? 'Lamp flashing: <b>wait</b>, it is about to spray' : 'Wait for the water to stop');
}

/** Seesaws, trampolines and moving bridges: what is about to happen, and what helps. */
function platformTip(sim: Simulation, Q: string, teaches: (lesson: Lesson) => boolean): Hint | null {
  const c = sim.chairTrack.p;
  const zone = sim.platforms.zoneAt(c.z, 2.5);
  if (!zone) return null;
  const { family } = PLATFORMS[zone.kind];
  const h = (html: string): Hint => ({ id: `platform-${family}`, html });
  if (sim.platforms.airborne) return h(`Hold ${Q}: keep her level!`);
  const here = sim.platforms.list.filter((r) => r.def.zone === zone.name);
  const on = here.find((r) => platformTop(r.def, r.state.a, c.x, c.z) !== null);
  const s = on?.state;
  // what is about to throw or carry you is said every time, the rest only until you know it
  if (on?.def.type === 'tramp' && s!.phase === TRAMP.charging) return h(`Here we go! Hold ${Q}`);
  if (on?.def.type === 'ferry' && (s!.phase === FERRY.leaving || s!.phase === FERRY.riding)) return h(`Stand still and hold ${Q}`);
  if (!teaches(family)) return null;
  if (family === 'seesaw') {
    if (zone.kind === 'seesawSide') return h('It tips to the heavy side: keep to the <b>middle</b>');
    if (!on || on.def.type !== 'seesaw') return h('Walk on <b>together</b>');
    if (c.z > on.def.z) return h('Up you go, <b>slowly</b>');
    return s!.a > -0.5 * on.def.max ? h('<b>Wait</b> here until it tips over') : h('<b>Now!</b> Walk down');
  }
  if (family === 'trampoline') return here.every((r) => c.z < r.track.p.z - 0.5 || r.state.phase === TRAMP.spent) ? null : h('Everybody onto the <b>middle</b>');
  const ferry = here.find((r) => r.def.type === 'ferry')!;
  if (ferry.state.phase === FERRY.arrived) return h('Off you go, <b>together</b>');
  if (ferry.state.phase !== FERRY.boarding) return h('Wait: the bridge is coming');
  return h(on ? 'Everybody <b>right on board</b>' : '<b>Now!</b> Walk on board');
}

/** The first toy trucks and beach balls: when to go. */
function toyTip(sim: Simulation, touch: boolean, teaches: (lesson: Lesson) => boolean): Hint | null {
  const z = sim.chairTrack.p.z;
  const zone = sim.toys.cues ? sim.toyForces.zoneAt(z, 2.5) : undefined;
  if (!zone || !teaches(zone.what)) return null;
  const h = (html: string): Hint => ({ id: `toy-${zone.what}`, html });
  if (z < zone.wait - 1.2) return h('<b>Keep going!</b> All the way across');
  const clear = (speed?: number) => toysClear(sim.movers.map((m) => m.def), sim.moverTime, sim.toyPace, sim.chairTrack.p.x, z, zone.clear, speed);
  if (clear()) return h(zone.what === 'truck' ? '<b>Now!</b> Right behind the truck' : '<b>Now!</b> Between two rolls');
  if (clear(T.player.sprintSpeed * 0.9)) return h(`<b>Now!</b> Quick${touch ? '' : ': hold <b>SHIFT</b>'}`);
  return h(zone.what === 'truck' ? 'Wait at the line for the toy truck to pass' : 'Wait at the line for the balls to cross');
}

/**
 * The single line at the bottom of the screen: the tutorial's current lesson, otherwise the most
 * urgent problem and what fixes it. Only ever one at a time. Pure (reads sim state, returns text).
 */
export function currentHint(sim: Simulation, touch: boolean, teaches: (family: Lesson) => boolean = () => true): Hint | null {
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
  const back = sim.platforms.leftBehind(me) ? h('back', `Left behind? ${J} into the pond: the ducks bring you over`) : h('back', 'Run back to a handle!');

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
          const p = moverPose(truck.def, sim.moverTime, sim.paceOf(truck.def));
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
  const tip = machineTip(sim, Q, teaches) ?? platformTip(sim, Q, teaches) ?? toyTip(sim, touch, teaches);
  if (tip) return tip;
  const pz = me.body.translation().z;
  if (sim.level.hurdles.some((hz) => Math.abs(pz - (hz + 0.25)) < 2.2)) return h('hurdle', `Baskets! ${J} to jump`);
  if (sim.onSlippery(me.body.translation())) return h('milk', 'Spilled milk: small steps');
  return null;
}
