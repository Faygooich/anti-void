/**
 * The inside of a snocube: a pixel-art sky (spaceGenerator.ts) seen through the box as through a window.
 * Each of the sky's layers hangs at its own depth behind the face, so the nebulae and stars slide past
 * each other as the camera moves, like the generator's parallax. Everything is in the box's own metres.
 */

export const BOX_VERTEX = /* glsl */ `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const BOX_FRAGMENT = /* glsl */ `
uniform vec3 uSize;
uniform vec3 uCam;
uniform float uAlpha;
uniform sampler2D uAtlas;
uniform float uLayers;
uniform float uDepth[MAX_LAYERS];
uniform vec3 uBase;
// Metres of the box per texel of the sky, and where in the tile this cube's sky starts.
uniform float uTexel;
uniform vec2 uOffset;
varying vec3 vLocal;

vec4 layerAt(int i, vec2 uv) {
  vec2 t = fract(uv);
  return texture2D(uAtlas, vec2(t.x, (float(i) + t.y) / uLayers));
}

void main() {
  vec3 hb = uSize * 0.5;
  vec3 frag = vLocal * uSize;
  vec3 ro = uCam;
  bool camInside = all(lessThan(abs(ro), hb));
  // From outside only the near faces show; from inside only the far ones (the faces round the eye).
  if (gl_FrontFacing == camInside) discard;
  vec3 rd = normalize(frag - ro);
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-5)) * sign(rd + 1e-7);
  vec3 ta = (-hb - ro) * inv;
  vec3 tb = (hb - ro) * inv;
  vec3 tn = min(ta, tb);
  vec3 tf = max(ta, tb);
  float t0 = max(max(max(tn.x, tn.y), tn.z), 0.0);
  float t1 = min(min(tf.x, tf.y), tf.z);
  // The face the eye looks through (from inside: the face it looks at), and how far along the ray it is.
  vec3 face = camInside ? step(vec3(t1), tf + 1e-4) : step(vec3(max(max(tn.x, tn.y), tn.z)) - 1e-4, tn);
  float tFace = camInside ? t1 : t0;
  float across = max(abs(dot(rd, face)), 0.05);

  // From outside, each layer is a flat sky hung that many metres behind the face, as through a window:
  // the deep ones drift slower as the eye moves, their pixels grow with the depth. From inside, the
  // layers are all round the eye like a sky of its own (by direction only), shifted a little by where it is.
  vec3 col = uBase;
  vec2 dirCell = vec2(atan(rd.z, rd.x), asin(clamp(rd.y, -1.0, 1.0))) / INSIDE_TEXEL;
  for (int i = 0; i < MAX_LAYERS; i++) {
    if (float(i) >= uLayers) break;
    float behind = 0.4 + uDepth[i] * 30.0;
    vec2 uv = vec2(0.0);
    if (camInside) {
      uv = (floor(dirCell) + ro.xz / behind * 6.0) / SKY_TILE;
    } else {
      vec3 p = ro + rd * (tFace + behind / across);
      vec2 plane = face.x > 0.5 ? p.zy : face.y > 0.5 ? p.xz : p.xy;
      uv = plane / (uTexel * (1.0 + behind / 10.0) * SKY_TILE);
    }
    vec4 c = layerAt(i, uv + uOffset + float(i) * 0.37);
    col = mix(col, c.rgb, c.a);
  }
  gl_FragColor = vec4(col, uAlpha);
  #include <colorspace_fragment>
}`;
