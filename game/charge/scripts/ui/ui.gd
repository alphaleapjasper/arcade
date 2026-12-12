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


## A small picture of a goal: "1".."5" for a colour, or stone / ice / spark / smog. Rendered in
## Blender from the same models as the board (tools/blender/icons.py).
static func goal_icon(key: String, size: float) -> TextureRect:
	var r := TextureRect.new()
	r.custom_minimum_size = Vector2(size, size)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	var path := "res://art/icons/piece_%s.png" % key
	if ResourceLoader.exists(path):
		r.texture = load(path)
	return r


static func pop_in(n: CanvasItem, delay := 0.0) -> void:
	if n is Control:
		(n as Control).pivot_offset = (n as Control).size / 2
	n.scale = Vector2(0.85, 0.85)
	n.modulate.a = 0.0
	var t := n.create_tween().set_parallel(true)
	t.tween_property(n, "scale", Vector2.ONE, 0.32).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT).set_delay(delay)
	t.tween_property(n, "modulate:a", 1.0, 0.18).set_delay(delay)
