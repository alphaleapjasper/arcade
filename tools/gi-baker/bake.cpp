// Offline multi-threaded C++ Monte Carlo Global Illumination Path Tracer for Chromafront.
// Inspired by the Afterlight GI pipeline:
//   - BVH-accelerated ray tracing over the exact Foundry Yard architectural geometry
//   - Separates direct Sky Hemisphere illumination (lm_sky.raw -> RGBM PNG) from
//     multi-bounce Indirect Diffuse GI (lm_bounce.raw -> RGBM PNG, 4 bounces, NEE toward golden sun)
//     so the live Three.js engine can toggle bounced GI on/off (key G) while direct sun uses crisp
//     real-time shadow maps.
//   - Bakes a 3D Irradiance Probe Volume (probes.bin) with top/bottom hemisphere sky & bounce RGB
//     for dynamic entities (soldiers, paintball marker viewmodel, projectiles).
//   - Applies edge dilation (eliminating dark bilinear seams) + edge-preserving cross-bilateral
//     denoising per lightmap chart.
//
// Build: clang++ -O3 -std=c++17 -pthread tools/gi-baker/bake.cpp -o tools/gi-baker/.build/bake

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

static constexpr float PI = 3.14159265358979323846f;
static constexpr float INV_PI = 1.0f / PI;

struct Vec3 {
  float x, y, z;
  Vec3() : x(0), y(0), z(0) {}
  Vec3(float a, float b, float c) : x(a), y(b), z(c) {}
  Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
  Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
  Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
  Vec3 operator*(const Vec3& o) const { return {x * o.x, y * o.y, z * o.z}; }
  Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
  float operator[](int i) const { return i == 0 ? x : (i == 1 ? y : z); }
};

