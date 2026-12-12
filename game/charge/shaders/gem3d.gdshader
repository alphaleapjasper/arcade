// Faceted gems (the Prism and the spark): hard facets, sharp highlights and colour that shifts with the view.
shader_type spatial;
render_mode specular_schlick_ggx;

uniform vec3 tint : source_color = vec3(1.0, 0.8, 0.3);
uniform float rainbow = 0.0;
uniform float flash = 0.0;
uniform float glow = 0.4;

vec3 hsv(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

void fragment() {
	vec3 n = normalize(cross(dFdx(VERTEX), dFdy(VERTEX)));
	NORMAL = n;
	float nv = abs(dot(n, VIEW));
	vec3 wn = (INV_VIEW_MATRIX * vec4(n, 0.0)).xyz;
	vec3 rb = hsv(fract(dot(wn, vec3(0.7, 0.4, 0.5)) * 1.3 + TIME * 0.15));
	vec3 col = mix(tint, rb, rainbow);
	ALBEDO = col * 0.6;
	METALLIC = 0.6 * (1.0 - rainbow);
	ROUGHNESS = 0.08;
	SPECULAR = 0.9;
	EMISSION = col * (glow + 0.5 * pow(1.0 - nv, 2.0)) + vec3(flash);
}
