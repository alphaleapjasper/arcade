## Runs the app: background, map, levels, result cards, chest, daily gift, settings.
extends Control

const BG_SHADER := preload("res://shaders/background.gdshader")

var bg: ColorRect
var bg_mat: ShaderMaterial
var holder: Control
var modal_layer: Control
var toast_panel: PanelContainer
var toast_label: Label
var screen: Control
var game: GameScreen
var level_n := 1
var extra_used := false
var actions := {}          # name -> Callable, for the buttons on the open card (and for tests)
var _toast_t := 0.0
var _js_refs: Array = []


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg = ColorRect.new()
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bg_mat = ShaderMaterial.new()
	bg_mat.shader = BG_SHADER
	bg.material = bg_mat
	add_child(bg)
	holder = Control.new()
	holder.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(holder)
	modal_layer = Control.new()
	modal_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	modal_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(modal_layer)
	_build_toast()
	_set_palette(Save.unlocked(), false)
	show_map()
	_daily_gift()
	_web_hooks()


func safe() -> Vector4:
	var win := Vector2(DisplayServer.window_get_size())
	var vis := get_viewport().get_visible_rect().size
	if win.x <= 0 or win.y <= 0:
		return Vector4.ZERO
	var k := vis.x / win.x
	var area := DisplayServer.get_display_safe_area()
	if area.size.x <= 0:
		return Vector4.ZERO
	return Vector4(maxf(0, area.position.x * k), maxf(0, area.position.y * k), maxf(0, (win.x - area.end.x) * k), maxf(0, (win.y - area.end.y) * k))


func _set_palette(n: int, animate := true) -> void:
	var pal := Levels.palette(n)
	for k in ["top", "mid", "bot", "band"]:
		var c: Color = pal[k]
		if animate:
			var from = bg_mat.get_shader_parameter(k)
			var t := create_tween()
			t.tween_method(func(v): bg_mat.set_shader_parameter(k, v), from if from is Color else c, c, 0.6)
		else:
			bg_mat.set_shader_parameter(k, c)


func _swap(s: Control) -> void:
	if screen:
		screen.queue_free()
	screen = s
	holder.add_child(s)


# ---- Map ----
func show_map() -> void:
	close_modal()
	game = null
	var m := MapScreen.new()
	_swap(m)
	m.setup(safe())
	m.play.connect(show_level_card)
	m.settings.connect(show_settings)
	actions["play"] = func(): show_level_card(Save.unlocked())
	_set_palette(Save.unlocked())
	Music.play_for_map()


# ---- Cards ----
func close_modal() -> void:
	actions.clear()
	for c in modal_layer.get_children():
		c.queue_free()
	modal_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE


## A card in the middle of the screen. buttons: [[label, kind, action name, callable], ...]
func show_card(parts: Array, buttons: Array) -> VBoxContainer:
	close_modal()
	modal_layer.mouse_filter = Control.MOUSE_FILTER_STOP
	var dim := ColorRect.new()
	dim.color = Color(0.04, 0.01, 0.13, 0.66)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	modal_layer.add_child(dim)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	modal_layer.add_child(center)
	var card := PanelContainer.new()
	var st := UI.box(UI.CARD, 44, UI.CARD_LINE, 3)
	st.shadow_color = Color(0, 0, 0, 0.45)
	st.shadow_size = 30
	st.shadow_offset = Vector2(0, 14)
	UI.pad(st, 40, 36)
	card.add_theme_stylebox_override("panel", st)
	card.custom_minimum_size = Vector2(minf(620, get_viewport().get_visible_rect().size.x - 48), 0)
	center.add_child(card)
	var col := VBoxContainer.new()
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	col.add_theme_constant_override("separation", 22)
	card.add_child(col)
	for p in parts:
		if p is Label:
			p.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			p.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		col.add_child(p)
	if buttons.size() > 0:
		var row := HBoxContainer.new()
		row.alignment = BoxContainer.ALIGNMENT_CENTER
		row.add_theme_constant_override("separation", 18)
		for b in buttons:
			var btn := UI.button(b[0], b[1], 38)
			var fn: Callable = b[3]
			btn.pressed.connect(fn)
			actions[b[2]] = fn
			row.add_child(btn)
		col.add_child(row)
	UI.pop_in(card)
	return col


