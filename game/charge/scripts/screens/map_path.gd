## Draws the map behind the level buttons: zone bands, zone names, and the dotted path.
class_name MapPath
extends Control

var points: Array = []
var banners: Array = []
var current := -1
var _t := 0.0


func _process(dt: float) -> void:
	_t += dt
	queue_redraw()


func _draw() -> void:
	var f := UI.font(true)
	# A soft band of each zone's colour behind its levels.
	for z in banners.size():
		var pal: Dictionary = banners[z][2]
		var top_y: float = points[mini(z * 20 + 19, points.size() - 1)].y - 120.0
		var bot_y: float = points[z * 20].y + 140.0
		draw_rect(Rect2(0, top_y, size.x, bot_y - top_y), Color(pal.mid, 0.28))
	# The dotted path.
	for i in range(1, points.size()):
		var a: Vector2 = points[i - 1]
		var b: Vector2 = points[i]
		var d := a.distance_to(b)
		var steps := int(d / 26.0)
		for k in range(1, steps):
			var p := a.lerp(b, float(k) / steps)
			var done := i < current or current < 0
			draw_circle(p, 6.0, Color(1, 1, 1, 0.45 if done else 0.18))
	# Zone names.
	for b in banners:
		var name: String = b[0]
		var y: float = b[1]
		var pal: Dictionary = b[2]
		var fs := 46
		var w := f.get_string_size(name, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
		var box := Rect2(size.x / 2 - w / 2 - 36, y - 46, w + 72, 72)
		var sb := UI.box(Color(pal.top, 0.9), 36, Color(pal.band, 0.8), 3)
		draw_style_box(sb, box)
		draw_string(f, Vector2(size.x / 2 - w / 2, y + 4), name, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color(pal.band.lightened(0.4)))
	# A pulse around the next level.
	if current > 0:
		var p: Vector2 = points[current - 1]
		var k := fmod(_t * 0.8, 1.0)
		draw_arc(p, 60.0 + k * 40.0, 0, TAU, 48, Color(1, 0.85, 0.3, 1.0 - k), 6.0, true)
