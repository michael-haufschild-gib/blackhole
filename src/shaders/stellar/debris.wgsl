// Comoving cells fill out the diffuse gas around the dense strands.
// A cell carries a finite mass, cools and falls back into the disk.
// A new cell is born only when its predecessor is transparent.
struct Cloud {
  point: vec3f,
  energy: f32,
  heat: f32,
  width: f32,
  stretch: f32,
  heading: f32,
  slope: f32,
}

// Fix the launch impulse when a parcel leaves the stream. Irradiation
// can keep changing its colour without lifting it again in mid-flight.
fn launchPressure(fired:f32) -> f32 {
  let peel = smoothstep(8.0,12.36,fired);
  let flare = exp2(-0.91*(fired-34.19)*(fired-34.19));
  let burst = exp2(-0.63*(fired-51.51)*(fired-51.51));
  let stress = 1.0-smoothstep(11.0,19.0,fired);
  return (0.31+0.43*stress)*peel+0.97*flare+1.43*burst;
}

fn shockCloud(id:u32,seed:vec3f,age:f32,u:f32,period:f32) -> Cloud {
  let site = impactAt(id,age);
  let arm = site.arm;
  let r = length(site.origin.xz);
  let phi = atan2(site.origin.x,site.origin.z);
  let heat = site.energy;
  let fired = f.look.x-age;
  let impulse = launchPressure(fired)+0.19;
  let shock = 1.0-exp2(-1.6*impulse*(1.0-smoothstep(56.0,66.0,fired)));
  let spread = f.remnant.x*(0.46+2.34*u+0.83*shock);
  // The stream already carries landed gas forward. Let the inner
  // edge of the spray run ahead as it expands across nearby orbits.
  let splash = arm!=0.0;
  let radial = (seed.y-0.5)*spread;
  let shear = f.shear.z*radial*inverseSqrt(r*r*r);
  let drift = select(-0.78+0.19*seed.x,shear,splash);
  let tangent = 0.58*age*drift+(seed.x-0.5)*spread*1.51;
  let radius = max(2.51,r+radial-select(0.062*age,0.0,splash));
  // Shock heating turns orbital motion into a fan of rising gas.
  // At peak pressure the fastest parcels rise a few stellar diameters
  // before gravity sweeps them back through the orbital plane.
  let height = f.remnant.x*(0.56+shock*select(1.69,4.24,splash));
  let arc = u*(4.0-4.0*u);
  let lift = height*(0.021+seed.z*seed.z*(0.84+0.54*seed.z));
  let rise = arc*lift;
  // Incline a hot knot along its trajectory. The crest levels out
  // and the cooling material bends back into the gas downstream.
  let orbital = -f.shear.z*(2.0/3.0)*inverseSqrt(r);
  // The expanding fan lags the disk, then the returning gas
  // is swept forward. The launch velocity vanishes at both ends
  // of the bend so the falling wisps rejoin the same shear.
  let driftLength = lift*select(0.19,1.61,splash);
  let bend = driftLength*arc*arc*(u-0.41);
  let heading = phi+(tangent+bend)/r;
  let derivative = 4.0*(1.0-2.0*u);
  let advance = orbital+driftLength*arc*(arc+2.0*derivative*(u-0.41))/period;
  let slope = derivative*lift/(period*max(0.37*orbital,advance));
  let point = vec3f(radius*sin(heading),f.impact.w*(0.035*r+rise),radius*cos(heading));
  let size = f.remnant.x*(0.346+0.38*seed.x+1.16*u)*(0.71+0.69*shock);
  let pulse = abs(arm)*shock*(1.0-2.0*u);
  let temp = clamp(0.57*shock+0.72*seed.y+0.16*arm-0.77*u+0.36*pulse,0.0,1.0);
  let cooling = exp2(-1.56*u-1.01*rise);
  // Starlight lifts a hot, optically thin layer before the
  // first debris falls in. Entrained mass arrives with the arms.
  let light = select(1.0-smoothstep(12.0,31.0,fired),0.0,splash);
  let energy = select(1.92,2.37,splash)*heat*cooling*mix(1.0,0.063,light);
  let stretch = select(1.68+2.18*age,2.71+1.36*age,splash);
  return Cloud(point,energy,temp+0.45*light,size,stretch,heading,select(0.0,slope,splash));
}