func _goal_row(goals: Dictionary, got: Dictionary) -> HFlowContainer:
	var row := HFlowContainer.new()
	row.alignment = FlowContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("h_separation", 14)
	for k in goals:
		var chip := PanelContainer.new()
		chip.add_theme_stylebox_override("panel", UI.pad(UI.box(UI.GHOST, 24, UI.GHOST_LINE, 2), 12, 6))
		var h := HBoxContainer.new()
		h.add_child(UI.goal_icon(str(k), 64))
		var need := int(goals[k]) - int(got.get(k, 0))
		h.add_child(UI.label(str(maxi(0, need)), 44, UI.INK, true, 5))
		chip.add_child(h)
		row.add_child(chip)
	return row


func _stars_row(n: int, size: float) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	for k in 3:
		var s := Icon.make("star", size * (1.25 if k == 1 else 1.0), UI.GOLD, k < n)
		row.add_child(s)
		UI.pop_in(s, 0.15 + k * 0.25)
		if k < n:
			get_tree().create_timer(0.2 + k * 0.25).timeout.connect(func(): Sfx.play("star", 1.0 + k * 0.12))
	return row


func show_level_card(n: int) -> void:
	level_n = n
	var lv := Levels.get_level(n)
	var parts: Array = [UI.label(Levels.palette(n).name.to_upper(), 24, UI.GOLD), UI.label("Level %d" % n, 70, UI.INK, true, 8), _goal_row(lv.goals, {})]
	parts.append(UI.label("Collect these in %d moves" % int(lv.moves), 30, UI.INK_SOFT, false))
	var card_key = lv.get("card")
	if card_key != null and Levels.CARDS.has(card_key) and not Save.seen("card_" + card_key):
		var box := PanelContainer.new()
		box.add_theme_stylebox_override("panel", UI.pad(UI.box(Color(0, 0, 0, 0.28), 26), 18, 14))
		var h := HBoxContainer.new()
		h.add_theme_constant_override("separation", 16)
		h.add_child(UI.goal_icon(card_key, 96))
		var v := VBoxContainer.new()
		v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		v.add_child(UI.label("New: " + Levels.CARDS[card_key][0], 32, UI.GOLD))
		var body := UI.label(Levels.CARDS[card_key][1], 26, UI.INK_SOFT, false)
		body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		body.custom_minimum_size = Vector2(340, 0)
		v.add_child(body)
		h.add_child(v)
		box.add_child(h)
		parts.append(box)
	show_card(parts, [["Map", "ghost", "close", close_modal], ["Play", "go", "start", func():
		if card_key != null and Levels.CARDS.has(card_key):
			Save.mark_seen("card_" + card_key)
		start_level(n)]])


# ---- Playing ----
func start_level(n: int) -> void:
	close_modal()
	level_n = n
	extra_used = false
	_set_palette(n)
	Music.play_for_level(n)
	game = GameScreen.new()
	_swap(game)
	game.setup(n, randi(), safe())
	game.leave.connect(_ask_leave)
	game.finished.connect(_on_finished)


func _ask_leave() -> void:
	if game == null or game.board.g.used == 0 or game.board.g.state != "play":
		show_map()
		return
	var streak := int(Save.data.streak)
	show_card([UI.label("Leave level?", 56), UI.label("You'll lose this try%s." % (" and your %d-win streak" % streak if streak > 0 else ""), 30, UI.INK_SOFT, false)],
		[["Keep playing", "ghost", "close", close_modal], ["Leave", "go", "leave", func():
			Save.data.streak = 0
			Save.write()
			show_map()]])


