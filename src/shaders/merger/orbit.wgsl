// Two sources move about the center of mass. Orient the whole system,
// including space behind the observer, with one set of world axes.
const SNOW = vec3f(1.0,0.915,0.834);

fn ember(dir:vec3f,tint:vec3f,p:vec3f,r:f32,t:f32,px:f32) -> vec3f {
  let at = -dot(dir,p);
  if (at<=0.0) { return vec3f(0.0); }
  let q = (p+at*dir)/r;
  let ds = length(q);
  if (ds>=36.0) {return vec3f(0.0);}
  let hit = at*px/r;
  let d = max(ds,0.0005);
  let angle = q/d;
  let ray = noise(angle*0.275+t*0.023,0.39);
  let grain = noise(angle*1.71+ray.zyw*0.136-t*0.042,0.41+2.36*hit/d);
  let rim = d-1.0;
  let fall = exp2(-0.224*d)/(0.016+d*d);
  let spokes = exp2(clamp(6.4*ray.y+3.76*grain.z+1.76*grain.w,-4.0,2.69));
  let plasma = smoothstep(0.56,4.1,d)*(0.78*spokes+0.38);
  let halo = fall*(4.8+9.54*plasma);
  let haloTint = mix(tint,SNOW,0.38*exp2(-0.71*abs(rim)));
  let limb = seam(rim-0.147*grain.x,0.19,hit);
  let spot = exp2(-1.32*d*d/(1.0+hit*hit));
  return (haloTint*halo+SNOW*(11.0*spot+limb))*(1.0-smoothstep(26.0,36.0,d));
}

// A column of hot gas escapes along each pole. Use the point of
// closest approach on the ray for its signed radius, travel time
// and footprint. The outflow is carried by the star as it orbits.
fn jets(eye:vec3f,d:vec3f,tint:vec3f,pole:vec3f,time:f32,phase:f32,px:f32) -> vec3f {
  let side = cross(d,pole);
  let transverse2 = dot(side,side);
  let v = d-pole*dot(d,pole);
  let closest = -dot(v,eye)/max(1e-4,transverse2);
  if (closest<=0.0) { return vec3f(0.0); }
  let chord = eye+closest*d;
  let h = dot(chord,pole);
  let r = abs(h);
  let width = 0.024+0.072*r;
  let a = dot(chord,side)/max(0.0001,sqrt(transverse2));
  if (abs(a)>5.6*width || r>6.2) { return vec3f(0.0); }
  let age = time-1.67*r;
  let t = h*0.168;
  let n = noise(vec3f(t,phase,a*0.37),0.0);
  let p = vec3f(a*0.54,0.017*age,0.38*phase);
  let eddy = noise(p+0.062*n.wxz,0.21);
  let m = noise(p*vec3f(3.1,2.83,2.04)+0.097*eddy.yzx,0.9);
  let drift = (0.25*sin(2.74*age+phase)+0.78*n.y)*h/(0.14+r);
  let offset = a/width+drift+0.35*eddy.y+0.314*m.z;
  let brush = (px*closest+0.0035*r)/width;
  let cone = seam(offset,0.112,brush);
  let knot = seam(abs(offset)-0.38-0.17*n.z,0.084,brush);
  let glow = exp2(-1.26*offset*offset);
  let wind = exp2(-0.326*offset*offset);
  let burst = exp2(clamp(5.36*eddy.x+4.13*m.z+1.51*n.w,-3.0,2.7));
  let flow = (0.19*glow+0.027*wind+0.66*knot)*burst;
  let core = mix(tint,SNOW,0.623)*(0.31+burst)*cone;
  let fade = smoothstep(0.018,0.17,transverse2)*(1.0-smoothstep(2.6,6.2,r));
  let near = smoothstep(0.04,0.61,closest)*(1.0-smoothstep(4.41,5.6,abs(a)/width));
  let pulse = 0.43+0.49*exp2(1.94*cos(2.856*age+1.61*phase));
  return near*fade*pulse*exp2(-1.17*r)*(core+tint*flow);
}