fn skinCloud(seed:vec3f,age:f32,u:f32,period:f32) -> Cloud {
  let material = 2.0*seed.x-1.0;
  let q = material*(0.105+0.82*material*material);
  let x = 64.0*(1.0+q);
  let j = u32(x);
  let site = mix(f.spine[j],f.spine[j+1u],fract(x));
  let fired = f.look.x-age;
  let pressure = launchPressure(fired);
  let live = 1.0-smoothstep(-0.66,0.52,site.w);
  let r = length(site.xz);
  let spread = f.remnant.x*(0.75+3.45*u);
  let radial = (seed.y-0.5)*spread;
  let theta = atan2(site.x,site.z)-age*(0.034+1.12*radial)/r;
  let radius = max(2.51,r+radial);
  let power = seed.z*seed.z;
  // Inner material falls back sooner. Keep the last, hotter front
  // low and stretched along the direction of travel.
  let confinement = min(1.0,0.215*r);
  let jump = (0.38+3.13*pressure)*power*confinement;
  let height = jump*4.0*u*(1.0-u);
  let lift = 0.18+height+0.71*(seed.x-0.5);
  let fall = smoothstep(0.0,2.1,age*(1.23-power));
  let y = mix(site.y,0.0,fall)+f.remnant.x*f.impact.w*(lift-0.7*u)*live;
  let point = vec3f(radius*sin(theta),y,radius*cos(theta));
  let size = f.remnant.x*(0.3+0.59*seed.y+0.69*u)*(0.74+0.19*pressure);
  let temp = clamp(0.16+0.37*pressure+0.46*q+0.38*seed.y-0.6*u,0.0,1.0);
  let light = 1.0-smoothstep(10.3,22.4,fired);
  let density = exp2(-1.78*u-2.38*abs(q))*mix(1.0,0.48,light);
  let orbital = -f.shear.z*(2.0/3.0)*inverseSqrt(r);
  let slope = 4.0*f.remnant.x*jump*(1.0-2.0*u)/(period*orbital);
  return Cloud(point,1.16*confinement*confinement*pressure*live*density,temp+0.32*light,size,2.27+2.28*age/confinement,theta,slope);
}

// Use one moving pressure field across the overlapping parcels.
// Keep the angle continuous within a quad. Seven whole cycles and an
// integer harmonic join cleanly across the azimuthal texture seam.
// A negative shape.z identifies outflow in the shared fragment shader.
const CLOUD_LAYER = -8.0;

fn outflow(vertex:u32,id:u32,rear:bool) -> Sample {
  let key = random(f32(id)*0.787);
  let period = 1.96+2.05*key.y;
  let clock = f.look.x/period+key.z;
  let u = fract(clock);
  let age = u*period;
  let seed = random(f32(id)+1.13*floor(clock));
  var cloud:Cloud;
  if (id<288u) {cloud = shockCloud(id,seed,age,u,period);}
  else {cloud = skinCloud(seed,age,u,period);}
  // Depth is constant across a cell. Skip the rear copy if
  // the tangent plane places the whole parcel in front of the gas.
  if (rear && dot(cloud.point,normalize(f.eye.xyz))>=1.34) {return emptySample();}
  let path = smoothstep(0.0,2.36*cloud.width,distance(cloud.point,f.eye.xyz));
  let gain = path*smoothstep(0.0,0.096,u)*(1.0-smoothstep(0.39,1.0,u))*cloud.energy;
  if (gain<0.0001) {return emptySample();}
  let p = cloud.point;
  let extent = max(f.remnant.x,cloud.width*(1.0+0.5*cloud.stretch));
  let image = projectCloud(p,extent);
  let pos = image.pos;
  if (pos.z<=0.001) {return emptySample();}
  let corner = 2.0*vec2f(f32(vertex&1u),f32((vertex/2u)&1u))-1.0;
  let tangent = normalize(vec3f(p.z,0.0,-p.x));
  let velocity = normalize(tangent+vec3f(0.0,f.impact.w*cloud.slope,0.0));
  let axis = vec2f(dot(velocity,f.right.xyz),dot(velocity,f.up.xyz));
  let facing = dot(axis,axis);
  let along = dot(axis,corner);
  let local = corner+(cloud.stretch/(1.0+0.91*facing))*along*axis;
  let off = local*min(0.046*pos.z,cloud.width/f.up.w);
  let d = (f.right.xyz*off.x+f.up.xyz*off.y)*f.up.w;
  // Backtrace the shear relative to the remnant over the lifetime of
  // a fold. The inner edge runs ahead, the outer edge trails behind.
  let radial = vec2f(-tangent.z,tangent.x);
  let r = dot(p.xz,radial);
  let depth = r+dot(d.xz,radial);
  let travel = dot(d,tangent);
  let shear = f.shear.z*(depth-f.impact.x)*inverseSqrt(r*r*r);
  let angle = cloud.heading-f.impact.y+(travel-(0.73+0.66*age)*shear)/r;
  let altitude = f.impact.w*(p.y+d.y)-0.65*travel*cloud.slope;
  let height = 0.71*altitude+0.054*depth;
  let shape = vec4f(corner,CLOUD_LAYER+height,7.0*angle/TAU+(0.13+0.09*age)*height);
  // Project the outflow onto the same local arc as its orbit.
  // Spread a short-lived hot knot tangentially while preserving
  // its flux, including when crossing the axis behind the lens.
  let amount = min(3.1,image.stretch-1.0);
  let arc = off+amount*dot(off,image.direction)*image.direction;
  let light = vec3f(gain*image.detail/image.stretch,cloud.heat,0.38*depth+0.027*f.look.x);
  var part = sampleAt(pos,p,arc,shape,light);
  let pulse = 0.82*f.contact.z+1.07*f.contact.w;
  let core = (0.18+0.82*remnantHeat())*f.look.w;
  part.origin.x = smoothstep(1.26,2.98,image.stretch);
  part.origin.y = 1.24*pulse+1.48*core-0.93;
  part.origin.z = along;
  return part;
}

