## The board on screen: input, the step-by-step chain animation, falling pieces, sparks, smog and hints.
## All rules live in ChargeBoard; this only shows what a move did.
class_name BoardView
extends Control

signal moved
signal booster_used(name: String)
signal special_made(kind: String)

const CALLOUTS := [[5, "Nice!"], [9, "Great!"], [14, "Amazing!"], [22, "Incredible!"], [32, "Unbelievable!"]]

var g: ChargeBoard
var mode := ""                  # "", "hammer", "surge" or "prism"
var tile := Color("2a1760")
var stage: Control
var fx: Fx
var items := {}                 # piece id -> PieceView
var cs := 80.0
var origin := Vector2.ZERO
var queue: Array = []
var wait := 0.0
var shake := 0.0
var idle := 0.0
var hinted := -1
var tile_box := StyleBoxFlat.new()


func setup(def: Dictionary, seed: int, tile_color: Color) -> void:
	g = ChargeBoard.create(def, seed)
	tile = tile_color
	mouse_filter = Control.MOUSE_FILTER_STOP
	stage = Control.new()
	stage.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(stage)
	fx = Fx.new()
	fx.z_index = 5
	add_child(fx)
	tile_box.set_corner_radius_all(14)
	tile_box.anti_aliasing = true
	resized.connect(_layout)
	_sync(true)


func _layout() -> void:
	cs = floorf(minf(size.x / g.w, size.y / g.h))
	origin = ((size - Vector2(g.w, g.h) * cs) / 2.0).floor()
	stage.position = origin
	stage.size = Vector2(g.w, g.h) * cs
	fx.size = size
	queue_redraw()


func cpos(i: int) -> Vector2:
	return origin + Vector2(i % g.w + 0.5, i / g.w + 0.5) * cs


func busy() -> bool:
	return queue.size() > 0 or wait > 0.0 or _moving()


func _moving() -> bool:
	for it in items.values():
		if it.moving():
			return true
	return false


func add_moves(n: int) -> void:
	g.moves += n
	g.state = "play"
	moved.emit()


# ---- Keeping the pictures in step with the rules ----
func _sync(hard: bool) -> void:
	var seen := {}
	for i in g.cells.size():
		var c = g.cells[i]
		if c == null:
			continue
		seen[c.id] = true
		var x: int = i % g.w
		var y: int = i / g.w
		var it: PieceView = items.get(c.id)
		if it == null:
			it = _make(c, x, y)
		else:
			it.refresh(c)
			it.tx = x
			it.ty = y
			if hard:
				it.gx = x
				it.gy = y
	for id in items.keys():
		if not seen.has(id):
			items[id].queue_free()
			items.erase(id)


func _make(c: Dictionary, x: int, y: int) -> PieceView:
	var it := PieceView.new()
	stage.add_child(it)
	it.set_cell(c, x, y, true)
	it.step(0.0, cs)
	items[c.id] = it
	return it


func _remove(id) -> void:
	if items.has(id):
		items[id].queue_free()
		items.erase(id)


# ---- A tiny timeline: run a step, wait, or wait until everything has landed ----
func _add(fn: Callable, after := 0.0, settle := false) -> void:
	queue.append({"fn": fn, "after": after, "settle": settle, "settling": false})


func _tick(dt: float) -> void:
	if wait > 0.0:
		wait -= dt
		return
	while queue.size() > 0:
		var e: Dictionary = queue[0]
		if e.settling:
			if _moving():
				return
			queue.pop_front()
			wait = e.after
			if wait > 0.0:
				return
			continue
		e.fn.call()
		if e.settle:
			e.settling = true
			return
		queue.pop_front()
		wait = e.after
		if wait > 0.0:
			return


# ---- Input ----
func _gui_input(ev: InputEvent) -> void:
	if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
		accept_event()
		tap_at(ev.position)


func tap_at(local: Vector2) -> void:
	if busy() or g.state != "play":
		return
	var p := local - origin
	var x := int(floorf(p.x / cs))
	var y := int(floorf(p.y / cs))
	if x < 0 or y < 0 or x >= g.w or y >= g.h or not g.mask[y * g.w + x]:
		return
	_tap(y * g.w + x)


func _refuse(i: int) -> void:
	var c = g.cells[i]
	if c != null and items.has(c.id):
		items[c.id].wiggle = 0.35
	Sfx.play("stone_hit", 0.8, -6.0)
	Haptics.thud()


