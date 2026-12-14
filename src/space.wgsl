struct Frame {
  eye: vec4f,     // position, animation time
  right: vec4f,   // + aspect ratio
  up: vec4f,      // + tan(vertical fov / 2)
  front: vec4f,   // + image height
  look: vec4f,    // exposure, bloom, disk light, stars
  flight: vec4f,  // boost, surf, Doppler color strength, disk clock
  drivesA: vec4f,
  drivesB: vec4f,
  optics: vec4f,  // ship visible, speed in c, ship size, surge
  spin: vec4f,    // angular radius, signed csc(theta), a/M, traced fraction
  cone: array<vec4f,33>,
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(0) @binding(1) var paths: texture_2d<f32>;
@group(0) @binding(2) var sky: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(5) var filaments: texture_2d<f32>;
@group(0) @binding(6) var vapor: texture_3d<f32>;
@group(0) @binding(7) var fluid: texture_2d<f32>;
@group(0) @binding(8) var fog: texture_2d<f32>;
const PI = 3.14159265359;
const TAU = 6.28318530718;
const BC = 2.59807621135;

// Manual interpolation preserves R32F precision without optional GPU features.
fn path(p: vec2f) -> f32 {
  // Tangent rays land on the final column. Interpolate the last full
  // cell with weight one and keep the turning-angle row separate.
  let coord = clamp(p,vec2f(0.0),vec2f(1023.0,1022.0));
  let q = min(vec2i(coord),vec2i(1022,1021));
  let t = coord-vec2f(q);
  return mix(mix(textureLoad(paths,q,0).x,textureLoad(paths,q+vec2i(1,0),0).x,t.x),
             mix(textureLoad(paths,q+vec2i(0,1),0).x,textureLoad(paths,q+vec2i(1,1),0).x,t.x),t.y);
}
fn turn(e: f32) -> f32 {
  let k = 1023.0 * sqrt(sqrt(max(1e-9, 1.0-BC*e)));
  let i = i32(k);
  let remainder = mix(textureLoad(paths,vec2i(i,1023),0).x,
                      textureLoad(paths,vec2i(min(i+1,1023),1023),0).x,fract(k));
  return PI*0.5 + e + 1.47262156*e*e + remainder;
}

fn fibers(p: vec2f, lod: f32) -> f32 {
  let mip = select(lod,lod-1.0,textureDimensions(filaments).x<4096u);
  return textureSampleLevel(filaments,linearRepeat,p,clamp(mip,0.0,8.0)).r-0.5;
}

// L is the axial angular momentum of the backwards-traced light ray.
// Apply the shift at the emission radius, before absorption and lens glare.
// Soften the common gravitational and transverse redshift, leaving the
// relative shift between approaching and receding gas intact.
fn spectral(rgb:vec3f,r:f32,L:f32) -> vec3f {
  let u = 1.0/max(r,2.16);
  let observer = 1.0-inverseSqrt(dot(f.eye.xyz,f.eye.xyz));
  let timeDilation = 0.17*log2((1.0-1.5*u)/observer);
  let orbital = -log2(max(0.36,1.0+L*u*sqrt(0.5*u)));
  let shift = clamp(timeDilation+orbital,-0.74,0.74)*f.flight.z;
  // Approximate the change in thermal color across the visible band.
  // Match luminance because relativistic beaming is evaluated separately.
  let shifted = rgb*exp2(vec3f(-1.94,0.43,2.47)*shift);
  let weights = vec3f(0.2126,0.7152,0.0722);
  return shifted*(dot(rgb,weights)/max(1e-10,dot(shifted,weights)));
}

// The WebGL path reconstructs the atmosphere from the 2D solver and
// advected eddies. WebGPU additionally transports gas between height layers.
fn transport(uv:vec3f) -> vec4f { return vec4f(0.0); }

// On some Metal backends atan2(y, -0) returns the opposite
// quarter-turn. Tangents on an axis must meet the same node
// from both directions. At the pole longitude is arbitrary.
fn bearing(y:f32,x:f32) -> f32 {
  if (x==0.0) {return 0.5*PI*sign(y);}
  return atan2(y,x);
}

fn polar(p:vec2f,r:f32) -> vec2f {
  return vec2f(atan2(p.x,p.y)/TAU,clamp(log(r/2.44)/LOG_RADIUS,0.002,0.998));
}
fn column(uv:vec2f) -> vec4f {
  return textureSampleLevel(fluid,linearRepeat,uv,0.0)*2.0 - vec4f(1.0);
}

// Disk and hull columns carry emission and transmission. The four
// intermediate transmissions let coronal strands use the same ray.
struct VolumeSample {
  @location(0) disk: vec4f,
  @location(1) nearGas: vec4f,
  @location(2) strandGas: vec4f,
}

// #include "shaders/strandDepth.wgsl"
// #include "shaders/pressure.wgsl"
// #include "shaders/material.wgsl"
// #include "shaders/eruption.wgsl"
// #include "shaders/foreground.wgsl"

// #include "shaders/sky.wgsl"

fn equator(y:f32,bend:f32) -> f32 {
  let side = select(-1.0,1.0,y>=0.0);
  return bearing(max(0.000001,abs(y)), -bend*side);
}

fn coverage(impact:f32,y:f32,node:f32) -> f32 {
  return (1.0-smoothstep(14.0,15.4,impact))
       * max(1.0-smoothstep(0.38,0.65,abs(y)),1.0-smoothstep(0.63,1.33,node));
}

@fragment fn volumePass(@location(0) uv: vec2f) -> VolumeSample {
  let screen = vec2f(uv.x*2.0-1.0,1.0-uv.y*2.0)*vec2f(f.right.w,1.0);
  let ray = normalize(f.front.xyz + (screen.x*f.right.xyz+screen.y*f.up.xyz)*f.up.w);
  // Filter the near gas at the actual integral resolution.
  let px = 2.0*f.up.w*abs(dpdy(uv.y));
  let obs = f.eye.xyz;
  let invR = inverseSqrt(dot(obs,obs));
  let radial = obs*invR;
  let dr = dot(ray,radial);
  let parallel = ray-dr*radial;
  let st = max(0.000001,length(parallel));
  let tangent = parallel/st;
  let e = invR*sqrt(1.0-invR)/st;
  let impact = 1.0/e;

  // At low latitudes coverage is independent of the crossing angle.
  var node = 0.0;
  if (abs(radial.y)>0.38) { node = equator(radial.y,tangent.y); }
  let volume = coverage(impact,radial.y,node);
  let empty = vec4f(0.0,0.0,0.0,1.0);
  if (volume<0.0001) { return VolumeSample(empty,empty,vec4f(1.0)); }
  let gasPath = atmosphere(radial,tangent,dr,impact,invR,px);
  return VolumeSample(mix(empty,gasPath.disk,volume),mix(empty,gasPath.nearGas,volume),
                      mix(vec4f(1.0),gasPath.strandGas,volume));
}

// Display coordinates to observer sky. Both lens paths use the same
// critical curve, even during a quality change.
fn sight(uv:vec2f) -> vec3f {
  let screen = vec2f(uv.x*2.0-1.0,1.0-uv.y*2.0)*vec2f(f.right.w,1.0);
  return normalize(f.front.xyz + (screen.x*f.right.xyz+screen.y*f.up.xyz)*f.up.w);
}

fn deflection(side:f32,angle:f32) -> f32 {
  if (f.spin.z==0.0) { return angle; }
  let coord = clamp(64.0+64.0*side*f.spin.y,0.0,128.0);
  let n = min(127u,u32(coord));
  let a = f.cone[n>>2u][n&3u];
  let b = f.cone[(n+1u)>>2u][(n+1u)&3u];
  let offset = mix(a,b,coord-f32(n));
  let center = f.spin.x-offset;
  let weight = smoothstep(0.0,center,angle)*(1.0-smoothstep(center,min(PI,center+4.7*f.spin.x),angle));
  return angle+offset*weight/(1.0+1.15*max(0.0,angle-center)/f.spin.x);
}

fn emitting(r:f32) -> bool {
  return r>2.37 && r<14.36;
}

struct LightPath {
  sky:vec3f,
  L:f32,
  // Equatorial point x,z, inverse radius and unwrapped angular distance.
  hit:array<vec4f,3>,
  velocity:array<vec3f,3>,
}

struct AtlasArc {
  e: f32,
  inward: bool,
  capture: bool,
  observer: f32,
  toSky: f32,
}

fn arc(angle:f32,invR:f32,e:f32) -> AtlasArc {
  let inward = angle<0.5*PI;
  let capture = inward && e*BC>=1.0;
  let observer = path(vec2f(1023.0*min(angle,PI-angle)/(PI*0.5),768.0+508.0*invR))/(1.0+e);
  var toSky = observer;
  if (inward && !capture) { toSky = 2.0*turn(min(e,1.0/BC))-observer; }
  return AtlasArc(e,inward,capture,observer,toSky);
}

// Rays outside the radial table still contribute their endpoints to
// neighboring beam footprints. Row 0 (infinity) is identically zero.
fn sampleOrbit(e:f32,pos:f32) -> f32 {
  if (pos<=0.0) { return 0.0; }
  let x = 1023.0*e/(1.0+e);
  if (pos<4.0) { return path(vec2f(x,pos*191.75)); }
  let u = min(1023.0,x);
  let i = min(1022,i32(u));
  return mix(textureLoad(paths,vec2i(i,767),0).x,
             textureLoad(paths,vec2i(i+1,767),0).x,u-f32(i));
}

// The background sees the full deflection. The first crossing on the
// incoming side lies inside the foreground gas, before the ray bends
// around the hole. Its microstructure must move with that same column.
fn atlasRay(radial:vec3f,tangent:vec3f,e:f32,raw:f32,angle:f32,invR:f32,node:f32) -> LightPath {
  let far = arc(angle,invR,e);
  var first = far;
  if (node<2.42 && angle!=raw) {
    let local = mix(raw,angle,smoothstep(1.16,2.42,node));
    first = arc(local,invR,invR*sqrt(1.0-invR)/max(0.000001,sin(local)));
  }
  var beam:LightPath;
  if (!far.capture) {beam.sky = cos(far.toSky)*radial+sin(far.toSky)*tangent;}
  let axis = (cos(node)*radial+sin(node)*tangent).xz;
  beam.L = (radial.z*tangent.x-radial.x*tangent.z)/e;
  // Reflect the outgoing segment through the apsis before querying the
  // incoming branch. Nodes are pi apart in the orbital plane.
  var ray = first;
  for (var i=0;i<3;i++) {
    let phi = node+f32(i)*PI;
    let before = ray.observer+phi;
    let distance = select(min(before,ray.toSky-phi),before,ray.capture);
    let dist = select(ray.observer-phi,distance,ray.inward);
    let pos = dist*(1.0+ray.e);
    let ir = sampleOrbit(ray.e,pos);
    let direction = select(axis,-axis,i==1);
    let point = direction/max(0.025,ir);
    beam.hit[i] = vec4f(point,select(0.0,ir,pos>0.0 && pos<4.0),phi);
    if (pos<4.0 && emitting(1.0/max(0.025,ir))) {
      let orbital = ir/ray.e;
      let outbound = !ray.capture && (before>ray.toSky-phi || !ray.inward);
      let vr = select(-1.0,1.0,outbound)*sqrt(max(0.0,1.0-orbital*orbital*(1.0-ir)));
      beam.velocity[i] = vr*vec3f(direction.x,0.0,direction.y)
                       + orbital*(cos(phi)*tangent-sin(phi)*radial);
    }
    ray = far;
  }
  return beam;
}

fn incomingGas(uv:vec2f) -> vec4f {
  let edge = 0.5/vec2f(textureDimensions(fog));
  return textureSampleLevel(fog,linearRepeat,clamp(uv,edge,vec2f(1.0)-edge),0.0);
}

fn resolvedSurface(radial:vec3f,invR:f32) -> f32 {
  return smoothstep(0.098,0.30,abs(radial.y))*(1.0-smoothstep(0.055,0.118,invR));
}

// The foreground integral terminates at half a percent transmission.
// Beyond that point only a resolved surface can add visible structure.
// Leave all derivative calculations outside the visibility branch.
fn needsPath(veil:vec4f) -> bool {
  let invR = inverseSqrt(dot(f.eye.xyz,f.eye.xyz));
  return veil.a>0.005 || resolvedSurface(f.eye.xyz*invR,invR)>0.0;
}

// The narrow, unresolved part of the disk has more than one image.
// Approximate successive half-orbits near the critical curve by BC/c
// per radian. Each crosses the pressure arm in fluid.wgsl at a different
// azimuth and emission time. The broader aureole remains unchanged.
fn echo(axis:vec2f,node:f32,span:f32,d:f32) -> vec3f {
  let r = 3.3;
  let azimuth = bearing(axis.x,axis.y);
  let delay = (PI+node)*BC/4.0;
  let elapsed = f.flight.w - delay;
  let arm = pressureArm(azimuth,r,elapsed);
  let offset = PI+ARM_RATE*PI*BC/4.0;
  let angles = arm+vec3f(0.0,offset,2.0*offset);
  let crest = exp2(22.0*(cos(angles)-vec3f(1.0)));

  // Advect the visible knots forward to sample today's inner gas.
  var heat = 0.0;
  if (span<0.017) {
    let omega = ORBIT_RATE/(r*sqrt(r));
    let gas = column(vec2f((azimuth+omega*delay)/TAU,log(r/2.44)/LOG_RADIUS));
    heat = clamp(2.6*gas.w+1.3*gas.z,-1.0,1.0)*(1.0-smoothstep(0.003,0.017,span));
  }
  // Higher orders crowd the critical curve. A hotter, less
  // red core emerges from within the advancing orange front.
  let fine = exp2(-0.72*d*d);
  let echoes = dot(crest.yz,vec2f(1.64,0.92));
  let bright = 2.6*crest.x+(0.4+0.97*fine)*echoes;
  let power = clamp(1.03+bright+(0.23+0.42*bright)*heat,0.83,4.33);
  let tint = mix(vec3f(1.0),vec3f(0.78,1.45,2.48),smoothstep(1.02,2.36,power)*(0.37+0.63*fine));
  return tint*power-vec3f(1.0);
}

fn scene(veil:vec4f,ray:vec3f,traced:bool,integrated:LightPath,activePath:bool) -> vec4f {
  let px = 2.0*f.up.w/f.front.w;
  let obs = f.eye.xyz;
  let invR = inverseSqrt(dot(obs,obs));
  let radial = obs*invR;
  let rawDr = dot(ray,radial);
  let parallel = ray-rawDr*radial;
  let tangent = parallel/max(0.000001,length(parallel));
  let sideAngle = radial.z*tangent.x-radial.x*tangent.z;
  let raw = bearing(length(parallel),-rawDr);
  let angle = deflection(sideAngle,raw);
  let dr = -cos(angle);
  let e = invR*sqrt(1.0-invR)/max(0.000001,sin(angle));
  let inward = dr<0.0;
  let impact = 1.0/e;
  var node = 0.0;
  if (!traced || abs(radial.y)>0.38) { node = equator(radial.y,tangent.y); }
  var beam = integrated;
  if (!traced && activePath) {beam=atlasRay(radial,tangent,e,raw,angle,invR,node);}
  let capture = dot(beam.sky,beam.sky)<0.5;
  let skyRay = select(beam.sky,radial,capture);
  let dx = dpdx(skyRay);
  let dy = dpdy(skyRay);
  let angularMomentum = beam.L;
  let incoming = length(parallel)/(invR*sqrt(1.0-invR));
  let volume = coverage(incoming,radial.y,node);
  var radiance = veil.rgb;
  var transmittance = veil.a;
  var direct = veil.a;
  let resolved = resolvedSurface(radial,invR);
  let width = max(0.0028,abs(dr)*px/(invR*sqrt(1.0-invR)));
  let delta = abs(impact-BC);
  let d = delta/width;
  for (var i=0; i<3; i++) {
    let phi = beam.hit[i].w;
    let ir = beam.hit[i].z;
    let r = 1.0/max(0.025,ir);
    let point = beam.hit[i].xy;
    // Even a dark neighbor contributes to the projected width.
    // Differentiate before masking crossings outside the disk.
    let fx = dpdx(point);
    let fy = dpdy(point);
    if (emitting(r)) {
      let spread = max(length(fx),length(fy));
      // The incoming integral accounts for all crossings on the near side.
      // Ease into the photosphere near the tangent, or over the poles.
      let front = 1.0-smoothstep(1.16,1.57,phi);
      // The two estimates of a first crossing describe the same material.
      // Add the uncovered fraction once. Multiplying by the partially
      // blended transmission would expose sky between two opaque estimates.
      // The remaining nodes are genuinely behind the intervening column.
      let remaining = mix(transmittance, min(transmittance, 1.0-volume), front);
      // Optically thick crossings carry a resolved surface as well as the
      // broader atmosphere. Keep the latter alone right on the plane, where
      // the equatorial node no longer represents a single dominant layer.
      let near = 1.0-transmittance;
      var fine = 0.0;
      if (i==0 && resolved>0.0) {
        fine = front*resolved*smoothstep(0.18,0.92,bounds(r))*smoothstep(0.33,0.92,near)
             * (0.27+0.64*smoothstep(0.005,0.02,spread/r));
      }
      if (remaining>0.001 || fine>0.001) {
        let shift = sqrt(max(0.0,1.0-1.5*ir)) / (1.0+angularMomentum*ir*sqrt(0.5*ir));
        let boost = clamp(pow(shift,1.53),0.48,1.83);
        let beaming = mix(clamp(1.0-0.105*angularMomentum,0.53,1.58),boost,smoothstep(1.55,2.95,phi));
        let narrow = min(length(fx),length(fy));
        let footprint = sqrt(spread*max(narrow,0.51*spread));
        // Near the hole one lensed pixel can cross several thin
        // radial lanes. Their projected width also depends on the
        // weaker derivative as the bank rotates the image.
        let returning = smoothstep(0.098,0.111,invR)*smoothstep(1.45,2.07,phi);
        let cone = length(vec2f(dot(fx,point),dot(fy,point)))/r;
        let width = mix(footprint,max(footprint,cone),returning);
        let disk = photosphere(point,r,width,angularMomentum,beam.velocity[i],returning);
        // Bending grows logarithmically near the rim. The brightest
        // part of a returned annulus spans roughly 1/7 of its distance
        // to the critical curve. Fade the first resolved return by
        // bend angle. It can occupy either slot when a crossing at
        // the observer comes or goes on passing through the plane.
        let spine = smoothstep(4.5,18.0,d)*(1.0-smoothstep(1.46*PI,1.86*PI,phi));
        let unresolved = (1.0-smoothstep(0.11,0.225,delta))
                       *smoothstep(PI-0.88,PI-0.36,phi)*(1.0-spine);
        let attenuate = mix(1.0,0.58,smoothstep(PI-0.055,PI+0.055,phi));
        let lit = disk.rgb*beaming*attenuate*(1.0-0.997*unresolved);
        radiance = mix(radiance,near*lit,fine*disk.a);
        radiance += remaining*lit;
        transmittance -= remaining*disk.a;
        if (phi<1.55) {direct=transmittance;}
      }
    }
  }

  if (!capture && transmittance>0.001) {
    let glare = 1.0-smoothstep(2.6,7.8,impact);
    let mute = select(1.0,1.0-0.91*glare,inward);
    radiance += transmittance*universe(skyRay,dx,dy)*mute;
  }
  if (inward) {
    let core = 1.97*exp(-1.98*d*d)+0.16*exp(-0.36*d*d);
    let shell = core+0.087*exp(-delta*20.0);
    let ring = shell*(1.0-clamp(0.27*angularMomentum,-0.83,0.83));
    // Approximate the unresolved higher images with inner disk light.
    var source = vec3f(1.0,0.744,0.56);
    if (d<3.3 && activePath && invR>0.16 && abs(radial.y)>0.009 && direct>0.005) {
      // Opposite the first equatorial crossing. The source spans
      // |y| / |axis|² radians per radian on the limb. Orbital drift
      // during the flight adds at most omega * BC / c to that factor.
      let side = select(-1.0,1.0,radial.y>=0.0);
      let axis = side*(tangent.y*radial.xz-radial.y*tangent.xz);
      let span = 1.31*px*abs(radial.y)/max(0.000001,length(parallel)*dot(axis,axis));
      let resolve = smoothstep(0.16,0.25,invR)*smoothstep(0.009,0.056,abs(radial.y))
                  * smoothstep(0.005,0.08,direct)*(1.0-smoothstep(0.04,0.25,span));
      let weight = resolve*(1.0-smoothstep(1.6,3.3,d))*core/shell;
      source *= vec3f(1.0)+weight*echo(axis,equator(radial.y,tangent.y),span,d);
    }
    radiance += spectral(source,3.3,angularMomentum)*ring*f.look.z*direct;
  }
  // Transmit only the far-side light that survives every disk crossing.
  // The blend clears alpha for the subsequent ship pass.
  return vec4f(min(radiance,vec3f(22.0,20.8,19.7)),select(transmittance,0.0,capture));
}

@fragment fn fs(@location(0) uv:vec2f) -> @location(0) vec4f {
  var empty:LightPath;
  let veil = incomingGas(uv);
  return scene(veil,sight(uv),false,empty,needsPath(veil));
}
