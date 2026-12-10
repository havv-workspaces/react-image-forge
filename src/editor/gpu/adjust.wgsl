// Edit preview: crop, rotate, flip and the tone ops of the Rust reference (crates/core/src/edit.rs), one
// invocation per output pixel. Same order and formulas: exposure, contrast (about mid grey on the encoded value),
// temperature, saturation (linear light), clamp, then the tone curve on the encoded value. Preview only: the
// export is the Rust code, and the two are checked against each other (max 2/255 per channel).

struct Params {
  src_w: u32, src_h: u32, out_w: u32, out_h: u32,
  crop_x: u32, crop_y: u32, crop_w: u32, crop_h: u32,
  rotate: u32,   // quarter turns clockwise, 0..3
  flip_h: u32, flip_v: u32, has_curve: u32,
  gain: f32, contrast: f32, warm: f32, saturation: f32,
  curve_n: u32, _p0: u32, _p1: u32, _p2: u32,
}

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(2) var<uniform> p: Params;
@group(0) @binding(3) var<storage, read> curve: array<f32>;

const MID_ENC: f32 = 0.461356;

fn to_linear(c: f32) -> f32 {
  if (c <= 0.04045) { return c / 12.92; }
  return pow((c + 0.055) / 1.055, 2.4);
}

fn to_srgb(v: f32) -> f32 {
  let x = clamp(v, 0.0, 1.0);
  if (x <= 0.0031308) { return x * 12.92; }
  return 1.055 * pow(x, 1.0 / 2.4) - 0.055;
}

fn curve_at(x: f32) -> f32 {
  let last = f32(p.curve_n - 1u);
  let pos = clamp(x, 0.0, 1.0) * last;
  let i = u32(floor(pos));
  let j = min(i + 1u, p.curve_n - 1u);
  let f = pos - f32(i);
  return curve[i] * (1.0 - f) + curve[j] * f;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= p.out_w || id.y >= p.out_h) { return; }
  var x = id.x;
  var y = id.y;
  // undo flips (they come after the rotation), then the rotation, then add the crop offset
  if (p.flip_h == 1u) { x = p.out_w - 1u - x; }
  if (p.flip_v == 1u) { y = p.out_h - 1u - y; }
  var sx = x;
  var sy = y;
  if (p.rotate == 1u) { sx = y; sy = p.out_w - 1u - x; }
  else if (p.rotate == 2u) { sx = p.out_w - 1u - x; sy = p.out_h - 1u - y; }
  else if (p.rotate == 3u) { sx = p.out_h - 1u - y; sy = x; }
  let px = textureLoad(src, vec2<i32>(i32(sx + p.crop_x), i32(sy + p.crop_y)), 0);

  var c = vec3<f32>(to_linear(px.r), to_linear(px.g), to_linear(px.b));
  c = c * p.gain;
  if (p.contrast != 0.0) {
    let k = 1.0 + p.contrast;
    c = vec3<f32>(
      to_linear(clamp(MID_ENC + (to_srgb(c.r) - MID_ENC) * k, 0.0, 1.0)),
      to_linear(clamp(MID_ENC + (to_srgb(c.g) - MID_ENC) * k, 0.0, 1.0)),
      to_linear(clamp(MID_ENC + (to_srgb(c.b) - MID_ENC) * k, 0.0, 1.0)));
  }
  if (p.warm != 1.0) { c = vec3<f32>(c.r * p.warm, c.g, c.b / p.warm); }
  if (p.saturation != 0.0) {
    let y_l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    c = vec3<f32>(y_l) + (c - vec3<f32>(y_l)) * (1.0 + p.saturation);
  }
  c = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
  var e = vec3<f32>(to_srgb(c.r), to_srgb(c.g), to_srgb(c.b));
  if (p.has_curve == 1u) { e = vec3<f32>(curve_at(e.r), curve_at(e.g), curve_at(e.b)); }
  textureStore(dst, vec2<i32>(i32(id.x), i32(id.y)), vec4<f32>(e, px.a));
}
