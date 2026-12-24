## The 100 levels (data/levels.json, made by charge-core/tools/charge-levels.js) and each zone's look.
extends Node

var levels: Array = []
var zones: Array = []

const PALETTES := [
	{"name": "Dusk", "top": Color("140c38"), "mid": Color("3b1a6b"), "bot": Color("6b2a6e"), "band": Color("ff8a5c"), "tile": Color("2a1760")},
	{"name": "Aurora", "top": Color("051428"), "mid": Color("0c3346"), "bot": Color("17555a"), "band": Color("54f2b4"), "tile": Color("0d2e44")},
	{"name": "Deep Sea", "top": Color("020d1f"), "mid": Color("052a4a"), "bot": Color("0a4a66"), "band": Color("4fc3ff"), "tile": Color("06294a")},
	{"name": "Ember", "top": Color("17060d"), "mid": Color("44121a"), "bot": Color("7a2e1a"), "band": Color("ffb03b"), "tile": Color("3d1018")},
	{"name": "Cosmos", "top": Color("04030c"), "mid": Color("170d38"), "bot": Color("361557"), "band": Color("d07bff"), "tile": Color("1d1240")},
]

## The card shown the first time something new appears.
const CARDS := {
	"stone": ["Stones", "Stones soak up charge. Burst orbs next to a stone twice to break it."],
	"ice": ["Frozen orbs", "Frozen orbs can't be tapped and don't fall. A burst next to one thaws it."],
	"holes": ["New shapes", "Boards now come in different shapes. Orbs fall straight past the gaps."],
	"spark": ["Sparks", "Sparks fall with the orbs. Burst the orbs under them to bring them to the bottom."],
	"stone3": ["Thick stones", "These dark stones take three bursts to break."],
	"ice2": ["Double ice", "Thick ice needs two bursts before the orb inside is free."],
	"smog": ["Smog", "Smog creeps into a neighbouring orb after every move that doesn't clear any. Burst next to it to clear it."],
}

const GOAL_NAMES := {"stone": "stones", "ice": "frozen orbs", "spark": "sparks", "smog": "smog"}


func _ready() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://data/levels.json"))
	if data == null:
		push_error("data/levels.json is missing or broken")
		return
	levels = data.levels
	zones = data.zones


func count() -> int:
	return levels.size()


## Level n, counting from 1.
func get_level(n: int) -> Dictionary:
	return levels[clampi(n, 1, levels.size()) - 1]


func zone_of(n: int) -> int:
	return clampi((n - 1) / 20, 0, PALETTES.size() - 1)


func palette(n: int) -> Dictionary:
	return PALETTES[zone_of(n)]
