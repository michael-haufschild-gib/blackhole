// Common coefficients for the resolved incoming limb and its lensed images.
// Local log-density, enthalpy, buoyant velocity and compression come from
// the GPU fluid. Transport the fine structure along the same orbit.
struct Stream {
  phase: vec2f,
  mixWeight: f32,
  gain: f32,
  seed: vec2f,
}

// The compact plume volume has half the linear resolution.
fn vaporLevel(level:f32) -> f32 {
  return max(0.0,select(level,level-1.0,textureDimensions(vapor).x==64u));
}

// Stagger renewal by log radius. A global turnover makes an entire
// beam brighten and fade as its two turbulent populations exchange.
fn phases(cycle:f32) -> Stream {
  let ages = vec2f(cycle,cycle+0.5);
  let w = smoothstep(0.0,0.5,abs(fract(cycle+0.5)-0.5));
  return Stream(fract(ages)-0.5,w,inverseSqrt(1.0-1.94*w*(1.0-w)),floor(ages)-vec2f(0.0,0.5));
}

fn currents(radial:f32) -> Stream {
  return phases(f.flight.w/8.4+1.175*radial);
}

// Backtrace the orbit only over a finite age. Two independent populations
// of filaments overlap and shear at the local angular velocity. One is at
// zero weight whenever the other is regenerated.
fn current(uv:vec2f,r:f32,h:f32,wind:vec2f,s:Stream,level:f32) -> f32 {
  let a = vec2f(uv.x*2.0+uv.y*0.94,uv.y*1.61+h*5.51)+wind;
  let drift = vec2f((2.0*8.4*2.81/TAU)/(r*sqrt(r)),-0.044);
  let key = vec2f(0.27183,0.61803);
  let x = fibers(a-s.phase.x*drift+s.seed.x*key,level);
  let y = fibers(a-s.phase.y*drift+s.seed.y*key,level);
  return mix(y,x,s.mixWeight)*s.gain;
}

