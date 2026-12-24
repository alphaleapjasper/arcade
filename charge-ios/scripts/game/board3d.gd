## The 3D board: tiles and body from the Blender meshes, the lights, and a camera that frames the
## whole board inside the space it is given. Renders in its own SubViewport at the screen's real
## resolution, with a transparent background so the zone backdrop shows around it.
class_name Board3D
extends Control

const PITCH := 56.0            # degrees the camera looks down from the horizontal
const FOV := 30.0

var g: ChargeBoard
var sv: SubViewport
var view: TextureRect
var cam: Camera3D
var world: Node3D
var pieces: Node3D
var ox := 0.0                  # world x of cell column 0
var oz := 0.0                  # world z of cell row 0
var face_tilt := deg_to_rad(90.0 - PITCH) * 0.9
var px_scale := 1.0            # SubViewport pixels per control unit
var _target := Vector3.ZERO
var fitted := false            # the camera has been framed at least once
var _shards: Array = []        # flying bits of burst orbs: {node, v, t, life}
var _shard_mats := {}


func setup(board: ChargeBoard, tile: Color, band := Color("ff8a5c")) -> void:
	g = board
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	sv = SubViewport.new()
	sv.transparent_bg = true
	sv.own_world_3d = true
	sv.msaa_3d = Viewport.MSAA_4X
	sv.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	sv.size = Vector2i(64, 64)
	add_child(sv)
	view = TextureRect.new()
	view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	view.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	view.stretch_mode = TextureRect.STRETCH_SCALE
	view.texture = sv.get_texture()
	# The 3D render comes out premultiplied (soft edges and glows), so draw it that way.
	var cm := CanvasItemMaterial.new()
	cm.blend_mode = CanvasItemMaterial.BLEND_MODE_PREMULT_ALPHA
	view.material = cm
	add_child(view)

	world = Node3D.new()
	sv.add_child(world)
	cam = Camera3D.new()
	cam.fov = FOV
	cam.near = 0.5
	cam.far = 80.0
	world.add_child(cam)
	_lights(tile, band)
	ox = -(g.w - 1) / 2.0
	oz = -(g.h - 1) / 2.0
	_body(tile)
	pieces = Node3D.new()
	world.add_child(pieces)


func _lights(tile: Color, band: Color) -> void:
	var key := DirectionalLight3D.new()
	key.rotation_degrees = Vector3(-58, -32, 0)
	key.light_color = Color("fff1e0")
	key.light_energy = 1.25
	key.shadow_enabled = true
	key.shadow_blur = 2.0
	key.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
	key.directional_shadow_max_distance = 40.0
	world.add_child(key)
	var rim := DirectionalLight3D.new()
	rim.rotation_degrees = Vector3(-25, 160, 0)
	rim.light_color = band.lerp(Color.WHITE, 0.35)
	rim.light_energy = 0.9
	world.add_child(rim)

	var env := Environment.new()
	env.background_mode = Environment.BG_CLEAR_COLOR
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = tile.lightened(0.25)
	sky_mat.sky_horizon_color = tile.lightened(0.45)
	sky_mat.ground_bottom_color = tile.darkened(0.4)
	sky_mat.ground_horizon_color = tile.lightened(0.2)
	sky_mat.sky_energy_multiplier = 0.8
	var sky := Sky.new()
	sky.sky_material = sky_mat
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.55
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_white = 6.0
	var we := WorldEnvironment.new()
	we.environment = env
	world.add_child(we)


func _in(x: int, y: int) -> bool:
	return x >= 0 and y >= 0 and x < g.w and y < g.h and g.mask[y * g.w + x]


