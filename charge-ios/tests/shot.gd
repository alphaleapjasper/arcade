## Desktop screenshots for checking the look. Run the game with user args, e.g.
##   godot --path . --rendering-driver opengl3 -- --shot level=21 taps=12,13 out=/tmp/a.png [map]
## (on a headless Linux box, wrap it in xvfb-run). Saves one PNG and quits.
extends Node


func _ready() -> void:
	var opts := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		opts[kv[0]] = kv[1] if kv.size() > 1 else "1"
	var main := get_parent()
	await get_tree().create_timer(0.3).timeout
	main.close_modal()
	if not opts.has("map"):
		var n := int(opts.get("level", "1"))
		for i in range(n - 1):
			if Save.stars(i + 1) == 0:
				Save.data.stars[i] = 1
		for k in Levels.CARDS:
			Save.data.seen["card_" + k] = true
		main.start_level(n)
		await get_tree().create_timer(0.8).timeout
		var taps := String(opts.get("taps", "")).split(",", false)
		for k in taps.size():
			if k > 0:
				await get_tree().create_timer(float(opts.get("gap", "1.2"))).timeout
			var t := taps[k]
			var i: int = main.game.board._best_move() if t == "best" else int(t)
			main.game.board.tap_at(main.game.board.cpos(i))
	await get_tree().create_timer(float(opts.get("wait", "0.6"))).timeout
	get_viewport().get_texture().get_image().save_png(String(opts.get("out", "/tmp/shot.png")))
	get_tree().quit()
