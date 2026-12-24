// Ice around a frozen orb: clear in the middle, frosty and bright at the edges.
shader_type spatial;
render_mode blend_mix, depth_draw_always, cull_back, specular_schlick_ggx;

uniform float thick = 0.0;
uniform float flash = 0.0;

void fragment() {
	float nv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float edge = pow(1.0 - nv, 2.0);
	ALBEDO = vec3(0.78, 0.92, 1.0);
	ROUGHNESS = mix(0.06, 0.25, thick);
	SPECULAR = 1.0;
	EMISSION = vec3(0.55, 0.8, 1.0) * edge * (0.5 + 0.3 * thick) + vec3(flash);
	ALPHA = clamp(0.22 + 0.18 * thick + edge * 0.7, 0.0, 0.95);
}
