// Smog: a lumpy purple cloud that slowly breathes and swirls.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque;

uniform float flash = 0.0;
uniform float seed = 0.0;
varying vec3 op;

void vertex() {
	op = VERTEX;
	float t = TIME * 1.3 + seed;
	VERTEX += NORMAL * (sin(VERTEX.x * 9.0 + t) * sin(VERTEX.z * 8.0 + t * 0.7) * 0.025 + sin(t * 0.8) * 0.01);
}

void fragment() {
	float nv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float swirl = 0.5 + 0.5 * sin(op.x * 14.0 + op.y * 9.0 + TIME * 0.9 + seed);
	vec3 col = mix(vec3(0.33, 0.18, 0.45), vec3(0.72, 0.55, 0.88), swirl * 0.6 + COLOR.r * 0.4);
	ALBEDO = col;
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
	EMISSION = vec3(0.6, 0.35, 0.85) * pow(1.0 - nv, 2.0) * 0.6 + vec3(flash);
	ALPHA = 0.94;
}
