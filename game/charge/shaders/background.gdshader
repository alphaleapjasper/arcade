// The night sky behind everything: a zone-coloured gradient, slow aurora bands, twinkling stars, a warm glow.
shader_type canvas_item;

uniform vec3 top : source_color = vec3(0.078, 0.047, 0.22);
uniform vec3 mid : source_color = vec3(0.23, 0.1, 0.42);
uniform vec3 bot : source_color = vec3(0.42, 0.16, 0.43);
uniform vec3 band : source_color = vec3(1.0, 0.54, 0.36);
uniform float calm = 0.0;   // 1 when the player asked for reduced motion

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void fragment() {
	vec2 uv = UV;
	float t = TIME * (1.0 - calm);
	vec3 col = uv.y < 0.6 ? mix(top, mid, uv.y / 0.6) : mix(mid, bot, (uv.y - 0.6) / 0.4);
	// Aurora: two soft bands that drift sideways.
	for (int k = 0; k < 2; k++) {
		float fk = float(k);
		float y0 = 0.22 + fk * 0.2 + 0.05 * sin(uv.x * 3.0 + t * 0.12 + fk * 2.0) + 0.04 * noise(vec2(uv.x * 4.0 + t * 0.05, fk));
		float a = exp(-pow((uv.y - y0) * 9.0, 2.0)) * (0.35 + 0.65 * noise(vec2(uv.x * 6.0 - t * 0.08, fk * 3.0)));
		col += band * a * 0.18;
	}
	// Stars on a pixel grid, so they stay round at any screen size.
	vec2 cell = floor(FRAGCOORD.xy / 46.0);
	float h = hash(cell);
	if (h > 0.86) {
		vec2 c = (cell + vec2(hash(cell + 3.1), hash(cell + 7.7))) * 46.0;
		float d = length(FRAGCOORD.xy - c);
		float tw = 0.55 + 0.45 * sin(t * (1.0 + h * 3.0) + h * 40.0);
		col += vec3(1.0, 0.95, 0.9) * (1.0 - smoothstep(0.0, 1.6 + h, d)) * tw * (1.0 - uv.y * 0.7);
	}
	// Warm glow from below.
	float g = exp(-length((uv - vec2(0.5, 1.08)) * vec2(1.0, 1.6)) * 2.6);
	col += band * g * 0.28;
	COLOR = vec4(col, 1.0);
}
