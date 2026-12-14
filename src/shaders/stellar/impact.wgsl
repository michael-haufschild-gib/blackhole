// Each material section transfers momentum, mass and heat as its orbit
// intersects the gas. Local quads keep this independent of disk resolution.
// Repeat only the copy that can straddle the seam in azimuth.
struct Landing {
  @builtin(position) clip: vec4f,
  @location(0) spot: vec2f,
  @location(1) impulse: vec4f,
}

@vertex fn footprint(@builtin(vertex_index) v:u32, @builtin(instance_index) id:u32) -> Landing {
  let parcel = id/2u;
  let j = min(parcel,128u);
  let p = f.spine[j];
  let wake = parcel>=129u;
  let r = select(length(p.xz),f.impact.x,wake);
  let phi = select(atan2(p.x,p.z),f.impact.y,wake);
  let q = f32(j)/64.0-1.0;
  // Normalize the kernel by the separation of successive impacts in
  // time. Otherwise many nearly simultaneous contacts clip the fluid.
  let span = abs(f.spine[min(j+1u,128u)].w-f.spine[max(j,1u)-1u].w);
  let crossing = exp2(-7.1*p.w*p.w)*(0.067+0.64*span)*(1.0-0.74*q*q);
  let power = select(1.82*crossing,0.28-0.21*f.look.w,wake)*f.impact.z;
  if (power<0.0002) {
    return Landing(vec4f(0.0,0.0,0.0,1.0),vec2f(0.0),vec4f(0.0));
  }
  let u = fract(phi/TAU);
  let wrap = select(0.0,select(-1.0,1.0,u<0.5),id%2u==1u);
  let origin = vec2f(u+wrap,log(r/2.44)/1.89);
  let corner = 2.0*vec2f(f32(v&1u),f32((v/2u)&1u))-1.0;
  let footprintSize = f.remnant.x*select(1.0,1.17,wake);
  var delta = vec2f(4.55*corner.x-1.82*corner.y,1.82*corner.y)*footprintSize;
  var transfer = power*vec4f(select(0.14*q,0.036,wake),-0.175,0.43,1.22);
  if (parcel==130u) {
    // Starlight reaches the surface before the material does. Spread
    // the beam with height, with a finite source at grazing incidence.
    let h = max(0.0,abs(f.spine[64].y)-0.035*r);
    let area = f.remnant.x*f.remnant.x;
    let cone = h*h+3.0*area;
    let strength = smoothstep(0.0,0.24,f.impact.z)*f.look.y*f.look.y;
    let flux = min(0.74,13.7*area/cone)*strength;
    delta = 3.16*sqrt(cone)*corner;
    transfer = vec4f(0.0,0.0,0.0,flux);
  }
  let uv = origin+delta/(r*vec2f(TAU,1.89));
  let impulse = f.tide.w*f.eye.w*transfer;
  return Landing(vec4f(2.0*uv.x-1.0,1.0-2.0*uv.y,0.0,1.0),corner,impulse);
}

@fragment fn deposit(p:Landing) -> @location(0) vec4f {
  let r2 = dot(p.spot,p.spot);
  return p.impulse*(exp2(-8.3*r2)+0.21*exp2(-4.1*r2))*(1.0-smoothstep(0.78,1.0,r2));
}

struct Collision {
  origin: vec3f,
  arm: f32,
  energy: f32,
}

// Select each cloud's original material section. Sample Inspiral's
// rounded landing law at *launch*, so the parcel remains on that
// orbit even when the last collision stalls near the stellar center.
fn depositedSection(arm:f32,age:f32) -> f32 {
  let until = age-f.spine[64].w/0.34;
  let d = 0.5*(until+sqrt(until*until+1.1));
  let k = select(18.0,30.0,arm>0.0);
  let q = (arm*sqrt(4.0+k*d)-2.0)/k;
  return 64.0*(1.0+clamp(q,-1.0,1.0));
}

// As the two shocks reach the dense center, pressure persists in
// the heated gas after the photosphere has disappeared. Measure the
// remaining mass coordinate between the two fronts in stellar radii.
fn remnantHeat() -> f32 {
  let gap = (f.contact.x-f.contact.y)/64.0;
  return 1.0-smoothstep(0.39,0.92,gap);
}

fn impactAt(id:u32,age:f32) -> Collision {
  let heat = f.impact.z*(1.0+1.94*remnantHeat());
  if (id<96u) {
    return Collision(f.spine[64].xyz,0.0,heat*(1.0-0.73*f.look.w));
  }
  let arm = select(1.0,-1.0,id>=192u);
  let index = depositedSection(arm,age);
  let j = min(u32(index),127u);
  let site = mix(f.spine[j],f.spine[j+1u],index-f32(j));
  // Light follows the compressed gas for a few seconds after the last
  // clump sinks in. No luminous crest before the material reaches it.
  let mass = 1.0-0.67*abs(index/64.0-1.0);
  let arrival = smoothstep(-0.68,0.06,site.w-0.34*age);
  // The lower-density outer wing reaches the disk more slowly.
  // Its secondary shock arrives after the first tidal pulse.
  let lag = f.look.x-53.87;
  let outer = 0.59+0.83*exp2(-0.51*lag*lag);
  let energy = heat*mass*arrival*select(outer,1.0,arm>0.0);
  return Collision(site.xyz,arm,energy);
}
