// The two remnant clouds follow different trajectories as the neck
// closes. Preserve volume in their comoving coordinates during shear.
fn elongation(role:f32) -> f32 {
  return select(f.remnant.y,f.remnant.z,abs(role)>0.5);
}

// The basis follows the body in the world, independently of camera roll.
fn stellarBasis(center:vec3f) -> mat3x3f {
  let n = normalize(f.eye.xyz-center);
  let east = vec3f(n.z,0.0,-n.x);
  let x = select(vec3f(1.0,0.0,0.0),normalize(east),dot(east,east)>0.0000001);
  return mat3x3f(x,cross(n,x),n);
}

const CORONA_EDGE = 2.42;
const LOBE_TAPER = 0.38;

fn projectedDirection(a:vec2f) -> vec2f {
  return select(vec2f(1.0,0.0),a*inverseSqrt(max(1e-9,dot(a,a))),dot(a,a)>1e-9);
}

fn curvature(projected:f32) -> f32 {
  return 0.16*f.look.z*projected*(1.0-0.91*f.remnant.w);
}

// A tilted tangent section can put an oversized corner behind the eye.
// Fit its axes to the luminous surface. At every |x| <= CORONA_EDGE the
// half-height is at most the tapered radius plus the largest bend.
fn stellarBounds(corner:vec2f,role:f32,a:vec2f,span:f32,minor:f32) -> vec2f {
  let u = projectedDirection(a);
  let v = vec2f(-u.y,u.x);
  let projected = smoothstep(0.025,0.27,dot(a,a));
  let taper = 1.0+LOBE_TAPER*abs(role)*projected;
  let height = CORONA_EDGE*taper+(CORONA_EDGE*CORONA_EDGE-0.36)*curvature(projected);
  return 1.01*(u*(corner.x*span*CORONA_EDGE)+v*(corner.y*minor*height));
}

fn stellarCore(v:u32,id:u32) -> Sample {
  let back = v>=4u;
  let body = select(id/2u,id,back);
  // The inward lobe is less massive, heats faster and arrives first.
  let role = select(select(0.0,-1.0,body==1u),1.0,body==2u);
  let j = select(select(64u,57u,body==1u),70u,body==2u);
  let lost = smoothstep(46.0,52.55,f.look.x);
  let mass = select(1.0-lost,lost*(0.5-0.075*role),body>0u);
  let p = f.spine[j].xyz;
  let axis = normalize(f.spine[j+5u].xyz-f.spine[j-5u].xyz);
  let size = f.remnant.x*f.look.y*pow(mass,1.0/3.0);
  if (size<=0.0001) {return emptySample();}
  let corner = 2.0*vec2f(f32(v&1u),f32((v/2u)&1u))-1.0;
  // In the body's own coordinates the surface is a unit sphere. Blend
  // into local emission before the center can pass behind the eye.
  let major = elongation(role);
  let eye = (f.eye.xyz-p)/size;
  let along = axis*dot(eye,axis);
  let localEye = (eye-along)*sqrt(major)+along/major;
  let range = length(localEye);
  // The tangent plane becomes singular on contact. Switch to a
  // genuine ray / ellipsoid segment while it is still in front.
  let inside = 1.0-smoothstep(1.05,1.37,range);
  if (!back && id%2u==1u) {
    if (inside<=0.0) {return emptySample();}
    let dir = f.front.xyz+f.up.w*(corner.x*f.right.w*f.right.xyz+corner.y*f.up.xyz);
    let parallel = axis*dot(dir,axis);
    let localRay = (dir-parallel)*sqrt(major)+parallel/major;
    let fade = inside*smoothstep(0.0,f.remnant.x*0.16,size);
    return Sample(vec4f(corner,0.5,1.0),vec4f(major,0.0,4.0,fade),localEye,localRay,vec4f(axis,role));
  }
  if (inside>=1.0) {return emptySample();}
  let view = stellarBasis(p);
  let ray = primary(p);
  let a = vec2f(dot(axis,view[0]),dot(axis,view[1]));
  let minor = inverseSqrt(major);
  let delta = major*major-minor*minor;
  let span2 = minor*minor+delta*dot(a,a);
  let xy = stellarBounds(corner,role,a,sqrt(span2),minor);
  let radial = normalize(f.eye.xyz);
  let z = dot(p,radial);
  let side = p-z*radial;
  let edge = vec2f(dot(side,view[0]),dot(side,view[1]));
  let dir = edge*inverseSqrt(max(0.001,dot(edge,edge)));
  let far = 1.0-smoothstep(-0.96,-0.06,z/length(p));
  let sag = min(1.6,length(p)/(1.4+dot(side,side)));
  let radialPart = dir*dot(dir,xy);
  let arc = xy+far*sag*(xy-1.48*radialPart);
  let local = size*(view[0]*arc.x+view[1]*arc.y);
  // Build the tangent cone in the same unit sphere used for immersion.
  // Stretching it back to the ellipsoid tilts its section in depth. At
  // oblique angles the near end can cross the eye before the center.
  let mirror = normalize(view[2]-ray);
  let tangent = reflect(local,mirror);
  let d = distance(f.eye.xyz,p);
  let centerDepth = d*sqrt(max(0.000025,1.0-1.0/(range*range)));
  let cosine = dot(axis,view[2]);
  let depth = centerDepth-cosine*delta*dot(axis,local)/span2;
  let pos = projectRay(ray*depth+tangent);
  var surfaceSample = sampleAt(pos,p,vec2f(0.0),vec4f(xy,select(2.0,3.0,back),size),axis);
  surfaceSample.origin = vec4f(p,role);
  return surfaceSample;
}

