## The level map: 100 levels along a winding path through five zones, bottom to top.
class_name MapScreen
extends Control

signal play(n: int)
signal settings

const STEP := 150.0
const ZONE_GAP := 170.0
const PAD_BOTTOM := 420.0
const PAD_TOP := 240.0

var scroll: ScrollContainer
var path: MapPath
var buttons: Array = []


func setup(safe: Vector4) -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var w := get_viewport().get_visible_rect().size.x

	scroll = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	add_child(scroll)
	path = MapPath.new()
	var total := PAD_BOTTOM + PAD_TOP + 99 * STEP + 4 * ZONE_GAP + safe.y + safe.w
	path.custom_minimum_size = Vector2(w, total)
	scroll.add_child(path)

	var open := Save.unlocked()
	for i in 100:
		var lvn := i + 1
		var p := node_pos(lvn, w, total)
		path.points.append(p)
		var b := Button.new()
		b.text = str(lvn)
		b.size = Vector2(108, 108)
		b.position = p - b.size / 2
		b.add_theme_font_override("font", UI.font(true))
		b.add_theme_font_size_override("font_size", 44)
		var s := Save.stars(lvn)
		var face := Color("6a45d6")
		var edge := Color("2c1678")
		var ink := UI.INK
		if s > 0:
			face = Color("ffc53d"); edge = Color("b55a00"); ink = Color("4a1d00")
		elif lvn > open:
			face = Color("3a2f63"); edge = Color("231a45"); ink = Color("8c7fb8")
		var st: StyleBox = UI.box(face, 54, Color(1, 1, 1, 0.25), 3)
		st.border_width_bottom = 9
		st.border_color = edge
		# The rendered 3D button (tools/blender/icons.py), when it is there.
		var node_tex := Icon.texture("node_done" if s > 0 else ("node_locked" if lvn > open else "node_open"))
		if node_tex:
			var tx := StyleBoxTexture.new()
			tx.texture = node_tex
			tx.content_margin_bottom = 6
			st = tx
			b.size = Vector2(124, 124)
			b.position = p - b.size / 2
		for k in ["normal", "hover", "pressed", "focus"]:
			b.add_theme_stylebox_override(k, st)
		for k in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
			b.add_theme_color_override(k, ink)
		b.pressed.connect(_pick.bind(lvn))
		path.add_child(b)
		buttons.append(b)
		var stars := HBoxContainer.new()
		stars.add_theme_constant_override("separation", 0)
		stars.position = p + Vector2(-48, 52)
		stars.mouse_filter = Control.MOUSE_FILTER_IGNORE
		for k in 3:
			stars.add_child(Icon.make("star", 32, UI.GOLD, k < s))
		path.add_child(stars)
		if lvn == open and s == 0:
			path.current = lvn
	for z in Levels.zones.size():
		var y := node_pos(z * 20 + 1, w, total).y + (ZONE_GAP * 0.55 + 20.0 if z > 0 else 150.0)
		path.banners.append([Levels.PALETTES[z].name, y, Levels.PALETTES[z]])

	# Top bar: name, stars, settings; chest meter under it.
	var top := VBoxContainer.new()
	top.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	top.offset_left = 24 + safe.x
	top.offset_right = -24 - safe.z
	top.offset_top = 16 + safe.y
	top.add_theme_constant_override("separation", 10)
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(top)
	var row := HBoxContainer.new()
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(row)
	var title := UI.label("Charge", 76, UI.GOLD, true, 12)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(title)
	var pill := PanelContainer.new()
	pill.add_theme_stylebox_override("panel", UI.pad(UI.box(Color(0.05, 0.02, 0.18, 0.6), 30, UI.GHOST_LINE, 2), 16, 8))
	pill.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var ph := HBoxContainer.new()
	ph.add_child(Icon.make("star", 40))
	ph.add_child(UI.label(" %d" % Save.total_stars(), 34))
	pill.add_child(ph)
	row.add_child(pill)
	var gear := UI.button("", "round")
	gear.add_child(_centered(Icon.make("gear", 46, UI.INK)))
	gear.pressed.connect(func(): settings.emit())
	gear.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	row.add_child(Control.new())
	row.add_child(gear)

	var chest := PanelContainer.new()
	chest.add_theme_stylebox_override("panel", UI.pad(UI.box(Color(0.05, 0.02, 0.18, 0.6), 24, UI.GHOST_LINE, 2), 16, 8))
	chest.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ch := HBoxContainer.new()
	ch.add_theme_constant_override("separation", 12)
	ch.add_child(Icon.make("chest", 44))
	var bar := ProgressBar.new()
	bar.max_value = 9
	bar.value = int(Save.data.chest)
	bar.show_percentage = false
	bar.custom_minimum_size = Vector2(0, 22)
	bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	bar.add_theme_stylebox_override("background", UI.box(Color(0, 0, 0, 0.35), 11))
	bar.add_theme_stylebox_override("fill", UI.box(UI.GOLD, 11))
	ch.add_child(bar)
	ch.add_child(UI.label("%d/9" % int(Save.data.chest), 28))
	chest.add_child(ch)
	top.add_child(chest)

	# Bottom: play the next level.
	var go := UI.button("Play level %d" % open, "go", 46)
	go.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	go.grow_horizontal = Control.GROW_DIRECTION_BOTH
	go.grow_vertical = Control.GROW_DIRECTION_BEGIN
	go.offset_bottom = -28 - safe.w
	go.pressed.connect(_pick.bind(open))
	add_child(go)

	await get_tree().process_frame
	scroll_to(open)


func _centered(c: Control) -> CenterContainer:
	var cc := CenterContainer.new()
	cc.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	cc.mouse_filter = Control.MOUSE_FILTER_IGNORE
	cc.add_child(c)
	return cc


func node_pos(lvn: int, w: float, total: float) -> Vector2:
	var zone := (lvn - 1) / 20
	var y := total - PAD_BOTTOM - (lvn - 1) * STEP - zone * ZONE_GAP
	var x := w / 2.0 + sin(lvn * 0.85) * w * 0.27
	return Vector2(x, y)


func scroll_to(lvn: int) -> void:
	var p: Vector2 = path.points[clampi(lvn, 1, 100) - 1]
	scroll.scroll_vertical = int(p.y - scroll.size.y * 0.55)


func _pick(lvn: int) -> void:
	if lvn > Save.unlocked():
		Sfx.play("stone_hit", 0.8)
		get_tree().call_group("toast", "show_toast", "Finish level %d first." % (lvn - 1))
		return
	play.emit(lvn)


## For automated tests in the web build.
func debug_state() -> Dictionary:
	return {"screen": "map", "unlocked": Save.unlocked(), "stars": Save.total_stars()}
