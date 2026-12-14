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
  let phase = fract(ages)-0.5;
  let w = smoothstep(0.0,0.5,abs(phase.y));
  return Stream(phase,w,inverseSqrt(1.0-1.94*w*(1.0-w)),floor(ages)-vec2f(0.0,0.5));
}

// The surface and rising gas intersect the same depth cell. Share
// their two advected populations and the local Keplerian period.
struct Orbit {
  radius: f32,
  scale: f32,
  speed: f32,
  shutter: f32,
  stream: Stream,
}

fn orbitAt(uv:vec2f,r:f32) -> Orbit {
  let scale = r*sqrt(r);
  let speed = 2.81/scale;
  // Filter over a fixed orbital interval, independent of frame rate.
  let shutter = smoothstep(0.045,0.11,speed);
  return Orbit(r,scale,speed,shutter,phases(f.flight.w/8.4+1.175*uv.y));
}

// Backtrace the orbit only over a finite age. Two independent populations
// of filaments overlap and shear at the local angular velocity. One is at
// zero weight whenever the other is regenerated.
fn current(uv:vec2f,orbit:Orbit,h:f32,wind:vec2f,level:f32) -> f32 {
  let s = orbit.stream;
  let a = vec2f(uv.x*2.0+uv.y*0.94,uv.y*1.61+h*5.51)+wind;
  let drift = vec2f((2.0*8.4*2.81/TAU)/orbit.scale,-0.044);
  let key = vec2f(0.27183,0.61803);
  let x = fibers(a-s.phase.x*drift+s.seed.x*key,level);
  let y = fibers(a-s.phase.y*drift+s.seed.y*key,level);
  return mix(y,x,s.mixWeight)*s.gain;
}

