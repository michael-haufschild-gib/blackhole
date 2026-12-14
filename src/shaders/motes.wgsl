// Parallel planes in the freely falling frame. The same shear and
// rotation project the quads and reconstruct the rays between them.
fn moteDrift(t:f32) -> vec2f {
  let drift = vec2f(0.065*sin(t*0.93),0.044*sin(t*0.78));
  let shore = 0.23*smoothstep(3.12,6.0,t)+0.77*smoothstep(5.7,8.9,t);
  return drift*(1.0-smoothstep(24.3,29.2,t))*shore;
}

// A new sheet crosses the eye every half-second, then closer
// together as the score gathers. The derivative sets shutter length.
fn moteTravel() -> vec2f {
  let seconds = f.entry.w-5.0;
  let nearTime = min(seconds,15.0);
  let fall = max(0.0,nearTime-7.9);
  let advance = 0.21*nearTime+0.041*nearTime*nearTime+0.061*fall*fall;
  let flight = seconds-nearTime;
  let motion = advance+(2.3062+0.0021*flight)*flight;
  let speed = 0.21+0.082*nearTime+0.122*fall+0.0042*flight;
  return vec2f(motion,speed);
}

fn moteSeed(cell:vec2f,id:f32) -> vec3f {
  var h = fract(vec3f(cell,id)*vec3f(0.123,0.137,0.179));
  h += dot(h,h.zxy+23.3);
  return fract((h.xxy+h.yxx)*h.zyx);
}

fn moteTint(rng:vec3f,depth:f32,falloff:f32) -> vec4f {
  let tint = mix(vec3f(1.0,0.46,0.22),vec3f(0.29,0.71,1.0),rng.y);
  let fade = smoothstep(0.0,0.36,abs(depth))*falloff;
  return vec4f(tint,2.26*pow(rng.z,5.73)*fade);
}

fn moteFalloff(distance:f32) -> f32 {
  return 1.0-smoothstep(3.1,9.0,distance);
}

fn moteRadius(distance:f32) -> f32 {
  return 0.004+3.82*distance/f.front.w;
}

fn moteShutter(rate:f32,distance:f32,depth:f32) -> f32 {
  let stretch = rate/max(0.06*distance,abs(depth));
  return min(0.137,0.013*stretch);
}

fn motePoint(axis:vec2f,delta:vec2f,px:f32,shutter:f32) -> f32 {
  let y = dot(delta,vec2f(axis.y,-axis.x));
  let x = dot(delta,axis);
  let streak = px+shutter;
  let radial = x*x/(streak*streak)+y*y/(px*px);
  if (radial>=20.0) { return 0.0; }
  return exp2(-1.71*radial);
}

fn moteEnergy(point:f32,power:f32,distance:f32,px:f32,shutter:f32) -> f32 {
  let intensity = power/(1.0+0.065*distance*distance);
  return point*intensity*px/(px+0.27*shutter);
}

// At a grazing ray the old distance clamp is not a plane. Also
// preserve the finite center pixel where the radial axis vanishes.
fn rayMotes(d:vec3f) -> vec3f {
  let travel = moteTravel();
  let dir = turn(d.xy,0.054*sin(0.51*f.entry.w));
  // Along a ray, projected speed and orientation are depth independent.
  let shutter = moteShutter(2.7*travel.y*length(dir),1.0,d.z);
  let axis = dir*inverseSqrt(max(dot(dir,dir),1e-12));
  var result = vec3f(0.0);
  for (var i=0;i<9;i++) {
    let id = floor(travel.x)+select(-f32(i),1.0+f32(i),d.z>0.0);
    let depth = id-travel.x;
    let distance = abs(depth)/max(0.001,abs(d.z));
    if (distance>=9.0) { break; }
    let uv = dir*distance*2.7;
    let rng = moteSeed(floor(uv),id);
    let delta = fract(uv)-0.18-0.64*rng.xy;
    let px = moteRadius(distance);
    let point = motePoint(axis,delta,px,shutter);
    if (point==0.0) { continue; }
    let tint = moteTint(rng,depth,moteFalloff(distance));
    result += tint.rgb*moteEnergy(point,tint.a,distance,px,shutter);
  }
  return result;
}