func _tap(i: int) -> void:
	idle = 0.0
	_clear_hint()
	var used := mode
	var res = null
	match mode:
		"hammer":
			res = g.move(i, true)
		"surge":
			res = g.surge(i)
		"prism":
			var r = g.prism(i)
			if r == null:
				_refuse(i)
				return
			var it: PieceView = items.get(r.cell.id)
			if it:
				it.refresh(r.cell)
				it.bounce = 1.0
				it.flash = 1.0
			fx.sparkle(cpos(i), 16, cs * 1.5)
			Sfx.play("special")
			Haptics.heavy()
			mode = ""
			booster_used.emit("prism")
			moved.emit()
			return
		_:
			res = g.move(i)
	if res == null:
		_refuse(i)
		return
	if used != "":
		mode = ""
		booster_used.emit(used)
	if used == "hammer":
		fx.ring(cpos(i), 4.0, cs * 1.5, UI.GOLD, 0.45, 9.0)
		_shake(10.0)
		Sfx.play("hammer")
		Haptics.heavy()
	elif used == "surge":
		fx.ring(cpos(i), cs * 0.2, cs * 1.9, Color("7fe7ff"), 0.5, 8.0)
		Sfx.play("special", 1.25)
		Haptics.thud()
	if res.charged != null:
		var it: PieceView = items.get(res.charged.id)
		if it:
			it.data.p = res.charged.p
			it.bounce = 1.0
		Sfx.play("charge", 0.85 + res.charged.p * 0.15)
		Haptics.tap()
		_after(res)
		return
	for k in res.steps.size():
		_add(_wave.bind(res.steps[k], k), 0.095)
	_after(res)


func _wave(st: Dictionary, k: int) -> void:
	for b in st.bursts:
		_burst_fx(b.i, b.c, k, b.s)
		_remove(b.id)
	for b in st.blasts:
		_burst_fx(b.i, b.c, k, 0)
		_remove(b.id)
	for c in st.charged:
		var it: PieceView = items.get(c.id)
		if it:
			it.data.p = mini(c.p, 3)
			it.bounce = 1.0
	for c in st.thawed:
		var it: PieceView = items.get(c.id)
		if it:
			it.data.ice = c.ice
			it.refresh(it.data)
			it.flash = 0.6
		fx.burst(cpos(c.i), Color("dff6ff"), 12, cs * 3.2, cs * 0.08)
		Sfx.play("ice_break" if c.ice == 0 else "ice_crack", randf_range(0.95, 1.1))
	for c in st.cracked:
		fx.burst(cpos(c.i), Color("a9a3bd"), 10, cs * 3.0, cs * 0.1)
		var it: PieceView = items.get(c.id)
		if c.hp <= 0:
			_remove(c.id)
			Sfx.play("stone_break")
			_shake(5.0)
		else:
			if it:
				it.data.hp = c.hp
				it.refresh(it.data)
				it.wiggle = 0.3
				it.flash = 0.5
			Sfx.play("stone_hit", randf_range(0.9, 1.1))
	for c in st.smog:
		fx.burst(cpos(c.i), Color("9a6cc0"), 14, cs * 2.6, cs * 0.14)
		_remove(c.id)
		Sfx.play("smog_clear")
	if st.bursts.size() + st.blasts.size() > 0:
		Sfx.pop(k)
		Haptics.burst(k)
	if k >= 3:
		_shake(minf(12.0, k * 1.6))


func _burst_fx(i: int, c: int, k: int, s: int) -> void:
	var p := cpos(i)
	var col: Color = UI.PIECES[clampi(c, 1, 5)][1]
	fx.burst(p, col, 10, cs * 4.5, cs * 0.085)
	fx.ring(p, cs * 0.25, cs * (0.85 + mini(k, 6) * 0.06), col, 0.4, 5.0)
	if s == 1:
		fx.beam(Vector2(origin.x, p.y), Vector2(origin.x + g.w * cs, p.y), col, cs * 0.5)
		fx.beam(Vector2(p.x, origin.y), Vector2(p.x, origin.y + g.h * cs), col, cs * 0.5)
		_shake(12.0)
		Sfx.play("nova")
		Haptics.heavy()
	elif s == 2:
		fx.ring(p, cs * 0.5, cs * 9.0, Color.WHITE, 0.7, 12.0)
		_shake(14.0)
		Sfx.play("prism")
		Haptics.heavy()
	else:
		var x := i % g.w
		var y := i / g.w
		for d in 4:
			var nx: int = x + ChargeBoard.DX[d]
			var ny: int = y + ChargeBoard.DY[d]
			if nx >= 0 and ny >= 0 and nx < g.w and ny < g.h and g.mask[ny * g.w + nx]:
				fx.zap(p, cpos(ny * g.w + nx), col)


