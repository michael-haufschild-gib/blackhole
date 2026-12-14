struct Eddies {
  phase:Stream,
  a:vec3f,
  b:vec3f,
  cloud:vec4f,
}

// Backtrace both ages with the velocity halfway to each parcel.
// The rapidly accelerating current changes the angular speed too.
// Scale maps azimuth, spiral pitch and log radius onto the noise tile.
// Use integral azimuthal repeats for a seamless orbit.
fn drift(uv:vec2f,r:f32,period:f32,advance:f32,scale:vec3f,offset:vec3f,
         ascent:f32,key:vec3f,mip:f32) -> Eddies {
  let phase = phases(f.flight.w/period+advance);
  let p = vec3f(scale.x*uv.x-scale.y*uv.y,scale.z*uv.y,0.0)+offset;
  let dt = period*phase.phase;
  let sink = inflow(r)*CELL_RATE;
  let mid = r*exp(dt*(0.5*LOG_RADIUS*sink));
  let omega = (ORBIT_RATE/TAU)/(mid*sqrt(mid));
  let rate = vec2f(inflow(mid.x),inflow(mid.y))*CELL_RATE;
  let dx = dt*(scale.x*omega+scale.y*rate);
  let dy = dt*(-scale.z*rate);
  let dz = dt*ascent;
  let a = p-vec3f(dx.x,dy.x,dz.x)+phase.seed.x*key;
  let b = p-vec3f(dx.y,dy.y,dz.y)+phase.seed.y*key;
  let x = textureSampleLevel(vapor,linearRepeat,a,mip);
  let y = textureSampleLevel(vapor,linearRepeat,b,mip);
  let cell = (mix(y,x,phase.mixWeight)-vec4f(0.5))*phase.gain;
  return Eddies(phase,a,b,cell);
}