fn immersed(p:Sample) -> vec4f {
  let ray = normalize(p.depth);
  let eye = p.light;
  let along = -dot(eye,ray);
  let closest = eye+along*ray;
  let depth = sqrt(max(0.0,1.0-dot(closest,closest)));
  let near = max(0.0,along-depth);
  let parallel = p.origin.xyz*dot(ray,p.origin.xyz);
  let metric = (ray-parallel)*inverseSqrt(p.shape.x)+parallel*p.shape.x;
  let path = (max(0.0,along+depth)-near)*length(metric);
  if (path<=0.0) {return vec4f(0.0);}
  let drift = f.tide.x*vec3f(-0.014,0.021,0.016);
  let entry = eye+near*ray;
  let pos = 0.21*entry+drift;
  let gas = convection(pos+0.12*ray,1.0);
  let grain = convection(2.7*pos+0.35*ray+0.052*gas.xyz,1.6);
  let heat = clamp(0.83-0.35*length(entry)+0.68*gas.x+0.39*grain.y,0.0,1.0);
  let shock = f.contact.z+f.contact.w;
  let compressed = 0.15*f.look.z+0.65*shock;
  let color = mix(vec3f(3.24,0.68,0.053),vec3f(8.13,5.27,1.97),heat);
  // Shocked gas is hotter than the cool, unbound streams. Even on
  // the receding side the exposed interior approaches white heat.
  let ion = vec3f(4.23,6.15,9.36)*(0.58+0.87*heat);
  let light = color+compressed*ion;
  let opacity = 1.0-exp2(-7.4*path);
  return vec4f(light,1.0)*(p.shape.w*opacity*f.tide.w);
}

// Project the viewing plane into coordinates that travel with the
// sheared material. The same pockets of gas survive a camera turn.
fn materialAxes(axis:vec3f,eye:vec3f,vertical:vec3f,major:f32) -> mat3x3f {
  let side = normalize(vec3f(axis.z,0.0,-axis.x));
  let up = cross(axis,side);
  let d = vec3f(dot(eye,axis)/major,dot(eye,side)*sqrt(major),dot(eye,up)*sqrt(major));
  let v = vec3f(dot(vertical,axis),dot(vertical,side),dot(vertical,up));
  let u = normalize(cross(v,d));
  return mat3x3f(u,cross(normalize(d),u),d);
}

// The sheared remnant has no opaque limb. Integrate the emission
// front-to-back through a turbulent, partially transparent column.
fn stripped(local:vec2f,basis:mat3x3f,lod:f32,role:f32) -> vec4f {
  let age = f.look.x;
  let p = local.x*basis[0]+local.y*basis[1];
  let dz = inverseSqrt(dot(basis[2],basis[2]));
  let step = basis[2]*dz;
  let shift = vec3f(-0.011*age+0.19*role,0.013*age,0.009*age);
  // As the envelope comes off, the newly exposed gas goes blue-white.
  // The moment of greatest contrast is brief. Both the hot interior
  // and the cooler filaments in front of it settle as the gas expands.
  let heatUp = smoothstep(6.1,12.4,age)*(1.0-0.58*smoothstep(14.7,23.4,age));
  let ion = heatUp*heatUp*heatUp;
  let deep = vec3f(3.16,2.82,2.17)+vec3f(2.6,6.28,16.31)*heatUp+vec3f(-5.66,0.23,23.8)*ion;
  let cool = mix(vec3f(1.87,0.24,0.041),vec3f(0.19,0.03,0.021),ion);
  let depth = (1.61+1.82*ion)*dz;
  var flux = vec3f(0.0);
  var clear = 1.0;
  for (var i=0; i<6; i++) {
    let pos = p+step*(0.95-0.38*f32(i));
    let along = pos.x*(0.88-0.26*f.look.w);
    let flow = vec3f(0.043*along,0.126*pos.yz);
    let v = convection(flow+shift,lod);
    let grain = convection(flow*3.24+0.14*v.zxy+shift*2.61,lod+1.19);
    let section = pos.yz+1.61*v.zw+0.59*grain.yz;
    let contour = 0.67*along*along+dot(section,section);
    let density = exp2(clamp(9.31*v.x+5.36*grain.x-4.5*contour,-14.0,3.7));
    let opacity = 1.0-exp2(-depth*density);
    let heat = smoothstep(-0.41,0.36,v.y+0.53*grain.y+0.15*along+0.17*role);
    let color = mix(cool,deep,heat*(1.0-0.86*ion*(1.0-heat)));
    // Only the hottest pockets reach white heat.
    let white = vec3f(4.6,2.1,3.7)*(ion*heat*heat*heat*heat);
    flux += clear*opacity*(color+white)*(1.17+0.87*min(density,1.72));
    clear *= 1.0-opacity;
  }
  return vec4f(flux,1.0-clear)*(1.0-0.4*f.look.z);
}

