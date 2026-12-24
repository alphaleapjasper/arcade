// Stones: rocky colour from noise and the ambient occlusion baked in Blender (vertex colour),
// cracks that appear as the stone takes hits, and gold veins in the thick three-hit stones.
shader_type spatial;

uniform float hp = 2.0;
uniform float thick = 0.0;
uniform float flash = 0.0;
uniform float seed = 0.0;
varying vec3 op;

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	vec3 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), u.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), u.x), u.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), u.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.07; a *= 0.5; } return v; }

void vertex() { op = VERTEX; }

void fragment() {
	vec3 p = op * 6.0 + seed;
	float g = fbm(p);
	float ao = COLOR.r;
	vec3 dark = mix(vec3(0.34, 0.31, 0.44), vec3(0.13, 0.11, 0.2), thick);
	vec3 light = mix(vec3(0.82, 0.79, 0.9), vec3(0.42, 0.38, 0.55), thick);
	vec3 col = mix(dark, light, smoothstep(0.25, 0.75, g)) * mix(0.35, 1.0, ao);
	// Cracks: thin dark lines from a ridged noise, more of them the fewer hits are left.
	float full = mix(2.0, 3.0, thick);
	float dmg = clamp((full - hp) / (full - 0.5), 0.0, 1.0);
	float ridge = 1.0 - abs(fbm(op * 3.2 + seed * 1.7) * 2.0 - 1.0);
	float crack = smoothstep(1.0 - 0.035 * dmg * 1.6, 1.0, ridge) * step(0.01, dmg);
	col = mix(col, vec3(0.05, 0.03, 0.1), crack);
	ALBEDO = col;
	ROUGHNESS = mix(0.75, 0.45, thick);
	SPECULAR = 0.4;
	float vein = smoothstep(0.965, 1.0, 1.0 - abs(fbm(op * 2.5 + 11.0) * 2.0 - 1.0)) * thick;
	EMISSION = vec3(1.0, 0.72, 0.25) * vein * 1.6 + vec3(1.0, 0.5, 0.3) * crack * dmg * 0.6 + vec3(flash);
	METALLIC = vein;
}
