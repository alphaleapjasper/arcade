// Charge's give-aways, kept apart from the page so the tests can check them without a browser.

// The free top-up on a loss: one extra move, only when the goals are within TOPUP_NEED. It used to
// be +3 on any loss, which turned about a third of lost tries into wins: casual play then won about
// 81% of tries against levels tuned for 69%. Most losses miss by 1 or 2, so only a smaller top-up
// brings it back (to about 75%).
export const TOPUP = 1;
export const TOPUP_NEED = 3;
export const offersTopup = (need, used) => !used && need > 0 && need <= TOPUP_NEED;

// Every 3rd win in a row gives a hammer, if that win earned a new star. Replays of levels you've
// already starred still keep the streak going, but no longer pay out: replaying level 1 gave a
// hammer every 3 taps of Play.
export const STREAK_EVERY = 3;
export const streakHammer = (streak, starsGained) => streak % STREAK_EVERY === 0 && starsGained > 0;
