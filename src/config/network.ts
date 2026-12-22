/**
 * Netlib game ID. Poki's docs allow "any random UUID for development/testing";
 * replace this with your Poki game ID (from your game page on Poki for Developers) before release.
 */
export const NETLIB_GAME_ID = '3bbe026e-8dd6-45d6-b2a8-de81d0ff9504';

export const NET = {
  snapshotEveryTicks: 3, // 60 Hz sim → 20 Hz snapshots
  inputEveryTicks: 2, // 30 Hz inputs
  interpDelay: 0.1, // clients render 100 ms in the past for smooth interpolation
  maxPlayers: 4,
};