func _on_finished(win: bool) -> void:
	var g := game.board.g
	var lv := Levels.get_level(level_n)
	if win:
		var left := g.moves - g.used
		var frac := float(left) / float(lv.moves)
		var stars := 3 if frac >= 0.3 else (2 if frac >= 0.12 else 1)
		var prev := Save.stars(level_n)
		var gain := maxi(0, stars - prev)
		Save.data.stars[level_n - 1] = maxi(prev, stars)
		Save.data.streak = int(Save.data.streak) + 1
		var gift := ""
		if int(Save.data.streak) % 3 == 0:
			Save.data.boosters.hammer = Save.booster("hammer") + 1
			gift = "%d wins in a row: +1 hammer" % int(Save.data.streak)
		Save.data.chest = int(Save.data.chest) + gain
		var chests := 0
		while int(Save.data.chest) >= 9:
			Save.data.chest = int(Save.data.chest) - 9
			chests += 1
		for c in chests:
			Save.data.boosters.hammer = Save.booster("hammer") + 2
			Save.data.boosters.surge = Save.booster("surge") + 1
			Save.data.boosters.prism = Save.booster("prism") + 1
		Save.write()
		Sfx.play("win")
		Haptics.success()
		game.board.fx.confetti(game.board.size, 160)
		var title := "Perfect!" if stars == 3 else ("Great job!" if stars == 2 else "You did it!")
		var parts: Array = [UI.label("LEVEL %d COMPLETE" % level_n, 24, UI.GOLD), UI.label(title, 66, UI.INK, true, 8), _stars_row(stars, 110),
			UI.label("%d move%s to spare  ·  best chain %d" % [left, "" if left == 1 else "s", g.best], 28, UI.INK_SOFT, false)]
		if gift != "":
			parts.append(UI.label(gift, 28, UI.GOLD))
		var next := level_n < Levels.count()
		var after := func(go: Callable):
			if chests > 0:
				_chest_card(chests, go)
			else:
				go.call()
		show_card(parts, [["Map", "ghost", "map", func(): after.call(show_map)],
			["Next level" if next else "All done", "go", "next", func(): after.call(func(): show_level_card(level_n + 1) if next else show_map())]])
		return
	var need := g.left()
	if not extra_used:
		Sfx.play("lose")
		var warn := "Giving up ends your %d-win streak." % int(Save.data.streak) if int(Save.data.streak) > 0 else "One free top-up per level."
		show_card([UI.label("OUT OF MOVES", 24, UI.GOLD), UI.label("So close!" if need <= 5 else "Almost!", 66, UI.INK, true, 8),
			UI.label("You only needed %d more." % need if need <= 5 else "%d left to collect." % need, 30, UI.INK_SOFT, false),
			_goal_row(g.goals, g.got), UI.label(warn, 24, UI.INK_SOFT, false)],
			[["Give up", "ghost", "giveup", _lost], ["+3 moves · free", "go", "more", func():
				extra_used = true
				close_modal()
				game.ended = false
				game.board.add_moves(3)]])
		return
	Sfx.play("lose")
	_lost()


func _lost() -> void:
	var had := int(Save.data.streak)
	Save.data.streak = 0
	Save.write()
	show_card([UI.label("LEVEL %d" % level_n, 24, UI.GOLD), UI.label("Level failed", 62, UI.INK, true, 8),
		UI.label(("Your %d-win streak is over. " % had if had > 0 else "") + "Every try deals a new board.", 30, UI.INK_SOFT, false)],
		[["Map", "ghost", "map", show_map], ["Try again", "go", "retry", func(): start_level(level_n)]])


func _chest_card(n: int, then: Callable) -> void:
	Sfx.play("chest")
	Haptics.success()
	var icon := Icon.make("chest", 150)
	show_card([UI.label("9 STARS COLLECTED", 24, UI.GOLD), icon, UI.label("Chest opened!", 60, UI.INK, true, 8),
		UI.label("+%d hammers, +%d surge, +%d prism" % [2 * n, n, n], 32, UI.INK_SOFT, false)], [["Collect", "go", "collect", then]])
	UI.pop_in(icon, 0.1)


func _daily_gift() -> void:
	var today := Save.today()
	if Save.data.daily == today:
		return
	var first := String(Save.data.daily) == ""
	Save.data.daily = today
	var pick: String = ["hammer", "surge", "prism"][hash(today) % 3]
	Save.data.boosters[pick] = Save.booster(pick) + 1
	Save.write()
	if first:
		return
	var icon := Icon.make(pick, 130)
	show_card([UI.label("DAILY GIFT", 24, UI.GOLD), icon, UI.label("Welcome back!", 58, UI.INK, true, 8),
		UI.label("Here's a free %s for today." % pick, 30, UI.INK_SOFT, false)], [["Thanks", "go", "close", close_modal]])