func _after(res: Dictionary) -> void:
	_add(func():
		if res.special != null:
			var c: Dictionary = res.special.cell
			var it := _make(c, res.special.i % g.w, res.special.i / g.w)
			it.grow = 0.0
			it.flash = 1.0
			fx.sparkle(cpos(res.special.i), 16, cs * 1.6)
			Sfx.play("special")
			Haptics.heavy()
			special_made.emit("prism" if c.s == 2 else "nova")
		for f in res.falls:
			var it: PieceView = items.get(f.id)
			if it:
				it.tx = f.to % g.w
				it.ty = f.to / g.w
		for s in res.spawns:
			var x: int = s.i % g.w
			var y: int = s.i / g.w
			var it := _make(s.cell, x, y)
			it.gy = y - s.drop - 0.4
			it.step(0.0, cs)
		var word := ""
		for pair in CALLOUTS:
			if res.chain >= pair[0]:
				word = pair[1]
		if word != "":
			fx.callout(word, origin + Vector2(g.w * cs / 2.0, g.h * cs * 0.42), int(cs * (0.95 + 0.1 * CALLOUTS.size())))
			if res.chain >= 14:
				fx.sparkle(origin + Vector2(g.w * cs / 2.0, g.h * cs * 0.42), 24, cs * 4.0)
	, 0.0, true)
	_add(func():
		for sp in res.sparks:
			var it: PieceView = items.get(sp.id)
			fx.sparkle(cpos(sp.i), 18, cs * 1.2)
			fx.ring(cpos(sp.i), cs * 0.3, cs * 1.4, UI.GOLD, 0.5, 6.0)
			Sfx.play("spark")
			Haptics.thud()
			if it:
				items.erase(sp.id)
				var t := it.create_tween().set_parallel(true)
				t.tween_property(it, "position:y", it.position.y - cs * 2.5, 0.45).set_ease(Tween.EASE_OUT)
				t.tween_property(it, "modulate:a", 0.0, 0.45)
				t.chain().tween_callback(it.queue_free)
		if res.spread != null:
			_remove(res.spread.from)
			if g.cells[res.spread.i] != null:
				var it := _make(g.cells[res.spread.i], res.spread.i % g.w, res.spread.i / g.w)
				it.grow = 0.2
			fx.burst(cpos(res.spread.i), Color("6b3f8f"), 14, cs * 2.0, cs * 0.12)
			Sfx.play("smog_spread")
		_sync(false)
		idle = 0.0
		moved.emit()
	, 0.05)


# ---- Hints: after a quiet spell, the best tap gently pulses ----
func _best_move() -> int:
	var best := -1
	var best_v := -1e9
	var before := g.left()
	for i in g.cells.size():
		if not g.tappable(i):
			continue
		var c := g.clone()
		var r = c.move(i)
		if r == null:
			continue
		var v := 0.0
		if r.charged != null:
			v = 0.1 * r.charged.p
		else:
			v = (before - c.left()) * 3.0 + r.chain + (6.0 if r.special != null else 0.0)
		if v > best_v:
			best_v = v
			best = i
	return best


func _clear_hint() -> void:
	if hinted >= 0:
		for it in items.values():
			it.hint = false
	hinted = -1


func _shake(amount: float) -> void:
	shake = maxf(shake, amount)


func _process(dt: float) -> void:
	if g == null:
		return
	_tick(dt)
	for it in items.values():
		it.step(dt, cs)
	shake = maxf(0.0, shake - dt * 40.0)
	var off := Vector2(randf_range(-1, 1), randf_range(-1, 1)) * shake
	stage.position = origin + off
	fx.position = off
	if not busy() and g.state == "play" and mode == "":
		idle += dt
		if idle > 6.0 and hinted < 0:
			hinted = _best_move()
			if hinted >= 0 and g.cells[hinted] != null and items.has(g.cells[hinted].id):
				items[g.cells[hinted].id].hint = true


func _draw() -> void:
	var pad := cs * 0.12
	var panel := StyleBoxFlat.new()
	panel.bg_color = Color(0.04, 0.02, 0.15, 0.5)
	panel.set_corner_radius_all(int(cs * 0.3))
	panel.border_color = Color(1, 1, 1, 0.12)
	panel.set_border_width_all(2)
	panel.anti_aliasing = true
	draw_style_box(panel, Rect2(origin - Vector2(pad, pad), Vector2(g.w, g.h) * cs + Vector2(pad, pad) * 2.0))
	for y in g.h:
		for x in g.w:
			if not g.mask[y * g.w + x]:
				continue
			tile_box.bg_color = Color(tile.lightened(0.12), 0.55) if (x + y) % 2 == 0 else Color(tile, 0.55)
			draw_style_box(tile_box, Rect2(origin + Vector2(x, y) * cs + Vector2(2, 2), Vector2(cs, cs) - Vector2(4, 4)))
