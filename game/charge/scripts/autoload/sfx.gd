## Sound effects. Loads audio/<name>.ogg (made with ElevenLabs; see audio/SOURCES.md) and falls back
## to a small tone made in code when a file is missing, so the game is never silent.
extends Node

const NAMES := ["pop", "charge", "nova", "prism", "stone_hit", "stone_break", "ice_crack", "ice_break", "spark",
	"smog_clear", "smog_spread", "special", "win", "lose", "click", "star", "chest", "hammer"]
const PENTATONIC := [0, 2, 4, 7, 9]
const VOLUME := {"pop": -4.0, "charge": -8.0, "click": -10.0, "smog_spread": -6.0, "win": -3.0, "lose": -5.0}

var streams := {}
var players: Array = []
var _next := 0


func _ready() -> void:
	for n in NAMES:
		var path := "res://audio/%s.ogg" % n
		streams[n] = load(path) if ResourceLoader.exists(path) else _synth(n)
	for i in 14:
		var p := AudioStreamPlayer.new()
		p.bus = "Master"
		add_child(p)
		players.append(p)


const DUCK := {"win": 3.0, "lose": 2.5, "chest": 2.0}


func play(name: String, pitch := 1.0, volume_db := 0.0) -> void:
	if not Save.data.sound or not streams.has(name):
		return
	if DUCK.has(name):
		Music.duck(DUCK[name])
	var p: AudioStreamPlayer = players[_next]
	_next = (_next + 1) % players.size()
	p.stream = streams[name]
	p.pitch_scale = clampf(pitch, 0.25, 4.0)
	p.volume_db = VOLUME.get(name, 0.0) + volume_db
	p.play()


## A pop whose note climbs a five-note scale with each link of a chain.
func pop(step: int) -> void:
	var s := mini(step, 14)
	var semis: int = PENTATONIC[s % 5] + 12 * (s / 5)
	play("pop", pow(2.0, semis / 12.0) * 0.9)


# ---- Fallback tones, used only when a sound file is missing ----
const RATE := 22050
const RECIPES := {
	"pop": [[660.0, 0.12, "tri", 0.6]], "charge": [[700.0, 0.07, "sq", 1.3]], "nova": [[300.0, 0.35, "saw", 3.0]],
	"prism": [[880.0, 0.25, "sin", 1.0], [1320.0, 0.25, "sin", 1.0]], "stone_hit": [[160.0, 0.08, "noise", 1.0]],
	"stone_break": [[120.0, 0.25, "noise", 1.0]], "ice_crack": [[2400.0, 0.06, "noise", 1.0]], "ice_break": [[3000.0, 0.2, "noise", 1.0]],
	"spark": [[990.0, 0.15, "sin", 1.5], [1480.0, 0.2, "sin", 1.0]], "smog_clear": [[400.0, 0.2, "noise", 1.0]],
	"smog_spread": [[110.0, 0.2, "tri", 0.7]], "special": [[523.0, 0.08, "tri", 1.0], [659.0, 0.08, "tri", 1.0], [784.0, 0.2, "tri", 1.0]],
	"win": [[523.0, 0.12, "tri", 1.0], [659.0, 0.12, "tri", 1.0], [784.0, 0.12, "tri", 1.0], [1046.0, 0.4, "tri", 1.0]],
	"lose": [[392.0, 0.2, "tri", 1.0], [330.0, 0.2, "tri", 1.0], [262.0, 0.45, "tri", 1.0]], "click": [[880.0, 0.04, "sin", 1.0]],
	"star": [[1568.0, 0.25, "sin", 1.0]], "chest": [[523.0, 0.1, "sin", 1.0], [784.0, 0.1, "sin", 1.0], [1046.0, 0.3, "sin", 1.0]],
	"hammer": [[90.0, 0.18, "noise", 0.5]],
}


func _synth(name: String) -> AudioStreamWAV:
	var notes: Array = RECIPES.get(name, [[440.0, 0.1, "sin", 1.0]])
	var buf := PackedByteArray()
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(name)
	for note in notes:
		var f0: float = note[0]
		var dur: float = note[1]
		var n := int(dur * RATE)
		var phase := 0.0
		for i in n:
			var t := float(i) / n
			var f := f0 * lerpf(1.0, note[3], t)
			phase += f / RATE
			var x := 0.0
			match note[2]:
				"sin": x = sin(phase * TAU)
				"tri": x = 2.0 * absf(2.0 * fposmod(phase, 1.0) - 1.0) - 1.0
				"sq": x = 1.0 if fposmod(phase, 1.0) < 0.5 else -1.0
				"saw": x = 2.0 * fposmod(phase, 1.0) - 1.0
				"noise": x = rng.randf_range(-1.0, 1.0) * (1.0 - t)
			var env := minf(1.0, t * 40.0) * pow(1.0 - t, 2.0)
			var v := int(clampf(x * env * 0.5, -1.0, 1.0) * 32767.0)
			buf.append(v & 0xFF)
			buf.append((v >> 8) & 0xFF)
	var s := AudioStreamWAV.new()
	s.format = AudioStreamWAV.FORMAT_16_BITS
	s.mix_rate = RATE
	s.stereo = false
	s.data = buf
	return s
