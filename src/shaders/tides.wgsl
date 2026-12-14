// One equatorial orbit sampled across the diameter of the star.
// Each section carries the phase of its own descent into the gas.
struct Encounter {
  tide: vec4f, // age, launch azimuth, latitude, visibility
  eye: vec4f,  // observer in Rs, disk interval
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f, // inner time, remaining core, envelope loss, final rupture
  impact: vec4f, // radius, azimuth, power, launch hemisphere
  spine: array<vec4f,129>,
  contact: vec4f, // leading and trailing section indices, envelope and core pulses
  remnant: vec4f, // intact radius in Rs, body & lobe aspect factors, surface loss
  shear: vec4f, // core release time, shell lead, dω/dr factor, d(r²)/dt loss
}
@group(0) @binding(0) var<uniform> f: Encounter;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
@group(0) @binding(8) var column: texture_2d<f32>;

const TAU = 6.28318530718;
const STRIP = 258u;
struct Sample {
  @builtin(position) clip: vec4f,
  @location(0) shape: vec4f,
  @location(1) light: vec3f,
  @location(2) depth: vec3f,
  @location(3) origin: vec4f, // body + lobe, strand + rear flag, or cloud magnification, heat, tangent, rear flag
}

fn random(k:f32) -> vec3f {
  var p = fract((k+1.7)*vec3f(0.1031,0.1013,0.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}

// Direct Schwarzschild ray between two finite radii. A tangent can
// pass through 90 degrees when the observer overtakes the star. Keep
// the signed radial derivative rather than recovering it from sin².
fn primary(p:vec3f) -> vec3f {
  let a = inverseSqrt(dot(f.eye.xyz,f.eye.xyz));
  let b = inverseSqrt(dot(p,p));
  let axis = f.eye.xyz*a;
  let side = p-axis*dot(p,axis);
  let span = max(0.000001,length(side));
  let angle = atan2(span,dot(p,axis));
  let d = angle*angle;

  // Galerkin approximation of u'' = d*(1.5*u²-u), u=1/r, on [0,1].
  // Add one sine mode to the straight interpolation between endpoints.
  // Projecting on that mode gives a quadratic in its amplitude.
  let delta = b-a;
  let m = 0.5*(a+b);
  let k = 1.0/3.14159265359;
  let force = m-1.5*(m*m+(0.25-2.0*k*k)*delta*delta);
  let c = 4.0*k*d;
  let h = 1.0/(k*k)+d*(3.0*m-1.0);
  let amp = 2.0*c*force/(h+sqrt(h*h+4.0*c*c*force));
  // Integrate (1-s)*u'' to recover the initial slope, including
  // outward rays from points inside the orbit.
  let base = (2.0*a+b)/6.0-(3.0*a*a+2.0*a*b+b*b)/8.0;
  let term = k*(1.0-3.0*(a+4.0*k*k*delta))-0.375*amp;
  let slope = delta+d*(base+amp*term);
  return normalize(side*(angle*a*sqrt(1.0-a)/span)-axis*slope);
}

fn projectRay(ray:vec3f) -> vec3f {
  let xy = vec2f(dot(ray,f.right.xyz),dot(ray,f.up.xyz));
  return vec3f(xy/f.up.w,dot(ray,f.front.xyz));
}

fn project(p:vec3f) -> vec3f {
  return projectRay(primary(p)*distance(p,f.eye.xyz));
}

// A finite parcel near superior conjunction can map to an arc across
// much of the photon ring. Its unresolved light already travels with
// the heated disk. Resolve the local structure only while the image
// remains small, using the tangential magnification D sin(theta) / rho.
struct CloudImage {
  pos: vec3f,
  detail: f32,
  stretch: f32,
  direction: vec2f,
}
fn projectCloud(p:vec3f,extent:f32) -> CloudImage {
  let axis = normalize(f.eye.xyz);
  let side = cross(axis,p);
  let d = primary(p)*distance(p,f.eye.xyz);
  let radial = cross(axis,d);
  let size2 = extent*extent;
  let area = (dot(side,side)+size2)/(dot(radial,radial)+size2);
  let back = smoothstep(0.0,0.67,-dot(normalize(p),axis));
  let detail = 1.0-back*exp2(-32.0*area);
  let stretch = 1.0+back*max(0.0,inverseSqrt(area)-1.0);
  let turn = side*inverseSqrt(max(dot(side,side),1e-8));
  let direction = vec2f(dot(turn,f.right.xyz),dot(turn,f.up.xyz));
  return CloudImage(projectRay(d),detail,stretch,direction);
}

fn sampleAt(pos:vec3f,loc:vec3f,offset:vec2f,shape:vec4f,light:vec3f) -> Sample {
  let xy = pos.xy+offset;
  let clip = vec4f(xy.x/f.right.w,xy.y,pos.z*0.5,pos.z);
  let z = dot(loc,normalize(f.eye.xyz));
  let face = select(-loc.y,loc.y,f.eye.y>=0.0);
  return Sample(clip,shape,light,vec3f(z,face,2.0*pos.z*f.up.w/f.front.w),vec4f(0.0));
}

fn convection(p:vec3f,lod:f32) -> vec4f {
  return textureSampleLevel(vapor,linearRepeat,p,lod)-vec4f(0.5);
}

// Once the center is free, the folds lose pressure support together
// over the same expansion interval as the last material section.
fn detached() -> f32 {
  return smoothstep(f.shear.x,f.shear.x+5.2,f.look.x);
}

// The envelope shock compresses the still-dense roots of both arms.
// The tips are already too far downstream to feel the full impulse.
fn compressionAt(q:f32) -> f32 {
  return smoothstep(0.008,0.29,f.contact.z)*(1.0-smoothstep(0.32,0.64,abs(q)));
}

fn emptySample() -> Sample {
  return Sample(vec4f(0.0,0.0,0.0,1.0),vec4f(0.0),vec3f(0.0),vec3f(0.0),vec4f(0.0));
}

// #include "stellar/impact.wgsl"
// #include "stellar/surface.wgsl"
// #include "stellar/debris.wgsl"

fn recoil(t:f32,q:f32) -> f32 {
  let u = clamp((t-34.6+1.86*q)/16.9,0.0,1.0);
  let arc = 4.0*u*(1.0-u);
  return arc*arc;
}

// Follow a thin slice through the original stellar diameter. Its
// transverse offset in the star sets both its binding and its orbit.
fn strand(j:u32,seed:vec3f,layer:f32) -> vec4f {
  let p = f.spine[j];
  let q = f32(j)/64.0-1.0;
  let shell = abs(q);
  let t = f.look.x;
  let start = f.shear.x-f.shear.y*shell*(1.52-0.52*shell);
  let k = clamp(t-start+2.0,0.0,4.0);
  let age = k*k*0.125+max(0.0,t-start-2.0);
  let free = smoothstep(0.0,5.2,age);
  let radius = f.remnant.x*sqrt(max(0.0,1.0-q*q));
  let twist = 0.092*t-4.83*q+0.98*sin(4.1*q+0.19*t);
  // Parallel sheets share a common motion. A pair of denser folds
  // survives as a luminous spine with a veil of expanding gas.
  let side = select(-1.0,1.0,seed.x>0.47);
  let group = 1.57*side+1.67*(seed.x-0.5);
  let phase = mix(TAU*seed.x,group,free)+twist;
  let fold = 0.27*sin(1.9*phase+seed.z*4.83)+0.16*sin(3.7*phase+0.53*t);

  // Differential angular velocity of the freed layer, dω/dr.
  // An initially tiny difference in orbital radius pulls one edge
  // forward and leaves the other trailing with the cooler gas.
  let r = length(p.xz);
  let dr = radius*(seed.y-0.5)*0.46;
  let mean = sqrt(r*r+0.5*f.shear.w*age);
  let lag = f.shear.z*dr*age*inverseSqrt(mean*mean*mean)/mean;
  let polar = p.xz/r;
  let tangent = vec2f(polar.y,-polar.x);
  let along = polar*cos(lag)+tangent*sin(lag);
  let plane = along*(r+dr*free)+polar*radius*layer*(0.41*cos(phase)+fold);

  // Weakly bound material leaves the poles first. A given slice
  // settles over its own crossing interval, away from the core.
  let skin = (0.31*seed.x+0.69*seed.z)*free;
  let shear = 0.25+0.75*smoothstep(-0.7,0.43,q);
  let gap = p.w+skin*skin*(1.62+1.49*shear)+0.47*free*fold;
  let carried = 1.0-smoothstep(-0.94,0.19,gap);
  // Unbound gas fans out well above the narrow central ribbon.
  // Neighbouring streams twist together in the orbital plane.
  // Pressure lifts the first fold. The partner follows the more
  // tightly bound orbit below it. Evolve at the local angular rate
  // until the disk has captured the layer.
  let arc = -f.shear.z*(2.0/3.0)*age*inverseSqrt(mean*mean*mean);
  // Slip between neighboring orbits also turns the gas around the
  // stream. The outside of the curl trails the compressed inner edge.
  let slip = detached()*(0.87*fold-3.3*mean*lag);
  let flex = sin(arc+1.7*q+0.39*slip);
  let settle = (0.24-0.22*q)*sin(arc);
  let lift = free*(0.82*abs(q)*flex-settle);
  let disperse = 0.48+0.52*smoothstep(6.0,25.0,t);
  // A steep temperature gradient across the envelope initially
  // throws the two sheets apart. Pressure falls as the core opens.
  let fan = smoothstep(4.12,9.87,t)*(1.0-smoothstep(12.5,23.8,t));
  let loft = radius*layer*(0.62*sin(phase)+fold)*(0.36+0.49*free);
  let sheet = radius*side*free*(0.86+0.63*sin(0.19*t+6.7*q));
  let gust = radius*free*(0.19+0.62*side+0.94*fold)*sin(arc*1.7+7.83*q+3.84*seed.z+1.67*seed.y);
  // The first impact kicks a sheared layer out of the plane. The
  // inner parcels lift and fall first. Each returns before the
  // final rupture, with bound material still close to the core.
  let wave = radius*free*recoil(t,q)*(0.18+0.82*smoothstep(0.04,0.41,shell));
  let lifted = 1.19+1.81*seed.z+0.46*side+1.31*fold;
  // A freed sheet rolls around its spine as it loses pressure.
  // Each cross-section turns at its own orbital rate. Shear
  // flattens the curl again as the gas returns.
  let spin = 1.46*arc+9.7*q+0.63*flex+0.66*seed.y+slip;
  let curl = 0.91*smoothstep(18.7,27.4,t)*(1.0-smoothstep(38.4,42.0,t));
  // The dense interior holds close to the original orbit as the
  // lighter skin is carried off. Only the latter rolls over in full.
  let bound = compressionAt(q)*(1.0-0.57*seed.z);
  let roll = sheet*curl*(1.0-0.68*bound);
  let spread = sheet*(1.0-curl)+roll*1.41*cos(spin);
  let path = plane+polar*roll*(1.04*sin(spin)+0.41*fold);
  let crest = (0.91-0.32*bound)*gust+(1.7-1.65*bound)*radius*free*flex;
  let height = wave*lifted+radius*lift+disperse*(loft+spread)
              +fan*(1.73*loft+0.31*sheet+gust)+crest*curl;
  let y = (p.y+f.impact.w*height)*(1.0-0.21*skin)*carried;
  return vec4f(path.x,y,path.y,gap);
}

// Cool, optically thick material trails the star. Compression lights
// the inside edge of the faster arm blue-white, especially on impact.
fn incandescence(q:f32,seed:vec3f,front:f32,rise:f32) -> vec3f {
  let inward = smoothstep(-0.08,0.63,q);
  let fire = 0.07*rise+0.048*f.look.z+0.121*f.look.w+0.228*front;
  let rebound = recoil(f.look.x,q);
  let temperature = clamp(fire+rebound*(0.3+0.64*(0.46-seed.z))+0.56*inward+0.63*(0.65-seed.z),0.0,1.0);
  let red = vec3f(1.59,0.057,0.008);
  let gold = vec3f(1.88,0.56,0.102);
  let hot = vec3f(1.91,1.68,1.35);
  let blue = vec3f(0.39,1.48,3.55);
  let warm = mix(red,gold,smoothstep(0.0,0.43,temperature));
  let cool = mix(hot,blue,smoothstep(0.79,1.0,temperature));
  return mix(warm,cool,smoothstep(0.39,0.78,temperature));
}

fn filament(v:u32,id:u32,rear:bool) -> Sample {
  let t = f.look.x;
  let j = v/2u;
  let q = f32(j)/64.0-1.0;
  let seed = random(f32(id)+27.71);
  let broad = id<4u;
  let a = max(j,1u)-1u;
  let b = min(j+1u,128u);
  let layer = select(0.74+1.31*seed.z*seed.z,0.64,broad);
  let slice = strand(j,seed,layer);
  let loc = slice.xyz;
  let gap = slice.w;
  let lower = strand(a,seed,layer);
  let upper = strand(b,seed,layer);
  let before = lower.xyz;
  let after = upper.xyz;
  // Collapse both edges where all adjoining triangles are either
  // in front of the rear exposure (transmission) or already in
  // the disk (settle). Keep both ends of every visible triangle.
  let axis = normalize(f.eye.xyz);
  let depth = vec3f(dot(before,axis),dot(loc,axis),dot(after,axis));
  let foreground = rear && all(depth>vec3f(1.341));
  let settled = min(gap,min(lower.w,upper.w))>0.811;
  if (foreground || settled) {
    return sampleAt(project(loc),loc,vec2f(0.0),vec4f(0.0),vec3f(0.0));
  }
  let image = projectCloud(loc,f.remnant.x);
  let pos = image.pos;
  let left = project(before);
  let right = project(after);
  // At superior conjunction, the middle ray can sweep around the
  // ring while its neighbours are nearly stationary. Bound both
  // the projected length and the midpoint error of the straight
  // strip. Four times the second difference is eight times that
  // error. The eye should see an arc, never a chord of the ring.
  let chord = after-before;
  let scale = vec3f(f.up.w,f.up.w,1.0);
  let span3D = (right-left)*scale;
  let curve = (left+right-2.0*pos)*scale;
  let estimate = max(dot(span3D,span3D),16.0*dot(curve,curve));
  let resolved = smoothstep(0.008,0.11,dot(chord,chord)/max(1e-10,estimate));
  let side = 2.0*f32(v&1u)-1.0;
  // A strand crossing the camera plane would otherwise spread over
  // the entire frame, many times over. Bound its angular width and
  // collapse both edges together at the eye.
  let extent = 2.0*max(0.0,pos.z)*f.up.w;
  let px = extent/f.front.w;
  let limit = 0.116*extent;
  let shell = smoothstep(4.77,10.79,t);
  let density = 1.0-smoothstep(0.76,1.0,abs(q));
  let settle = 1.0-smoothstep(-0.24,0.81,gap);
  let front = exp2(-5.1*gap*gap);
  let rise = smoothstep(8.0,24.0,t);
  let surge = 0.73*f.contact.z+1.19*f.contact.w;
  // Stretching thins out the envelope. Keep bright knots of compressed
  // gas at the roots of both arms and along the contact with the disk.
  let stretch = 32.0*distance(f.spine[b].xyz,f.spine[a].xyz);
  let release = smoothstep(0.26,1.31,stretch);
  let open = smoothstep(0.085,0.41,abs(q)+0.16*f.look.w);
  let separated = (0.14+0.86*release)*(0.18+0.82*open);
  let ridge = 0.5+0.5*sin(32.4*q-0.87*t+2.17*seed.y+2.24*sin(12.3*q+0.47*t));
  let knot = 0.12+1.12*ridge*ridge+0.32*front;
  let fall = 1.0+0.23*seed.y-0.15*seed.z;
  let fresh = 1.0-smoothstep(12.0,32.0,t);
  let flare = 1.22+0.61*fresh+0.43*rise+0.56*f.look.w+0.26*front+0.56*surge;
  // Redistribute mass from the narrow threads to the lagging veil
  // during compression. Its wider profile carries part of the flux.
  let pulse = compressionAt(q);
  let weight = select(0.099+0.625*(1.0-seed.z),0.22,broad)*(1.0+pulse*select(-0.17,0.41,broad));
  let nucleus = exp2(-28.0*q*q)*(0.48+0.72*ridge)*f.remnant.w;
  let clumping = 0.5+0.5*sin(32.3*q+3.14*seed.z+sin(14.3*q-0.51*t)*3.6);
  let phase = (0.11+0.94*clumping*clumping)*separated+0.19*nucleus;
  // As each fold unwinds, replace the original standing waves by
  // their mean column. Gas drawn out faster than its parent section
  // thins, leaving the brightest compression at the roots of the curl.
  let strain = 1024.0*dot(chord,chord)/(0.81+stretch*stretch);
  let columnMass = (0.54+0.32*front)*(0.46*separated+0.19*nucleus);
  let torn = detached();
  let gas = mix(knot*phase,columnMass*(1.0-0.48*smoothstep(1.1,6.2,strain)),0.87*torn);
  // Only the part of the column in front of the camera can emit.
  // A crossing of the eye has no optical depth in the near half.
  let path = smoothstep(0.0,2.9*f.remnant.x,distance(loc,f.eye.xyz));
  let heat = path*shell*flare*weight*fall*settle*density*gas;
  let glow = heat*(1.0+0.83*(1.0-smoothstep(9.32,22.78,t)));
  let light = 1.0-smoothstep(13.16,22.34,t);
  let tint = incandescence(q,seed,front,rise)+0.075*light*vec3f(0.29,0.73,1.0);
  let taper = max(0.55,inverseSqrt(1.0+0.068*stretch));
  let span = f.remnant.x*select(0.25+0.4*seed.x*seed.x,1.23,broad)*(1.0+pulse*select(-0.09,0.19,broad));
  let size = span*taper*(0.58+0.54*density)*(1.0+0.26*front);
  // Spread subpixel strands over the pixel filter while conserving
  // flux. A thin arm should not inflate as we pull away.
  let radius = min(limit,max(1.54*px,size));
  // Bisect the two projected directions. Shorten a cross-section
  // before its inside edge can reach the next one. With a turn of
  // theta, an offset w consumes w*sin(theta/2) of the shorter chord.
  let back = (pos.xy*left.z-left.xy*pos.z)*(f.up.w/max(0.001,abs(left.z)));
  let next = (right.xy*pos.z-pos.xy*right.z)*(f.up.w/max(0.001,abs(right.z)));
  let lengths = vec2f(dot(back,back),dot(next,next));
  let unit = inverseSqrt(max(vec2f(1e-15),lengths));
  let tangent = back*unit.x+next*unit.y;
  let bisect = dot(tangent,tangent);
  let along = tangent*inverseSqrt(max(1e-9,bisect));
  let across = vec2f(-along.y,along.x);
  let arc = min(lengths.x,lengths.y)/max(1e-10,4.0-bisect);
  let width = min(radius,0.94*sqrt(arc));
  let fold = smoothstep(0.01,0.47,bisect)*smoothstep(0.0,max(1e-12,0.86*radius*radius),arc);
  let coverage = min(1.0,size/max(0.0001,radius))*fold;
  let offset = across*width*side/f.up.w;
  let shape = vec4f(side,q,select(0.0,1.0,broad),seed.x);
  var sample = sampleAt(pos,loc,offset,shape,tint*(glow*coverage*resolved*image.detail));
  let normal = across.x*f.right.xyz+across.y*f.up.xyz;
  // Carry the pressure field up with a lifted sheet. Adjacent strands
  // still share the same eddies as they separate across the orbit.
  let material = mix(loc,f.spine[j].xyz,torn*(1.0-0.79*pulse)*vec3f(0.29,0.71,0.29));
  sample.origin = vec4f(material+normal*(width*side),0.0);
  return sample;
}

@vertex fn vs(@builtin(vertex_index) index:u32, @builtin(instance_index) id:u32) -> Sample {
  let v = index%(STRIP+12u);
  var part:Sample;
  if (v<STRIP) { part = filament(v,id,index!=v); }
  else if (v>=STRIP+8u) { part = outflow(v-STRIP-8u,id,index!=v); }
  else { return stellarCore(v-STRIP,id); }
  part.origin.w = select(0.0,1.0,index!=v);
  return part;
}

// Sample the same advected turbulence throughout the bundle, so
// overlapping filaments share hot knots, cool gaps and rolling edges.
// Backtrace each eddy from this radius. Overlap two finite lifetimes
// to keep shear from winding everything into parallel threads.
fn vaporAt(p:vec3f,seed:f32,lod:f32) -> vec4f {
  let q = p+vec3f(0.717,0.284,0.317)*seed;
  let plume = convection(q,lod);
  let filaments = convection(q*vec3f(3.0,2.97,2.37)+0.095*plume.yxz,lod+0.76);
  return 0.68*plume+0.49*filaments;
}

fn plumeAt(point:vec3f,t:f32,pixel:f32) -> vec4f {
  let r = max(2.46,length(point.xz));
  let phase = atan2(point.x,point.z)/TAU;
  let uv = vec3f(10.0*phase,1.12*point.y,0.61*r);
  let dt = 4.64;
  let omega = -f.shear.z*(2.0/3.0)/(r*sqrt(r));
  let drift = dt*vec3f(10.0*omega/TAU,-0.029,-0.61*f.shear.w/(2.0*r));
  let times = vec2f(t/dt,t/dt+0.5);
  let age = fract(times)-0.5;
  let seed = floor(times)-vec2f(0.0,0.5);
  let weight = smoothstep(0.0,0.5,0.5-abs(age.x));
  // A pixel integrates the faster inner gas over a short arc.
  let lod = clamp(log2(0.81+0.78*omega+pixel*78.0),0.0,4.5);
  let a = vaporAt(uv-age.x*drift,seed.x,lod);
  let b = vaporAt(uv-age.y*drift,seed.y,lod);
  return mix(b,a,weight)*inverseSqrt(1.0-1.92*weight*(1.0-weight));
}

fn stream(p:Sample,t:f32) -> vec3f {
  let shape = p.shape;
  let torn = detached();
  let flow = vec3f(0.072*shape.x,1.73*shape.y-0.016*t,shape.w+0.021*t);
  // The outer layers cover more arc per unit of the old diameter q.
  // Shear the finer material along the fold and keep the transverse
  // coordinate attached to its moving cross-section.
  let q = shape.y;
  let shear = vec3f(0.042*shape.x,q*(2.48*q*q-0.42)+0.035*shape.x,0.048*shape.x);
  let swirl = convection(flow+torn*shear,0.82+1.41*torn*smoothstep(0.01,0.06,p.depth.z));
  let wind = plumeAt(p.origin.xyz,t,p.depth.z);
  let bend = mix(0.71*swirl.w+0.46*wind.z,1.21*swirl.z+0.94*wind.x,torn);
  let x = shape.x+bend;
  let edge = 1.0-smoothstep(0.14,1.0,abs(shape.x));
  let pressure = 9.67*wind.y+3.6*wind.w+4.87*wind.z+5.17*swirl.y;
  let logDensity = pressure+torn*(3.27*swirl.w+0.94*swirl.y-1.57*wind.y);
  let energy = exp2(clamp(logDensity,-7.2,4.42));
  let veil = 0.054*exp2(-2.91*x*x);
  // A narrow hot face opens into a diffuse lee. Scale the peak
  // with inverse width to redistribute light across each filament.
  let front = swirl.x+0.72*wind.y+0.37*shape.x*(2.0*shape.w-1.0);
  // On a distant crossing even a full stellar radius can be a few
  // pixels. Average away the sharpest pinches over the footprint.
  let blur = smoothstep(0.12,0.45,p.depth.z/f.remnant.x);
  let ridge = 1.0+torn*(0.64*smoothstep(-0.24,0.32,front)-0.31);
  let pinch = ridge*inverseSqrt(1.0+1.18*torn*blur*ridge*ridge);
  // At the shock only the windward folds stay intact. The rest of
  // the exposed skin mixes into the much broader continuous veil.
  let exposed = compressionAt(q)*(1.0-shape.z);
  let hot = smoothstep(-0.09,0.21,wind.x+0.74*swirl.z);
  let crest = mix(1.0,0.09+2.22*hot,exposed);
  let sheet = exp2(-9.3*x*x*pinch*pinch)*pinch*(0.71+0.42*shape.z)*energy*crest;
  // Only the compressed ridges burn all the way to white heat.
  let heat = smoothstep(-1.7,4.8,logDensity);
  let tint = mix(vec3f(0.92,0.67,0.69),vec3f(1.12,1.14,1.28),heat);
  return tint*((veil+sheet)*edge);
}

// The rear exposure goes through the disk in the scene pass. Only
// the foreground exposure needs to sample either path through the gas.
fn foregroundGas(p:Sample) -> vec4f {
  let uv = p.clip.xy/vec2f(f.front.w*f.right.w,f.front.w);
  let body = p.shape.z>1.5;
  let rear = select(p.origin.w>0.5,p.shape.z>2.5,body);
  var height = p.depth.y;
  if (body) {
    let dy = p.shape.w*p.shape.y*stellarBasis(p.origin.xyz)[1].y;
    height += select(-dy,dy,f.eye.y>=0.0);
  }
  var front = smoothstep(-1.2,1.34,p.depth.x);
  if (rear || (front<1.0 && height>0.09)) {
    let screen = vec2f(uv.x-0.5,0.5-uv.y)*vec2f(f.right.w,1.0);
    let ray = normalize(f.front.xyz+2.0*f.up.w*(screen.x*f.right.xyz+screen.y*f.up.xyz));
    let impact = length(cross(ray,f.eye.xyz))*inverseSqrt(1.0-inverseSqrt(dot(f.eye.xyz,f.eye.xyz)));
    // Elevated ejecta pass in front of the far side of the disk.
    // Keep them behind the rim only while grazing the shadow.
    let top = smoothstep(0.09,0.43,height)*smoothstep(3.07,4.18,impact);
    front = max(front,top);
    if (rear) {
      let rim = select(1.0,smoothstep(2.72,3.03,impact),dot(ray,f.eye.xyz)<0.0);
      return vec4f(0.0,0.0,0.0,(1.0-front)*rim);
    }
  }
  if (front==0.0) {return vec4f(0.0);}
  let edge = 0.5/vec2f(textureDimensions(column));
  let st = clamp(uv,edge,vec2f(1.0)-edge);
  let haze = textureSampleLevel(nearGas,linearRepeat,st,0.0);
  let above = smoothstep(-0.13,0.32,height)*front;
  if (above==1.0) {return haze;}
  // A submerged stream sees more than the hull's column. Interpolate
  // emission and transmission over the same path to its height.
  let gas = mix(textureSampleLevel(column,linearRepeat,st,0.0),haze,above);
  return vec4f(gas.rgb,front*gas.a);
}

fn stellarLight(p:Sample,weight:f32) -> vec4f {
  if (p.shape.z>1.5) {return photosphere(p)*(f.tide.w*weight);}
  let t = f.look.x;
  let visibility = f.tide.w*weight*(1.0-smoothstep(58.0,67.0,t));
  if (p.shape.z<0.0) {return particulate(p,visibility);}
  let glow = visibility*p.light*stream(p,t);
  // Emission and absorption share an optical depth. A cool foreground
  // fold can still be read against the luminous disk through the gaps.
  let optical = max(glow.r,0.81*glow.b);
  let opacity = 1.0-exp2(-0.204*optical);
  let source = glow/max(0.0001,optical);
  let shock = 0.59*f.contact.z+f.contact.w;
  let emission = 2.07+shock*(0.97+1.73*min(1.0,optical))+f.contact.w*1.84;
  // The hotter ionized skin emits strongly but leaves the
  // underlying disk visible until the last compression.
  let thin = 0.96*smoothstep(0.03,0.96,source.b-source.r)*f.look.z*(1.0-f.look.w);
  return vec4f(emission*2.39*opacity*source,opacity*(1.0-thin));
}

@fragment fn fs(p:Sample) -> @location(0) vec4f {
  if (p.shape.z>3.5) {return immersed(p);}
  if (p.shape.z<1.5 && dot(p.light,p.light)<1e-9) {return vec4f(0.0);}
  if (p.shape.z<0.0 && dot(p.shape.xy,p.shape.xy)>=1.0) {return vec4f(0.0);}
  let gas = foregroundGas(p);
  if (gas.a<0.0001) {return vec4f(0.0);}
  let star = stellarLight(p,gas.a);
  // The star can only absorb light emitted behind it. The rear pass
  // returns zero gas radiance because the disk is drawn over it.
  return vec4f(star.rgb+star.a*gas.rgb,star.a);
}
