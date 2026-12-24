## One piece on the 3D board. Same animation state as before (falling, bounce, squash, wiggle,
## flash, hint); the look comes from the Blender meshes and the materials in Look3D.
class_name Piece3D
extends Node3D

var data := {}
var gx := 0.0          # where it is drawn, in cells
var gy := 0.0
var tx := 0.0          # where it is heading
var ty := 0.0
var vy := 0.0
var grow := 1.0        # 0 -> 1 when it appears
var bounce := 0.0
var land := 0.0
var wiggle := 0.0
var flash := 0.0
var hint := false
var charge_shown := 1.0
var face_tilt := 0.55  # radians: the symbol and charge dots lean toward the camera
var ox := 0.0          # board offset, so cell (0, 0) lands in the right place
var oz := 0.0

var body: Node3D
var halo: MeshInstance3D
var _halo_mat: ShaderMaterial
var _mat: ShaderMaterial          # the main material (orb, stone, smog or gem)
var _ice: MeshInstance3D
var _ice_mat: ShaderMaterial
var _pips: Array = []
var _ring: MeshInstance3D
var _spin: Node3D
var _kind := ""
var _t := 0.0
var _away := false


func set_cell(c: Dictionary, x: int, y: int, snap := true) -> void:
	tx = x
	ty = y
	if snap:
		gx = x
		gy = y
		charge_shown = float(c.get("p", 1))
	_t = randf() * 10.0
	refresh(c)


## Rebuild the look when what the piece is changes (kind, colour, special, ice, hits left).
func refresh(c: Dictionary) -> void:
	var key := "%s/%d/%d/%d/%d" % [c.get("k", "orb"), int(c.get("c", 1)), int(c.get("s", 0)), int(c.get("ice", 0)), int(c.get("hp", 2))]
	var same := key == _kind
	data = c.duplicate()
	if same:
		return
	var old_kind := _kind.get_slice("/", 0) + "/" + _kind.get_slice("/", 1) + "/" + _kind.get_slice("/", 2)
	var new_kind := key.get_slice("/", 0) + "/" + key.get_slice("/", 1) + "/" + key.get_slice("/", 2)
	_kind = key
	if body == null or old_kind != new_kind:
		_build()
	else:
		_paint_state()


