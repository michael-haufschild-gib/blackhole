struct Frame {
  eye: vec4f,     // position, animation time
  right: vec4f,   // + aspect ratio
  up: vec4f,      // + tan(vertical fov / 2)
  front: vec4f,   // + image height
  look: vec4f,    // exposure, bloom, disk light, stars
  flight: vec4f,  // boost, surf, Doppler color strength, disk clock
  drivesA: vec4f,
  drivesB: vec4f,
  optics: vec4f,  // ship visible, flyby, ship size, surge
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

fn polar(p:vec2f,r:f32) -> vec2f {
  return vec2f(atan2(p.x,p.y)/TAU,clamp(log(r/2.44)/1.89,0.002,0.998));
}
fn column(uv:vec2f) -> vec4f {
  return textureSampleLevel(fluid,linearRepeat,uv,0.0)*2.0 - vec4f(1.0);
}

// Two distances on the same curved ray. Each output holds integrated
// emission in RGB and the surviving fraction of background light in A.
struct VolumeSample {
  @location(0) disk: vec4f,
  @location(1) nearGas: vec4f,
}

// #include "shaders/material.wgsl"
// #include "shaders/eruption.wgsl"
// #include "shaders/foreground.wgsl"

// #include "shaders/sky.wgsl"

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

  let side = select(-1.0,1.0,radial.y>=0.0);
  let node = atan2(max(0.000001,abs(radial.y)), -tangent.y*side);
  let volume = coverage(impact,radial.y,node);
  let empty = vec4f(0.0,0.0,0.0,1.0);
  if (volume<0.0001) { return VolumeSample(empty,empty); }
  let gasPath = atmosphere(radial,tangent,dr,impact,invR,px);
  return VolumeSample(mix(empty,gasPath.disk,volume),mix(empty,gasPath.nearGas,volume));
}