fn streamers(eye:vec3f,source:vec3f,d:vec3f,t:f32,px:f32) -> vec3f {
  let time = f.entry.w;
  // As the orbit winds up, the two narrow jets are choked by the
  // shared wind. Keep them from sweeping over the camera like rods.
  let weight = smoothstep(226.45,236.0,time)*(1.0-smoothstep(-7.31,-1.87,t));
  if (weight<=0.0) { return vec3f(0.0); }
  let axis = 0.91+0.37*t;
  let a = normalize(vec3f(0.415*sin(axis),1.0,0.247*cos(axis)));
  let b = normalize(vec3f(0.24*sin(axis+2.98),1.0,0.51*cos(axis+3.94)));
  let blue = jets(eye-source,d,AZURE,a,t,0.13,px);
  let gold = jets(eye+source,d,CORAL,b,t,0.817,px);
  return weight*(blue+gold);
}

// Each stream trails the position where its gas left the binary.
// Increase the delay with cylindrical radius. The apparent spiral
// stays attached to both moving sources as the orbit winds up.
fn launchTime(rad:f32) -> f32 {
  let x = max(0.0,rad-f.banks[6].w);
  return f.banks[5].w-6.207*log(1.0+0.488*x*x/(x+0.245));
}

fn tidalWind(p:vec3f,t:f32,sweep:f32,step:f32) -> vec4f {
  let r = length(p.xz);
  if (r>=9.03) { return vec4f(0.0); }
  let radius = f.banks[8].z;
  let rad = r-radius;
  // No new stream leaves the binary after contact. The last crest
  // keeps travelling outwards as the remnant lights the cavity.
  let emitted = launchTime(r);
  if (emitted>=0.0) { return vec4f(0.0); }
  let release = smoothstep(0.0,0.68,-emitted);
  // Match the integrated phase and speed in render/merger.ts.
  let root = sqrt(0.81-emitted);
  let wave = 0.25*TAU-9.6*(root-0.9);
  let orbit = turn(p.xz,wave);
  let height = 0.076+0.032*r;
  let crossflow = 0.113+0.23*r;
  let size = f32(textureDimensions(vapor).x);
  let footprint = log2(max(1.0,0.29*size*sweep));
  // Use a slowly turning background field to bend and shear the arms.
  // Smaller structures follow the outflow along each trail.
  let uv = turn(p.xz,0.223*t);
  let gyre = vec3f(uv.x,p.y*2.63,uv.y);
  let wind = noise(gyre*0.023+0.007*t,max(0.0,footprint-3.89));
  let advance = 0.013*t;
  let trail = vec3f(0.046*orbit.x,0.084*p.y,0.033*r-advance);
  let gas = noise(trail+0.041*wind.yzw+vec3f(0.41,0.0,0.17),max(0.0,footprint-2.21));
  let layers = vec3f(0.142,0.063,0.118)*gyre+0.079*wind.xyz+0.057*gas.xyz;
  let layer = noise(layers-0.018*t,footprint);
  let fine = noise(layers*2.67+0.02*layer.wzx-0.022*t,footprint+0.49);
  let stream = 0.23+0.77*smoothstep(0.043,0.51,abs(rad));
  let y = p.y/height-(1.8*wind.x+1.23*gas.z+0.38*layer.y)*stream;
  let tail = orbit.x/crossflow+(1.65*wind.y+1.78*gas.x+0.51*layer.z)*stream;
  let fold = tail+0.16*y;
  let angle = smoothstep(-0.42,0.39,orbit.y);
  let tint = mix(CORAL,AZURE,angle);
  let knots = 0.54*layer.x+0.463*fine.z+0.42*gas.x;
  let ridge = fold+knots+0.152;
  let slash = fold-0.413+0.96*wind.x+0.47*gas.z;
  // Project angular travel during the shutter onto the unresolved
  // filaments. The final winding crosses several pixels per frame.
  let rotation = 0.013*4.8*r/(root*crossflow);
  let blur = min(1.3,0.53*step+4.23*sweep+rotation);
  let vein = seam(ridge,0.156,blur);
  let strand = seam(slash,0.086,blur);
  let cut = seam(fold-0.24,0.127,blur);
  let foam = 6.4*wind.z+5.64*gas.w+6.7*layer.x+4.7*fine.w;
  let compression = exp2(clamp(foam,-4.71,3.9));
  let soot = 2.67*smoothstep(0.103,0.78,wind.x+1.51*gas.z+0.88*layer.y);
  let heart = exp2(-2.74*abs(rad));
  let base = exp2(-1.38*y*y-0.72*tail*tail);
  let mist = exp2(-0.62*y*y-0.194*tail*tail);
  let reach = 1.0-smoothstep(3.37,9.03,r);
  let through = (0.37*mist+base*min(compression,7.27)+soot*base)*reach;
  let weight = 1.0-exp2(-0.49*through*step/height*release);
  let front = 1.72*vein+2.79*strand+cut*0.84;
  let bridge = smoothstep(-0.18,0.04,-rad);
  let width = 1.0+0.61*bridge;
  let flux = 0.071+0.42*heart+width*(0.142+0.084*compression+0.42*heart)*(0.191+front)*sqrt(compression);
  let hot = smoothstep(0.64,2.9,front)*0.66+0.21*heart;
  let fire = mix(tint,vec3f(0.911,0.829,1.0),hot);
  let veil = mix(vec3f(0.178,0.011,0.056),vec3f(0.029,0.067,0.15),angle);
  let light = fire*flux*exp2(-1.3*soot)+veil*(0.38+0.17*compression)*mist;
  return vec4f(light,1.0)*weight;
}