// Local turbulent perturbations in all three dimensions. Make the
// structures longer along the orbit. Shear evolves with the parent lane.
fn eddies(uv:vec2f,orbit:Orbit,h:f32,wind:vec2f,level:f32,along:f32) -> vec4f {
  let s = orbit.stream;
  let driver = vec3f(4.0*uv.x-1.3*uv.y,uv.y*5.18+0.83*h,h*7.53)
             + vec3f(2.63*wind,0.085*wind.y);
  let drift = vec3f((4.0*8.4*2.81/TAU)/orbit.scale,-0.063,0.09*clamp(h*68.0,-1.0,1.0));
  let key = vec3f(0.61803,0.41421,0.14159);
  let a = driver-s.phase.x*drift+s.seed.x*key;
  let b = driver-s.phase.y*drift+s.seed.y*key;
  let x = textureSampleLevel(vapor,linearRepeat,a,level);
  let y = textureSampleLevel(vapor,linearRepeat,b,level);
  let eddy = (mix(y,x,s.mixWeight)-vec4f(0.5))*s.gain;
  if (along<=0.001) {return eddy;}
  // A second octave with 16 repeats per orbit keeps narrow structures
  // across a fast stream without strobing along its length.
  let fold = 0.076*eddy.xyz;
  let scale = vec3f(4.0,4.83,2.96);
  let xx = textureSampleLevel(vapor,linearRepeat,a*scale+fold,vaporLevel(level+0.84));
  let yy = textureSampleLevel(vapor,linearRepeat,b*scale+fold,vaporLevel(level+0.84));
  return eddy*(1.0-0.2*along)+1.07*along*(mix(yy,xx,s.mixWeight)-vec4f(0.5))*s.gain;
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

// A moving observer crosses extra fine structure during one exposure.
// The same gradual shutter follows the ship through camera changes.
fn cameraTravel() -> f32 {
  return smoothstep(0.085,0.46,f.optics.y);
}

// Sub-cell shear follows the same angular velocity as the fluid grid.
// Sample both orbiting populations in 3D so ascending gas has a front,
// a lit interior and a receding face even on rays parallel to the disk.
fn turbulence(uv:vec2f,orbit:Orbit,h:f32,air:vec4f,base:vec4f,level:f32,fine:f32) -> vec4f {
  // The smallest eddies turn over four times in one large eddy's life.
  // Short backtraces prevent wind-up into unresolved radial bands.
  let s = phases(f.flight.w/2.1+0.48*uv.y);
  let rate = (22.0*2.1*2.81/TAU)/orbit.scale;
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
  // Filter the octave that moves several voxels in one frame and
  // transfer some of its contrast to the resolved parent eddies.
  let shutter = orbit.shutter*cameraTravel();
  let mip = level+2.60*shutter;
  let fineA = textureSampleLevel(vapor,linearRepeat,a*vec3f(8.0,9.2,5.7)+fold,mip);
  let fineB = textureSampleLevel(vapor,linearRepeat,b*vec3f(8.0,9.2,5.7)+fold,mip);
  let detail = fine*s.gain*(mix(fineB,fineA,s.mixWeight)-vec4f(0.5));
  return gain*((1.0+0.19*shutter)*field+0.83*(1.0+0.33*shutter)*detail);
}

// Resolve short-lived convection deep in the column. Fold two orbital
// populations in 3D, then stretch the finest strands around their cores.
// The same compression heats and thickens the gas at a field reversal.
fn convection(uv:vec2f,orbit:Orbit,h:f32,field:vec4f,air:vec4f,base:vec4f,level:f32) -> vec2f {
  let s = phases(f.flight.w/1.8+0.43*uv.y+0.75*h);
  let p = vec3f(67.0*uv.x-4.04*uv.y,49.0*uv.y+2.44*h,30.0*h)
          + 0.067*(0.023*field.yzx+1.24*air.xyz+0.87*base.xyw);
  let shift = vec3f((67.0*1.8*2.81/TAU)/orbit.scale,-0.083,0.16*clamp(92.0*h,-1.0,1.0));
  let key = vec3f(0.41421,0.26779,0.3481);
  let a = p-s.phase.x*shift+s.seed.x*key;
  let b = p-s.phase.y*shift+s.seed.y*key;
  let x = textureSampleLevel(vapor,linearRepeat,a,vaporLevel(level));
  let y = textureSampleLevel(vapor,linearRepeat,b,vaporLevel(level));
  let eddy = (mix(y,x,s.mixWeight)-vec4f(0.5))*s.gain;
  let scale = vec3f(1.0,5.18,2.5);
  let twist = 0.119*eddy.zxy+0.23*vec3f(eddy.y*eddy.w,eddy.x*eddy.z,eddy.x*eddy.x);
  let xx = textureSampleLevel(vapor,linearRepeat,a*scale+twist,vaporLevel(level+0.4));
  let yy = textureSampleLevel(vapor,linearRepeat,b*scale+twist,vaporLevel(level+0.4));
  let crisp = (mix(yy,xx,s.mixWeight)-vec4f(0.5))*s.gain;
  let folded = eddy+0.75*crisp;
  let interfaceField = folded.x+0.39*folded.w+0.120*field.x+0.53*air.w;
  let pinch = exp2(-76.0*interfaceField*interfaceField);
  let ripple = crisp.zw*0.025+eddy.xy*0.11;
  let thread = vec2f(1.0,0.8);
  let m = fibers(a.xy*thread+ripple,level+2.25);
  let n = fibers(b.xy*thread+ripple,level+2.25);
  let fuse = mix(n,m,s.mixWeight)*s.gain;
  let cord = 13.8*fuse+2.1*crisp.z+2.42*crisp.x;
  let front = eddy.y+0.65*eddy.x+0.38*field.z+0.31*air.w;
  let shock = exp2(-44.0*front*front);
  let heated = cord*(0.49+0.28*shock)+3.17*eddy.z+4.4*(shock-0.32)
             + 1.45*dot(folded,vec4f(1.1,3.03,1.18,3.96))+3.67*(pinch-0.28);
  let compression = 1.3*fuse+3.2*folded.x+1.8*folded.z-0.73*crisp.w+0.83*air.x;
  return vec2f(heated,compression);
}

// A single co-orbiting atmosphere shared by the direct and lensed beams.
// Compression lifts hot gas from a nearly opaque interior. The elevated
// current sheets both radiate and occult deeper layers.
fn plasma(uv:vec2f,orbit:Orbit,h:f32,base:vec4f,air:vec4f,level:f32,
          resolve:f32,local:f32,grazing:f32,lensed:f32,alignment:f32,recede:f32,surfacing:f32) -> vec4f {
  let r = orbit.radius;
  let core = 1.0-smoothstep(5.4,8.44,r);
  let wind = vec2f(0.008,0.002)*air.xw + vec2f(0.015,0.006)*base.xy;
  // Along the orbit, the projected width of a lane falls to zero.
  // Resolve pressure variations throughout that ray in 3D. Filtering
  // its distant eddies keeps small highlights stable when steering.
  var curl = vec4f(0.0);
  let along = recede*alignment*smoothstep(0.6,0.98,alignment)*orbit.shutter;
  // On the opposite arc, a single pixel cuts across several lanes.
  // Keep the large pressure structures in the moving gas at this scale.
  let crossflow = max(alignment,0.6*lensed);
  let reach = max(local,crossflow);
  let resolved = reach*(1.0-along);
  if (resolved<1.0) {
    let mip = max(0.0,level-2.36+0.16*along+0.59*lensed);
    let detail = along*(0.42+0.58*local);
    let gain = 1.0+(0.31*local-0.08)*along;
    curl = eddies(uv,orbit,h*(1.0+0.72*along),wind,mip,detail)*resolve*gain;
  }
  if (resolved>0.001) {
    let mip = vaporLevel(level-1.12+0.65*local*cameraTravel()+1.16*(reach-local)+0.48*along);
    curl = mix(curl,turbulence(uv,orbit,h,air,base,mip,local*(1.0-0.9*along)),resolved);
  }
  let volume = max(local*core,crossflow);
  var lane = 0.51*curl.w+0.57*curl.y+0.39*curl.z+0.24*air.x+0.27*base.w;
  if (volume<1.0) {
    let sink = vec2f(0.026,0.007)*curl.xz + 0.003*vec2f(air.y,base.z);
    let broad = current(uv,orbit,-0.067*abs(h),wind+sink*(1.0-0.71*local),level-0.46+1.79*lensed)*resolve;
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
  var body = (140.0-68.0*grazing)*focus;
  let atmosphere = (14.9-4.06*grazing)*exp2(clamp(3.18*pressure+1.19*curl.w-1.46*z*z,-18.0,2.3));

  // Compress the apparent hot radius in the most strongly lensed
  // images so multiple images don't form a stack of broad rings.
  let profile = mix(radiantPower(r)+0.83-0.86*core,heatProfile(r)+0.095,lensed);
  let surge = 8.32*lane+3.83*curl.w+2.5*heat+1.65*curl.y+1.47*base.z;
  let boiling = (0.985-0.385*lensed)*surge + local*(3.7*lane+1.15*curl.w);
  // Local attenuation represents the eye adjusting to nearby light.
  let flux = profile+boiling+grazing*(0.89-1.42*smoothstep(5.5,13.1,r))-max(local,0.365*alignment)*3.44;
  let ridge = pinch*(1.03+1.93*launch);
  let skin = flux-2.54+0.8*lensed+ridge+1.92*curl.y-1.41*abs(z)+0.92*launch+0.61*grazing;
  let baseFlux = flux-0.43+0.66*pinch+grazing*1.21*focus;
  // Looking steeply into a nearby column, the footprint resolves scales
  // smaller than the plumes. Distant and grazing rays integrate them out.
  let contact = surfacing*(1.0-smoothstep(0.008,0.024,abs(h)));
  var interior:vec3f;
  if (contact>0.001) {
    let eddy = convection(uv,orbit,h,curl,air,base,level);
    let power = 0.62*profile-3.69+0.23*boiling+0.7*heat+eddy.x;
    // Convection modulates the overlying gas, leaving a continuous
    // optically thick column even under a downdraft at the midplane.
    body *= mix(1.0,exp2(clamp(eddy.y-0.18,-1.38,1.46)),contact*0.59);
    let mid = mix(baseFlux,power,contact*0.97);
    let energy = exp2(clamp(mid,-11.0,4.04+5.5*contact));
    let radiance = energy/(1.0+0.026*energy*contact);
    let hue = thermal(mid-0.47+contact*0.84);
    let tint = mix(hue,vec3f(1.0,0.94,0.797),contact*0.61*smoothstep(0.22,2.3,radiance));
    let scattered = contact*0.022*exp2(0.65*profile+heat+0.43*base.z-0.28*abs(z));
    interior = tint*radiance+vec3f(1.0,0.61,0.34)*scattered;
  } else {
    interior = thermal(baseFlux-0.47)*exp2(clamp(baseFlux,-11.0,4.04));
  }
  let total = body+atmosphere;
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

// Cross the photosphere near an equatorial node. At low incidence the
// optically thick part of the path shifts toward the observer. Trace a
// short arc through that layer, using the same acceleration as atmosphere().
fn photosphere(point:vec2f,r:f32,footprint:f32,L:f32,v:vec3f) -> vec4f {
  let invR = inverseSqrt(dot(f.eye.xyz,f.eye.xyz));
  let tangent = dot(f.eye.xz,point)*invR/r;
  let slope = smoothstep(0.21,0.58,abs(f.eye.y)*invR);
  let lensed = smoothstep(0.046,0.89,-tangent)*(1.0-0.27*slope);
  let low = smoothstep(0.048,0.088,invR)*(1.0-smoothstep(0.11,0.34,abs(v.y)));
  let grazing = (1.0-lensed)*(1.0-smoothstep(0.009,0.28,abs(v.y)));
  let pathScale = inverseSqrt(v.y*v.y+mix(mix(0.065,0.035,lensed),0.021,low));
  let span = mix(0.061,0.084,max(lensed,low))*pathScale;
  let start = -0.5*span - mix(0.026*lensed,0.018,low)*pathScale;
  let axis = vec3f(point.x,0.0,point.y);
  let momentum = cross(axis,v)/r;
  let curve = -0.75*dot(momentum,momentum)*max(lensed,low)/r;
  // A single pixel covers more sheared material along the horizon.
  let level = log2(max(1.0,footprint*1970.0/r))+1.9*low;
  let detail = (1.0-0.85*smoothstep(0.008,0.058,footprint/r))*(1.0-0.11*low);
  let count = 3;
  let step = span/f32(count);
  var color = vec3f(0.0);
  var transmission = 1.0;
  for (var j=0;j<count;j++) {
    let along = start+(f32(j)+0.5)*step;
    let p = axis*(1.0+curve*along*along)+v*(along*r);
    let radius = max(1.0,length(p.xz));
    let uv = polar(p.xz,radius);
    let h = p.y/radius;
    let base = column(uv)*detail;
    let air = transport(vec3f(uv,0.5+h/0.24))*detail;
    let cell = plasma(uv,orbitAt(uv,radius),h,base,air,level,detail,0.0,grazing,lensed,0.08*low,1.0,0.0);
    let opacity = 1.0-exp2(-cell.a*step*r*bounds(radius));
    color += transmission*cell.rgb*opacity;
    transmission *= 1.0-opacity;
  }
  let distance = length(f.eye.xyz-axis);
  let visibility = smoothstep(2.37,2.59,r)*(1.0-smoothstep(10.92,14.36,r))*smoothstep(0.045,0.35,distance);
  let tint = spectral(color,r,L)*f.look.z*(1.0+0.48*lensed+0.13*low);
  return visibility*vec4f(tint,1.0-transmission);
}
