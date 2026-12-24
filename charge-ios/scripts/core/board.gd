## Charge rules. A line-by-line port of charge-core/src/charge-core.js, which stays the master copy.
## tests/vectors.json (made from the JavaScript) must replay here to the identical board after every action.
##
## A cell is null (empty for a moment) or a Dictionary:
##   orb   {k="orb", id, c, p, s, ice}   c colour 1-5, p charge 1-3, s 0 plain / 1 Nova / 2 Prism, ice 0-2
##   stone {k="stone", id, hp}           hp 1-3
##   spark {k="spark", id}               falls; collected at the bottom of its column
##   smog  {k="smog", id}                fixed; cleared by a neighbouring burst; spreads when a move clears none
## mask[i] == 0 marks a hole.
class_name ChargeBoard
extends RefCounted

const DX := [0, 1, 0, -1]
const DY := [-1, 0, 1, 0]
const M32 := 0xFFFFFFFF

var w := 7
var h := 9
var colors := 4
var pw: Array = [0.4, 0.35, 0.25]
var cells: Array = []
var mask: Array = []
var goals := {}
var got := {}
var moves := 99
var used := 0
var rng := 0
var ids := 0
var state := "play"
var best := 0
var sparks_left := 0
var spark_max := 2
var spark_rate := 0.12

# Scratch state while a chain resolves.
var _st := {}
var _next: Array = []
var _queue: Array = []
var _gone := {}
var _res := {}
var _on_board := 0


# ---- Random numbers: mulberry32, bit-for-bit the same as the JavaScript ----
static func _imul(a: int, b: int) -> int:
	a &= M32
	b &= M32
	var lo := (a & 0xFFFF) * b
	var hi := ((a >> 16) * b) & 0xFFFF
	return (lo + (hi << 16)) & M32


func rand() -> float:
	rng = (rng + 0x6D2B79F5) & M32
	var t := _imul(rng ^ (rng >> 15), rng | 1)
	t = (t ^ ((t + _imul(t ^ (t >> 7), t | 61)) & M32)) & M32
	return float((t ^ (t >> 14)) & M32) / 4294967296.0


func _orb() -> Dictionary:
	var r := rand()
	var c := 1 + int(floor(rand() * colors))
	var p := 1 if r < pw[0] else (2 if r < pw[0] + pw[1] else 3)
	ids += 1
	return {"k": "orb", "id": ids, "c": c, "p": p, "s": 0, "ice": 0}


static func is_fixed(c) -> bool:
	return c != null and (c.k == "smog" or (c.k == "orb" and c.ice > 0))


static func is_plain(c) -> bool:
	return c != null and c.k == "orb" and c.ice == 0 and c.s == 0


static func _int(d: Dictionary, key: String, fallback: int) -> int:
	return int(d[key]) if d.has(key) and d[key] != null else fallback


static func create(def: Dictionary, seed: int) -> ChargeBoard:
	var g := ChargeBoard.new()
	g.w = _int(def, "w", 7)
	g.h = _int(def, "h", 9)
	g.colors = _int(def, "colors", 4)
	if def.has("pw"):
		g.pw = def.pw
	g.goals = {}
	for k in def.goals:
		g.goals[str(k)] = int(def.goals[k])
	g.moves = _int(def, "moves", 99)
	g.rng = (seed & M32) ^ 0x2C1B3C6D
	g.sparks_left = _int(def, "sparks", 0)
	g.spark_max = _int(def, "sparkMax", 2)
	g.spark_rate = float(def.sparkRate) if def.has("sparkRate") else 0.12
	for k in g.goals:
		g.got[k] = 0
	var holes := {}
	for i in def.get("holes", []):
		holes[int(i)] = true
	for i in g.w * g.h:
		g.mask.append(0 if holes.has(i) else 1)
		g.cells.append(null if holes.has(i) else g._orb())
	var stone_hp := _int(def, "stoneHp", 2)
	g._put(_int(def, "stones", 0), "stone", stone_hp, -1, -1)
	g._put(_int(def, "stones3", 0), "stone", 3, -1, -1)
	g._put(_int(def, "ice", 0), "ice", 1, -1, -1)
	g._put(_int(def, "ice2", 0), "ice", 2, -1, -1)
	g._put(_int(def, "smog", 0), "smog", 0, g.h / 2, -1)
	var start := mini(g.sparks_left, _int(def, "sparkStart", 2))
	g._put(start, "spark", 0, 0, 2)
	return g


