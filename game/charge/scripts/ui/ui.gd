## Shared look: colours, fonts, labels, buttons, panels and piece icons.
class_name UI
extends RefCounted

const INK := Color("fff7ec")
const INK_SOFT := Color("cdbfe9")
const GOLD := Color("ffcf4d")
const GO := Color("ff4d6d")
const GO_DARK := Color("a3122f")
const GHOST := Color(1, 1, 1, 0.1)
const GHOST_LINE := Color(1, 1, 1, 0.2)
const CARD := Color("3a2080")
const CARD_LINE := Color(1, 1, 1, 0.2)
const OUTLINE := Color("2a0f5c")
const OK := Color("36d26f")

## Orb colours: [highlight, base, shade], and the symbol each one carries.
const PIECES := [
	null,
	[Color("ffc2cf"), Color("ff4d6d"), Color("a3122f")],
	[Color("ffe0a8"), Color("ffa51f"), Color("b55a00")],
	[Color("c4f7d4"), Color("36d26f"), Color("11803c")],
	[Color("bfe4ff"), Color("2ea6ff"), Color("0a5ea8")],
	[Color("e2d0ff"), Color("a368ff"), Color("5b23b5")],
]

const PIECE_SHADER := preload("res://shaders/piece.gdshader")
const BOLD := preload("res://fonts/Fredoka-Bold.woff2")
const SEMI := preload("res://fonts/Fredoka-SemiBold.woff2")


static func font(bold := true) -> Font:
	return BOLD if bold else SEMI


static func label(text: String, size: int, color := INK, bold := true, outline := 0) -> Label:
	var l := Label.new()
	l.text = text
	var s := LabelSettings.new()
	s.font = font(bold)
	s.font_size = size
	s.font_color = color
	if outline > 0:
		s.outline_size = outline
		s.outline_color = OUTLINE
	l.label_settings = s
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


static func box(color: Color, radius: int, border_color := Color(0, 0, 0, 0), border := 0) -> StyleBoxFlat:
	var b := StyleBoxFlat.new()
	b.bg_color = color
	b.set_corner_radius_all(radius)
	b.anti_aliasing = true
	if border > 0:
		b.border_color = border_color
		b.set_border_width_all(border)
	return b


static func pad(b: StyleBox, h: int, v: int) -> StyleBox:
	b.content_margin_left = h
	b.content_margin_right = h
	b.content_margin_top = v
	b.content_margin_bottom = v
	return b


## A chunky button. kind: "go" (main action), "ghost" (secondary), "round" (icon-sized).
static func button(text: String, kind := "go", size := 38) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_ALL
	b.add_theme_font_override("font", font(true))
	b.add_theme_font_size_override("font_size", size)
	for st in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		b.add_theme_color_override(st, INK)
	var normal: StyleBoxFlat
	var pressed: StyleBoxFlat
	if kind == "go":
		normal = box(GO, 30)
		normal.border_color = GO_DARK
		normal.border_width_bottom = 10
		pressed = normal.duplicate()
		pressed.border_width_bottom = 3
		pad(normal, 44, 18); pad(pressed, 44, 18)
		normal.content_margin_bottom = 26
		pressed.content_margin_top = 25
		pressed.content_margin_bottom = 19
	elif kind == "round":
		normal = box(GHOST, 60, GHOST_LINE, 2)
		pressed = box(Color(1, 1, 1, 0.2), 60, GHOST_LINE, 2)
		pad(normal, 0, 0); pad(pressed, 0, 0)
		b.custom_minimum_size = Vector2(84, 84)
	else:
		normal = box(GHOST, 26, GHOST_LINE, 2)
		pressed = box(Color(1, 1, 1, 0.2), 26, GHOST_LINE, 2)
		pad(normal, 34, 20); pad(pressed, 34, 20)
	b.add_theme_stylebox_override("normal", normal)
	b.add_theme_stylebox_override("hover", normal)
	b.add_theme_stylebox_override("pressed", pressed)
	b.add_theme_stylebox_override("focus", box(Color(0, 0, 0, 0), 30, GOLD, 4))
	b.add_theme_stylebox_override("disabled", normal)
	b.pressed.connect(func():
		Sfx.play("click")
		Haptics.tap())
	return b


static func piece_material() -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = PIECE_SHADER
	return m


## Point a piece material at a cell: {k, c, p, s, ice, hp}.
static func paint(m: ShaderMaterial, c: Dictionary) -> void:
	var kind := 0
	match c.get("k", "orb"):
		"stone": kind = 1
		"spark": kind = 2
		"smog": kind = 3
	m.set_shader_parameter("kind", kind)
	var col: int = clampi(int(c.get("c", 1)), 1, 5)
	m.set_shader_parameter("hi", PIECES[col][0])
	m.set_shader_parameter("base", PIECES[col][1])
	m.set_shader_parameter("lo", PIECES[col][2])
	m.set_shader_parameter("glyph", col)
	m.set_shader_parameter("special", int(c.get("s", 0)))
	m.set_shader_parameter("ice", float(c.get("ice", 0)))
	m.set_shader_parameter("hp", float(c.get("hp", 2)))
	m.set_shader_parameter("seed", float(int(c.get("id", 1)) % 97) * 0.37)


## A small picture of a goal: "1".."5" for a colour, or stone / ice / spark / smog.
static func goal_icon(key: String, size: float) -> ColorRect:
	var r := ColorRect.new()
	r.custom_minimum_size = Vector2(size, size)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var m := piece_material()
	var c := {"k": "orb", "c": 4, "p": 3, "s": 0, "ice": 0, "hp": 2, "id": 7}
	match key:
		"stone": c = {"k": "stone", "hp": 2, "id": 3}
		"spark": c = {"k": "spark", "id": 5}
		"smog": c = {"k": "smog", "id": 9}
		"ice": c.ice = 1
		"stone3": c = {"k": "stone", "hp": 3, "id": 3}
		"ice2": c.ice = 2
		"holes": c.c = 2
		_: c.c = int(key)
	paint(m, c)
	m.set_shader_parameter("show_pips", false)
	r.material = m
	return r


static func pop_in(n: CanvasItem, delay := 0.0) -> void:
	if n is Control:
		(n as Control).pivot_offset = (n as Control).size / 2
	n.scale = Vector2(0.85, 0.85)
	n.modulate.a = 0.0
	var t := n.create_tween().set_parallel(true)
	t.tween_property(n, "scale", Vector2.ONE, 0.32).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT).set_delay(delay)
	t.tween_property(n, "modulate:a", 1.0, 0.18).set_delay(delay)
