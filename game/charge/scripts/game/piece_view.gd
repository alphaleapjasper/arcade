## One piece on the board. Holds its animation state; the look comes from shaders/piece.gdshader.
class_name PieceView
extends ColorRect

var data := {}
var gx := 0.0          # where it is drawn, in cells
var gy := 0.0
var tx := 0.0          # where it is heading
var ty := 0.0
var vy := 0.0
var grow := 1.0        # 0 -> 1 when it appears
var bounce := 0.0
var land := 0.0
var wiggle := 0.0
var flash := 0.0
var hint := false
var charge_shown := 1.0
var _mat: ShaderMaterial
var _t := 0.0


func _init() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	color = Color.WHITE
	_mat = UI.piece_material()
	material = _mat


func set_cell(c: Dictionary, x: int, y: int, snap := true) -> void:
	data = c.duplicate()
	tx = x
	ty = y
	if snap:
		gx = x
		gy = y
		charge_shown = float(c.get("p", 1))
	UI.paint(_mat, data)


func refresh(c: Dictionary) -> void:
	data = c.duplicate()
	UI.paint(_mat, data)


func moving() -> bool:
	return gy < ty - 0.001 or absf(gx - tx) > 0.001


## Advance animations. cs is the cell size in pixels.
func step(dt: float, cs: float) -> void:
	_t += dt
	if gy < ty:
		vy += 52.0 * dt
		gy += vy * dt
		if gy >= ty:
			gy = ty
			vy = 0.0
			land = 1.0
	else:
		gy = ty
		vy = 0.0
	gx = move_toward(gx, tx, dt * 12.0)
	bounce = maxf(0.0, bounce - dt * 4.0)
	land = maxf(0.0, land - dt * 5.0)
	wiggle = maxf(0.0, wiggle - dt)
	flash = maxf(0.0, flash - dt * 5.0)
	grow = minf(1.0, grow + dt * 4.0)
	charge_shown = move_toward(charge_shown, float(data.get("p", 1)), dt * 8.0)

	var s := cs * 1.38
	size = Vector2(s, s)
	pivot_offset = size / 2
	position = Vector2((gx + 0.5) * cs + sin(wiggle * 40.0) * wiggle * cs * 0.12, (gy + 0.5) * cs) - size / 2
	var k := grow * (1.0 + sin(bounce * PI) * 0.16)
	if hint:
		k *= 1.0 + 0.07 * sin(_t * 7.0)
	scale = Vector2(k * (1.0 + land * 0.12), k * (1.0 - land * 0.12))

	var full: bool = data.get("k", "orb") == "orb" and int(data.get("p", 1)) == 3 and int(data.get("ice", 0)) == 0
	var glow := 0.0
	if int(data.get("s", 0)) > 0:
		glow = 0.85
	elif full:
		glow = 0.5 + 0.3 * sin(_t * 7.0)
	if hint:
		glow = maxf(glow, 0.7 + 0.3 * sin(_t * 7.0))
	_mat.set_shader_parameter("charge", charge_shown)
	_mat.set_shader_parameter("glow", glow)
	_mat.set_shader_parameter("flash", flash)
