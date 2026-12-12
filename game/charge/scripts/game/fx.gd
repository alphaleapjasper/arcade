## Particles, rings, beams, floating text, call-outs and confetti, drawn in one pass.
class_name Fx
extends Control

var list: Array = []
const CONFETTI := [Color("ff4d6d"), Color("ffa51f"), Color("ffe34d"), Color("36d26f"), Color("2ea6ff"), Color("a368ff")]


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE


func burst(at: Vector2, color: Color, n: int, speed: float, size: float) -> void:
	for i in n:
		var a := randf() * TAU
		var v := speed * randf_range(0.35, 1.1)
		list.append({"k": "dot", "p": at, "v": Vector2(cos(a), sin(a)) * v - Vector2(0, speed * 0.3), "t": 0.0, "life": randf_range(0.45, 0.8), "c": color, "s": size * randf_range(0.5, 1.2)})


func sparkle(at: Vector2, n: int, spread: float) -> void:
	for i in n:
		list.append({"k": "spark", "p": at + Vector2(randf() - 0.5, randf() - 0.5) * spread, "v": Vector2(0, -randf_range(30, 70)), "t": -randf() * 0.2, "life": 0.6, "s": randf_range(5, 11)})


func ring(at: Vector2, r0: float, r1: float, color: Color, life := 0.45, width := 5.0) -> void:
	list.append({"k": "ring", "p": at, "r0": r0, "r1": r1, "c": color, "t": 0.0, "life": life, "w": width})


func beam(a: Vector2, b: Vector2, color: Color, width: float) -> void:
	list.append({"k": "beam", "a": a, "b": b, "c": color, "t": 0.0, "life": 0.4, "w": width})


func zap(a: Vector2, b: Vector2, color: Color) -> void:
	list.append({"k": "zap", "a": a, "b": b, "c": color, "t": 0.0, "life": 0.22})


func text(at: Vector2, s: String, size: int, color := Color.WHITE) -> void:
	list.append({"k": "text", "p": at, "s": s, "size": size, "c": color, "t": 0.0, "life": 1.1})


func callout(s: String, at: Vector2, size: int) -> void:
	list.append({"k": "call", "p": at, "s": s, "size": size, "t": 0.0, "life": 1.3})


func confetti(area: Vector2, n: int) -> void:
	for i in n:
		list.append({"k": "conf", "p": Vector2(randf() * area.x, -20 - randf() * area.y * 0.5), "v": Vector2(randf_range(-80, 80), randf_range(160, 340)),
			"rot": randf() * TAU, "vr": randf_range(-10, 10), "t": 0.0, "life": 3.6, "c": CONFETTI[i % CONFETTI.size()], "s": randf_range(10, 18)})


func _process(dt: float) -> void:
	for i in range(list.size() - 1, -1, -1):
		var e: Dictionary = list[i]
		e.t += dt
		if e.t >= e.life:
			list.remove_at(i)
			continue
		match e.k:
			"dot":
				e.v.y += 900.0 * dt
				e.p += e.v * dt
			"spark":
				e.p += e.v * dt
			"conf":
				e.p += e.v * dt
				e.rot += e.vr * dt
	queue_redraw()


func _draw() -> void:
	var f := UI.font(true)
	for e in list:
		if e.t < 0.0:
			continue
		var k: float = e.t / e.life
		match e.k:
			"dot":
				draw_circle(e.p, e.s * (1.0 - k * 0.6), Color(e.c, 1.0 - k))
			"spark":
				var a := sin(k * PI)
				var s: float = e.s
				var pts := PackedVector2Array()
				for j in 8:
					var r := s if j % 2 == 0 else s * 0.28
					var ang := j * PI / 4.0 + k * 3.0
					pts.append(e.p + Vector2(cos(ang), sin(ang)) * r)
				draw_colored_polygon(pts, Color(1.0, 0.97, 0.84, a))
			"ring":
				var out := 1.0 - (1.0 - k) * (1.0 - k)
				draw_arc(e.p, lerpf(e.r0, e.r1, out), 0, TAU, 48, Color(e.c, 1.0 - k), e.w * (1.0 - k * 0.5), true)
			"beam":
				draw_line(e.a, e.b, Color(e.c, (1.0 - k) * 0.6), e.w * (1.0 - k * 0.7) * 1.8, true)
				draw_line(e.a, e.b, Color(1, 1, 1, 1.0 - k), e.w * 0.35 * (1.0 - k), true)
			"zap":
				var mid: Vector2 = (e.a + e.b) / 2.0 + Vector2(randf() - 0.5, randf() - 0.5) * 10.0
				var c := Color(e.c.lightened(0.5), 1.0 - k)
				draw_polyline(PackedVector2Array([e.a, mid, e.b]), c, 4.0 * (1.0 - k), true)
			"text":
				var alpha := 1.0 if k < 0.7 else (1.0 - k) / 0.3
				var pos: Vector2 = e.p - Vector2(0, k * 60.0)
				var w := f.get_string_size(e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, e.size).x
				draw_string_outline(f, pos - Vector2(w / 2, 0), e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, e.size, int(e.size * 0.28), Color(UI.OUTLINE, alpha))
				draw_string(f, pos - Vector2(w / 2, 0), e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, e.size, Color(e.c, alpha))
			"call":
				var pop := 0.4 + k / 0.15 * 0.75 if k < 0.15 else (1.15 - (k - 0.15) / 0.1 * 0.15 if k < 0.25 else 1.0)
				var alpha := 1.0 if k < 0.75 else (1.0 - k) / 0.25
				var size := int(e.size * pop)
				var w := f.get_string_size(e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
				var pos: Vector2 = e.p + Vector2(-w / 2, size * 0.35)
				draw_set_transform(e.p, -0.06, Vector2.ONE)
				pos -= e.p
				draw_string_outline(f, pos, e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, size, int(size * 0.3), Color(Color("3a1478"), alpha))
				draw_string(f, pos, e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Color(Color("ffd84a"), alpha))
				draw_string(f, pos + Vector2(0, -size * 0.06), e.s, HORIZONTAL_ALIGNMENT_LEFT, -1, size, Color(Color("fff7b0"), alpha * 0.55))
				draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
			"conf":
				var alpha := 1.0 if k < 0.85 else (1.0 - k) / 0.15
				draw_set_transform(e.p, e.rot, Vector2.ONE)
				draw_rect(Rect2(-e.s / 2, -e.s / 4, e.s, e.s / 2), Color(e.c, alpha))
				draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
