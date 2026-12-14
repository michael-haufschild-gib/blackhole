// Compressible perturbations on a log-polar grid. Each layer has height
// 0.24 r divided by layer count. Gravity sets the mean scale height in the emission model. Here
// the gas can rise, cool and fall through the other layers independently.
// Store log density, heat, vertical speed and signed toroidal field.
// This is a driven cylindrical column model in scaled units. Only the
// toroidal component evolves. The radial seed field is prescribed.
struct Tick { clock: vec4f }
@group(0) @binding(0) var<uniform> tick: Tick;
@group(0) @binding(1) var previous: texture_3d<f32>;
@group(0) @binding(2) var next: texture_storage_3d<rgba16float,write>;
@group(0) @binding(3) var disk: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(5) var vapor: texture_3d<f32>;

// #include "shaders/pressure.wgsl"
const TAU = 6.28318530718;
fn spacing() -> vec3f { return 1.0/vec3f(textureDimensions(previous)); }

fn prior(p: vec3f) -> vec4f {
  // Periodic azimuth. Open radial and vertical boundaries.
  let yz = clamp(p.yz,0.5*spacing().yz,vec2f(1.0)-0.5*spacing().yz);
  return textureSampleLevel(previous,linearRepeat,vec3f(p.x,yz),0.0);
}

fn stir(p: vec3f, drift: vec3f, age: f32, epoch: f32) -> vec4f {
  // Center the displacement at peak weight to halve the maximum shear.
  let q = p - drift*(age-0.5) + epoch*vec3f(0.324718,0.618034,0.754878);
  // Traverse the turbulence tile twice per revolution without mirroring
  // structures onto the diametrically opposite side of the disk.
  let bearing = q.x*(TAU*0.5);
  let curl = 0.17*vec2f(sin(bearing),cos(bearing));
  return textureSampleLevel(vapor,linearRepeat,vec3f(q.x,q.yz+curl),0.0)-vec4f(0.5);
}

override azimuths:u32;
override radii:u32;
override layers:u32;

@compute @workgroup_size(azimuths,radii,layers)
fn evolve(@builtin(global_invocation_id) id: vec3u) {
  let CELL = spacing();
  let uv = (vec3f(id)+0.5)*CELL;
  let r = 2.44*exp(LOG_RADIUS*uv.y);
  let rate = (ORBIT_RATE/TAU)/(r*sqrt(r));
  let base = textureSampleLevel(disk,linearRepeat,uv.xy,0.0)*2.0-vec4f(1.0);
  let sink = inflow(r);
  let velocity = vec2f(rate,0.0)+(base.xy-vec2f(0.0,sink))*vec2f(60.0/1024.0,CELL_RATE);

  // Replenish eddies in two co-orbiting fields. Stagger their renewal by
  // radius and height and compensate variance during the overlap.
  let epoch = tick.clock.x/1.9 + 1.37*uv.y + 0.21*uv.z;
  let p = uv*vec3f(2.0,1.64,0.51)+vec3f(-0.27*uv.y,0.074*base.z,0.1*base.w);
  // Rising plumes travel away from the midplane on both faces.
  let drift = vec3f(3.8*rate,-0.021,0.078*clamp((uv.z-0.5)*8.0,-1.0,1.0));
  let up = clamp((uv.z-0.5)*16.0,-1.0,1.0);
  let a = stir(p,drift,fract(epoch),floor(epoch));
  let b = stir(p,drift,fract(epoch+0.5),floor(epoch+0.5)-0.5);
  let w = 0.5-0.5*cos(TAU*fract(epoch));
  let source = mix(b,a,w)*inverseSqrt(1.0-2.0*w*(1.0-w));
  let rho = 1.27*source.x+0.21*source.w+0.24*base.z+0.012;
  let energy = 1.20*source.y+0.70*source.x+0.41*base.w+0.25*source.w-0.012;
  let seed = 1.2*source.w+0.44*source.z;
  let radialField = source.x-0.7*source.z;
  let dt = tick.clock.w;
  if (dt<=0.0) {
    // Match the variance after trilinear transport has softened sharp peaks.
    textureStore(next,id,vec4f(0.85*rho,0.79*energy,0.078*source.z+0.084*up*(energy-0.26*rho),0.81*seed));
    return;
  }

  // Backtrace through the evolved horizontal flow and this layer's own
  // vertical velocity (height/r per second). Center pressure differences
  // on the same characteristic as the transported state.
  let vz = textureLoad(previous,id,0).z;
  let parcel = uv-dt*vec3f(velocity,vz/0.24);
  let gas = prior(parcel);
  let dz = vec3f(0.0,0.0,CELL.z);
  let top = prior(parcel+dz);
  let bottom = prior(parcel-dz);
  let gradient = 0.5*(top-bottom);
  let expansion = gradient.z/(0.24*CELL.z);
  // Compress flux with the gas and wind radial field into the orbit.
  // r d(omega)/dr = -1.5 omega. Resistive diffusion couples adjacent
  // layers. Use squared face differences for dissipated magnetic energy
  // so even a one-cell reversal heats both sides of the current sheet.
  let shear = -1.5*TAU*rate*radialField;
  let jumps = vec2f(top.w,bottom.w)-gas.w;
  let diffusivity = 2.4; // layer spacings squared per simulation second
  let diffusion = diffusivity*(jumps.x+jumps.y);
  let dissipation = 0.5*diffusivity*dot(jumps,jumps);
  let induction = shear-gas.w*expansion+diffusion+4.2*(seed-gas.w);
  let magneticPressure = 0.25*(top.w*top.w-bottom.w*bottom.w);
  let pressure = gradient.x+0.57*gradient.y+2.8*magneticPressure;
  let buoyancy = up*(0.54*gas.y-0.117*gas.x);
  let lift = buoyancy-0.30*pressure+0.25*source.z-3.28*gas.z;
  let continuity = 3.45*(rho-gas.x)-0.74*expansion;
  // Reversible work from expansion, plus irreversible heat in converging
  // cells. Relaxation to the supplied energy also cools the hot wakes.
  let compression = max(-expansion,0.0);
  let heating = 4.0*(energy-gas.y)-0.39*expansion
              + 0.066*compression*compression + 3.1*dissipation;
  let result = gas+dt*vec4f(continuity,heating,lift,induction);
  let limit = vec4f(1.45,1.45,0.09,1.45);
  textureStore(next,id,clamp(result,-limit,limit));
}