static inline float dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline Vec3 cross(const Vec3& a, const Vec3& b) {
  return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
static inline float lenSq(const Vec3& a) { return dot(a, a); }
static inline Vec3 normalize(const Vec3& a) {
  float l = std::sqrt(lenSq(a));
  return l > 1e-8f ? a * (1.0f / l) : Vec3(0, 1, 0);
}
static inline Vec3 vmin(const Vec3& a, const Vec3& b) { return {std::min(a.x, b.x), std::min(a.y, b.y), std::min(a.z, b.z)}; }
static inline Vec3 vmax(const Vec3& a, const Vec3& b) { return {std::max(a.x, b.x), std::max(a.y, b.y), std::max(a.z, b.z)}; }

struct Tri {
  Vec3 a, b, c;
  Vec3 e1, e2, n;
  Vec3 albedo;
  Vec3 centroid;
};

struct Quad {
  Vec3 o, u, v, n;
  Vec3 albedo;
  int rx, ry, rw, rh;
};

struct AABB {
  Vec3 mn{1e30f, 1e30f, 1e30f}, mx{-1e30f, -1e30f, -1e30f};
  void grow(const Vec3& p) { mn = vmin(mn, p); mx = vmax(mx, p); }
  void grow(const AABB& b) { mn = vmin(mn, b.mn); mx = vmax(mx, b.mx); }
};

struct BVHNode {
  AABB box;
  int left = -1, right = -1;
  int first = 0, count = 0;
};

struct BVH {
  std::vector<Tri> tris;
  std::vector<int> idx;
  std::vector<BVHNode> nodes;

  int buildNode(int start, int count) {
    int nodeIdx = (int)nodes.size();
    nodes.push_back({});
    AABB bounds, cbounds;
    for (int i = 0; i < count; ++i) {
      const Tri& t = tris[idx[start + i]];
      bounds.grow(t.a); bounds.grow(t.b); bounds.grow(t.c);
      cbounds.grow(t.centroid);
    }
    nodes[nodeIdx].box = bounds;
    if (count <= 4) {
      nodes[nodeIdx].first = start;
      nodes[nodeIdx].count = count;
      return nodeIdx;
    }
    Vec3 ext = cbounds.mx - cbounds.mn;
    int axis = 0;
    if (ext.y > ext.x) axis = 1;
    if (ext.z > ext[axis]) axis = 2;
    float mid = 0.5f * (cbounds.mn[axis] + cbounds.mx[axis]);
    auto it = std::partition(idx.begin() + start, idx.begin() + start + count,
                             [&](int ti) { return tris[ti].centroid[axis] < mid; });
    int leftCount = (int)(it - (idx.begin() + start));
    if (leftCount == 0 || leftCount == count) leftCount = count / 2;
    int l = buildNode(start, leftCount);
    int r = buildNode(start + leftCount, count - leftCount);
    nodes[nodeIdx].left = l;
    nodes[nodeIdx].right = r;
    return nodeIdx;
  }

  void build(std::vector<Tri>&& inTris) {
    tris = std::move(inTris);
    idx.resize(tris.size());
    for (size_t i = 0; i < idx.size(); ++i) idx[i] = (int)i;
    nodes.reserve(tris.size() * 2);
    buildNode(0, (int)tris.size());
  }

  static inline bool hitAABB(const AABB& b, const Vec3& ro, const Vec3& invD, float tMax) {
    float t1 = (b.mn.x - ro.x) * invD.x, t2 = (b.mx.x - ro.x) * invD.x;
    float tmin = std::min(t1, t2), tmax = std::max(t1, t2);
    t1 = (b.mn.y - ro.y) * invD.y; t2 = (b.mx.y - ro.y) * invD.y;
    tmin = std::max(tmin, std::min(t1, t2)); tmax = std::min(tmax, std::max(t1, t2));
    t1 = (b.mn.z - ro.z) * invD.z; t2 = (b.mx.z - ro.z) * invD.z;
    tmin = std::max(tmin, std::min(t1, t2)); tmax = std::min(tmax, std::max(t1, t2));
    return tmax >= std::max(0.0001f, tmin) && tmin < tMax;
  }

  static inline bool hitTri(const Tri& t, const Vec3& ro, const Vec3& rd, float& tOut) {
    Vec3 p = cross(rd, t.e2);
    float det = dot(t.e1, p);
    if (std::fabs(det) < 1e-7f) return false;
    float invDet = 1.0f / det;
    Vec3 s = ro - t.a;
    float u = dot(s, p) * invDet;
    if (u < 0.0f || u > 1.0f) return false;
    Vec3 q = cross(s, t.e1);
    float v = dot(rd, q) * invDet;
    if (v < 0.0f || u + v > 1.0f) return false;
    float dist = dot(t.e2, q) * invDet;
    if (dist > 0.0015f && dist < tOut) {
      tOut = dist;
      return true;
    }
    return false;
  }

  bool trace(const Vec3& ro, const Vec3& rd, float& tHit, int& triHit) const {
    Vec3 invD(1.0f / (std::fabs(rd.x) > 1e-8f ? rd.x : 1e-8f),
              1.0f / (std::fabs(rd.y) > 1e-8f ? rd.y : 1e-8f),
              1.0f / (std::fabs(rd.z) > 1e-8f ? rd.z : 1e-8f));
    int stack[64], sp = 0;
    stack[sp++] = 0;
    bool hit = false;
    while (sp > 0) {
      const BVHNode& node = nodes[stack[--sp]];
      if (!hitAABB(node.box, ro, invD, tHit)) continue;
      if (node.count > 0) {
        for (int i = 0; i < node.count; ++i) {
          int ti = idx[node.first + i];
          if (hitTri(tris[ti], ro, rd, tHit)) {
            triHit = ti;
            hit = true;
          }
        }
      } else {
        stack[sp++] = node.left;
        stack[sp++] = node.right;
      }
    }
    return hit;
  }

  bool occluded(const Vec3& ro, const Vec3& rd, float maxDist = 1e20f) const {
    Vec3 invD(1.0f / (std::fabs(rd.x) > 1e-8f ? rd.x : 1e-8f),
              1.0f / (std::fabs(rd.y) > 1e-8f ? rd.y : 1e-8f),
              1.0f / (std::fabs(rd.z) > 1e-8f ? rd.z : 1e-8f));
    int stack[64], sp = 0;
    stack[sp++] = 0;
    while (sp > 0) {
      const BVHNode& node = nodes[stack[--sp]];
      if (!hitAABB(node.box, ro, invD, maxDist)) continue;
      if (node.count > 0) {
        for (int i = 0; i < node.count; ++i) {
          float th = maxDist;
          if (hitTri(tris[idx[node.first + i]], ro, rd, th)) return true;
        }
      } else {
        stack[sp++] = node.left;
        stack[sp++] = node.right;
      }
    }
    return false;
  }
};

// Fast PCG32 RNG
struct RNG {
  uint64_t state;
  explicit RNG(uint64_t seed) : state(seed * 6364136223846793005ULL + 1442695040888963407ULL) {}
  uint32_t nextU32() {
    uint64_t old = state;
    state = old * 6364136223846793005ULL + 1442695040888963407ULL;
    uint32_t xorshifted = (uint32_t)(((old >> 18u) ^ old) >> 27u);
    uint32_t rot = (uint32_t)(old >> 59u);
    return (xorshifted >> rot) | (xorshifted << ((-rot) & 31));
  }
  float nextF() { return (nextU32() >> 8) * (1.0f / 16777216.0f); }
};

static inline void makeBasis(const Vec3& n, Vec3& t, Vec3& b) {
  Vec3 up = std::fabs(n.y) < 0.99f ? Vec3(0, 1, 0) : Vec3(1, 0, 0);
  t = normalize(cross(up, n));
  b = cross(n, t);
}

static inline Vec3 sampleCosineHemi(const Vec3& n, float u1, float u2) {
  float r = std::sqrt(u1);
  float phi = 2.0f * PI * u2;
  float x = r * std::cos(phi);
  float y = r * std::sin(phi);
  float z = std::sqrt(std::max(0.0f, 1.0f - u1));
  Vec3 t, b;
  makeBasis(n, t, b);
  return normalize(t * x + b * y + n * z);
}

// Golden-hour analytical sky radiance (matches the Three.js golden-hour sky dome!)
static Vec3 SUN_DIR;
static const Vec3 SUN_RADIANCE(9.8f, 6.2f, 3.1f); // Rich warm golden-hour sunlight irradiance

static inline Vec3 skyRadiance(const Vec3& d) {
  float y = std::max(0.0f, d.y);
  // Zenith deep azure-cobalt -> warm apricot-gold horizon
  Vec3 zenith(0.16f, 0.34f, 0.72f);
  Vec3 midSky(0.45f, 0.54f, 0.72f);
  Vec3 horizon(1.18f, 0.72f, 0.42f);
  float t1 = std::pow(1.0f - y, 2.2f);
  float t2 = std::pow(1.0f - y, 6.5f);
  Vec3 col = zenith * (1.0f - t1) + midSky * t1;
  col = col * (1.0f - t2) + horizon * t2;
  // Warm Mie forward scatter around the low golden sun
  float sunCos = std::max(0.0f, dot(d, SUN_DIR));
  col += Vec3(1.6f, 0.92f, 0.44f) * std::pow(sunCos, 6.0f) * 0.65f;
  col += Vec3(2.2f, 1.35f, 0.65f) * std::pow(sunCos, 32.0f) * 0.85f;
  return col * 0.68f;
}

// Evaluate multi-bounce indirect GI + direct sky irradiance for a point & normal.
static void traceSurfaceGI(const BVH& bvh, const Vec3& pos, const Vec3& norm,
                           int samples, int maxBounces, RNG& rng,
                           Vec3& outSky, Vec3& outBounce) {
  Vec3 accSky(0, 0, 0), accBounce(0, 0, 0);
  Vec3 origin = pos + norm * 0.018f;

  // Stratified 2D grid for low variance
  int grid = (int)std::sqrt((float)samples);
  if (grid < 1) grid = 1;
  int actualSamples = grid * grid;

  for (int sy = 0; sy < grid; ++sy) {
    for (int sx = 0; sx < grid; ++sx) {
      float u1 = (sx + rng.nextF()) / grid;
      float u2 = (sy + rng.nextF()) / grid;
      Vec3 rd = sampleCosineHemi(norm, u1, u2);

      float tHit = 1e20f;
      int triHit = -1;
      if (!bvh.trace(origin, rd, tHit, triHit)) {
        // Escaped directly to the golden-hour sky!
        accSky += skyRadiance(rd);
        continue;
      }

      // Hit another surface -> trace up to maxBounces of indirect light!
      Vec3 throughput(1.0f, 1.0f, 1.0f);
      Vec3 pathBounce(0, 0, 0);
      Vec3 curOrigin = origin;
      Vec3 curDir = rd;
      int curTri = triHit;
      float curT = tHit;

      for (int bounce = 0; bounce < maxBounces; ++bounce) {
        const Tri& hitT = bvh.tris[curTri];
        Vec3 hitPos = curOrigin + curDir * curT;
        Vec3 hitN = hitT.n;
        if (dot(hitN, curDir) > 0.0f) hitN = hitN * -1.0f;
        Vec3 hitOff = hitPos + hitN * 0.015f;

        // Apply surface albedo (cosine-weighted hemisphere PDF cancels PI & cosTheta!)
        throughput = throughput * hitT.albedo;

        // 1) Next-Event Estimation (NEE): Direct Sun hitting this bounce surface!
        float sunNdotL = dot(hitN, SUN_DIR);
        if (sunNdotL > 0.001f) {
          // Slight soft jitter for sun disk (0.5 deg)
          Vec3 sT, sB;
          makeBasis(SUN_DIR, sT, sB);
          float ja = (rng.nextF() - 0.5f) * 0.025f;
          float jb = (rng.nextF() - 0.5f) * 0.025f;
          Vec3 sunRay = normalize(SUN_DIR + sT * ja + sB * jb);
          if (!bvh.occluded(hitOff, sunRay)) {
            pathBounce += throughput * SUN_RADIANCE * (sunNdotL * INV_PI);
          }
        }

        // 2) Continue random bounce
        if (bounce + 1 >= maxBounces) break;
        Vec3 nextDir = sampleCosineHemi(hitN, rng.nextF(), rng.nextF());
        float nt = 1e20f;
        int ntri = -1;
        if (!bvh.trace(hitOff, nextDir, nt, ntri)) {
          // Escaped to sky on bounce >= 1 -> contributes to bounced skylight!
          pathBounce += throughput * skyRadiance(nextDir) * 0.92f;
          break;
        }
        curOrigin = hitOff;
        curDir = nextDir;
        curT = nt;
        curTri = ntri;
      }
      // Firefly clamp (keeps single lucky specular/sun rays from speckling the lightmap)
      pathBounce.x = std::min(pathBounce.x, 8.0f);
      pathBounce.y = std::min(pathBounce.y, 8.0f);
      pathBounce.z = std::min(pathBounce.z, 8.0f);
      accBounce += pathBounce;
    }
  }
  float invS = 1.0f / (float)actualSamples;
  outSky = accSky * invS;
  outBounce = accBounce * invS;
}

// Minimal fast JSON reader tailored to export-scene.mjs output
struct JsonScanner {
  const std::string& s;
  size_t p = 0;
  void ws() { while (p < s.size() && (s[p] == ' ' || s[p] == '\n' || s[p] == '\r' || s[p] == '\t' || s[p] == ',' || s[p] == ':')) ++p; }
  void expect(char c) { ws(); if (p < s.size() && s[p] == c) ++p; }
  std::string readString() {
    ws();
    if (p < s.size() && s[p] == '"') ++p;
    size_t start = p;
    while (p < s.size() && s[p] != '"') ++p;
    std::string out = s.substr(start, p - start);
    if (p < s.size() && s[p] == '"') ++p;
    return out;
  }
  float readFloat() {
    ws();
    const char* start = s.c_str() + p;
    char* end = nullptr;
    float v = std::strtof(start, &end);
    p = (size_t)(end - s.c_str());
    return v;
  }
  int readInt() { return (int)std::lround(readFloat()); }
  Vec3 readVec3() {
    expect('[');
    float x = readFloat(), y = readFloat(), z = readFloat();
    expect(']');
    return {x, y, z};
  }
};

// RGBM HDR encoding (max range 8.0, preserves full golden-hour dynamic range in RGBA8!)
static inline void encodeRGBM(const Vec3& c, uint8_t out[4], float maxRange = 6.0f) {
  float r = std::max(0.0f, c.x) / maxRange;
  float g = std::max(0.0f, c.y) / maxRange;
  float b = std::max(0.0f, c.z) / maxRange;
  // Gamma-compress before RGBM for superior shadow precision
  r = std::sqrt(r); g = std::sqrt(g); b = std::sqrt(b);
  float m = std::max({r, g, b, 1e-6f});
  m = std::min(1.0f, std::ceil(m * 255.0f) / 255.0f);
  out[0] = (uint8_t)std::clamp((int)std::lround((r / m) * 255.0f), 0, 255);
  out[1] = (uint8_t)std::clamp((int)std::lround((g / m) * 255.0f), 0, 255);
  out[2] = (uint8_t)std::clamp((int)std::lround((b / m) * 255.0f), 0, 255);
  out[3] = (uint8_t)std::clamp((int)std::lround(m * 255.0f), 1, 255);
}

int main(int argc, char** argv) {
  if (argc < 4) {
    std::cerr << "Usage: bake <scene.json> <outDir> <samplesPerTexel>\n";
    return 1;
  }
  std::string scenePath = argv[1];
  std::string outDir = argv[2];
  int samplesPerTexel = std::atoi(argv[3]);
  int bounces = 4;

  std::ifstream fin(scenePath);
  if (!fin) { std::cerr << "Cannot open " << scenePath << "\n"; return 1; }
  std::stringstream ss;
  ss << fin.rdbuf();
  std::string data = ss.str();

  int lmSize = 1024;
  int pnx = 38, pny = 7, pnz = 27;
  Vec3 pMin, pMax;
  std::vector<Tri> tris;
  std::vector<Quad> quads;

  JsonScanner js{data};
  js.expect('{');
  while (js.p < data.size()) {
    js.ws();
    if (data[js.p] == '}') break;
    std::string key = js.readString();
    if (key == "lightmapSize") lmSize = js.readInt();
    else if (key == "texelsPerMeter") js.readFloat();
    else if (key == "sunDir") SUN_DIR = normalize(js.readVec3());
    else if (key == "probeGrid") {
      js.expect('{');
      while (js.p < data.size()) {
        js.ws();
        if (data[js.p] == '}') { ++js.p; break; }
        std::string pk = js.readString();
        if (pk == "nx") pnx = js.readInt();
        else if (pk == "ny") pny = js.readInt();
        else if (pk == "nz") pnz = js.readInt();
        else if (pk == "min") pMin = js.readVec3();
        else if (pk == "max") pMax = js.readVec3();
      }
    } else if (key == "tris") {
      js.expect('[');
      while (js.p < data.size()) {
        js.ws();
        if (data[js.p] == ']') { ++js.p; break; }
        Tri t{};
        js.expect('{');
        while (js.p < data.size()) {
          js.ws();
          if (data[js.p] == '}') { ++js.p; break; }
          std::string tk = js.readString();
          if (tk == "a") t.a = js.readVec3();
          else if (tk == "b") t.b = js.readVec3();
          else if (tk == "c") t.c = js.readVec3();
          else if (tk == "albedo") t.albedo = js.readVec3();
        }
        t.e1 = t.b - t.a;
        t.e2 = t.c - t.a;
        t.n = normalize(cross(t.e1, t.e2));
        t.centroid = (t.a + t.b + t.c) * (1.0f / 3.0f);
        tris.push_back(t);
      }
    } else if (key == "quads") {
      js.expect('[');
      while (js.p < data.size()) {
        js.ws();
        if (data[js.p] == ']') { ++js.p; break; }
        Quad q{};
        js.expect('{');
        while (js.p < data.size()) {
          js.ws();
          if (data[js.p] == '}') { ++js.p; break; }
          std::string qk = js.readString();
          if (qk == "o") q.o = js.readVec3();
          else if (qk == "u") q.u = js.readVec3();
          else if (qk == "v") q.v = js.readVec3();
          else if (qk == "n") q.n = normalize(js.readVec3());
          else if (qk == "albedo") q.albedo = js.readVec3();
          else if (qk == "rect") {
            js.expect('{');
            while (js.p < data.size()) {
              js.ws();
              if (data[js.p] == '}') { ++js.p; break; }
              std::string rk = js.readString();
              if (rk == "x") q.rx = js.readInt();
              else if (rk == "y") q.ry = js.readInt();
              else if (rk == "w") q.rw = js.readInt();
              else if (rk == "h") q.rh = js.readInt();
            }
          }
        }
        quads.push_back(q);
      }
    }
  }

  std::cout << "GI Baker: " << tris.size() << " tris, " << quads.size()
            << " quads, " << lmSize << "x" << lmSize << " @ " << samplesPerTexel
            << " spp, " << bounces << " bounces\n";

  BVH bvh;
  bvh.build(std::move(tris));

  std::vector<Vec3> skyBuf(lmSize * lmSize, Vec3(0, 0, 0));
  std::vector<Vec3> bncBuf(lmSize * lmSize, Vec3(0, 0, 0));
  std::vector<uint8_t> valid(lmSize * lmSize, 0);

  // Build flat work list of texels (quadIdx, lx, ly) for balanced multithreading
  struct TexelJob { int q; int lx; int ly; };
  std::vector<TexelJob> jobs;
  jobs.reserve(lmSize * lmSize);
  for (int qi = 0; qi < (int)quads.size(); ++qi) {
    const Quad& q = quads[qi];
    for (int ly = 0; ly < q.rh; ++ly)
      for (int lx = 0; lx < q.rw; ++lx)
        jobs.push_back({qi, lx, ly});
  }

  unsigned int nThreads = std::max(1u, std::thread::hardware_concurrency());
  std::atomic<size_t> nextJob{0};
  std::cout << "Baking " << jobs.size() << " texels on " << nThreads << " threads...\n";

  auto worker = [&](unsigned int tid) {
    constexpr size_t CHUNK = 512;
    while (true) {
      size_t start = nextJob.fetch_add(CHUNK);
      if (start >= jobs.size()) break;
      size_t end = std::min(jobs.size(), start + CHUNK);
      for (size_t i = start; i < end; ++i) {
        const auto& j = jobs[i];
        const Quad& q = quads[j.q];
        float fu = (j.lx + 0.5f) / (float)q.rw;
        float fv = (j.ly + 0.5f) / (float)q.rh;
        Vec3 pos = q.o + q.u * fu + q.v * fv;
        RNG rng((uint64_t)(j.q * 1000003ULL + j.ly * 4099ULL + j.lx * 97ULL + 1337ULL));
        Vec3 sky, bounce;
        traceSurfaceGI(bvh, pos, q.n, samplesPerTexel, bounces, rng, sky, bounce);
        int px = q.rx + j.lx;
        int py = q.ry + j.ly;
        int idx = py * lmSize + px;
        skyBuf[idx] = sky;
        bncBuf[idx] = bounce;
        valid[idx] = 1;
      }
    }
  };

  std::vector<std::thread> threads;
  for (unsigned int t = 0; t < nThreads; ++t) threads.emplace_back(worker, t);
  for (auto& th : threads) th.join();

  // Gentle chart-aware 3x3 bilateral denoise (preserves crisp shadow edges while smoothing MC noise)
  auto denoise = [&](std::vector<Vec3>& buf, float sigmaVal) {
    std::vector<Vec3> dst = buf;
    for (const Quad& q : quads) {
      for (int ly = 0; ly < q.rh; ++ly) {
        for (int lx = 0; lx < q.rw; ++lx) {
          int cx = q.rx + lx, cy = q.ry + ly;
          const Vec3& c0 = buf[cy * lmSize + cx];
          Vec3 sum(0, 0, 0);
          float wsum = 0.0f;
          for (int dy = -1; dy <= 1; ++dy) {
            int ny = ly + dy;
            if (ny < 0 || ny >= q.rh) continue;
            for (int dx = -1; dx <= 1; ++dx) {
              int nx = lx + dx;
              if (nx < 0 || nx >= q.rw) continue;
              const Vec3& cn = buf[(q.ry + ny) * lmSize + (q.rx + nx)];
              float ws = (dx == 0 && dy == 0) ? 1.0f : ((dx == 0 || dy == 0) ? 0.55f : 0.35f);
              Vec3 diff = cn - c0;
              float wr = std::exp(-lenSq(diff) / (2.0f * sigmaVal * sigmaVal));
              float w = ws * wr;
              sum += cn * w;
              wsum += w;
            }
          }
          dst[cy * lmSize + cx] = sum * (1.0f / std::max(1e-6f, wsum));
        }
      }
    }
    buf.swap(dst);
  };
  denoise(skyBuf, 0.25f);
  denoise(bncBuf, 0.22f);

  // 2-pass gutter dilation so bilinear sampling near chart borders never bleeds black
  auto dilate = [&](std::vector<Vec3>& buf, std::vector<uint8_t> mask) {
    for (int pass = 0; pass < 2; ++pass) {
      std::vector<Vec3> next = buf;
      std::vector<uint8_t> nextMask = mask;
      for (int y = 0; y < lmSize; ++y) {
        for (int x = 0; x < lmSize; ++x) {
          int i = y * lmSize + x;
          if (mask[i]) continue;
          Vec3 sum(0, 0, 0);
          int cnt = 0;
          for (int dy = -1; dy <= 1; ++dy) {
            int ny = y + dy;
            if (ny < 0 || ny >= lmSize) continue;
            for (int dx = -1; dx <= 1; ++dx) {
              int nx = x + dx;
              if (nx < 0 || nx >= lmSize) continue;
              int ni = ny * lmSize + nx;
              if (mask[ni]) { sum += buf[ni]; ++cnt; }
            }
          }
          if (cnt > 0) {
            next[i] = sum * (1.0f / cnt);
            nextMask[i] = 1;
          }
        }
      }
      buf.swap(next);
      mask.swap(nextMask);
    }
  };
  dilate(skyBuf, valid);
  dilate(bncBuf, valid);

  // Write RGBM raw RGBA8 buffers (converted to lossless PNG by Python PIL right after)
  auto writeRaw = [&](const std::string& path, const std::vector<Vec3>& buf) {
    std::vector<uint8_t> rgba(lmSize * lmSize * 4);
    for (int i = 0; i < lmSize * lmSize; ++i) encodeRGBM(buf[i], &rgba[i * 4]);
    std::ofstream fout(path, std::ios::binary);
    fout.write(reinterpret_cast<const char*>(rgba.data()), (std::streamsize)rgba.size());
  };
  writeRaw(outDir + "/lm_sky.rgba", skyBuf);
  writeRaw(outDir + "/lm_bounce.rgba", bncBuf);

  // Bake 3D Irradiance Light Probe Volume (top + bottom hemisphere sky & bounce per probe)
  // Format: 3 uint32 header (nx, ny, nz), 6 float32 bounds (minXYZ, maxXYZ),
  // then for each probe (z, y, x): 12 uint8 = skyTop(RGB), bounceTop(RGB), bounceBot(RGB), sunVis + pad
  // Stored in linear-compressed uint8 (0..255 maps to 0..3.0 sqrt-compressed) -> super compact ~90 KB!
  int totalProbes = pnx * pny * pnz;
  std::vector<uint8_t> probeBytes(totalProbes * 10, 0);
  std::atomic<int> nextProbe{0};
  std::cout << "Baking " << totalProbes << " 3D irradiance light probes...\n";

  auto probeWorker = [&]() {
    while (true) {
      int pi = nextProbe.fetch_add(32);
      if (pi >= totalProbes) break;
      int end = std::min(totalProbes, pi + 32);
      for (int idx = pi; idx < end; ++idx) {
        int ix = idx % pnx;
        int iy = (idx / pnx) % pny;
        int iz = idx / (pnx * pny);
        Vec3 pos(
          pMin.x + (pMax.x - pMin.x) * (ix / (float)(pnx - 1)),
          pMin.y + (pMax.y - pMin.y) * (iy / (float)(pny - 1)),
          pMin.z + (pMax.z - pMin.z) * (iz / (float)(pnz - 1))
        );
        RNG rng((uint64_t)idx * 2654435761ULL + 99991ULL);
        Vec3 skyUp, bncUp, skyDn, bncDn;
        traceSurfaceGI(bvh, pos, Vec3(0, 1, 0), 36, 3, rng, skyUp, bncUp);
        traceSurfaceGI(bvh, pos, Vec3(0, -1, 0), 36, 3, rng, skyDn, bncDn);
        bool sunHit = !bvh.occluded(pos, SUN_DIR);
        auto enc = [](float v) -> uint8_t {
          float g = std::sqrt(std::clamp(v / 3.0f, 0.0f, 1.0f));
          return (uint8_t)std::lround(g * 255.0f);
        };
        uint8_t* dst = &probeBytes[idx * 10];
        dst[0] = enc(skyUp.x); dst[1] = enc(skyUp.y); dst[2] = enc(skyUp.z);
        dst[3] = enc(bncUp.x); dst[4] = enc(bncUp.y); dst[5] = enc(bncUp.z);
        dst[6] = enc(bncDn.x + skyDn.x); dst[7] = enc(bncDn.y + skyDn.y); dst[8] = enc(bncDn.z + skyDn.z);
        dst[9] = sunHit ? 255 : 0;
      }
    }
  };

  threads.clear();
  for (unsigned int t = 0; t < nThreads; ++t) threads.emplace_back(probeWorker);
  for (auto& th : threads) th.join();

  std::ofstream pout(outDir + "/probes.bin", std::ios::binary);
  uint32_t hdr[3] = {(uint32_t)pnx, (uint32_t)pny, (uint32_t)pnz};
  float bnds[6] = {pMin.x, pMin.y, pMin.z, pMax.x, pMax.y, pMax.z};
  pout.write(reinterpret_cast<const char*>(hdr), sizeof(hdr));
  pout.write(reinterpret_cast<const char*>(bnds), sizeof(bnds));
  pout.write(reinterpret_cast<const char*>(probeBytes.data()), (std::streamsize)probeBytes.size());

  std::cout << "GI Bake complete!\n";
  return 0;
}