# A free cell for an obstacle: a plain orb, not in the top row (unless lo says so), not a column's bottom cell.
func _free(lo: int, hi: int) -> int:
	var lo2 := 1 if lo < 0 else lo
	var hi2 := h - 1 if hi < 0 else hi
	for guard in 5000:
		var i := int(floor(rand() * cells.size()))
		var y := i / w
		if y < lo2 or y > hi2:
			continue
		if not is_plain(cells[i]) or i == bottom(i % w):
			continue
		return i
	return -1


func _put(n: int, what: String, v: int, lo: int, hi: int) -> void:
	for k in n:
		var i := _free(lo, hi)
		if i < 0:
			continue
		match what:
			"stone":
				ids += 1
				cells[i] = {"k": "stone", "id": ids, "hp": v}
			"ice":
				cells[i].ice = v
			"smog":
				ids += 1
				cells[i] = {"k": "smog", "id": ids}
			"spark":
				ids += 1
				cells[i] = {"k": "spark", "id": ids}
				sparks_left -= 1


## The lowest real cell of column x.
func bottom(x: int) -> int:
	for y in range(h - 1, -1, -1):
		if mask[y * w + x]:
			return y * w + x
	return -1


func clone() -> ChargeBoard:
	var g := ChargeBoard.new()
	g.w = w; g.h = h; g.colors = colors; g.pw = pw; g.mask = mask
	g.goals = goals.duplicate(); g.got = got.duplicate()
	g.moves = moves; g.used = used; g.rng = rng; g.ids = ids; g.state = state; g.best = best
	g.sparks_left = sparks_left; g.spark_max = spark_max; g.spark_rate = spark_rate
	for c in cells:
		g.cells.append(null if c == null else c.duplicate())
	return g


func left() -> int:
	var n := 0
	for k in goals:
		n += maxi(0, goals[k] - got[k])
	return n


func _count(k) -> void:
	var key := str(k)
	if got.has(key):
		got[key] += 1


func tappable(i: int) -> bool:
	var c = cells[i]
	return c != null and c.k == "orb" and c.ice == 0


static func _step0() -> Dictionary:
	return {"bursts": [], "blasts": [], "charged": [], "thawed": [], "cracked": [], "smog": []}


static func _new_res(i: int) -> Dictionary:
	return {"steps": [], "special": null, "falls": [], "spawns": [], "sparks": [], "spread": null, "chain": 0, "tapped": i, "charged": null, "cleared": 0}


# ---- Chains ----
func _push(j: int) -> void:
	if not _gone.has(j) and not _next.has(j) and not _queue.has(j):
		_next.append(j)


func _hit_stone(j: int, c: Dictionary) -> void:
	c.hp -= 1
	if c.hp <= 0:
		cells[j] = null
		_count("stone")
	_st.cracked.append({"i": j, "id": c.id, "hp": c.hp})


func _clear_smog(j: int, c: Dictionary) -> void:
	cells[j] = null
	_count("smog")
	_res.cleared += 1
	_st.smog.append({"i": j, "id": c.id})


func _charge(j: int) -> void:
	var c = cells[j]
	if c == null or _gone.has(j):
		return
	if c.k == "stone":
		_hit_stone(j, c); return
	if c.k == "smog":
		_clear_smog(j, c); return
	if c.k == "spark":
		return
	if c.ice > 0:
		c.ice -= 1
		if c.ice == 0:
			_count("ice")
		_st.thawed.append({"i": j, "id": c.id, "ice": c.ice})
		return
	if c.s > 0:
		_push(j); return
	if c.p < 4:
		c.p += 1
		_st.charged.append({"i": j, "id": c.id, "p": c.p})
	if c.p >= 4:
		_push(j)