// Intersections of two advected fields seed rounded, irregular upwellings.
// At a distance the fields average towards zero. Widen and lower each
// peak accordingly so an unresolved patch keeps its mean brightness.
fn stellarFlux(z:f32,level:f32,drift:vec4f,region:vec4f,flow:vec4f,grain:vec4f,compression:f32) -> vec3f {
  let spot = smoothstep(0.157,0.39,region.x+0.52*drift.y+0.14*flow.y);
  let cell = grain.xz+0.48*flow.yz;
  let rise = max(0.0,0.84+1.69*grain.y+0.62*grain.w+0.74*flow.w)/(1.0+42.0*dot(cell,cell)+0.37*level);
  let base = 0.43+0.68*drift.z+0.55*region.z+0.54*flow.x;
  let heat = clamp(base+0.306*rise-0.075*spot,0.0,1.0);
  let limb = 0.041+z*(0.53+0.582*z);
  let light = (1.64+16.48*heat*heat)*limb*(1.0-0.32*spot);
  let temperature = heat*(0.14+0.86*z);
  let thermal = vec3f(1.0,vec2f(0.031,0.004)+vec2f(0.45,0.207)*(temperature*temperature));
  return light*mix(thermal,vec3f(0.87,1.18,1.76),compression*compression);
}

// Hot regions lift the inner atmosphere. Broaden its bright tangent
// peak by a pixel, preserving integrated radiance along the limb.
fn chromosphere(gap:f32,pixel:f32,plume:f32) -> vec3f {
  let height = max(0.0,gap);
  let glow = (0.27+0.32*plume)*exp2((-16.0+7.1*plume)*height)+0.172*exp2(-3.8*height);
  let scale = inverseSqrt(0.00036+0.46*pixel*pixel);
  let d = gap*scale;
  let rim = (0.021+0.036*plume)*scale/(1.0+3.7*d*d);
  return vec3f(1.0,0.19,0.013)*glow*smoothstep(-0.57,0.0,gap)+vec3f(1.0,0.53,0.164)*rim;
}

// As we graze the limb, look through a thicker, cooler layer.
// A little of the stellar wind follows the tidal poles outwards
// before the denser material breaks away.
fn wind(gap:f32,pole:f32,plume:f32,fleck:f32) -> vec4f {
  let height = max(0.0,gap);
  let peel = smoothstep(0.0,8.2,f.look.x)*pole*pole;
  let depth = 0.91+plume*(0.92+2.87*peel);
  let mist = exp2(-10.5*height/depth)*(1.0-smoothstep(0.32,0.51,height));
  let light = exp2(clamp(5.63*fleck+1.68*plume,-2.6,2.8));
  let fire = vec3f(1.0,0.066,0.005)*(1.89+0.78*light);
  return vec4f(fire,0.84)*mist;
}

