## Headless test runner. From game/charge:
##   godot --headless --path . --script res://tests/run_tests.gd
## Replays every JavaScript test vector, checks the level file, and exits 0 only if everything passes.
extends SceneTree

const Board := preload("res://scripts/core/board.gd")

var failures := 0
var checks := 0


func _init() -> void:
	_vectors()
	_levels()
	_rules()
	_music()
	_art()
	print("\n%d checks, %d failures" % [checks, failures])
	quit(1 if failures > 0 else 0)


func _ok(cond: bool, what: String) -> void:
	checks += 1
	if not cond:
		failures += 1
		print("FAIL: ", what)


func _vectors() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://tests/vectors.json"))
	_ok(data != null and data.cases.size() > 0, "vectors.json loads")
	var actions := 0
	for cs in data.cases:
		var g = Board.create(cs.def, int(cs.seed))
		var same: bool = g.digest() == cs.digests[0]
		_ok(same, "%s seed %d: starting board" % [cs.name, cs.seed])
		if not same:
			print("  js:    ", cs.digests[0].left(240), "\n  godot: ", g.digest().left(240))
			continue
		for n in cs.actions.size():
			var a = cs.actions[n]
			var i := int(a.i)
			match a.type:
				"tap": g.move(i)
				"hammer": g.move(i, true)
				"surge": g.surge(i)
				"prism": g.prism(i)
			actions += 1
			var want: String = cs.digests[n + 1]
			if g.digest() != want:
				_ok(false, "%s seed %d: after action %d (%s %d)" % [cs.name, cs.seed, n + 1, a.type, i])
				print("  js:    ", want.left(300), "\n  godot: ", g.digest().left(300))
				break
			checks += 1
	print("replayed %d actions from %d JavaScript games" % [actions, data.cases.size()])


func _levels() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://data/levels.json"))
	_ok(data != null and data.levels.size() == 100, "levels.json has 100 levels")
	for lv in data.levels:
		var g = Board.create(lv, 1)
		_ok(g.state == "play" and g.moves >= 8, "level %d builds" % int(lv.n))


func _rules() -> void:
	# A full orb bursts, charges its neighbours and the board refills.
	var g = Board.create({"colors": 4, "goals": {"1": 99}, "w": 3, "h": 3}, 5)
	for i in 9:
		g.cells[i] = {"k": "orb", "id": 100 + i, "c": 1, "p": 3 if i == 4 else 1, "s": 0, "ice": 0}
	var res = g.move(4)
	_ok(res.chain == 1 and g.got["1"] == 1, "a burst counts toward the goal")
	_ok(g.cells.all(func(c): return c != null), "the board refills after a burst")
	_ok(g.used == 1, "a tap uses a move")
	var h = g.clone()
	h.move(0)
	_ok(g.used == 1 and h.used == 2, "a clone plays on without touching the original")


func _music() -> void:
	# Every zone has its own track, and each track file exists once music is added.
	var M := preload("res://scripts/autoload/music.gd")
	var seen := {}
	for z in 5:
		var t: String = M.track_for_zone(z)
		seen[t] = true
		_ok(ResourceLoader.exists("res://audio/music/%s.ogg" % t), "music for zone %d (%s) exists" % [z, t])
	_ok(seen.size() == 5 and not seen.has("map"), "five different zone tracks, none of them the map track")
	_ok(ResourceLoader.exists("res://audio/music/map.ogg"), "map music exists")


func _art() -> void:
	# The Blender-made models, backdrops and icons the game looks for are all there.
	var scene: PackedScene = load("res://models/pieces.glb")
	_ok(scene != null, "models/pieces.glb loads")
	if scene:
		var root := scene.instantiate()
		var names := {}
		for n in root.find_children("*", "MeshInstance3D", true, false):
			names[String(n.name)] = true
		root.free()
		for want in ["orb", "glyph1", "glyph2", "glyph3", "glyph4", "glyph5", "pip", "ice", "ice2", "stone_a", "stone_b", "stone_c",
				"spark", "smog", "prism", "nova_ring", "tile", "slab", "frame_edge", "frame_corner"]:
			_ok(names.has(want), "model has mesh " + want)
	for z in ["dusk", "aurora", "deep_sea", "ember", "cosmos"]:
		_ok(ResourceLoader.exists("res://art/backdrops/%s.jpg" % z), "backdrop for " + z)
	for k in ["1", "2", "3", "4", "5", "stone", "stone3", "ice", "ice2", "spark", "smog", "holes"]:
		_ok(ResourceLoader.exists("res://art/icons/piece_%s.png" % k), "goal icon " + k)
	for k in ["star", "hammer", "surge", "prism", "chest", "gift", "node_done", "node_open", "node_locked"]:
		_ok(ResourceLoader.exists("res://art/icons/%s.png" % k), "icon " + k)
