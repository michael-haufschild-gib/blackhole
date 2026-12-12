// Common coefficients for the resolved incoming limb and its lensed images.
// Local log-density, enthalpy, buoyant velocity and compression come from
// the GPU fluid. Transport the fine structure along the same orbit.
struct Stream {
  phase: vec2f,
  mixWeight: f32,
  gain: f32,
  seed: vec2f,
}

fn currents() -> Stream {
  let cycle = f.flight.w / 8.4;
  let ages = vec2f(cycle,cycle+0.5);
  let w = 0.5-0.5*cos(TAU*fract(cycle));
  return Stream(fract(ages)-0.5,w,inverseSqrt(1.0-1.94*w*(1.0-w)),floor(ages)-vec2f(0.0,0.5));
}

// Backtrace the orbit only over a finite age. Two independent populations
// of filaments overlap and shear at the local angular velocity. One is at
// zero weight whenever the other is regenerated.
fn current(uv:vec2f,r:f32,h:f32,wind:vec2f,s:Stream,level:f32) -> f32 {
  let a = vec2f(uv.x*2.0+uv.y*0.91,uv.y*1.42+h*5.51)+wind;
  let drift = vec2f((2.0*8.4*2.81/TAU)/(r*sqrt(r)),-0.044);
  let key = vec2f(0.27183,0.61803);
  let x = fibers(a-s.phase.x*drift+s.seed.x*key,level);
  let y = fibers(a-s.phase.y*drift+s.seed.y*key,level);
  return mix(y,x,s.mixWeight)*s.gain;
}

// Local turbulent perturbations in all three dimensions. Make the
// structures longer along the orbit. Shear evolves with the parent lane.
fn eddies(uv:vec2f,r:f32,h:f32,wind:vec2f,s:Stream,level:f32) -> vec4f {
  let driver = vec3f(6.0*uv.x-1.8*uv.y,uv.y*3.47+0.53*h,h*6.54)
             + vec3f(2.63*wind,0.085*wind.y);
  let drift = vec3f((6.0*8.4*2.81/TAU)/(r*sqrt(r)),-0.063,0.09*clamp(h*68.0,-1.0,1.0));
  let key = vec3f(0.61803,0.41421,0.14159);
  let x = textureSampleLevel(vapor,linearRepeat,driver-s.phase.x*drift+s.seed.x*key,level);
  let y = textureSampleLevel(vapor,linearRepeat,driver-s.phase.y*drift+s.seed.y*key,level);
  return (mix(y,x,s.mixWeight)-vec4f(0.5))*s.gain;
}

// Logarithmic power avoids negative colors. The photosphere becomes
// optically thin at its inner plunge and along the outer broken lanes.
fn thermal(heat:f32) -> vec3f {
  let low = mix(vec3f(0.85,0.12,0.092),vec3f(1.0,0.328,0.168),smoothstep(-6.8,-1.0,heat));
  return mix(low,vec3f(1.0,0.878,0.71),smoothstep(-1.16,3.75,heat));
}

fn heatProfile(r:f32) -> f32 {
  let dr = r-4.13;
  let main = exp2(-0.49*dr*dr);
  let spine = exp2(-5.42*dr*dr);
  return 2.42*main+1.77*spine-0.93*max(0.0,dr)-0.71;
}

fn bounds(r:f32) -> f32 {
  return smoothstep(2.37,3.27,r)*(1.0-smoothstep(7.55,14.36,r));
}

// Integrate a finite path through the far disk. The physical thickness of
// the emitting region is proportional to radius. Unresolved higher images
// sample a filtered source at the node instead of multiple noisy sheets.
fn photosphere(point:vec2f,r:f32,footprint:f32,L:f32,far:f32,v:vec3f) -> vec4f {
  let blur = smoothstep(0.006,0.034,footprint/r);
  let count = 3;
  let span = 0.062*r/sqrt(v.y*v.y+0.065);
  let step = span/f32(count);
  let level = log2(max(1.0,footprint*1970.0/r));
  let detail = 1.0-0.91*blur;
  let orbit = currents();
  // The near column and the lensed surface overlap at the tangent.
  // Carry heat into the outer lanes on both sides of that junction.
  let obs = length(f.eye.xyz);
  let tangent = dot(f.eye.xz,point)/(r*obs);
  let wing = smoothstep(13.3,19.1,obs)*(1.0-smoothstep(0.26,0.94,abs(tangent)));

  var color = vec3f(0.0);
  var transmission = 1.0;
  for (var j=0;j<count;j++) {
    let p = vec3f(point.x,0.0,point.y)+v*((f32(j)+0.5)*step-0.5*span);
    let radius = max(1.0,length(p.xz));
    let uv = polar(p.xz,radius);
    let h = p.y/radius;
    let base = column(uv)*detail;
    let air = transport(vec3f(uv,0.5+h/0.24))*detail;
    let wind = vec2f(0.011,0.004)*air.xw + vec2f(0.019,0.007)*base.xy;
    let curl = eddies(uv,radius,h,wind,orbit,max(level-2.48,0.0))*detail;
    let lane = current(uv,radius,h,wind+curl.xz*vec2f(0.018,0.009),orbit,level)*detail;
    let mid = 0.004*air.w+0.007*curl.r+0.008*base.z;
    let z = (h-mid)/(0.019+0.007*air.y);
    let compression = 0.56*base.w+0.56*air.y+0.28*air.w;
    let rho = 0.78*base.z+0.48*air.x+0.21*curl.r+lane;
    let cover = bounds(radius);
    let opacity = 1.0-exp2(-61.0*step/radius*cover*exp2(clamp(2.7*rho-1.29*z*z,-12.0,2.0)));
    let outer = wing*smoothstep(4.4,7.6,radius);
    let warm = -0.27-0.62*max(0.0,radius-5.7);
    let profile = mix(heatProfile(radius),warm,outer);
    let flux = profile+(4.95+outer*2.25)*lane+1.76*compression+1.95*curl.a+0.99*base.z-0.21;
    let power = exp2(clamp(flux,-10.0,4.7))*cover;
    let source = thermal(flux-0.49+0.33*air.y)*power;
    color += transmission*source*opacity;
    transmission *= 1.0-opacity;
  }
  let distance = length(f.eye.xyz-vec3f(point.x,0.0,point.y));
  let visibility = bounds(r)*smoothstep(0.045,0.35,distance);
  let tint = spectral(color,r,L)*f.look.z*(1.0+0.73*far);
  return visibility*vec4f(tint,1.0-transmission);
}
