/**
 * Netlib game ID. Poki's docs allow "any random UUID for development/testing";
 * replace this with your Poki game ID (from your game page on Poki for Developers) before release.
 */
export const NETLIB_GAME_ID = '3bbe026e-8dd6-45d6-b2a8-de81d0ff9504';

export const NET = {
  snapshotEveryTicks: 3, // 60 Hz sim → 20 Hz snapshots
  inputEveryTicks: 2, // look at the keys 30 times a second…
  inputRepeats: 3, // …send a change this many times (one may get lost)…
  inputAgainTicks: 6, // …and otherwise only 10 times a second, to say "still the same"
  interpDelay: 0.1, // clients render 100 ms in the past for smooth interpolation
  maxPlayers: 4,
  inputTimeoutTicks: 30, // no word from a player for 0.5 s: stop acting on what they last pressed
  stallAfter: 1.5, // seconds without a snapshot before a guest is told the connection is struggling
};