// Resolve short-lived convection deep in the column. Fold two orbital
// populations in 3D, then stretch the finest strands around their cores.
// The same compression heats and thickens the gas at a field reversal.
fn convection(uv:vec2f,orbit:Orbit,h:f32,field:vec4f,air:vec4f,base:vec4f,level:f32) -> vec2f {
  let offset = vec3f(0.0,2.44*h,30.0*h)
             + 0.067*(0.023*field.yzx+1.24*air.xyz+0.87*base.xyw);
  let key = vec3f(0.41421,0.26779,0.3481);
  let rise = 0.061*clamp(h*89.0,-1.0,1.0);
  let gas = drift(uv,orbit.radius,1.8,0.43*uv.y+0.75*h,vec3f(67.0,4.04,22.0),
                  offset,rise,key,vaporLevel(level));
  let s = gas.phase;
  let a = gas.a;
  let b = gas.b;
  let eddy = gas.cloud;
  let scale = vec3f(1.0,3.17,2.5);
  let twist = 0.119*eddy.zxy+0.23*vec3f(eddy.y*eddy.w,eddy.x*eddy.z,eddy.x*eddy.x);
  let xx = textureSampleLevel(vapor,linearRepeat,a*scale+twist,vaporLevel(level+0.4));
  let yy = textureSampleLevel(vapor,linearRepeat,b*scale+twist,vaporLevel(level+0.4));
  let crisp = (mix(yy,xx,s.mixWeight)-vec4f(0.5))*s.gain;
  let folded = eddy+0.75*crisp;
  let interfaceField = folded.x+0.39*folded.w+0.120*field.x+0.53*air.w;
  let pinch = exp2(-76.0*interfaceField*interfaceField);
  let ripple = crisp.zw*0.025+eddy.xy*0.11;
  let thread = vec2f(1.0,0.59);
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

// Backtrace the same clouds on the direct and returning paths.
fn plumes(uv:vec2f,r:f32,h:f32,base:vec4f,air:vec4f,mip:f32) -> Eddies {
  let tilt = vec3f(0.0,1.24*h,6.45*h)
           + 0.062*vec3f(air.x+base.x,base.y+0.6*air.w,base.w+air.z);
  let key = vec3f(0.53471,0.83473,0.41421);
  let riseRate = 0.078*clamp(h*35.0,-1.0,1.0);
  return drift(uv,r,1.58,0.27*uv.y,vec3f(16.0,0.87,8.17),tilt,riseRate,key,mip);
}

struct DiskColumn {
  pressure:f32,
  heat:f32,
  offset:f32,
  body:f32,
}

fn diskColumn(h:f32,slope:f32,step:f32,base:vec4f,air:vec4f) -> DiskColumn {
  let pressure = 0.76*base.z+0.58*air.x+0.31*air.w;
  let heat = 0.76*base.w+0.91*air.y+0.27*abs(air.w);
  let offset = 0.005*pressure;
  let height = 0.0136+0.003*clamp(heat,-0.6,0.85);
  let body = bodyDensity(h,slope,step,offset,height);
  return DiskColumn(pressure,heat,offset,body);
}

// Return emissivity and extinction in units of the local orbital radius.
fn bank(uv:vec2f,orbit:Orbit,h:f32,base:vec4f,air:vec4f,
        footprint:f32,slope:f32,step:f32,range:f32) -> vec4f {
  let r = orbit.radius;
  let mip = vaporLevel(log2(max(1.0,866.0*footprint)));
  let field = plumes(uv,r,h,base,air,mip);
  let cloud = field.cloud;
  let layer = diskColumn(h,slope,step,base,air);
  let pressure = layer.pressure;
  let heat = layer.heat;
  // Finer cells ride in the same flow. Height is carried in the
  // launch frame, so both shear and the rising current stretch them.
  let width = log2(max(1.0,1732.0*footprint));
  let shutter = smoothstep(0.07,0.264,f.optics.y);
  let level = vaporLevel(width+0.07+shutter*(0.97+0.86*smoothstep(0.09,0.211,orbit.speed)));
  let scale = vec3f(2.0,4.87,6.12);
  let curl = 0.196*cloud.yzx+0.051*air.xyw;
  let e1 = textureSampleLevel(vapor,linearRepeat,field.a*scale+curl,level);
  let e2 = textureSampleLevel(vapor,linearRepeat,field.b*scale+curl,level);
  let fine = (mix(e2,e1,field.phase.mixWeight)-vec4f(0.5))*field.phase.gain;
  let near = 1.0-smoothstep(0.07,0.28,range);
  var braid = 0.0;
  if (near>0.0) {
    let axial = 1.76*vec2f(field.a.z,field.b.z)+0.4*vec2f(field.a.y,field.b.y);
    let bend = 0.011*fine.xy+0.021*cloud.zy;
    let lod = log2(max(1.0,16400.0*footprint))+shutter*2.26;
    let f1 = fibers(vec2f(2.0*field.a.x,axial.x)+bend,lod);
    let f2 = fibers(vec2f(2.0*field.b.x,axial.y)+bend,lod);
    braid = near*mix(f2,f1,field.phase.mixWeight)*field.phase.gain;
  }
  let surface = abs(h);
  let lift = smoothstep(-0.22,0.71,0.78*pressure+0.76*heat+0.43*cloud.z+0.24*abs(air.w));
  let z = (h-layer.offset-0.008*cloud.x)/(0.017+0.014*lift);
  let mass = 14.7*exp2(clamp(3.78*pressure+3.57*cloud.x-2.07*z*z,-18.0,2.5));
  // A rising, magnetized plume is dense along its shoulder. Light from
  // the hot side escapes above the opaque tongue of entrained matter.
  let rise = clamp(air.z*h*860.0,-1.0,1.0);
  let powerField = 1.28*base.z+1.35*base.w+0.64*air.w+1.14*cloud.y+0.48*cloud.w+0.45*rise;
  let activity = 1.0 - smoothstep(5.1,10.6,r);
  let launch = smoothstep(0.09,0.72,powerField+0.13*activity);
  let high = 0.051+0.006*activity+0.033*launch;
  let h0 = surface/high;
  let shoulder = max(0.0,h0-0.52);
  let extent = 1.0-smoothstep(0.195,0.43,range);
  let flow = 0.66*air.w+0.18*base.w+0.43*cloud.y+0.71*cloud.z+0.22*h0+0.12*cloud.w;
  let bias = flow+0.52*fine.x+0.33*fine.z;
  let upper = smoothstep(0.027,0.051,surface);
  let pinch = exp2(-72.0*bias*bias);
  let back = bias-0.163;
  let obstruction = exp2(-49.0*back*back);

  // Irregular folds rise with a pressure front. Trace one more scale
  // on the buoyant side, in coordinates carried by the coarser field.
  // Match the shutter to the rate at which an eddy crosses the eye.
  let flyby = shutter*(1.0-smoothstep(0.026,0.155,range));
  var fray = vec4f(0.0);
  if (upper*extent>0.0) {
    let warp = 0.108*vec3f(flow,cloud.z,cloud.x)+0.037*fine.zxy;
    let stretch = vec3f(2.0,3.15,5.3);
    let mipKnots = vaporLevel(width+0.4+0.95*shutter+1.21*flyby);
    let x = textureSampleLevel(vapor,linearRepeat,field.a*stretch+warp,mipKnots);
    let y = textureSampleLevel(vapor,linearRepeat,field.b*stretch+warp,mipKnots);
    let knots = (mix(y,x,field.phase.mixWeight)-vec4f(0.5))*field.phase.gain;
    // Recover variance filtered out of the half-size turbulence volume.
    fray = upper*extent*knots*select(1.0,1.26,textureDimensions(vapor).x==64u);
  }
  let depth = bias+0.64*fray.z;
  let flare = exp2((62.0*flyby-101.0)*depth*depth);
  let front = smoothstep(0.006,0.028,surface)*(0.4+0.6*upper);
  let crosswind = 0.098+0.16*activity+1.26*launch;
  let mantle = 25.5*crosswind*extent*exp2(1.18*cloud.x+2.7*fine.y+3.66*fray.y-9.78*shoulder*shoulder);
  let wind = (0.83*flare+0.96*obstruction)*mantle*front*(1.0-0.51*flyby);

  let profile = 0.45+0.7*radiantPower(r)-0.94*(1.0-smoothstep(2.52,3.58,r));
  let enthalpy = 4.31*cloud.y+4.23*cloud.w+3.85*fine.w+2.33*fine.y+2.6*heat-0.64;
  let furnace = 1.0-smoothstep(0.007,0.021,surface);
  let compression = 3.46*pinch-1.53*obstruction;
  let baseLevel = profile+compression-2.21-1.29*abs(z)+1.63*furnace;
  let hot = baseLevel + enthalpy + 9.2*braid + 1.24*smoothstep(0.26,0.83,range);
  let close = (1.0-smoothstep(0.042,0.083,range)) * smoothstep(0.15,0.38,abs(slope));
  let contact = close*(1.0-smoothstep(0.008,0.026,surface));
  var energy = hot;
  var core = layer.body;
  if (contact>0.0) {
    let level = log2(max(1.0,3115.0*footprint))+0.46*cameraTravel();
    let eddy = convection(uv,orbit,h,cloud,air,base,level);
    let flux = 0.41*profile-4.17+0.22*enthalpy+0.34*heat+eddy.x-0.53*abs(z);
    energy = mix(hot,flux,contact*0.97);
    core *= mix(1.0,exp2(clamp(eddy.y-0.15,-1.38,1.46)),contact*0.54);
  }
  let bright = exp2(clamp(energy,-10.0,5.24+4.26*contact));
  let power = bright/(1.0+0.021*bright*contact);
  let light = power*thermal(energy-0.37+0.39*contact)+exp2(profile-3.78-1.96*abs(z))*vec3f(1.0,0.48,0.26);
  let detail = (2.6*cloud.w+3.42*fine.w+3.28*fine.z+6.3*braid)*(1.0-0.38*shutter);
  let crest = (5.49*fray.x+5.23*fray.w+detail)*(1.0-0.45*flyby)+1.53*cloud.x-1.31*cloud.z+1.13*heat+0.45*profile
             +3.74*flare-1.29*obstruction-2.57-0.86*h0+1.21*upper+0.43*activity-2.01*(1.0-activity);
  let flame = exp2(clamp(crest,-9.0,5.42))*thermal(crest+0.36);
  return vec4f(light,1.0)*(core+mass)+vec4f(flame,1.0)*wind;
}

// Integrate the chord through the optically thick central flow. The
// normalized profile is the derivative of a cubic CDF, limiting smoothly
// to a point sample for a tangent ray.
fn bodyDensity(h:f32,slope:f32,width:f32,offset:f32,height:f32) -> f32 {
  let z = (h-offset)/height;
  let half = 0.5*abs(slope)*width/height;
  let total = smoothstep(-1.0,1.0,z+half)-smoothstep(-1.0,1.0,z-half);
  let average = total/max(0.0001,2.0*half);
  let at = 0.75*max(0.0,1.0-z*z);
  return 3.52*mix(at,average,smoothstep(0.001,0.003,half))/height;
}