func _blast(j: int) -> void:
	var c = cells[j]
	if c == null or _gone.has(j):
		return
	if c.k == "stone":
		_hit_stone(j, c); return
	if c.k == "smog":
		_clear_smog(j, c); return
	if c.k == "spark":
		return
	if c.s > 0:
		_push(j); return
	if c.ice > 0:
		c.ice = 0
		_count("ice")
	cells[j] = null
	_gone[j] = true
	_count(c.c)
	_res.chain += 1
	_st.blasts.append({"i": j, "id": c.id, "c": c.c})


func _chain(queue: Array, res: Dictionary) -> void:
	_res = res
	_gone = {}
	_queue = queue
	while _queue.size() > 0:
		_st = _step0()
		_next = []
		for j in _queue:
			var c = cells[j]
			if c == null or _gone.has(j):
				continue
			cells[j] = null
			_gone[j] = true
			_count(c.c)
			res.chain += 1
			_st.bursts.append({"i": j, "id": c.id, "c": c.c, "s": c.s})
			var x: int = j % w
			var y: int = (j - x) / w
			if c.s == 1:
				for k in w:
					if mask[y * w + k]:
						_blast(y * w + k)
				for k in h:
					if mask[k * w + x]:
						_blast(k * w + x)
			elif c.s == 2:
				for k in cells.size():
					var o = cells[k]
					if o != null and o.k == "orb" and o.c == c.c:
						_blast(k)
			else:
				for d in 4:
					var nx: int = x + DX[d]
					var ny: int = y + DY[d]
					if nx >= 0 and ny >= 0 and nx < w and ny < h and mask[ny * w + nx]:
						_charge(ny * w + nx)
		res.steps.append(_st)
		_queue = _next
	if res.chain > best:
		best = res.chain


# ---- Falling, refilling, sparks ----
func _spawn_piece() -> Dictionary:
	if sparks_left > 0 and _on_board < spark_max and rand() < spark_rate:
		sparks_left -= 1
		_on_board += 1
		ids += 1
		return {"k": "spark", "id": ids}
	return _orb()


func _gravity(res: Dictionary) -> void:
	_on_board = 0
	for c in cells:
		if c != null and c.k == "spark":
			_on_board += 1
	for x in w:
		var slots: Array = []
		var items: Array = []
		for y in h:
			var j: int = y * w + x
			var c = cells[j]
			if not mask[j] or is_fixed(c):
				continue
			slots.append(j)
			if c != null:
				items.append([j, c])
		var s := slots.size() - 1
		var k := items.size() - 1
		while k >= 0:
			var from: int = items[k][0]
			var c: Dictionary = items[k][1]
			var to: int = slots[s]
			cells[to] = c
			if to != from:
				res.falls.append({"id": c.id, "from": from, "to": to})
			k -= 1
			s -= 1
		var drop := s + 1
		while s >= 0:
			var o := _spawn_piece()
			cells[slots[s]] = o
			res.spawns.append({"i": slots[s], "cell": o.duplicate(), "drop": drop})
			s -= 1


func _settle(res: Dictionary) -> void:
	for pass_n in 12:
		_gravity(res)
		var collected := false
		for x in w:
			var b := bottom(x)
			var c = cells[b] if b >= 0 else null
			if c != null and c.k == "spark":
				cells[b] = null
				_count("spark")
				res.sparks.append({"i": b, "id": c.id})
				collected = true
		if not collected:
			break


func _end_move(res: Dictionary, free_move: bool) -> void:
	if not free_move and res.cleared == 0:
		var cand: Array = []
		for i in cells.size():
			if not is_plain(cells[i]):
				continue
			var x: int = i % w
			var y: int = (i - x) / w
			for d in 4:
				var nx: int = x + DX[d]
				var ny: int = y + DY[d]
				if nx >= 0 and ny >= 0 and nx < w and ny < h and cells[ny * w + nx] != null and cells[ny * w + nx].k == "smog":
					cand.append(i)
					break
		if cand.size() > 0:
			var i: int = cand[int(floor(rand() * cand.size()))]
			var old = cells[i]
			ids += 1
			cells[i] = {"k": "smog", "id": ids}
			res.spread = {"i": i, "id": ids, "from": old.id}
	if not free_move:
		used += 1
	if left() == 0:
		state = "win"
	elif used >= moves:
		state = "lose"


