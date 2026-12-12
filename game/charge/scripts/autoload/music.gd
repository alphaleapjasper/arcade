## Background music: one looping track for the map and one per zone, crossfading when it changes.
## Made with ElevenLabs Music; see audio/SOURCES.md. A missing file simply means silence.
extends Node

const TRACKS := ["map", "dusk", "aurora", "deep_sea", "ember", "cosmos"]
const VOLUME_DB := -9.0
const FADE := 1.2

var streams := {}
var players: Array = []
var current := ""
var _active := 0
var _duck := 0.0       # seconds left of ducking under a jingle


func _ready() -> void:
	for name in TRACKS:
		var path := "res://audio/music/%s.ogg" % name
		if ResourceLoader.exists(path):
			var s = load(path)
			if s is AudioStreamOggVorbis:
				s.loop = true
			streams[name] = s
	for i in 2:
		var p := AudioStreamPlayer.new()
		p.volume_db = -80.0
		add_child(p)
		players.append(p)


## The track for a zone index (0-4).
static func track_for_zone(zone: int) -> String:
	return TRACKS[clampi(zone, 0, TRACKS.size() - 2) + 1]


func play_for_map() -> void:
	play("map")


func play_for_level(n: int) -> void:
	play(track_for_zone(get_node("/root/Levels").zone_of(n)))


func play(name: String) -> void:
	if name == current:
		_apply_enabled()
		return
	current = name
	var old: AudioStreamPlayer = players[_active]
	_active = 1 - _active
	var nxt: AudioStreamPlayer = players[_active]
	var t := create_tween().set_parallel(true)
	t.tween_property(old, "volume_db", -80.0, FADE)
	t.chain().tween_callback(old.stop)
	if streams.has(name) and enabled():
		nxt.stream = streams[name]
		nxt.volume_db = -40.0
		nxt.play()
		create_tween().tween_property(nxt, "volume_db", _target(), FADE)


## Lower the music for a moment, under the win, lose and chest jingles.
func duck(seconds: float) -> void:
	_duck = maxf(_duck, seconds)


func enabled() -> bool:
	return bool(get_node("/root/Save").data.get("music", true))


## Call after the Music setting changes.
func _apply_enabled() -> void:
	var p: AudioStreamPlayer = players[_active]
	if not enabled():
		p.stop()
	elif not p.playing and streams.has(current):
		p.stream = streams[current]
		p.volume_db = -40.0
		p.play()
		create_tween().tween_property(p, "volume_db", _target(), FADE)


func set_enabled(on: bool) -> void:
	var save = get_node("/root/Save")
	save.data.music = on
	save.write()
	_apply_enabled()


func _target() -> float:
	return VOLUME_DB - (14.0 if _duck > 0.0 else 0.0)


func _process(dt: float) -> void:
	if _duck <= 0.0:
		return
	_duck -= dt
	var p: AudioStreamPlayer = players[_active]
	if p.playing:
		p.volume_db = move_toward(p.volume_db, _target(), dt * 60.0)


func _exit_tree() -> void:
	for p in players:
		p.stop()
		p.stream = null
	streams.clear()