## The frame: a rounded rail along every outside edge (holes too), bent round outside corners.
## At inside corners two rails simply overlap, which makes a clean mitre.
func _frame(body: Node3D, mat: Material) -> void:
	var corners := {}
	for y in g.h:
		for x in g.w:
			if not _in(x, y):
				continue
			for d in 4:
				var dx: int = ChargeBoard.DX[d]
				var dy: int = ChargeBoard.DY[d]
				if _in(x + dx, y + dy):
					continue
				var mid := Vector3(x + ox + dx * 0.5, 0, y + oz + dy * 0.5)
				var rot := atan2(-dx, -dy)
				_rail(body, mat, mid, rot)
				for sgn in [-1, 1]:
					var tx: int = -dy * sgn
					var ty: int = dx * sgn
					var v := mid + Vector3(tx, 0, ty) * 0.5
					if not _in(x + tx, y + ty):
						if not corners.has(v):
							corners[v] = true
							var c := MeshInstance3D.new()
							c.mesh = Look3D.mesh("frame_corner")
							c.material_override = mat
							c.position = v
							c.rotation.y = _corner_rot(Vector2i(dx, dy), Vector2i(tx, ty))
							body.add_child(c)


func _rail(body: Node3D, mat: Material, at: Vector3, rot: float, length := 1.0) -> void:
	var e := MeshInstance3D.new()
	e.mesh = Look3D.mesh("frame_edge")
	e.material_override = mat
	e.position = at
	e.rotation.y = rot
	e.scale = Vector3(length, 1, 1)
	body.add_child(e)


## The turn that points the corner piece's two outward sides (+X and -Z) along a and b.
func _corner_rot(a: Vector2i, b: Vector2i) -> float:
	for k in 4:
		var th := k * PI / 2.0
		var px := Vector2i(roundi(cos(th)), roundi(-sin(th)))
		var pz := Vector2i(roundi(-sin(th)), roundi(-cos(th)))
		if (px == a and pz == b) or (px == b and pz == a):
			return th
	return 0.0


func cell_world(x: int, y: int) -> Vector3:
	return Vector3(x + ox, Look3D.ORB_R, y + oz)


func _body(tile: Color) -> void:
	var light := Look3D.tile_material(tile.lightened(0.16))
	var dark := Look3D.tile_material(tile.lightened(0.04))
	var slab := StandardMaterial3D.new()
	slab.albedo_color = tile.darkened(0.35)
	slab.roughness = 0.6
	var frame := StandardMaterial3D.new()
	frame.albedo_color = tile.lightened(0.5)
	frame.vertex_color_use_as_albedo = true
	frame.metallic = 0.35
	frame.roughness = 0.3
	frame.clearcoat_enabled = true
	frame.clearcoat = 0.6
	frame.rim_enabled = true
	frame.rim = 0.3
	var body := Node3D.new()
	world.add_child(body)
	for y in g.h:
		for x in g.w:
			if not _in(x, y):
				continue
			var p := Vector3(x + ox, 0, y + oz)
			var t := MeshInstance3D.new()
			t.mesh = Look3D.mesh("tile")
			t.material_override = light if (x + y) % 2 == 0 else dark
			t.position = p
			body.add_child(t)
			var s := MeshInstance3D.new()
			s.mesh = Look3D.mesh("slab")
			s.material_override = slab
			s.position = p
			body.add_child(s)
	_frame(body, frame)
	# A soft shadow under the whole board, so it sits over the backdrop instead of floating flat.
	var sh := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(g.w + 2.0, g.h + 2.0)
	q.orientation = PlaneMesh.FACE_Y
	sh.mesh = q
	var mat := ShaderMaterial.new()
	var code := Shader.new()
	code.code = "shader_type spatial;\nrender_mode unshaded, blend_mix, depth_draw_never, shadows_disabled;\nuniform vec2 half;\nvoid fragment(){ vec2 p = abs(UV - 0.5) * 2.0; vec2 q = max(p * half - (half - 1.6), 0.0) / 1.6; float d = length(q); ALBEDO = vec3(0.02, 0.0, 0.06); ALPHA = 0.55 * (1.0 - smoothstep(0.0, 1.0, d)); }"
	mat.shader = code
	mat.set_shader_parameter("half", Vector2(g.w + 2.0, g.h + 2.0) / 2.0)
	sh.material_override = mat
	sh.position = Vector3(0, -0.75, 0.9)
	sh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	body.add_child(sh)


