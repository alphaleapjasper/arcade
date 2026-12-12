## Playing one level: moves left, goals, the board, and the three boosters.
class_name GameScreen
extends Control

signal leave
signal finished(win: bool)

const TIPS := {
	1: "Tap an orb to add a charge. The dots show how full it is.",
	2: "At 4 charges an orb bursts and charges its neighbours. Tap orbs with 3 dots.",
	3: "Set off 6 in one chain for a Nova, 10 for a Prism.",
}
const BOOSTERS := ["hammer", "surge", "prism"]
const BOOSTER_TIPS := {"hammer": "Tap any piece to smash it. No move used.", "surge": "Tap a spot to add a charge to everything around it.", "prism": "Tap an orb to turn it into a Prism."}

var n := 1
var lv := {}
var board: BoardView
var moves_label: Label
var moves_panel: PanelContainer
var goal_chips := {}
var tip: Label
var booster_buttons := {}
var ended := false
var last_got := {}
var _t := 0.0


func setup(level_n: int, seed: int, safe: Vector4) -> void:
	n = level_n
	lv = Levels.get_level(n)
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", int(24 + safe.x))
	margin.add_theme_constant_override("margin_top", int(18 + safe.y))
	margin.add_theme_constant_override("margin_right", int(24 + safe.z))
	margin.add_theme_constant_override("margin_bottom", int(18 + safe.w))
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(margin)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 14)
	col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_child(col)

	# Top row: leave, moves, goals.
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 16)
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_child(top)
	var back := UI.button("", "round")
	back.add_child(_centered(Icon.make("close", 40, UI.INK)))
	back.pressed.connect(func(): leave.emit())
	back.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	top.add_child(back)

	moves_panel = PanelContainer.new()
	moves_panel.custom_minimum_size = Vector2(136, 136)
	moves_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var mbox := VBoxContainer.new()
	mbox.alignment = BoxContainer.ALIGNMENT_CENTER
	mbox.add_theme_constant_override("separation", -6)
	moves_label = UI.label("0", 60, UI.INK, true, 6)
	moves_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var ml := UI.label("MOVES", 18, Color(1, 1, 1, 0.85))
	ml.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	mbox.add_child(moves_label)
	mbox.add_child(ml)
	moves_panel.add_child(mbox)
	top.add_child(moves_panel)

	var goals := HFlowContainer.new()
	goals.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	goals.alignment = FlowContainer.ALIGNMENT_END
	goals.add_theme_constant_override("h_separation", 10)
	goals.add_theme_constant_override("v_separation", 10)
	goals.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(goals)
	for k in lv.goals:
		var chip := PanelContainer.new()
		chip.add_theme_stylebox_override("panel", UI.pad(UI.box(UI.GHOST, 22, UI.GHOST_LINE, 2), 10, 6))
		chip.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 6)
		row.add_child(UI.goal_icon(str(k), 54))
		var num := UI.label("0", 38, UI.INK, true, 4)
		row.add_child(num)
		var check := Icon.make("check", 38, UI.OK)
		check.visible = false
		row.add_child(check)
		chip.add_child(row)
		goals.add_child(chip)
		goal_chips[str(k)] = {"chip": chip, "num": num, "check": check}

	var tag := UI.label("%s  ·  Level %d" % [Levels.palette(n).name, n], 24, UI.INK, false, 6)
	tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	col.add_child(tag)

	board = BoardView.new()
	board.size_flags_vertical = Control.SIZE_EXPAND_FILL
	board.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var def: Dictionary = lv.duplicate(true)
	board.setup(def, seed, Levels.palette(n).tile, Levels.palette(n).band)
	board.moved.connect(_refresh)
	board.booster_used.connect(_on_booster_used)
	board.special_made.connect(_on_special)
	col.add_child(board)

	# Bottom row: a tip, then the boosters.
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 12)
	foot.custom_minimum_size = Vector2(0, 112)
	foot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	col.add_child(foot)
	tip = UI.label(TIPS.get(n, ""), 24, UI.INK_SOFT, false)
	tip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tip.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tip.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	foot.add_child(tip)
	for b in BOOSTERS:
		var btn := UI.button("", "round")
		btn.custom_minimum_size = Vector2(104, 104)
		btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		btn.add_child(_centered(Icon.make(b, 58)))
		var badge := UI.label("0", 24, UI.INK, true, 5)
		badge.position = Vector2(70, -6)
		btn.add_child(badge)
		btn.pressed.connect(_toggle_booster.bind(b))
		foot.add_child(btn)
		booster_buttons[b] = {"button": btn, "badge": badge}
	last_got = board.g.got.duplicate()
	_refresh()


