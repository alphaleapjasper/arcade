## Small icons. The shiny ones (stars, boosters, chest, gift) are rendered in Blender
## (tools/blender/icons.py, art/icons/); the plain UI marks are drawn in code.
class_name Icon
extends Control

const RENDERED := ["star", "hammer", "surge", "prism", "chest", "gift"]
static var _tex := {}

var kind := "star"
var tint := UI.GOLD
var filled := true


static func make(k: String, size: float, color := UI.GOLD, on := true) -> Icon:
	var i := Icon.new()
	i.kind = k
	i.tint = color
	i.filled = on
	i.custom_minimum_size = Vector2(size, size)
	i.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return i


static func star_points(c: Vector2, r: float, inner := 0.45) -> PackedVector2Array:
	var pts := PackedVector2Array()
	for j in 10:
		var a := -PI / 2.0 + j * PI / 5.0
		var rr := r if j % 2 == 0 else r * inner
		pts.append(c + Vector2(cos(a), sin(a)) * rr)
	return pts


static func texture(k: String) -> Texture2D:
	if not _tex.has(k):
		var path := "res://art/icons/%s.png" % k
		_tex[k] = load(path) if ResourceLoader.exists(path) else null
	return _tex[k]


func _draw() -> void:
	var s := minf(size.x, size.y)
	var c := size / 2.0
	var w := maxf(2.0, s * 0.11)
	var tex: Texture2D = texture(kind) if kind in RENDERED else null
	if tex:
		var r := Rect2(c - Vector2(s, s) * 0.5, Vector2(s, s))
		if kind == "star" and not filled:
			draw_texture_rect(tex, r, false, Color(0.12, 0.06, 0.3, 0.5))
		else:
			draw_texture_rect(tex, r, false)
		return
	match kind:
		"star":
			var pts := star_points(c + Vector2(0, s * 0.04), s * 0.48)
			if filled:
				draw_colored_polygon(pts, tint)
				draw_colored_polygon(star_points(c + Vector2(-s * 0.04, -s * 0.02), s * 0.22), Color(1, 1, 1, 0.35))
			else:
				draw_colored_polygon(pts, Color(1, 1, 1, 0.16))
		"back":
			draw_polyline(PackedVector2Array([c + Vector2(s * 0.12, -s * 0.24), c + Vector2(-s * 0.12, 0), c + Vector2(s * 0.12, s * 0.24)]), tint, w, true)
		"close":
			draw_line(c - Vector2(s, s) * 0.2, c + Vector2(s, s) * 0.2, tint, w, true)
			draw_line(c + Vector2(-s, s) * 0.2, c + Vector2(s, -s) * 0.2, tint, w, true)
		"check":
			draw_polyline(PackedVector2Array([c + Vector2(-s * 0.25, 0), c + Vector2(-s * 0.06, s * 0.2), c + Vector2(s * 0.28, -s * 0.2)]), tint, w * 1.2, true)
		"gear":
			for j in 8:
				var a := j * TAU / 8.0
				draw_line(c + Vector2(cos(a), sin(a)) * s * 0.2, c + Vector2(cos(a), sin(a)) * s * 0.4, tint, w * 1.5, true)
			draw_circle(c, s * 0.27, tint)
			draw_circle(c, s * 0.11, Color(0.15, 0.08, 0.35))
		"hammer":
			draw_set_transform(c, -0.6, Vector2.ONE)
			draw_rect(Rect2(-s * 0.06, -s * 0.05, s * 0.12, s * 0.5), Color("c98a4b"))
			draw_rect(Rect2(-s * 0.3, -s * 0.32, s * 0.6, s * 0.26), tint)
			draw_rect(Rect2(-s * 0.3, -s * 0.32, s * 0.6, s * 0.07), Color(1, 1, 1, 0.35))
			draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
		"surge":
			var bolt := PackedVector2Array([c + Vector2(s * 0.08, -s * 0.44), c + Vector2(-s * 0.26, s * 0.06), c + Vector2(-s * 0.02, s * 0.06),
				c + Vector2(-s * 0.1, s * 0.44), c + Vector2(s * 0.26, -s * 0.08), c + Vector2(s * 0.02, -s * 0.08)])
			draw_colored_polygon(bolt, Color("7fe7ff"))
		"prism":
			var cols := [Color("ff4d6d"), Color("ffa51f"), Color("36d26f"), Color("2ea6ff"), Color("a368ff")]
			for j in 5:
				draw_arc(c, s * (0.42 - j * 0.06), 0, TAU, 32, cols[j], s * 0.06, true)
			draw_colored_polygon(star_points(c, s * 0.18), Color.WHITE)
		"gift":
			draw_rect(Rect2(c.x - s * 0.36, c.y - s * 0.12, s * 0.72, s * 0.5), Color("ff4d6d"))
			draw_rect(Rect2(c.x - s * 0.4, c.y - s * 0.26, s * 0.8, s * 0.16), Color("ff7a8f"))
			draw_rect(Rect2(c.x - s * 0.07, c.y - s * 0.26, s * 0.14, s * 0.64), tint)
		"chest":
			draw_rect(Rect2(c.x - s * 0.4, c.y - s * 0.1, s * 0.8, s * 0.42), Color("c98a4b"))
			draw_rect(Rect2(c.x - s * 0.42, c.y - s * 0.32, s * 0.84, s * 0.24), Color("e0a060"))
			draw_rect(Rect2(c.x - s * 0.42, c.y - s * 0.1, s * 0.84, s * 0.06), Color("7a4b22"))
			draw_rect(Rect2(c.x - s * 0.07, c.y - s * 0.16, s * 0.14, s * 0.18), tint)