// Integrate a short column along the ray. Include the two suns at
// the midplane so the near half of the wind can occult their light.
fn binary(d:vec3f,night:vec3f,px:f32) -> vec3f {
  let t = f.banks[5].w;
  let eye = f.banks[4].xyz;
  let source = f.banks[8];
  let projected = vec3f(source.x,0.0,source.y);
  let travel = source.z*f.banks[7].w;
  let brush = px+0.011*travel/f.banks[4].w;
  let hot = ember(d,AZURE,eye-projected,source.w,t,brush);
  let cold = ember(d,CORAL,eye+projected,source.w,t,brush);
  let jet = (hot+cold)*(1.0-smoothstep(-0.34,1.31,t))+streamers(eye,projected,d,t,brush);
  let facing = -sign(eye.y)*d.y;
  if (facing<=0.0) { return night+jet; }
  let mid = abs(eye.y)/facing;
  let r = length(eye.xz+mid*d.xz);
  if (r>9.4) { return night+jet; }
  // The launch boundary is thin in the plane of each winding. Resolve
  // its depth in the local frame even on a long glancing chord.
  let dz = 0.076+0.032*r;
  let height = 0.915*dz;
  let span = height/(0.104+0.874*facing);
  let along = min(span,0.031+0.012*r);
  // A grazing view compresses the radial separation of successive
  // windings. Project that spacing along the ray for the shutter.
  let footprint = px*mid/(0.38+0.62*facing)+0.007*travel+0.0022*r+0.048*span;
  let center = eye.xz+mid*d.xz;
  var light = vec3f(0.0);
  var through = 1.0;
  for (var i=0; i<5; i++) {
    let v = f32(i)-2.0;
    let at = center+d.xz*(v*along);
    let wind = tidalWind(vec3f(at.x,-v*height,at.y),t,footprint,span);
    if (i==2) { light+=jet*mix(0.43,1.0,through); }
    light+=through*wind.rgb;
    through*=1.0-wind.a;
  }
  return light+through*night;
}

fn merger(dir:vec3f,night:vec3f) -> vec3f {
  let t = f.banks[5].w;
  let px = 2.0*f.up.w/f.front.w;
  let d = f.banks[5].xyz*dir.x+f.banks[6].xyz*dir.y+f.banks[7].xyz*dir.z;
  var stars = night;
  if (t> -13.64) {
    stars+=0.72*heavens(d,t*0.063)*smoothstep(-13.64,-9.28,t);
  }
  var light = stars;
  if (t<5.1) {
    light = mix(stars,binary(d,stars,px),1.0-smoothstep(0.0,5.1,t));
  }
  // The shock grows into the lens. Stretch the length scale
  // continuously so the light reaches the facets before they part.
  let age = t+5.0*smoothstep(0.0,15.0,t);
  if (age> -0.24 && age<14.54) {
    let swept = explosion(f.banks[4].xyz,d,light,age,px);
    light = mix(swept,light,smoothstep(11.8,14.54,age));
  }
  if (age>7.92) { light = throat(f.banks[4].xyz,d,light,stars,age,px); }
  return light;
}