// Project the long axis into the viewing plane to keep foreshortening
// continuous when the star is coming straight toward the observer.
fn photosphere(p:Sample) -> vec4f {
  let role = p.origin.w;
  let smash = f.look.w;
  let peel = f.look.z;
  let major = elongation(role);
  let minor = inverseSqrt(major);
  let axis = p.light;
  let view = stellarBasis(p.origin.xyz);
  let a = vec2f(dot(axis,view[0]),dot(axis,view[1]));
  let u = projectedDirection(a);
  let v = vec2f(-u.y,u.x);
  let span = sqrt(mix(minor*minor,major*major,dot(a,a)));
  let x = dot(p.shape.xy,u)/span;
  let y = dot(p.shape.xy,v)/minor;
  // The outer layers leave from the tidal poles. The central bridge
  // narrows to a throat, while each lobe tapers in its own direction.
  let projected = smoothstep(0.025,0.27,dot(a,a));
  let bridge = 1.0-0.94*smash*exp2(-10.0*(x+0.11)*(x+0.11));
  let taper = 1.0+LOBE_TAPER*role*clamp(x,-1.0,1.0);
  let throat = mix(1.0,select(bridge,taper,abs(role)>0.5),projected*(1.0-0.79*f.remnant.w));
  let bend = curvature(projected)*(0.36-x*x);
  let local = vec2f(x,(y+bend)/throat);
  let r = length(local);
  if (r>CORONA_EDGE) {return vec4f(0.0);}
  let pixel = max(0.001,p.depth.z/p.shape.w);
  let vLOS = dot(normalize(vec2f(p.origin.z,-p.origin.x)),normalize(f.eye.xyz).xz);
  let shift = vLOS*inverseSqrt(2.0*length(p.origin.xyz));
  let spectrum = exp2(shift*vec3f(0.67,2.79,4.6));
  let wave = f.contact.z+f.contact.w;
  let blast = (1.0+0.48*wave)*(1.0-smoothstep(1.48,CORONA_EDGE,r));
  let fade = smoothstep(0.0,f.remnant.x*0.16,p.shape.w);
  let transmission = vec4f(blast*spectrum,1.0)*fade;
  let erosion = f.remnant.w;
  var dust = vec4f(0.0);
  if (erosion>0.0) {
    let vertical = view[0]*v.x+view[1]*v.y;
    let basis = materialAxes(axis,view[2],vertical,major);
    dust = stripped(local,basis,max(0.0,log2(7.1*pixel/minor)),role);
    if (erosion>=1.0) {return transmission*dust;}
  } else if (r>max(1.53,1.01+pixel)) {
    // Before erosion the undeformed limb never exceeds 1.009.
    return transmission*vec4f(chromosphere(r-1.0,pixel,0.23),0.0);
  }
  let z = sqrt(max(0.0,1.0-r*r));
  let uv = u*local.x+v*local.y;
  let n = view*vec3f(uv,z);
  // Follow material on a rotating surface. Large active regions live for
  // a rotation, small convective cells overturn within a few seconds.
  let age = f.tide.x;
  let angle = age*(0.248-0.046*n.y*n.y);
  let point = vec3f(n.x*cos(angle)-n.z*sin(angle),n.y,n.z*cos(angle)+n.x*sin(angle));
  let footprint = log2(17.3*pixel/max(0.52,z));
  let level = max(0.0,footprint);
  let surface = 0.231*point+vec3f(0.47,0.29,0.02)+0.078*role;
  let drift = convection(surface+vec3f(0.002,0.001,-0.004)*age,level+1.05);
  let advect = point+0.126*drift.xyz;
  let region = convection(0.292*advect+vec3f(0.33,0.27,0.53)+vec3f(-0.004,0.002,0.0)*age,level+0.72);
  let flow = convection(0.51*advect+0.041*region.xyz+vec3f(-0.014,0.021,0.016)*age,level+1.07);
  // Thin continuous limb. Only the active poles roughen before rupture.
  let strain = 0.33*peel*abs(x)+0.39*smash;
  let ridge = 1.0+(0.008+strain)*region.z+(0.01+0.65*strain)*flow.y;
  let disk = 1.0-smoothstep(ridge-pixel,ridge+pixel,r);
  var body = vec3f(0.0);
  if (disk>0.0) {
    let pole = 0.5+0.5*clamp(x*projected,-1.0,1.0);
    let compression = clamp(peel*(0.09+0.31*pole)+0.41*wave+0.39*role,0.0,1.0);
    let grain = convection(1.18*advect+0.058*flow.xyz-vec3f(0.03,0.036,0.015)*age,max(0.78,footprint+2.41));
    body = stellarFlux(z,level,drift,region,flow,grain,compression);
  }
  let plume = smoothstep(-0.09,0.32,region.z+0.52*flow.x+0.61*flow.w+0.43*drift.w);
  let inner = 1.0-smoothstep(1.18,1.53,r);
  let fire = chromosphere(r-mix(1.0,ridge,inner),pixel,mix(0.23,plume,inner));
  let corona = wind(r-ridge,projected*clamp(x,-1.0,1.0),plume,flow.z+0.61*region.w);
  let skin = vec4f(body*disk+fire,disk)+(1.0-disk)*inner*corona;
  let holes = smoothstep(-0.31,0.26,region.y+0.52*drift.z+0.37*flow.z);
  let bare = smoothstep(0.0,1.0,erosion+(holes-0.5)*erosion*(1.0-erosion)*3.0);
  return transmission*mix(skin,dust,bare);
}