func _centered(c: Control) -> CenterContainer:
	var cc := CenterContainer.new()
	cc.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	cc.mouse_filter = Control.MOUSE_FILTER_IGNORE
	cc.add_child(c)
	return cc


func _toggle_booster(name: String) -> void:
	if board.busy() or board.g.state != "play":
		return
	if board.mode == name:
		board.mode = ""
	elif Save.booster(name) > 0:
		board.mode = name
		get_tree().call_group("toast", "show_toast", BOOSTER_TIPS[name])
	_refresh()


func _on_booster_used(name: String) -> void:
	Save.use_booster(name)
	_refresh()


func _on_special(kind: String) -> void:
	var key := "special_" + kind
	if not Save.seen(key):
		Save.mark_seen(key)
		var text := "Nova! Tap it to clear its row and column." if kind == "nova" else "Prism! Tap it to burst every orb of its colour."
		get_tree().call_group("toast", "show_toast", text)


func _refresh() -> void:
	var g := board.g
	var left := maxi(0, g.moves - g.used)
	moves_label.text = str(left)
	var low := left <= 5 and g.state == "play"
	var st := UI.box(Color("e8455f") if low else Color("6a45d6"), 68, Color(1, 1, 1, 0.25), 3)
	st.border_width_bottom = 8
	st.border_color = Color("8f1530") if low else Color("2c1678")
	moves_panel.add_theme_stylebox_override("panel", st)
	for k in goal_chips:
		var chip: Dictionary = goal_chips[k]
		var need := maxi(0, int(g.goals[k]) - int(g.got[k]))
		chip.num.text = str(need)
		chip.num.visible = need > 0
		chip.check.visible = need == 0
		if need == 0:
			chip.chip.add_theme_stylebox_override("panel", UI.pad(UI.box(Color(0.21, 0.82, 0.44, 0.25), 22, Color(0.21, 0.82, 0.44, 0.7), 2), 10, 6))
		if int(g.got[k]) != int(last_got.get(k, 0)):
			chip.chip.pivot_offset = chip.chip.size / 2
			var t: Tween = chip.chip.create_tween()
			t.tween_property(chip.chip, "scale", Vector2(1.15, 1.15), 0.08)
			t.tween_property(chip.chip, "scale", Vector2.ONE, 0.14)
	last_got = g.got.duplicate()
	for b in booster_buttons:
		var e: Dictionary = booster_buttons[b]
		e.badge.text = str(Save.booster(b))
		var on: bool = board.mode == b
		e.button.modulate = Color(1, 1, 1, 1.0 if Save.booster(b) > 0 or on else 0.4)
		e.button.add_theme_stylebox_override("normal", UI.box(UI.GOLD if on else UI.GHOST, 60, UI.GOLD if on else UI.GHOST_LINE, 3))
	if g.used > 0 and tip.text != "" and n > 3:
		tip.text = ""
	elif g.used > 0 and n <= 3:
		tip.modulate.a = 0.7


func _process(dt: float) -> void:
	_t += dt
	if not ended and board.g.state != "play" and not board.busy():
		ended = true
		await get_tree().create_timer(0.45).timeout
		finished.emit(board.g.state == "win")
	if moves_panel and board.g.state == "play" and board.g.moves - board.g.used <= 5:
		moves_panel.pivot_offset = moves_panel.size / 2
		var k := 1.0 + 0.05 * maxf(0.0, sin(_t * 7.0))
		moves_panel.scale = Vector2(k, k)


## For automated tests in the web build.
func debug_state() -> Dictionary:
	var g := board.g
	var cells: Array = []
	var xf := board.get_global_transform_with_canvas()
	for i in g.cells.size():
		var c = g.cells[i]
		var p: Vector2 = xf * board.cpos(i)
		cells.append({"i": i, "x": p.x, "y": p.y, "tap": g.tappable(i), "p": c.p if c != null and c.k == "orb" else 0, "s": c.s if c != null and c.k == "orb" else 0})
	return {"screen": "game", "level": n, "state": g.state, "used": g.used, "moves": g.moves, "busy": board.busy(), "left": g.left(), "cells": cells}