// Local turbulent perturbations in all three dimensions. Make the
// structures longer along the orbit. Shear evolves with the parent lane.
fn eddies(uv:vec2f,r:f32,h:f32,wind:vec2f,s:Stream,level:f32) -> vec4f {
  let driver = vec3f(4.0*uv.x-1.3*uv.y,uv.y*5.18+0.83*h,h*7.53)
             + vec3f(2.63*wind,0.085*wind.y);
  let drift = vec3f((4.0*8.4*2.81/TAU)/(r*sqrt(r)),-0.063,0.09*clamp(h*68.0,-1.0,1.0));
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

fn radiantPower(r:f32) -> f32 {
  let d = r-4.16;
  return 1.95*exp2(-0.54*d*d)+1.64*exp2(-6.8*d*d)-0.96-0.32*max(0.0,r-7.25);
}

fn bounds(r:f32) -> f32 {
  return smoothstep(2.37,3.27,r)*(1.0-smoothstep(7.55,14.36,r));
}

// Sub-cell shear follows the same angular velocity as the fluid grid.
// Sample both orbiting populations in 3D so ascending gas has a front,
// a lit interior and a receding face even on rays parallel to the disk.
fn turbulence(uv:vec2f,r:f32,h:f32,air:vec4f,base:vec4f,level:f32,fine:f32) -> vec4f {
  // The smallest eddies turn over four times in one large eddy's life.
  // Short backtraces prevent wind-up into unresolved radial bands.
  let s = phases(f.flight.w/2.1+0.48*uv.y);
  let rate = (22.0*2.1*2.81/TAU)/(r*sqrt(r));
  let shift = vec3f(rate,-0.083,0.19*clamp(h*76.0,-1.0,1.0));
  let key = vec3f(0.53471,0.83473,0.41421);
  let offset = vec3f(air.w+base.x,air.x+base.y,air.y+base.z)*vec3f(0.072,0.049,0.053);
  let p = vec3f(22.0*uv.x-0.51*uv.y,4.7*uv.y+1.1*h,5.35*h)+offset;
  let a = p-s.phase.x*shift+s.seed.x*key;
  let b = p-s.phase.y*shift+s.seed.y*key;
  let x = textureSampleLevel(vapor,linearRepeat,a,level);
  let y = textureSampleLevel(vapor,linearRepeat,b,level);
  let field = (mix(y,x,s.mixWeight)-vec4f(0.5))*s.gain;
  // Restore RMS contrast lost to prefiltering the smaller volume.
  let small = textureDimensions(vapor).x==64u;
  let gain = select(vec4f(1.0),vec4f(1.10,1.14,1.14,1.45),small);
  if (fine<=0.0) {return gain*field;}
  let fold = 0.078*field.xyz;
  let fineA = textureSampleLevel(vapor,linearRepeat,a*vec3f(8.0,9.2,5.7)+fold,level);
  let fineB = textureSampleLevel(vapor,linearRepeat,b*vec3f(8.0,9.2,5.7)+fold,level);
  return gain*(field+0.83*fine*s.gain*(mix(fineB,fineA,s.mixWeight)-vec4f(0.5)));
}

// A single co-orbiting atmosphere shared by the direct and lensed beams.
// Compression lifts hot gas from a nearly opaque interior. The elevated
// current sheets both radiate and occult deeper layers.
fn plasma(uv:vec2f,r:f32,h:f32,base:vec4f,air:vec4f,level:f32,
          resolve:f32,local:f32,grazing:f32,lensed:f32,alignment:f32) -> vec4f {
  let s = currents(uv.y);
  let core = 1.0-smoothstep(5.4,8.44,r);
  let wind = vec2f(0.008,0.002)*air.xw + vec2f(0.015,0.006)*base.xy;
  // Along the orbit, the projected width of a lane falls to zero.
  // Resolve pressure variations throughout that ray in 3D. Filtering
  // its distant eddies keeps small highlights stable when steering.
  var curl = vec4f(0.0);
  let resolved = max(local,alignment);
  if (resolved<1.0) {
    curl = eddies(uv,r,h,wind,s,max(0.0,level-2.36))*resolve;
  }
  if (resolved>0.001) {
    let mip = vaporLevel(level-1.12+1.16*(resolved-local));
    curl = mix(curl,turbulence(uv,r,h,air,base,mip,local),resolved);
  }
  let volume = max(local*core,alignment);
  var lane = 0.51*curl.w+0.57*curl.y+0.39*curl.z+0.24*air.x+0.27*base.w;
  if (volume<1.0) {
    let sink = vec2f(0.026,0.007)*curl.xz + 0.003*vec2f(air.y,base.z);
    let broad = current(uv,r,-0.067*abs(h),wind+sink*(1.0-0.71*local),s,level-0.46)*resolve;
    lane = mix(broad,lane,volume);
  }
  let rise = air.z*clamp(82.0*h,-1.0,1.0);
  let heat = 0.84*air.y+0.77*base.w+1.97*rise;
  let pressure = 0.79*air.x+0.47*base.z+0.54*lane+0.74*curl.x;
  let field = 0.72*air.w+0.43*base.w+0.62*curl.z;
  let fold = field+0.53*lane+0.19*curl.w;
  let pinch = exp2(-83.0*fold*fold)*resolve;
  let launch = smoothstep(-0.066,0.51,0.56*pressure+0.72*heat+0.74*curl.w+0.57*abs(field));
  let lift = max(0.0,0.097*rise+0.008*base.w+0.006*air.y);
  let height = 0.0165+0.013*core+0.015*launch+lift;
  let offset = 0.01*base.z+0.005*air.x+0.007*curl.x+0.004*curl.z+0.007*lane;
  let z = (h-offset)/height;
  let slab = (h-0.58*offset)/0.012;
  let focus = exp2(-1.27*slab*slab);
  let body = (140.0-68.0*grazing)*focus;
  let atmosphere = (14.9-4.06*grazing)*exp2(clamp(3.18*pressure+1.19*curl.w-1.46*z*z,-18.0,2.3));
  let total = body+atmosphere;

  // Compress the apparent hot radius in the most strongly lensed
  // images so multiple images don't form a stack of broad rings.
  let profile = mix(radiantPower(r)+0.83-0.86*core,heatProfile(r)+0.095,lensed);
  let surge = 8.32*lane+3.83*curl.w+2.5*heat+1.65*curl.y+1.47*base.z;
  let boiling = (0.985-0.525*lensed)*surge + local*(3.7*lane+1.15*curl.w);
  // Local attenuation represents the eye adjusting to nearby light.
  let flux = profile+boiling+grazing*(0.89-1.42*smoothstep(5.5,13.1,r))-max(local,0.365*alignment)*3.44;
  let ridge = pinch*(1.03+1.93*launch);
  let skin = flux-2.54+ridge+1.92*curl.y-1.41*abs(z)+0.92*launch+0.61*grazing;
  let baseFlux = flux-0.43+0.66*pinch+grazing*1.21*focus;
  let interior = thermal(baseFlux-0.47)*exp2(clamp(baseFlux,-11.0,4.04));
  let corona = thermal(skin+0.49)*exp2(clamp(skin,-11.0,4.73));
  let arc = 0.76*field+0.42*curl.x+0.49*lane+0.087*curl.w-0.098+0.116*z;
  let crown = launch*resolve*exp2(-1.91*(abs(z)-1.07)*(abs(z)-1.07)-73.0*arc*arc);
  let light = crown*exp2(clamp(2.48*curl.y+0.94*boiling+profile-3.82*local,-9.0,4.5));
  // Downward emission is absorbed and reradiated in the dense interior.
  // Use the smoother resolved field for this secondary, diffuse component.
  let diffused = exp2(profile - 2.58 - 1.24*abs(z) + heat + 0.71*base.z - 3.9*local);
  let scatter = vec3f(1.0,0.54,0.34)*diffused*(1.0-lensed)*(0.9-0.68*core);
  let emission = body*interior+atmosphere*corona+vec3f(0.99,0.595,0.555)*light*0.82+total*scatter;
  return vec4f(emission/max(1e-8,total),total/r);
}

// Integrate a finite path through the far disk. The physical thickness of
// the emitting region is proportional to radius. Unresolved higher images
// sample a filtered source at the node instead of multiple noisy sheets.
fn photosphere(point:vec2f,r:f32,footprint:f32,L:f32,v:vec3f) -> vec4f {
  let blur = smoothstep(0.008,0.058,footprint/r);
  let count = 3;
  let pathScale = inverseSqrt(v.y*v.y+0.065);
  let span = 0.061*r*pathScale;
  let step = span/f32(count);
  let level = log2(max(1.0,footprint*1970.0/r));
  let detail = 1.0-0.85*blur;
  let tangent = dot(f.eye.xz,point)/(r*length(f.eye.xyz));
  // Edge-on, light from the opposite arc is heavily compressed onto
  // the rim. A steeper view can still resolve the outer atmosphere.
  let slope = smoothstep(0.21,0.58,abs(f.eye.y)/length(f.eye.xyz));
  let lensed = smoothstep(0.046,0.89,-tangent)*(1.0-0.27*slope);
  let grazing = (1.0-lensed)*(1.0-smoothstep(0.009,0.28,abs(v.y)));
  var color = vec3f(0.0);
  var transmission = 1.0;
  for (var j=0;j<count;j++) {
    let p = vec3f(point.x,0.0,point.y)+v*((f32(j)+0.5)*step-0.5*span);
    let radius = max(1.0,length(p.xz));
    let uv = polar(p.xz,radius);
    let h = p.y/radius;
    let base = column(uv)*detail;
    let air = transport(vec3f(uv,0.5+h/0.24))*detail;
    let cell = plasma(uv,radius,h,base,air,level,detail,0.0,grazing,lensed,0.0);
    let opacity = 1.0-exp2(-cell.a*step*bounds(radius));
    color += transmission*cell.rgb*opacity;
    transmission *= 1.0-opacity;
  }
  let distance = length(f.eye.xyz-vec3f(point.x,0.0,point.y));
  let visibility = smoothstep(2.37,2.59,r)*(1.0-smoothstep(10.92,14.36,r))*smoothstep(0.045,0.35,distance);
  let tint = spectral(color,r,L)*f.look.z*(1.0+0.41*lensed);
  return visibility*vec4f(tint,1.0-transmission);
}
