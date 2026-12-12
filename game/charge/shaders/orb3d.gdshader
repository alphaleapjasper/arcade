// A glossy candy orb: lit by the scene, with a soft inner glow that grows with its charge,
// a coloured rim, and the Nova (bright core) and Prism (rainbow swirl) looks.
shader_type spatial;
render_mode specular_schlick_ggx;

uniform vec3 base : source_color = vec3(1.0, 0.3, 0.43);
uniform vec3 hi : source_color = vec3(1.0, 0.76, 0.81);
uniform vec3 lo : source_color = vec3(0.64, 0.07, 0.18);
uniform float charge = 1.0;   // 1-3, fractional while animating
uniform float glow = 0.0;
uniform float flash = 0.0;
uniform int special = 0;      // 1 Nova, 2 Prism
uniform float frozen = 0.0;   // dims an orb held in ice

vec3 hsv(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

void fragment() {
	float nv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float fres = pow(1.0 - nv, 2.5);
	vec3 col = mix(mix(base, lo, 0.18), lo, 0.35 * (1.0 - nv));
	ALBEDO = mix(col, vec3(0.7, 0.85, 1.0), frozen * 0.35);
	ROUGHNESS = 0.14;
	SPECULAR = 0.75;
	CLEARCOAT = 1.0;
	CLEARCOAT_ROUGHNESS = 0.04;
	RIM = 0.35;
	RIM_TINT = 0.6;
	float c = clamp((charge - 1.0) / 2.0, 0.0, 1.0);
	vec3 e = base * nv * nv * (0.04 + 0.22 * c + glow * 0.5) + hi * fres * 0.22;
	if (special == 1) {
		e += vec3(1.0, 0.95, 0.8) * pow(nv, 6.0) * (1.6 + 0.4 * sin(TIME * 6.0));
	} else if (special == 2) {
		vec3 n = (INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz;
		float a = atan(n.z, n.x) / 6.2831853 + TIME * 0.3 + n.y * 0.4;
		e += hsv(fract(a)) * (0.5 + 0.6 * nv);
	}
	EMISSION = e * (1.0 - frozen * 0.6) + vec3(flash);
}