func _add_mesh(parent: Node3D, mesh_name: String, mat: Material, pos := Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = Look3D.mesh(mesh_name)
	mi.material_override = mat
	mi.position = pos
	parent.add_child(mi)
	return mi


func _build() -> void:
	if body:
		body.queue_free()
	_pips.clear()
	_ring = null
	_ice = null
	_spin = null
	body = Node3D.new()
	add_child(body)
	if halo == null:
		halo = MeshInstance3D.new()
		halo.mesh = Look3D.mesh("quad")
		halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_halo_mat = Look3D.make(Look3D.HALO)
		halo.material_override = _halo_mat
		halo.position = Vector3(0, Look3D.ORB_R, 0)
		halo.scale = Vector3.ONE * 1.7
		add_child(halo)
	var k: String = data.get("k", "orb")
	var seed := float(int(data.get("id", 1)) % 97) * 0.37
	var col: int = clampi(int(data.get("c", 1)), 1, 5)
	_halo_mat.set_shader_parameter("tint", UI.PIECES[col][1])
	match k:
		"orb":
			var s := int(data.get("s", 0))
			var center := Node3D.new()
			center.position = Vector3(0, Look3D.ORB_R, 0)
			body.add_child(center)
			if s == 2:
				_mat = Look3D.make(Look3D.GEM, {"tint": UI.PIECES[col][1], "rainbow": 0.85, "glow": 0.45})
				_spin = Node3D.new()
				center.add_child(_spin)
				var gem := _add_mesh(_spin, "prism", _mat, Vector3(0, -0.42, 0))
				gem.scale = Vector3.ONE * 1.15
				_halo_mat.set_shader_parameter("tint", Color(1, 1, 1))
			else:
				_mat = Look3D.orb_material(col)
				_mat.set_shader_parameter("special", s)
				_add_mesh(center, "orb", _mat)
				var face := Node3D.new()
				face.rotation.x = face_tilt
				center.add_child(face)
				if s == 0:
					var g := _add_mesh(face, "glyph%d" % col, Look3D.shared("glyph"))
					g.rotation.x = -0.12
					for i in 3:
						var th := 0.98
						var ph := (i - 1) * 0.36
						var dir := Vector3(sin(th) * sin(ph), cos(th), sin(th) * cos(ph))
						_pips.append(_add_mesh(face, "pip", Look3D.shared("pip_off"), dir * (Look3D.ORB_R + 0.012)))
				else:
					_ring = _add_mesh(center, "nova_ring", Look3D.shared("nova"))
					_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					_halo_mat.set_shader_parameter("tint", Color(1, 0.92, 0.7))
			if int(data.get("ice", 0)) > 0:
				var thick := int(data.get("ice", 0)) > 1
				_ice_mat = Look3D.make(Look3D.ICE, {"thick": 1.0 if thick else 0.0})
				_ice = _add_mesh(body, "ice2" if thick else "ice", _ice_mat)
				_ice.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				_mat.set_shader_parameter("frozen", 1.0)
		"stone":
			var thick := int(data.get("hp", 2)) > 2 or bool(data.get("thick", false))
			_mat = Look3D.make(Look3D.STONE, {"seed": seed, "thick": 1.0 if thick else 0.0})
			var mi := _add_mesh(body, Look3D.STONES[int(data.get("id", 0)) % 3], _mat)
			mi.rotation.y = seed * 5.0
			mi.scale = Vector3.ONE * (1.08 if thick else 1.0)
		"spark":
			_mat = Look3D.make(Look3D.GEM, {"tint": Color("ffb52e"), "glow": 0.55})
			_spin = Node3D.new()
			_spin.position = Vector3(0, Look3D.ORB_R, 0)
			body.add_child(_spin)
			_add_mesh(_spin, "spark", _mat, Vector3(0, -0.42, 0)).scale = Vector3.ONE * 1.15
			_halo_mat.set_shader_parameter("tint", Color("ffb52e"))
		_:
			_mat = Look3D.make(Look3D.SMOG, {"seed": seed})
			var mi := _add_mesh(body, "smog", _mat)
			mi.rotation.y = seed * 3.0
			mi.scale = Vector3(1.15, 1.0, 1.15)
	_paint_state()


func _paint_state() -> void:
	if data.get("k", "orb") == "stone":
		_mat.set_shader_parameter("hp", float(data.get("hp", 2)))
	if _ice and int(data.get("ice", 0)) == 0:
		_ice.queue_free()
		_ice = null
		_mat.set_shader_parameter("frozen", 0.0)


func moving() -> bool:
	return gy < ty - 0.001 or absf(gx - tx) > 0.001


## Lift off and fade, for sparks that reach the bottom.
func fly_away() -> void:
	_away = true
	var t := create_tween().set_parallel(true)
	t.tween_property(self, "position:y", position.y + 2.2, 0.45).set_ease(Tween.EASE_OUT)
	t.tween_property(self, "scale", Vector3.ONE * 0.2, 0.45).set_ease(Tween.EASE_IN)
	t.chain().tween_callback(queue_free)


## Advance animations. The second argument is unused (it was the 2D cell size).
func step(dt: float, _cs := 0.0) -> void:
	_t += dt
	if gy < ty:
		vy += 52.0 * dt
		gy += vy * dt
		if gy >= ty:
			gy = ty
			vy = 0.0
			land = 1.0
	else:
		gy = ty
		vy = 0.0
	gx = move_toward(gx, tx, dt * 12.0)
	bounce = maxf(0.0, bounce - dt * 4.0)
	land = maxf(0.0, land - dt * 5.0)
	wiggle = maxf(0.0, wiggle - dt)
	flash = maxf(0.0, flash - dt * 5.0)
	grow = minf(1.0, grow + dt * 4.0)
	charge_shown = move_toward(charge_shown, float(data.get("p", 1)), dt * 8.0)
	if _away:
		return

	# Pieces still above the board come in over the far edge: hidden until they reach it.
	var enter := clampf(gy + 1.0, 0.0, 1.0)
	position = Vector3(gx + ox + sin(wiggle * 40.0) * wiggle * 0.12, (1.0 - enter) * 0.6, gy + oz)
	var k := grow * enter * (1.0 + sin(bounce * PI) * 0.18)
	if hint:
		k *= 1.0 + 0.07 * sin(_t * 7.0)
	body.scale = Vector3(k * (1.0 + land * 0.16), k * (1.0 - land * 0.2), k * (1.0 + land * 0.16))
	visible = k > 0.01

	var full: bool = data.get("k", "orb") == "orb" and int(data.get("p", 1)) == 3 and int(data.get("ice", 0)) == 0
	var glow := 0.0
	if int(data.get("s", 0)) > 0:
		glow = 0.85
	elif full:
		glow = 0.5 + 0.3 * sin(_t * 7.0)
	if hint:
		glow = maxf(glow, 0.7 + 0.3 * sin(_t * 7.0))
	if data.get("k", "orb") == "spark":
		glow = 0.45 + 0.1 * sin(_t * 4.0)
	if _mat:
		_mat.set_shader_parameter("flash", flash)
		if data.get("k", "orb") == "orb" and int(data.get("s", 0)) != 2:
			_mat.set_shader_parameter("charge", charge_shown)
			_mat.set_shader_parameter("glow", glow)
	if _ice_mat:
		_ice_mat.set_shader_parameter("flash", flash)
	_halo_mat.set_shader_parameter("strength", glow * 0.9 + flash * 0.6)
	halo.scale = Vector3.ONE * (1.7 * k)
	for i in _pips.size():
		var lit := clampf(charge_shown - i, 0.0, 1.0) > 0.5
		_pips[i].material_override = Look3D.shared("pip_on" if lit else "pip_off")
	if _ring:
		_ring.rotation = Vector3(0.5 + 0.2 * sin(_t * 1.3), _t * 2.4, 0.0)
	if _spin:
		_spin.rotation.y = _t * 1.6
		_spin.position.y = Look3D.ORB_R + 0.04 * sin(_t * 2.2) if data.get("k", "orb") == "spark" else _spin.position.y