func show_settings() -> void:
	var sound := UI.button("Sound: " + ("on" if Save.data.sound else "off"), "ghost", 34)
	sound.pressed.connect(func():
		Save.data.sound = not Save.data.sound
		Save.write()
		sound.text = "Sound: " + ("on" if Save.data.sound else "off"))
	var buzz := UI.button("Vibration: " + ("on" if Save.data.haptics else "off"), "ghost", 34)
	buzz.pressed.connect(func():
		Save.data.haptics = not Save.data.haptics
		Save.write()
		buzz.text = "Vibration: " + ("on" if Save.data.haptics else "off"))
	var tune := UI.button("Music: " + ("on" if Music.enabled() else "off"), "ghost", 34)
	tune.pressed.connect(func():
		Music.set_enabled(not Music.enabled())
		tune.text = "Music: " + ("on" if Music.enabled() else "off"))
	var reset := UI.button("Reset progress", "ghost", 30)
	var armed := [false]
	reset.pressed.connect(func():
		if not armed[0]:
			armed[0] = true
			reset.text = "Press again to erase all stars"
			return
		Save.data = Save._blank()
		Save.write()
		show_map())
	var credits := UI.label("Font: Fredoka (SIL Open Font License). Sound effects and music made with ElevenLabs.", 22, UI.INK_SOFT, false)
	show_card([UI.label("Settings", 58, UI.INK, true, 8), sound, tune, buzz, reset, credits], [["Done", "go", "close", close_modal]])


# ---- Toast ----
func _build_toast() -> void:
	toast_panel = PanelContainer.new()
	toast_panel.add_theme_stylebox_override("panel", UI.pad(UI.box(Color(0.08, 0.03, 0.24, 0.94), 26, UI.GHOST_LINE, 2), 26, 16))
	toast_panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	toast_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	toast_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	toast_label = UI.label("", 30)
	toast_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	toast_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	toast_label.custom_minimum_size = Vector2(560, 0)
	toast_panel.add_child(toast_label)
	toast_panel.modulate.a = 0.0
	add_child(toast_panel)
	add_to_group("toast")


func show_toast(text: String) -> void:
	toast_label.text = text
	toast_panel.offset_top = 210 + safe().y
	_toast_t = 2.6


func _process(dt: float) -> void:
	_toast_t -= dt
	toast_panel.modulate.a = clampf(_toast_t * 3.0, 0.0, 1.0)
	if game != null and is_instance_valid(game):
		Save.data.played_seconds = float(Save.data.played_seconds) + dt


# ---- Hooks for automated tests in the web build ----
func _web_hooks() -> void:
	if not OS.has_feature("web"):
		return
	var w = JavaScriptBridge.get_interface("window")
	if w == null:
		return
	var state := JavaScriptBridge.create_callback(func(_args):
		var d: Dictionary = game.debug_state() if game != null and is_instance_valid(game) else {"screen": "map"}
		d["modal"] = modal_layer.get_child_count() > 0
		d["actions"] = actions.keys()
		d["win_size"] = [DisplayServer.window_get_size().x, DisplayServer.window_get_size().y]
		d["vp_size"] = [get_viewport().get_visible_rect().size.x, get_viewport().get_visible_rect().size.y]
		w.chargeLast = JSON.stringify(d))
	var act := JavaScriptBridge.create_callback(func(args):
		var name := String(args[0])
		if actions.has(name):
			actions[name].call())
	var start := JavaScriptBridge.create_callback(func(args):
		var n := int(args[0])
		for i in range(n - 1):
			if Save.stars(i + 1) == 0:
				Save.data.stars[i] = 1
		Save.data.seen["card_stone"] = true
		start_level(n))
	var tap := JavaScriptBridge.create_callback(func(args):
		if game != null and is_instance_valid(game):
			var i := int(args[0])
			game.board.tap_at(game.board.cpos(i)))
	_js_refs = [state, act, start, tap]
	w.chargeState = state
	w.chargeAction = act
	w.chargeStart = start
	w.chargeTap = tap