// The opacity of cold entrained gas and the flux of the hot shock
// are distinct. A narrowing hot face burns all the way to white.
fn particulate(p:Sample,visibility:f32) -> vec4f {
  let shape = p.shape;
  // The leading face compresses, leaving a long cooling wake. Bend
  // the pressure layers back toward the plane either side of the crest.
  let along = p.origin.z;
  let wind = vec3f(shape.w,shape.z-CLOUD_LAYER+0.089*along*along,p.light.z);
  let lod = min(5.3,log2(0.91+62.0*p.depth.z)+2.7*p.origin.x);
  let cell = convection(wind,lod);
  let coord = wind*vec3f(3.0,3.83,2.73)+vec3f(0.21,0.28,0.147)*cell.yzx;
  let eddy = convection(coord,lod+0.89);
  let fine = convection(2.0*coord+0.16*eddy.zyw,lod+1.46);
  let folds = 0.92*cell+0.8*eddy+0.58*fine;
  // Gather gas on the interface between counter-rotating eddies.
  // The narrow folds become unresolved near superior conjunction.
  let ridge = 1.53-10.6*abs(cell.z+0.43*eddy.z+0.22*fine.z);
  let pressure = 5.35*folds.y+2.11*folds.w+mix(ridge,3.47*folds.z,0.32+0.68*p.origin.x);
  let radius = dot(shape.xy,shape.xy);
  // Entrain the expanding gas along its projected velocity. Keep the
  // diffuse unresolved image around the far rim of the lens.
  let torn = detached()*(1.0-p.origin.x);
  let wake = 6.13*radius-along*(3.46*along-0.93)+torn*(2.21*radius-3.48*along*along);
  let density = exp2(clamp(pressure-1.08,-5.0,2.62)-wake);
  let flux = p.light.x*visibility*density*(1.0-smoothstep(0.34,1.0,radius));
  let glow = 1.0-exp2(-0.88*flux);
  let opacity = glow+(1.0-glow)*glow*(0.41+0.59*glow);
  let charge = 3.23*(p.light.y-0.61)+3.5*folds.x+2.03*folds.w;
  let heat = charge*(1.0-0.48*p.origin.x)+0.42*pressure+p.origin.y+0.37*along;
  let red = vec3f(1.23,0.051,0.012);
  let gold = vec3f(1.41,0.46,0.091);
  let blue = vec3f(0.27,1.17,3.35);
  let warm = mix(red,gold,smoothstep(-1.47,2.87,heat));
  let light = mix(warm,blue,smoothstep(1.98,3.66,heat+2.73*(p.light.y-0.42)));
  // Dilute, cooling spray lets the disk show through between crests.
  let cover = opacity*(1.0-0.42*torn*(1.0-smoothstep(-0.42,1.53,heat)));
  return vec4f(exp2(clamp(heat,-4.2,3.87))*light*glow,cover);
}
