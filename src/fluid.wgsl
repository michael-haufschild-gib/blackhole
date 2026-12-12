// A compressible, vertically averaged fluid in log-polar coordinates.
// x,y = residual velocity around the Keplerian background, in cells per
// nominal tick. z,w = log density and internal energy perturbations.
// Bias the channels to fit normalized textures on non-float WebGL devices.
struct FlowTime { clock: vec4f }
@group(0) @binding(0) var<uniform> f: FlowTime;
@group(0) @binding(1) var prior: texture_2d<f32>;
@group(0) @binding(4) var bilinear: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
const TAU = 6.28318530718;
fn spacing() -> vec2f { return 1.0/vec2f(textureDimensions(prior)); }

fn readState(p:vec2f) -> vec4f {
  // Outflow boundaries in radius, periodic in azimuth.
  let uv = vec2f(p.x,clamp(p.y,0.5*spacing().y,1.0-0.5*spacing().y));
  return textureSampleLevel(prior,bilinear,uv,0.0)*2.0-vec4f(1.0);
}

fn field(p:vec3f) -> vec4f {
  return textureSampleLevel(vapor,bilinear,p,0.0)*2.0-vec4f(1.0);
}

// Seed fresh disturbances in a frame that travels with the local flow.
// Renew overlapping parcels before differential shear winds them too tight.
fn replenish(angle:f32,r:f32,omega:f32,epoch:f32,age:f32) -> vec4f {
  let phi = angle - 4.4*age*omega - 0.34*log(r) + 2.4*epoch;
  let p = vec3f(sin(phi)*r,cos(phi)*r,1.08*age+1.57*epoch)*0.21;
  let driver = field(p);
  return driver+0.56*field(p*3.1+0.19*driver.gbr);
}

@fragment fn evolve(@location(0) uv:vec2f) -> @location(0) vec4f {
  let CELL = spacing();
  let time = f.clock.x;
  let dt = f.clock.y*60.0;
  let surge = f.clock.z;
  let r = 2.44*exp(1.89*uv.y);
  let angle = uv.x*TAU;
  let omega = 2.81 / (r*sqrt(r));
  let arm = angle - 0.247*time - 1.86*log(0.23*r) - 0.83;
  let wave = angle - 0.369*time - 2.8272*log(0.23*r) + 0.45;
  let pressureFront = exp2(11.0*(cos(arm)-1.0));
  let pulse = exp2(7.0*(cos(wave)-1.0))*surge;
  let source = (pressureFront+0.35*pulse)*exp2(-0.12*(r-5.8)*(r-5.8));
  // Energy input from shear instabilities and a replenishing exterior flow.
  let cycle = time/4.4;
  let a = replenish(angle,r,omega,floor(cycle),fract(cycle));
  let b = replenish(angle,r,omega,floor(cycle+0.5)-0.5,fract(cycle+0.5));
  let w = 0.5-0.5*cos(TAU*fract(cycle));
  let supply = mix(b,a,w)*inverseSqrt(1.0-1.83*w*(1.0-w));
  let initial = vec4f(0.24*supply.xy,0.72*supply.b,0.49*supply.a+0.25*supply.b+0.19*source);
  if (dt<=0.0) {
    return clamp(initial*0.5+vec4f(0.5),vec4f(0.0),vec4f(1.0));
  }

  // Backtrace a characteristic with a midpoint velocity estimate.
  let sink = 0.03+0.65*(1.0-smoothstep(2.52,3.63,r));
  // Residual velocity is in reference-grid cells per tick at either resolution.
  let scale = 1.0/(1024.0*CELL.x);
  let bulk = vec2f(omega*1024.0/(60.0*TAU),-sink);
  let estimate = readState(uv).xy+bulk;
  let advect = readState(uv-0.5*CELL*scale*dt*estimate).xy+bulk;
  let prev = uv-CELL*scale*dt*advect;
  let state = readState(prev);
  let left = readState(prev-vec2f(CELL.x,0.0));
  let right = readState(prev+vec2f(CELL.x,0.0));
  let inner = readState(prev-vec2f(0.0,spacing().y));
  let outer = readState(prev+vec2f(0.0,spacing().y));
  let dx = 0.5*scale*(right-left);
  let dy = 0.415*scale*(outer-inner);
  let lap = right+left+inner+outer-4.0*state;
  let divergence = dx.x+dy.y;
  let shear = dx.y+dy.x-0.03*omega;
  // Local pressure gradient, epicyclic response, viscous diffusion.
  let pressure = vec2f(dx.z,dy.z)+0.44*vec2f(dx.w,dy.w);
  let epicycle = vec2f(-0.5*state.y,2.0*state.x)*(omega/60.0);
  let stir = 0.008*supply.xy+vec2f(-0.003,0.004)*source;
  let motion = -0.14*pressure+epicycle+0.087*lap.xy+stir-0.017*state.xy;
  // Log continuity, compressional heating, shock dissipation and cooling.
  let density = -0.77*divergence+0.078*lap.z+0.012*(initial.z-state.z);
  // Dissipate shear everywhere, and bulk kinetic energy only in
  // converging flow. Compression heats the front, expansion cools its wake.
  let compression = max(0.0,-divergence);
  let shocks = 0.5*shear*shear+3.0*compression*compression;
  let heat = -0.36*divergence+shocks+0.049*lap.w
             +0.028*(initial.w-state.w)+0.007*source+0.005*supply.x;
  let next = state + dt*vec4f(motion,density,heat);
  let rim = smoothstep(0.9,1.0,uv.y);
  let outflow = mix(next,initial,rim);
  return clamp(outflow*0.5+vec4f(0.5),vec4f(0.0),vec4f(1.0));
}