## Frame the board inside a control of this size.
func fit(area: Vector2) -> void:
	if area.x < 4 or area.y < 4:
		return
	px_scale = get_viewport().get_final_transform().get_scale().x if get_viewport() else 1.0
	px_scale = clampf(px_scale, 1.0, 2.5)
	sv.size = Vector2i(maxi(4, int(area.x * px_scale)), maxi(4, int(area.y * px_scale)))
	view.position = Vector2.ZERO
	view.size = area
	var dir := Vector3(0, sin(deg_to_rad(PITCH)), cos(deg_to_rad(PITCH)))
	var hw := g.w / 2.0 + 0.1
	var hh := g.h / 2.0 + 0.1
	var pts: Array[Vector3] = []
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			pts.append(Vector3(sx * hw, 0.0, sz * hh))
			pts.append(Vector3(sx * hw, 0.85, sz * hh))
			pts.append(Vector3(sx * hw, -0.62, sz * hh))
	var W := float(sv.size.x)
	var H := float(sv.size.y)
	var dist := 3.0 * maxf(g.w, g.h)
	_target = Vector3.ZERO
	for it in 8:
		cam.position = _target + dir * dist
		cam.look_at(_target, Vector3.UP)
		var lo := Vector2(1e9, 1e9)
		var hi := Vector2(-1e9, -1e9)
		for p in pts:
			var s := cam.unproject_position(p)
			lo = lo.min(s)
			hi = hi.max(s)
		var sc := maxf((hi.x - lo.x) / (W * 0.97), (hi.y - lo.y) / (H * 0.97))
		var mid := (lo + hi) / 2.0 - Vector2(W, H) / 2.0
		var wpp := 2.0 * dist * tan(deg_to_rad(FOV) / 2.0) / H
		_target += cam.global_transform.basis.x * mid.x * wpp - cam.global_transform.basis.y * mid.y * wpp
		dist *= lerpf(1.0, sc, 0.9)
	cam.position = _target + dir * dist
	cam.look_at(_target, Vector3.UP)
	fitted = true


## A world point on screen, in this control's coordinates.
func screen_of(p: Vector3) -> Vector2:
	if not fitted:
		return Vector2.ZERO
	return cam.unproject_position(p) / px_scale


## The cell under a screen point (control coordinates); may be off the board.
func cell_at(local: Vector2) -> Vector2i:
	if not fitted:
		return Vector2i(-1, -1)
	var o := cam.project_ray_origin(local * px_scale)
	var n := cam.project_ray_normal(local * px_scale)
	if absf(n.y) < 1e-4:
		return Vector2i(-1, -1)
	var t := (Look3D.ORB_R - o.y) / n.y
	var hit := o + n * t
	return Vector2i(int(floorf(hit.x - ox + 0.5)), int(floorf(hit.z - oz + 0.5)))


func shake(off: Vector2) -> void:
	view.position = off


## Glossy bits of a burst orb flying out in 3D and tumbling down.
func burst3d(i: int, col: Color, n := 9) -> void:
	var at := cell_world(i % g.w, i / g.w)
	if not _shard_mats.has(col):
		var m := StandardMaterial3D.new()
		m.albedo_color = col
		m.roughness = 0.2
		m.emission_enabled = true
		m.emission = col
		m.emission_energy_multiplier = 0.8
		_shard_mats[col] = m
	for k in n:
		var mi := MeshInstance3D.new()
		mi.mesh = Look3D.mesh("pip")
		mi.material_override = _shard_mats[col]
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.position = at
		mi.scale = Vector3.ONE * randf_range(0.9, 1.9)
		world.add_child(mi)
		var a := randf() * TAU
		var v := Vector3(cos(a), 0, sin(a)) * randf_range(1.2, 3.4) + Vector3(0, randf_range(2.5, 5.0), 0)
		_shards.append({"node": mi, "v": v, "t": 0.0, "life": randf_range(0.45, 0.75), "s": mi.scale.x})


func _process(dt: float) -> void:
	for k in range(_shards.size() - 1, -1, -1):
		var e: Dictionary = _shards[k]
		e.t += dt
		var mi: MeshInstance3D = e.node
		if e.t >= e.life:
			mi.queue_free()
			_shards.remove_at(k)
			continue
		e.v.y -= 16.0 * dt
		mi.position += e.v * dt
		mi.scale = Vector3.ONE * e.s * (1.0 - e.t / e.life)