struct Mote {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) source: vec4f,
  @location(2) @interpolate(flat) tint: vec3f,
}

@vertex fn vs(@builtin(vertex_index) i:u32,@builtin(instance_index) instance:u32) -> Mote {
  let side = i/4096u;
  let plane = (i/128u)%32u;
  let halfWidth = (i/4u)%32u;
  let pitch = 2u*halfWidth;
  // The full grid or one side: +X, -X, +Y, -Y.
  let row = instance/pitch+(side&1u)*halfWidth;
  let grid = vec2f(f32(instance%pitch),f32(row))-f32(halfWidth);
  let cell = select(grid,grid.yx,side==1u || side==2u);
  let t = -f.ground.x;
  let travel = moteTravel();
  let id = floor(travel.x)+select(1.0+f32(plane),9.0-f32(plane),plane>=9u);
  let depth = id-travel.x;
  let nearest = abs(cell+0.5)-0.5;
  if (depth==0.0 || dot(nearest,nearest)+7.29*depth*depth>590.50) {
    return Mote(vec4f(-2.0,0.0,0.0,1.0),vec2f(0.0),vec4f(0.0),vec3f(0.0));
  }
  let rng = moteSeed(cell,id);
  // Bound the emitted light, before distance attenuation and bloom.
  // A value below half the smallest f16 cannot change the target.
  let tint = moteTint(rng,depth,1.0);
  let bits = 25.05+log2(max(tint.a,1e-12));
  if (bits<=0.0) {
    return Mote(vec4f(-2.0,0.0,0.0,1.0),vec2f(0.0),vec4f(0.0),vec3f(0.0));
  }
  let radius = sqrt(bits/1.71);
  let center = cell+0.18+0.64*rng.xy;
  let r = length(center);
  let axis = center/r;

  // Both radii grow with distance. Enclose the tilted ellipse even
  // as its axis rotates over a cell. Its sideways extent gains at
  // most the ratio of the new radial distance to the center radius.
  let far = length(abs(cell+0.5)+0.5);
  let limit = min(9.0,length(vec2f(far/2.7,depth)));
  let px = moteRadius(limit);
  let along = radius*(px+moteShutter(travel.y*far,limit,depth));
  let across = radius*px*(1.0+along/r);
  let corner = vec2f(f32(i&1u),f32((i>>1u)&1u))*2.0-1.0;
  let uv = center+axis*(corner.x*along)+vec2f(axis.y,-axis.x)*(corner.y*across);
  let p = turn(uv/2.7,-0.054*sin(0.51*f.entry.w))+depth*moteDrift(t);
  let world = vec3f(p,-depth);
  let xy = vec2f(dot(world,f.right.xyz),dot(world,f.up.xyz))/vec2f(f.up.w*f.right.w,f.up.w);
  let w = dot(world,f.front.xyz);
  // Cache each cell's emission. Apply the distance falloff at the hit.
  return Mote(vec4f(xy,0.5*w,w),uv,vec4f(center,depth,travel.y),tint.rgb*tint.a);
}

@fragment fn fs(v:Mote) -> @location(0) vec4f {
  // Crossing a hash cell cannot transfer a wing to its neighbor.
  if (any(floor(v.uv)!=floor(v.source.xy))) { discard; }
  let distance = length(vec3f(v.uv/2.7,v.source.z));
  if (distance>=9.0) { discard; }
  let axis = v.uv*inverseSqrt(max(dot(v.uv,v.uv),7.29e-12*distance*distance));
  let px = moteRadius(distance);
  let shutter = moteShutter(v.source.w*length(v.uv),distance,v.source.z);
  let point = motePoint(axis,v.uv-v.source.xy,px,shutter);
  let energy = moteEnergy(point,moteFalloff(distance),distance,px,shutter);
  return vec4f(v.tint*energy,0.0);
}