@fragment fn fs(@location(0) uv: vec2f) -> @location(0) vec4f {
  let screen = vec2f(uv.x*2.0-1.0,1.0-uv.y*2.0)*vec2f(f.right.w,1.0);
  let ray = normalize(f.front.xyz + (screen.x*f.right.xyz+screen.y*f.up.xyz)*f.up.w);
  let px = 2.0*f.up.w/f.front.w;
  let obs = f.eye.xyz;
  let invR = inverseSqrt(dot(obs,obs));
  let radial = obs*invR;
  let dr = dot(ray,radial);
  let parallel = ray-dr*radial;
  let st = max(0.000001,length(parallel));
  let tangent = parallel/st;
  let e = invR*sqrt(1.0-invR)/st;
  let inward = dr < 0.0;
  let capture = inward && e*BC >= 1.0;
  let impact = 1.0/e;

  let observer = path(vec2f(1023.0*atan2(st,abs(dr))/(PI*0.5),768.0+508.0*invR))/(1.0+e);
  let sweep = 2.0 * turn(min(e,1.0/BC));
  let toSky = select(observer,sweep-observer,inward);
  let skyRay = cos(toSky)*radial+sin(toSky)*tangent;
  let dx = dpdx(skyRay);
  let dy = dpdy(skyRay);

  // Disk-plane nodes are pi apart in the orbital plane. Reflect the outgoing
  // segment through the apsis before querying the incoming-branch atlas.
  let side = select(-1.0,1.0,radial.y>=0.0);
  let node = atan2(max(0.000001,abs(radial.y)), -tangent.y*side);
  let axis = (cos(node)*radial+sin(node)*tangent).xz;
  let angularMomentum = (radial.z*tangent.x-radial.x*tangent.z)*impact;
  let volume = coverage(impact,radial.y,node);
  let inset = 0.5/vec2f(textureDimensions(fog));
  let veil = textureSampleLevel(fog,linearRepeat,clamp(uv,inset,vec2f(1.0)-inset),0.0);
  var radiance = veil.rgb;
  var transmittance = veil.a;
  var direct = veil.a;
  let resolved = smoothstep(0.098,0.30,abs(radial.y))*(1.0-smoothstep(0.055,0.118,invR));
  for (var i=0; i<3; i++) {
    let phi = node+f32(i)*PI;
    let before = observer+phi;
    let angle = select(min(before,toSky-phi),before,capture);
    let dist = select(observer-phi,angle,inward);
    let pos = dist*(1.0+e);
    let ir = path(vec2f(1023.0*e/(1.0+e),clamp(pos*191.75,0.0,767.0)));
    let r = 1.0/max(0.025,ir);
    let direction = select(axis,-axis,i==1);
    let point = r*direction;
    let fx = dpdx(point);
    let fy = dpdy(point);
    let spread = max(length(fx),length(fy));
    // The incoming integral accounts for all crossings on the near side.
    // Ease into the photosphere near the tangent, or over the poles.
    let front = 1.0-smoothstep(1.16,1.57,phi);
    // The two estimates of a first crossing describe the same material.
    // Add the uncovered fraction once. Multiplying by the partially
    // blended transmission would expose sky between two opaque estimates.
    // The remaining nodes are genuinely behind the intervening column.
    let remaining = mix(transmittance, min(transmittance, 1.0-volume), front);
    let visible = pos>0.0 && pos<4.0 && r>2.32 && r<15.5;
    // Optically thick crossings carry a resolved surface as well as the
    // broader atmosphere. Keep the latter alone right on the plane, where
    // the equatorial node no longer represents a single dominant layer.
    let near = 1.0-transmittance;
    var fine = 0.0;
    if (i==0 && visible && resolved>0.0) {
      fine = front*resolved*smoothstep(0.18,0.92,bounds(r))*smoothstep(0.33,0.92,near)
           * (0.27+0.64*smoothstep(0.005,0.02,spread/r));
    }
    if (visible && (remaining>0.001 || fine>0.001)) {
      let shift = sqrt(max(0.0,1.0-1.5*ir)) / (1.0+angularMomentum*ir*sqrt(0.5*ir));
      let beam = clamp(pow(shift,1.53),0.48,1.83);
      let beaming = mix(clamp(1.0-0.105*angularMomentum,0.53,1.58),beam,smoothstep(1.55,2.95,phi));
      let narrow = min(length(fx),length(fy));
      let footprint = sqrt(spread*max(narrow,0.51*spread));
      let orbital = impact*ir;
      let outbound = !capture && (before>toSky-phi || !inward);
      let vr = select(-1.0,1.0,outbound)*sqrt(max(0.0,1.0-orbital*orbital*(1.0-ir)));
      let v = vr*vec3f(direction.x,0.0,direction.y)
            + orbital*(cos(phi)*tangent-sin(phi)*radial);
      let disk = photosphere(point,r,footprint,angularMomentum,v);
      let unresolved = (1.0-smoothstep(0.11,0.225,abs(impact-BC)))
                     *smoothstep(PI-0.88,PI-0.36,phi);
      let attenuate = mix(1.0,0.58,smoothstep(PI-0.055,PI+0.055,phi));
      let lit = disk.rgb*beaming*attenuate*(1.0-0.997*unresolved);
      radiance = mix(radiance,near*lit,fine*disk.a);
      radiance += remaining*lit;
      transmittance -= remaining*disk.a;
      if (phi<1.55) {direct=transmittance;}
    }
  }

  if (!capture && transmittance>0.001) {
    let glare = 1.0-smoothstep(2.6,7.8,impact);
    let mute = select(1.0,1.0-0.91*glare,inward);
    radiance += transmittance*universe(skyRay,dx,dy)*mute;
  }
  if (inward) {
    let width = max(0.0028,abs(dr)*px/(invR*sqrt(1.0-invR)));
    let delta = abs(impact-BC);
    let d = delta/width;
    let core = 1.97*exp(-1.98*d*d)+0.16*exp(-0.36*d*d);
    let ring = (core+0.087*exp(-delta*20.0))*(1.0-clamp(0.27*angularMomentum,-0.83,0.83));
    // Approximate the unresolved higher images with inner disk light.
    radiance += spectral(vec3f(1.0,0.744,0.56),3.3,angularMomentum)*ring*f.look.z*direct;
  }
  // Reserve scene alpha for resolved ship coverage in the lens pass.
  return vec4f(min(radiance,vec3f(22.0,20.8,19.7)),0.0);
}
