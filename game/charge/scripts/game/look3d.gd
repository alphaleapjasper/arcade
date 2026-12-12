## The 3D look: meshes made in Blender (models/pieces.glb, from tools/blender/pieces.py) and the
## materials for every piece, tile and glow. Loaded once and shared.
class_name Look3D
extends RefCounted

const ORB := preload("res://shaders/orb3d.gdshader")
const STONE := preload("res://shaders/stone3d.gdshader")
const SMOG := preload("res://shaders/smog3d.gdshader")
const HALO := preload("res://shaders/halo3d.gdshader")
const GEM := preload("res://shaders/gem3d.gdshader")
const ICE := preload("res://shaders/ice3d.gdshader")

const ORB_R := 0.4
const STONES := ["stone_a", "stone_b", "stone_c"]

static var _meshes := {}
static var _shared := {}


static func mesh(name: String) -> Mesh:
	if _meshes.is_empty():
		var scene: PackedScene = load("res://models/pieces.glb")
		var root := scene.instantiate()
		for n in root.find_children("*", "MeshInstance3D", true, false):
			_meshes[String(n.name)] = (n as MeshInstance3D).mesh
		root.free()
		var q := QuadMesh.new()
		q.size = Vector2(1, 1)
		_meshes["quad"] = q
	return _meshes.get(name)


static func orb_material(col: int) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = ORB
	var p: Array = UI.PIECES[clampi(col, 1, 5)]
	m.set_shader_parameter("hi", p[0])
	m.set_shader_parameter("base", p[1])
	m.set_shader_parameter("lo", p[2])
	return m


static func shared(key: String) -> Material:
	if _shared.has(key):
		return _shared[key]
	var m: Material
	match key:
		"glyph":
			var s := StandardMaterial3D.new()
			s.albedo_color = Color("fff6ea")
			s.roughness = 0.25
			s.emission_enabled = true
			s.emission = Color("fff2dc")
			s.emission_energy_multiplier = 0.35
			m = s
		"pip_off":
			var s := StandardMaterial3D.new()
			s.albedo_color = Color("1b0d33")
			s.roughness = 0.2
			s.metallic_specular = 0.8
			m = s
		"pip_on":
			var s := StandardMaterial3D.new()
			s.albedo_color = Color("fff7d6")
			s.emission_enabled = true
			s.emission = Color("ffe9a8")
			s.emission_energy_multiplier = 2.2
			m = s
		"nova":
			var s := StandardMaterial3D.new()
			s.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			s.albedo_color = Color("fff3c4")
			s.emission_enabled = true
			m = s
	_shared[key] = m
	return m


static func make(shader: Shader, params := {}) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = shader
	for k in params:
		m.set_shader_parameter(k, params[k])
	return m


static func tile_material(c: Color) -> StandardMaterial3D:
	var s := StandardMaterial3D.new()
	s.albedo_color = c
	s.vertex_color_use_as_albedo = true
	s.roughness = 0.55
	s.metallic_specular = 0.35
	s.rim_enabled = true
	s.rim = 0.25
	return s
