struct ShipFrame {
  clip: mat4x4f,
  sun: vec4f,
  eye: vec4f,
  motion: vec4f,
  disk: vec4f,      // disk normal, horizontal correction for a square crop
  viewport: vec4f,  // pixel origin of the ship pass, inverse full size
}

@group(0) @binding(0) var<uniform> ship: ShipFrame;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var bilinear: sampler;

struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) paint: vec3f,
  @location(3) emission: vec3f,
}

@vertex fn vs(
  @location(0) point: vec3f,
  @location(1) normal: vec3f,
  @location(2) paint: vec3f,
  @location(3) emission: vec3f,
) -> Surface {
  return Surface(ship.clip * vec4f(point, 1.0), point, normal, paint, emission);
}

// Approximate a reflection of the nearby eruptions in the pressure
// shells. Remove the off-axis projection of the hull before sampling.
fn plasmaLight(uv:vec2f, reflection:vec3f) -> vec3f {
  let axis = ship.clip * vec4f(reflection,0.0);
  let xy = axis.xy - ship.clip[3].xy * (axis.w/ship.clip[3].w);
  let dir = xy*vec2f(select(1.0,ship.disk.w,ship.disk.w>0.0),-1.0);
  let metric = dir*vec2f(ship.viewport.w/ship.viewport.z,1.0);
  let offset = 0.18*dir*inverseSqrt(max(1e-7,dot(metric,metric)));
  let a = textureSampleLevel(nearGas,bilinear,uv+offset,0.0).rgb;
  let b = textureSampleLevel(nearGas,bilinear,uv+0.52*offset,0.0).rgb;
  let c = textureSampleLevel(nearGas,bilinear,uv+1.58*offset,0.0).rgb;
  let flux = 0.4*a + 0.3*(b+c);
  return flux/(1.0+flux.r*0.32);
}

@fragment fn fs(s: Surface) -> @location(0) vec4f {
  let n = normalize(s.normal);
  let v = normalize(ship.eye.xyz - s.point);
  let l = ship.sun.xyz;
  let r = reflect(-v, n);
  let edge = pow(clamp(1.0 - dot(n,v), 0.0, 1.0), 3.0);
  let backlight = smoothstep(0.46, 0.96, -dot(normalize(ship.eye.xyz),l));
  let key = mix(vec3f(1.0,0.794,0.68),vec3f(1.0,0.701,0.464),backlight) * ship.sun.w;
  let surf = ship.motion.w;

  // The disk is a broad light source. Even the shaded side catches its
  // reflection along chamfers and the lower edges of the pressure shells.
  let top = max(dot(n,ship.disk.xyz), 0.0);
  let bottom = max(-dot(n,ship.disk.xyz), 0.0);
  let sunlit = max(dot(n,l), 0.0);
  let sky = vec3f(0.025, 0.03, 0.042) * (0.18 + backlight) * (1.0 + 0.82*top);
  let direct = mix(1.95*sunlit*sunlit,0.56*sunlit*sunlit,backlight);
  let diffuse = direct + backlight*(top*0.12 + bottom*0.04) + bottom*0.095*surf;
  let reflection = pow(max(dot(r,l), 0.0), 64.0);
  let ribbon = pow(abs(dot(r,ship.disk.xyz)), 8.0);
  let specular = 6.3*reflection + 0.15*ribbon*backlight + (0.02 + 0.25*backlight + 2.0*sunlit)*edge;

  // The hub masks light on the roots of the spokes, the wheel shades its
  // inward-facing decks and the gaps underneath the docking hardware.
  let radius = length(s.point.xy);
  let hub = smoothstep(0.085, 0.42, radius + 0.7*s.point.z);
  let wheel = smoothstep(0.5, 0.685, radius);
  let deck = smoothstep(0.79, 1.08, radius + 0.88*abs(s.point.z));
  let occlusion = mix(0.07 + (0.27 + 0.46*backlight)*hub, 0.15 + 0.85*deck, wheel);
  let metal = 0.33 + 1.2 * s.paint.g;
  var color = (s.paint * (sky + key*diffuse) + key*specular*metal) * occlusion;

  // Fold into one quadrant to light all four drive clusters in object space.
  // Keep the central shuttle's engines at idle until a boost is requested.
  let thrust = ship.motion.y + 2.1 * ship.motion.z;
  let drive = 1.05 + thrust * 0.62;
  let shuttle = 0.0015 + backlight * 0.13 + ship.motion.z * 0.97;
  let p = abs(s.point.xy);
  let cluster = vec3f(min(p.x,p.y), max(p.x,p.y) - 0.818, s.point.z - 0.27);
  let jet = vec3f(p.x - 0.161, p.y, s.point.z - 0.382);
  let spill = exp(-183.0*dot(cluster,cluster))*drive + exp(-115.0*dot(jet,jet))*shuttle;
  color += vec3f(0.003, 0.036, 0.15) * spill;
  let lightPower = select(0.09 + backlight*0.91, mix(shuttle,drive,wheel), s.emission.b > 2.0);
  // Preserve the cool drive cores above the disk, even when the hull is
  // in silhouette. Avoid attenuating the self-luminous engine nozzles.
  color *= (1.0-0.94*ship.eye.w)*(1.0-0.84*surf);
  color += s.emission * lightPower;
  let uv = (s.clip.xy+ship.viewport.xy)*ship.viewport.zw;
  let front = textureSampleLevel(nearGas,bilinear,uv,0.0);
  if (front.a<1.0 || surf>0.001) {
    let light = plasmaLight(uv,r);
    color += light*occlusion*(0.44*s.paint + (0.23+1.76*edge)*metal);
    // Composite before multisample resolve and lens glare. The gas
    // behind each covered hull sample must contribute no light.
    color = front.rgb + front.a*color;
  }
  return vec4f(color, 1.0);
}
