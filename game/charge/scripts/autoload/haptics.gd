## Vibration on phones. Every call is a short, light pulse; chains grow stronger link by link.
## Input.vibrate_handheld(duration_ms, amplitude): amplitude 0-1. On iPhone and Android only.
extends Node


func _on() -> bool:
	return Save.data.haptics and (OS.has_feature("mobile") or OS.has_feature("web_android") or OS.has_feature("web_ios"))


func tap() -> void:
	if _on():
		Input.vibrate_handheld(10, 0.3)


func burst(step: int) -> void:
	if _on():
		Input.vibrate_handheld(14 + mini(step, 8) * 4, clampf(0.35 + step * 0.08, 0.35, 1.0))


func thud() -> void:
	if _on():
		Input.vibrate_handheld(40, 0.8)


func heavy() -> void:
	if _on():
		Input.vibrate_handheld(70, 1.0)


func success() -> void:
	if not _on():
		return
	for k in 3:
		Input.vibrate_handheld(25, 0.5 + k * 0.25)
		await get_tree().create_timer(0.12).timeout
