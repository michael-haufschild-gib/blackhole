struct Corner {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> Corner {
  let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Corner(vec4f(2.0*uv.x - 1.0, 1.0 - 2.0*uv.y, 0.0, 1.0), uv);
}
