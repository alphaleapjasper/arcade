## The picture behind everything: each zone's backdrop, rendered in Blender
## (tools/blender/backdrops.py), crossfading when the zone changes, with a few slow glowing motes
## drifting up for life.
class_name Backdrop
extends Control

const ZONES := ["dusk", "aurora", "deep_sea", "ember", "cosmos"]

var _front: TextureRect
var _back: TextureRect
var _zone := -1
var _motes: CPUParticles2D


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_back = _layer()
	_front = _layer()
	_motes = CPUParticles2D.new()
	_motes.amount = 26
	_motes.lifetime = 14.0
	_motes.preprocess = 14.0
	_motes.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
	_motes.direction = Vector2(0, -1)
	_motes.spread = 25.0
	_motes.gravity = Vector2.ZERO
	_motes.initial_velocity_min = 12.0
	_motes.initial_velocity_max = 34.0
	_motes.scale_amount_min = 0.25
	_motes.scale_amount_max = 0.8
	_motes.texture = _dot()
	var fade := Gradient.new()
	fade.set_color(0, Color(1, 1, 1, 0))
	fade.set_color(1, Color(1, 1, 1, 0))
	fade.add_point(0.2, Color(1, 1, 1, 0.55))
	fade.add_point(0.8, Color(1, 1, 1, 0.4))
	_motes.color_ramp = fade
	var cm := CanvasItemMaterial.new()
	cm.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
	_motes.material = cm
	add_child(_motes)
	resized.connect(_fit)


func _layer() -> TextureRect:
	var t := TextureRect.new()
	t.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	t.mouse_filter = Control.MOUSE_FILTER_IGNORE
	t.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	t.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	add_child(t)
	return t


func _fit() -> void:
	_motes.position = Vector2(size.x / 2, size.y + 20)
	_motes.emission_rect_extents = Vector2(size.x / 2, 10)


static func _dot() -> Texture2D:
	var g := Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.set_color(1, Color(1, 1, 1, 0))
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	t.width = 32
	t.height = 32
	return t


## Show zone z's picture (0-4); motes take the zone's glow colour.
func show_zone(z: int, tint: Color, animate := true) -> void:
	_motes.color = tint.lightened(0.3)
	if z == _zone:
		return
	_zone = z
	var tex: Texture2D = load("res://art/backdrops/%s.jpg" % ZONES[clampi(z, 0, ZONES.size() - 1)])
	if not animate or _front.texture == null:
		_front.texture = tex
		_front.modulate.a = 1.0
		return
	_back.texture = _front.texture
	_front.texture = tex
	_front.modulate.a = 0.0
	create_tween().tween_property(_front, "modulate:a", 1.0, 0.6)
