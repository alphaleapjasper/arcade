## Charge's give-aways, kept apart from the screens so the tests can check them headless.
## Same rules as the web build's arcade/src/charge/economy.js; change both together.

## The free top-up on a loss: one extra move, only when the goals are within TOPUP_NEED. It used to
## be +3 on any loss, which turned about a third of lost tries into wins: casual play then won about
## 81% of tries against levels tuned for 69%. Most losses miss by 1 or 2, so only a smaller top-up
## brings it back (to about 75%).
const TOPUP := 1
const TOPUP_NEED := 3

## Every 3rd win in a row gives a hammer, if that win earned a new star. Replays of levels already
## starred still keep the streak going, but no longer pay out.
const STREAK_EVERY := 3


static func offers_topup(need: int, used: bool) -> bool:
	return not used and need > 0 and need <= TOPUP_NEED


static func streak_hammer(streak: int, stars_gained: int) -> bool:
	return streak % STREAK_EVERY == 0 and stars_gained > 0
