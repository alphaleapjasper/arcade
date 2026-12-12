## Progress, kept on the device in user://save.json.
extends Node

const PATH := "user://save.json"
signal changed

var data := {}


func _ready() -> void:
	data = _blank()
	if FileAccess.file_exists(PATH):
		var saved = JSON.parse_string(FileAccess.get_file_as_string(PATH))
		if saved is Dictionary:
			for k in saved:
				data[k] = saved[k]
	while data.stars.size() < 100:
		data.stars.append(0)


func _blank() -> Dictionary:
	var stars: Array = []
	stars.resize(100)
	stars.fill(0)
	return {
		"stars": stars,
		"boosters": {"hammer": 2, "surge": 1, "prism": 1},
		"streak": 0,
		"chest": 0,
		"daily": "",
		"sound": true,
		"haptics": true,
		"music": true,
		"seen": {},
		"played_seconds": 0.0,
	}


func write() -> void:
	var f := FileAccess.open(PATH, FileAccess.WRITE)
	if f:
		f.store_string(JSON.stringify(data))
	changed.emit()


func stars(n: int) -> int:
	return int(data.stars[n - 1])


func total_stars() -> int:
	var t := 0
	for s in data.stars:
		t += int(s)
	return t


## The furthest level the player may start: the first one without stars.
func unlocked() -> int:
	for i in data.stars.size():
		if int(data.stars[i]) == 0:
			return i + 1
	return data.stars.size()


func booster(name: String) -> int:
	return int(data.boosters.get(name, 0))


func add_booster(name: String, n: int) -> void:
	data.boosters[name] = booster(name) + n
	write()


func use_booster(name: String) -> bool:
	if booster(name) <= 0:
		return false
	data.boosters[name] = booster(name) - 1
	write()
	return true


func seen(key: String) -> bool:
	return data.seen.has(key)


func mark_seen(key: String) -> void:
	data.seen[key] = true
	write()


func today() -> String:
	var d := Time.get_date_dict_from_system()
	return "%04d-%02d-%02d" % [d.year, d.month, d.day]