# ---- Player actions ----
## Tap cell i (hammer: break or burst it without using a move). Returns null if nothing happens.
func move(i: int, hammer := false):
	if state != "play":
		return null
	var cell = cells[i]
	if cell == null or (not hammer and not tappable(i)) or cell.k == "spark":
		return null
	var res := _new_res(i)
	var queue: Array = []
	if hammer and cell.k == "stone":
		cells[i] = null
		_count("stone")
		var st := _step0(); st.cracked = [{"i": i, "id": cell.id, "hp": 0}]
		res.steps.append(st)
	elif hammer and cell.k == "smog":
		cells[i] = null
		_count("smog")
		res.cleared += 1
		var st := _step0(); st.smog = [{"i": i, "id": cell.id}]
		res.steps.append(st)
	elif hammer and cell.ice > 0:
		cell.ice = 0
		_count("ice")
		var st := _step0(); st.thawed = [{"i": i, "id": cell.id, "ice": 0}]
		res.steps.append(st)
	elif hammer or cell.s > 0:
		queue = [i]
	else:
		cell.p += 1
		if cell.p < 4:
			res.charged = {"i": i, "id": cell.id, "p": cell.p}
			_end_move(res, false)
			return res
		queue = [i]
	_chain(queue, res)

	# A big chain started by a plain tap leaves a special orb where the tap was.
	if not hammer and cell.s == 0:
		var s := 2 if res.chain >= 10 else (1 if res.chain >= 6 else 0)
		if s > 0 and cells[i] == null:
			ids += 1
			cells[i] = {"k": "orb", "id": ids, "c": cell.c, "p": 3, "s": s, "ice": 0}
			res.special = {"i": i, "cell": cells[i].duplicate()}
	_settle(res)
	_end_move(res, hammer)
	return res


## Booster: add a charge to every plain orb in the 3x3 around i. Uses no move.
func surge(i: int):
	if state != "play" or not mask[i]:
		return null
	var res := _new_res(i)
	var st := _step0()
	var queue: Array = []
	var x0: int = i % w
	var y0: int = (i - x0) / w
	for y in range(y0 - 1, y0 + 2):
		for x in range(x0 - 1, x0 + 2):
			if x < 0 or y < 0 or x >= w or y >= h:
				continue
			var j: int = y * w + x
			var c = cells[j]
			if not is_plain(c):
				continue
			c.p += 1
			st.charged.append({"i": j, "id": c.id, "p": mini(c.p, 4)})
			if c.p >= 4:
				queue.append(j)
	res.steps.append(st)
	if queue.size() > 0:
		_chain(queue, res)
		_settle(res)
	_end_move(res, true)
	return res


## Booster: turn a plain orb into a Prism. Uses no move.
func prism(i: int):
	if state != "play" or not is_plain(cells[i]):
		return null
	var c: Dictionary = cells[i]
	c.s = 2
	c.p = 3
	return {"i": i, "cell": c.duplicate()}


## One line per board, identical to digest() in the JavaScript.
func digest() -> String:
	var parts: PackedStringArray = []
	for i in cells.size():
		var c = cells[i]
		if not mask[i]:
			parts.append("#")
		elif c == null:
			parts.append(".")
		elif c.k == "stone":
			parts.append("S%d" % c.hp)
		elif c.k == "spark":
			parts.append("*")
		elif c.k == "smog":
			parts.append("~")
		else:
			parts.append("o%d%d%d%d" % [c.c, c.p, c.s, c.ice])
	var keys := got.keys()
	keys.sort()
	var g_parts: PackedStringArray = []
	for k in keys:
		g_parts.append("%s=%d" % [k, got[k]])
	return "%s | used=%d state=%s best=%d sl=%d ids=%d got=%s" % [" ".join(parts), used, state, best, sparks_left, ids, ",".join(g_parts)]
