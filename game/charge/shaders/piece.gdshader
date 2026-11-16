// Every piece on the board: glossy orb (with its symbol, charge dots, glow, Nova or Prism), stone, spark, smog.
// Drawn on a square ColorRect; the piece fills the middle 72% so glow and shadow fit around it.
shader_type canvas_item;

uniform int kind = 0;            // 0 orb, 1 stone, 2 spark, 3 smog
uniform vec3 hi : source_color = vec3(1.0, 0.76, 0.81);
uniform vec3 base : source_color = vec3(1.0, 0.3, 0.43);
uniform vec3 lo : source_color = vec3(0.64, 0.07, 0.18);
uniform int glyph = 1;           // 1 heart, 2 triangle, 3 leaf, 4 drop, 5 star
uniform float charge = 1.0;      // 1-3; fractional while animating
uniform float glow = 0.0;
uniform int special = 0;         // 1 Nova, 2 Prism
uniform float ice = 0.0;         // 0, 1 or 2
uniform float hp = 2.0;
uniform float flash = 0.0;
uniform float alpha = 1.0;
uniform float seed = 0.0;
uniform bool show_pips = true;

const float R = 0.72;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
float dot2(vec2 v) { return dot(v, v); }

// Signed distances (negative inside). q is centred, y pointing up.
float sd_heart(vec2 q) {
	q = q * 1.25 + vec2(0.0, 0.55);
	q.x = abs(q.x);
	if (q.y + q.x > 1.0) return sqrt(dot2(q - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0;
	return sqrt(min(dot2(q - vec2(0.0, 1.0)), dot2(q - 0.5 * max(q.x + q.y, 0.0)))) * sign(q.x - q.y);
}
float sd_triangle(vec2 q, float r) {
	q.y += r * 0.25;
	const float k = 1.7320508;
	q.x = abs(q.x) - r;
	q.y = q.y + r / k;
	if (q.x + k * q.y > 0.0) q = vec2(q.x - k * q.y, -k * q.x - q.y) / 2.0;
	q.x -= clamp(q.x, -2.0 * r, 0.0);
	return -length(q) * sign(q.y);
}
float sd_vesica(vec2 q, float r, float d) {
	q = abs(q.yx);
	float b = sqrt(r * r - d * d);
	return ((q.y - b) * d > q.x * b) ? length(q - vec2(0.0, b)) : length(q - vec2(-d, 0.0)) - r;
}
float sd_star(vec2 q, float r, float rf) {
	const vec2 k1 = vec2(0.809016994375, -0.587785252292);
	const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
	q.x = abs(q.x);
	q -= 2.0 * max(dot(k1, q), 0.0) * k1;
	q -= 2.0 * max(dot(k2, q), 0.0) * k2;
	q.x = abs(q.x);
	q.y -= r;
	vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
	float h = clamp(dot(q, ba) / dot(ba, ba), 0.0, r);
	return length(q - ba * h) * sign(q.y * ba.x - q.x * ba.y);
}
float sd_drop(vec2 q) {
	float c = length(q - vec2(0.0, -0.1)) - 0.3;
	float t = sd_triangle(vec2(q.x, q.y - 0.12) * vec2(1.0, 0.8), 0.27);
	float k = 0.1;
	float h = clamp(0.5 + 0.5 * (t - c) / k, 0.0, 1.0);
	return mix(t, c, h) - k * h * (1.0 - h);
}
float glyph_sd(vec2 q) {
	if (glyph == 1) return sd_heart(q);
	if (glyph == 2) return sd_triangle(q, 0.3);
	if (glyph == 3) return sd_vesica(q, 0.42, 0.26);
	if (glyph == 4) return sd_drop(q);
	return sd_star(q * 1.2, 0.38, 0.45);
}

vec3 hsv(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

// Paint `c` with alpha `a` over the running colour.
void over(inout vec4 acc, vec3 c, float a) {
	a = clamp(a, 0.0, 1.0);
	acc.rgb = mix(acc.rgb, c, a);
	acc.a = acc.a + a * (1.0 - acc.a);
}

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;          // -1..1, y down
	vec2 q = vec2(p.x, -p.y) / R;        // orb space, y up, 1 at the rim
	float px = fwidth(p.x) * 1.5;
	vec4 acc = vec4(0.0);

	// Soft shadow under every piece.
	float sh = length((p - vec2(0.05, R * 0.92)) * vec2(1.0, 3.2)) - R * 0.82;
	over(acc, vec3(0.04, 0.02, 0.15), (1.0 - smoothstep(-0.25, 0.1, sh)) * 0.35);

	if (kind == 0) {
		float d = length(p) - R;
		// Glow for full orbs and specials.
		if (glow > 0.0) over(acc, base, glow * 0.75 * exp(-max(d, 0.0) * 9.0) * step(0.0, d));
		float inside = 1.0 - smoothstep(-px, px, d);
		vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
		vec3 l = normalize(vec3(-0.45, 0.6, 0.75));
		float dif = clamp(dot(n, l), 0.0, 1.0);
		vec3 col = mix(lo, base, smoothstep(0.0, 0.55, dif));
		col = mix(col, hi, pow(dif, 5.0) * 0.55);
		col += base * pow(1.0 - n.z, 3.0) * 0.35;                       // rim light
		if (special == 2) {
			float a = atan(q.y, q.x) / 6.2831853 + TIME * 0.35;
			float core = 1.0 - smoothstep(0.45, 0.62, length(q));
			col = mix(col, hsv(fract(a + length(q) * 0.6)) * 1.05, core * 0.92);
		}
		// Symbol (hidden on specials) and charge dots.
		if (special == 0) {
			float gd = glyph_sd(q * 1.0 - vec2(0.0, 0.12));
			col = mix(col, mix(col, vec3(1.0), 0.55), 1.0 - smoothstep(-0.02, 0.02, gd));
		} else if (special == 2) {
			float gd = sd_star(q * 1.4, 0.38, 0.45);
			col = mix(col, vec3(1.0), 1.0 - smoothstep(-0.02, 0.02, gd));
		}
		if (special == 1) {
			float ang = atan(q.y, q.x) + TIME * 1.6;
			float rays = pow(abs(cos(ang * 2.0)), 40.0) * (1.0 - smoothstep(0.0, 0.95, length(q)));
			col += vec3(1.0) * rays * 1.4 + vec3(1.0) * (1.0 - smoothstep(0.0, 0.25, length(q))) * 0.8;
		}
		float spec = 1.0 - smoothstep(0.0, 0.32, length((q - vec2(-0.33, 0.45)) * vec2(1.0, 1.9)));
		col = mix(col, vec3(1.0), spec * 0.8);
		if (special == 0 && show_pips) {
			for (int i = 0; i < 3; i++) {
				vec2 c = vec2(float(i - 1) * 0.42, -0.5);
				float dd = length(q - c);
				float lit = clamp(charge - float(i), 0.0, 1.0);
				vec3 dot_col = mix(vec3(0.07, 0.02, 0.16), vec3(1.0, 0.97, 0.8), lit);
				col = mix(col, vec3(0.1, 0.03, 0.22), (1.0 - smoothstep(0.17, 0.2, dd)) * 0.9);
				col = mix(col, dot_col, 1.0 - smoothstep(0.12, 0.15, dd));
				col += vec3(1.0, 0.9, 0.5) * lit * (1.0 - smoothstep(0.0, 0.3, dd)) * 0.25;
			}
		}
		col = mix(col, vec3(1.0), flash);
		over(acc, col, inside);
		// Ice: a frosted block over the orb; thicker for double ice.
		if (ice > 0.0) {
			vec2 b = abs(p) - vec2(0.6);
			float box = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.14;
			float ib = 1.0 - smoothstep(-px, px, box);
			float edge = 1.0 - smoothstep(0.0, 0.05 + 0.04 * ice, abs(box));
			float shine = step(0.92, fract((p.x + p.y) * 2.2 + 0.2)) * step(p.y, 0.0);
			vec3 icol = mix(vec3(0.75, 0.92, 1.0), vec3(1.0), shine);
			over(acc, icol, ib * (0.28 + 0.16 * ice) + edge * 0.85);
			if (ice > 1.5) over(acc, vec3(0.85, 0.96, 1.0), ib * step(0.5, fbm(p * 5.0 + seed)) * 0.25);
		}
	} else if (kind == 1) {
		float a = atan(p.y, p.x);
		float rr = R * (0.9 + 0.06 * sin(a * 5.0 + seed) + 0.04 * sin(a * 9.0 + seed * 2.0));
		float d = length(p) - rr;
		float inside = 1.0 - smoothstep(-px, px, d);
		vec3 n = vec3(p / rr, sqrt(max(0.0, 1.0 - dot(p / rr, p / rr))));
		float dif = clamp(dot(n, normalize(vec3(-0.45, -0.6, 0.75))), 0.0, 1.0);
		float grain = fbm(p * 6.0 + seed);
		vec3 dark = hp > 2.5 ? vec3(0.16, 0.14, 0.24) : vec3(0.3, 0.28, 0.4);
		vec3 light = hp > 2.5 ? vec3(0.45, 0.42, 0.58) : vec3(0.82, 0.8, 0.9);
		vec3 col = mix(dark, light, dif) * (0.85 + grain * 0.3);
		if (hp > 2.5) col += vec3(1.0, 0.8, 0.35) * step(0.985, sin((p.x * 3.0 + p.y * 5.0 + grain * 4.0) * 3.0)) * 0.7;
		float crack = 0.0;
		if (hp < 2.5) crack = max(crack, 1.0 - smoothstep(0.0, 0.035, abs(p.x * 0.8 + sin(p.y * 7.0 + seed) * 0.12 - 0.05)));
		if (hp < 1.5) crack = max(crack, 1.0 - smoothstep(0.0, 0.035, abs(p.y + sin(p.x * 6.0 + seed) * 0.15 + 0.1)));
		col = mix(col, vec3(0.08, 0.06, 0.14), crack * step(length(p), rr * 0.85));
		col = mix(col, vec3(1.0), flash);
		over(acc, col, inside);
	} else if (kind == 2) {
		float t = TIME * 2.0 + seed;
		float pulse = 0.9 + 0.1 * sin(t * 2.0);
		float ang = atan(p.y, p.x) + TIME * 0.6;
		float rad = length(p) / pulse;
		float star = rad - (0.35 + 0.32 * pow(abs(cos(ang * 2.0)), 6.0));
		over(acc, vec3(1.0, 0.75, 0.25), 0.55 * exp(-max(star, 0.0) * 7.0));
		float inside = 1.0 - smoothstep(-px, px, star);
		vec3 col = mix(vec3(1.0, 0.62, 0.1), vec3(1.0, 0.98, 0.8), 1.0 - smoothstep(0.0, 0.45, rad));
		col = mix(col, vec3(1.0), flash);
		over(acc, col, inside);
	} else {
		float t = TIME * 0.35;
		vec2 w = p + vec2(fbm(p * 2.0 + t + seed), fbm(p * 2.0 - t + seed + 5.0)) * 0.5 - 0.25;
		float body = fbm(w * 3.0 + seed);
		float d = length(p) - (R * 0.95 + (body - 0.5) * 0.25);
		float inside = 1.0 - smoothstep(-px * 3.0, px * 3.0, d);
		vec3 col = mix(vec3(0.36, 0.2, 0.46), vec3(0.78, 0.6, 0.9), body);
		col = mix(col, vec3(0.95, 0.85, 1.0), (1.0 - smoothstep(0.0, 0.05, abs(d + 0.02))) * 0.6);
		col += vec3(0.8, 0.6, 1.0) * pow(max(0.0, 1.0 - length(p - vec2(-0.25, -0.3))), 6.0) * 0.4;
		col = mix(col, vec3(1.0), flash);
		over(acc, col, inside * 0.97);
	}
	COLOR = vec4(acc.rgb, acc.a * alpha);
}
