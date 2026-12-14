// A low pass over a dark mirror. The rings, the light and the split
// banks are in the same frame as the mirror image. The camera reaches
// the center of the rings just as it leaves the surface behind.
const HARBOR = vec3f(0.0,7.6,64.0);
const DAWN = vec3f(1.0,0.38,0.065);
const EMBER = vec3f(1.0,0.116,0.042);
const FOAM = vec3f(0.038,0.42,0.81);
// One orbital unit spans seven and a half units of coastline. The water, rock
// and reflections use the same world point at these two scales.
const COAST = 7.5;
const INLET = HARBOR.xz*COAST;

fn passageEye(t:f32) -> vec3f {
  // Trace one long bend in the channel. Measure progress in
  // elapsed seconds while the sky follows the longer musical cue.
  let s = f.entry.w-100.0;
  let skim = vec3f(2.51*sin(0.137*s-1.04),
    0.97+0.26*cos(0.218*s)+3.55*(1.0-smoothstep(23.0,30.0,t)),
    2.32+6.87*s+3.52*sin(0.283*s))/COAST;
  // Climb between the headlands and meet the original sightline
  // through the gate. The galaxy uses this same eye for the handoff.
  let age = t-24.0;
  let lift = smoothstep(34.5,41.9,t);
  let x = (3.88*sin(0.322*age-1.4)-0.75)*(1.0-smoothstep(33.5,41.4,t));
  let y = 0.83+6.77*lift+0.19*cos(0.95*age)*(1.0-lift);
  let rise = smoothstep(34.05,37.91,t);
  return mix(skim,vec3f(x,y,age*(2.0+0.09*age)),vec3f(smoothstep(36.4,37.91,t),rise,rise));
}

// The line of sight meets each tilted orbital plane at a different
// depth. A thin filament keeps its integrated brightness at distance.
fn meridians(toLight:vec3f,ray:vec3f,t:f32,pixel:f32) -> vec3f {
  // Five orbits inside 9.6 plus 5.4 of scattered light.
  let closest = toLight-ray*max(dot(toLight,ray),0.0);
  if (dot(closest,closest)>226.0) { return vec3f(0.0); }
  var col = vec3f(0.0);
  for (var j=0;j<5;j++) {
    let orbitData = f.rings[j];
    let n = orbitData.plane.xyz;
    let denom = dot(ray,n);
    if (abs(denom)<0.002 || denom*dot(toLight,n)<=0.0) { continue; }
    let reach = dot(toLight,n)/denom;
    let p = reach*ray-toLight;
    let radius = orbitData.plane.w;
    let r = length(p);
    let h = r-radius;
    if (abs(h)>5.4) { continue; }
    let tau = dot(p,orbitData.beacon.xyz);
    let source = exp2(-7.2*max(0.0,r-tau));
    let orbit = smoothstep(-0.7,0.7,tau/radius);
    let px = max(0.004,0.64*pixel*reach/abs(denom));
    let arc = seam(h,0.027,px)+0.39*seam(h+0.133,0.014,px);
    let edge = seam(h+0.051,0.137,px);
    let glint = seam(h,0.12,px)*source;
    let phase = smoothstep(0.0,0.8,abs(denom));
    let waterline = smoothstep(-px,0.07+px,HARBOR.y+p.y);
    let fade = phase*waterline*(1.0-smoothstep(2.91,5.4,abs(h)));
    let tint = mix(FOAM,DAWN,orbitData.beacon.w);
    let notch = seam(abs(h)-0.223,0.009,px);
    let tile = fract(tau*1.29+0.086*t);
    let beat = 0.14+0.86*seam(tile-0.5,0.063,1.29*px);
    let light = (3.11*arc+0.14*edge+notch*beat*2.3)*(0.17+0.83*orbit);
    col+=fade*(tint*(light+4.3*glint)+vec3f(6.7,5.51,2.54)*glint);
  }
  return col;
}

// Trace a drifting cloud layer at finite range. The same shell is
// visible from the reflected eye, ahead of the fixed field of stars.
fn weather(d:vec3f,toLight:vec3f) -> vec3f {
  let p = (HARBOR-toLight-vec3f(0.0,0.0,32.0))/74.0;
  let b = dot(p,d);
  return p+d*(sqrt(max(0.0,b*b+1.0-dot(p,p)))-b);
}

// A luminous front runs through the storm. Its leading edge sweeps
// down to the crown of the rings and tilts back up over the wake.
fn solarWind(p:vec3f,cloud:vec4f,streak:vec4f,plume:vec4f,t:f32,px:f32) -> vec3f {
  let roll = 0.56*sin(0.45*(t-30.7));
  let height = 0.46+0.142*cos(0.53*(t-27.0));
  let arc = p.y+roll*p.x-height+0.35*cloud.w+0.097*streak.y;
  let fold = arc+0.044*plume.w;
  let threads = exp2(clamp(6.72*streak.y-3.12*cloud.x+8.99*plume.x,-3.6,2.18));
  let edge = 0.26*seam(fold,0.009,px)+0.098*seam(arc-0.083,0.0053,px);
  let corona = 0.133*exp2(-17.2*abs(arc-0.034));
  let dawn = smoothstep(0.12,0.79,0.62*p.z-0.76*roll*p.x+0.76*cloud.y);
  let tint = mix(vec3f(0.038,0.53,1.0),vec3f(1.0,0.24,0.067),dawn);
  return tint*(edge+corona)*threads*smoothstep(0.045,0.19,p.y);
}

fn daybreak(d:vec3f,toLight:vec3f,t:f32,px:f32) -> vec3f {
  let r = length(toLight);
  let axis = toLight/max(0.001,r);
  let centre = dot(axis,d);
  let shell = weather(d,toLight);
  let skyUV = shell*vec3f(0.21,0.49,0.27)-vec3f(0.023*t,0.0,0.031*t);
  let cloud = noise(skyUV,0.0);
  let streak = noise(skyUV*vec3f(2.0,3.7,1.32)+cloud.ywz*0.12,0.24);
  let plume = noise(skyUV*vec3f(8.3,11.3,6.2)+0.23*streak.yxw,0.18+34.0*px);
  let billow = exp2(clamp(6.12*cloud.y+4.33*cloud.z+5.41*streak.x+4.62*plume.z,-5.3,3.21));
  let air = 0.003+0.095*billow*exp2(-2.3*abs(d.y-0.327+0.67*cloud.x));
  let stripe = exp2(-10.1*abs(d.y)-0.281*streak.z);
  let edge = exp2(-114.0*abs(d.y+0.002*cloud.z));
  let color = mix(vec3f(0.004,0.175,0.618),vec3f(0.49,0.023,0.182),
    smoothstep(-0.17,0.24,cloud.y+streak.z));
  let rim = mix(FOAM,DAWN,smoothstep(0.61,0.96,centre));
  let night = heavens(vec3f(d.xy,-d.z),0.12*t);
  var col = air*color+rim*(0.063*stripe+0.16*edge)+night*0.49;
  col += solarWind(shell,cloud,streak,plume,t,px);
  return col;
}

fn solarGate(d:vec3f,toLight:vec3f,t:f32,px:f32) -> vec3f {
  // Only the part of the photosphere above the water emits. For
  // grazing views the ring and reflection can coexist in the same ray.
  // Measure the height of the nearest point before shading either.
  let level = HARBOR.y-toLight.y+dot(toLight,d)*d.y;
  let above = smoothstep(-0.16,0.45,level);
  if (above==0.0 || dot(toLight,d)<0.0) { return vec3f(0.0); }
  let r = length(toLight);
  let axis = toLight/max(0.001,r);
  let centre = dot(axis,d);
  let dist = length(cross(axis,d));
  let opening = smoothstep(35.5,41.8,t);
  let projected = r*dist;
  let front = smoothstep(0.068,0.67,centre)*smoothstep(0.51,3.4,r);
  // At the lower rim a wind catches the same gold light that reaches
  // the water. The colder side peels slowly away as the gate opens.
  if (front<=0.0) { return vec3f(0.0); }
  let radial = projected-(5.36+0.62*opening);
  let ring = abs(radial);
  let aura = exp2(-0.64*ring)*front;
  let belt = 0.039+0.66*r*px;
  let limb = exp2(-ring/belt)*(0.039/belt);
  let ray = (d-centre*axis)/max(0.0001,dist);
  let wind = turn(ray.xy,0.064*t+0.082*radial);
  let flow = noise(vec3f(wind*0.23,t*0.038)+0.021*d,0.0);
  let grain = noise(vec3f(wind*0.613,0.032*radial-0.067*t)+0.14*flow.yzx,
    clamp(log2(0.51+px*49.0/max(0.023,dist)),0.0,4.0));
  let fibre = 0.79*grain.x+0.47*flow.w;
  let fire = exp2(clamp(7.1*flow.w+4.7*flow.z+4.28*grain.y,-4.3,3.12));
  let rim = seam(radial+0.18*flow.w-0.29+0.13*grain.y,0.032,belt);
  let crest = seam(radial-0.38*flow.y-0.25*grain.z+0.43,0.048,belt);
  let traces = (0.078*rim+0.124*crest)*(0.36+fire)*front;
  let firelight = mix(vec3f(1.0,0.166,0.009),vec3f(1.0,0.691,0.23),smoothstep(-0.12,0.21,fibre));
  let size = max(0.019,r*px);
  let sun = exp2(-2.31*projected)/(0.19+size);
  let star = (5.7*sun+0.0019/(0.00011+dist*dist))*front;
  let tails = exp2(-230.0*abs(d.y-axis.y)-5.6*abs(d.x-axis.x))*front;
  let beam = 0.053*exp2(-6.7*dist)*fire*front;
  let blaze = firelight*((0.148*aura+5.66*limb*front)*(0.19+0.624*fire)+traces);
  let arc = mix(EMBER,DAWN,smoothstep(0.1,0.67,flow.x+flow.z));
  var col = blaze+arc*(0.73*beam+0.066*fire*aura);
  col += (1.0-opening)*(vec3f(1.0,0.65,0.31)*star+vec3f(0.65,0.36,0.12)*tails);
  return col*above;
}

// A train of swells travels outward from the light. It reaches the
// near banks first, sweeps beneath the eye and spreads behind us.
fn tidePhase(t:f32) -> vec3f {
  let age = f.entry.w-120.0;
  let range = 344.1+2.86*age+1.42*sin(0.55*age);
  let strength = smoothstep(25.7,29.1,t)*(1.0-smoothstep(37.6,40.7,t));
  // Include lateral movement in the footprint of the fast surfaces.
  let speed = mix(7.25+cos(0.283*(age+20.0)),10.2,smoothstep(34.05,38.1,t));
  return vec3f(-0.308*range,strength,speed);
}

// Trace the banks from back to front. A ray can meet a bank before
// reaching the water even if it starts out pointing down.
fn shores(eye:vec3f,d:vec3f,origin:vec3f,dir:vec3f,t:f32,pixel:vec2f,tide:vec3f,sky:vec3f) -> vec3f {
  var color = sky;
  for (var j=2;j>=0;j--) {
    let i = f32(j);
    let bank = 6.65+5.7*i+3.3*i*i;
    let direct = eye.y*abs(d.x)+d.y*(bank-sign(d.x)*eye.x)>=0.0;
    let start = select(origin,eye,direct);
    let ray = select(dir,d,direct);
    let angle = max(0.001,abs(ray.x));
    let side = sign(ray.x);
    let reach = (bank-side*start.x)/angle;
    let z = start.z+reach*ray.z;
    // Only the near banks extend past the edge of the portal.
    if (reach>=90.0 || z>=61.5*COAST) { continue; }
    let y = max(0.0,start.y+reach*ray.y);
    // The outer reefs lift a pair of long breakers out of the tide.
    // Four crests apart, they reach the left and right windows on
    // beats 144 and 152. Leave the inner ledge and channel clear.
    let radius = length(vec2f(side*bank,z)-INLET);
    let water = 0.308*radius+tide.x;
    let front = (water+TAU*(2.0+i+2.0*side))*0.044;
    let surge = tide.y*min(1.0,i)*(1.0-smoothstep(0.02,1.0,abs(front)));
    let lift = i*i*surge;
    let uv = vec3f(0.0097*z,0.25*i,0.143*side-0.005*t);
    let width = select(pixel.y,pixel.x,direct)*reach/angle;
    let footprint = length(vec2f(width,0.0075*tide.z))*(1.0+0.19*lift);
    let lod = clamp(log2(0.091+length(vec2f(width,tide.z/41.0))*8.71),0.0,5.0);
    let coarse = noise(uv,0.0);
    let rays = noise(vec3f(0.061*z,0.043*i,0.07*side)+0.016*coarse.xyz,lod);
    let striae = noise(vec3f(0.211*z,0.0079*y+0.067*i,0.53*side),lod+1.2);
    let crest = 0.56+0.17*cos(0.22*z+i+side)+0.77*coarse.y;
    let peaks = max(0.033,crest+0.38*coarse.z+0.19*rays.y);
    let shape = (1.78+1.51*i)*peaks*peaks;
    let flute = exp2(clamp(5.1*striae.w-1.47,-4.2,0.76));
    let shelf = (17.0+7.0*i)*smoothstep(245.0,430.0,z);
    let breaker = lift*(3.89+1.78*crest+1.39*coarse.x);
    let h = breaker+shelf*crest+shape*(0.74+0.17*flute+0.32*max(0.0,rays.w));
    let above = y-h;
    let ridge = seam(above,0.014+0.019*i,0.77*footprint);
    let stone = smoothstep(-0.033-footprint,0.045+footprint,-above);
    let fuel = exp2(clamp(12.8*rays.x+7.51*striae.z+3.1*coarse.w,-6.9,4.6));
    let light = exp2(-1.66*abs(above)-0.54*max(0.0,above));
    let vapor = exp2(-0.52*y);
    let body = vec3f(0.0017,0.005,0.023)*(0.22+i+0.026*reach);
    // Sunlight through the back of each wave turns the rim gold
    // as we clear it. The mirror sees the same face through the swell.
    let amber = smoothstep(0.091,0.26,coarse.w+coarse.x);
    let tint = mix(FOAM,DAWN,mix(amber,smoothstep(-0.04,0.48,-front),surge));
    let flash = 0.017*exp2(-29.0*y)+0.007*exp2(-0.34*y);
    let filament = seam(above+0.24*shape,0.017,footprint);
    let glints = seam(above-0.24*shape,0.043,footprint)*flute;
    let luster = 0.067*light+0.26*filament*stone+0.13*glints;
    let streaks = tint*(flash+luster)*(0.09+fuel*flute);
    // The surge lingers higher up the cliffs as a curtain of light.
    let phase = water+0.31*y+0.38*coarse.w;
    let pulse = tide.y*exp2(-5.7*(1.0-cos(phase))-0.43*max(0.0,above));
    let veil = pulse*smoothstep(-0.6,0.27,above)*(0.021+0.145*flute);
    let spray = surge*exp2(-0.39*abs(above))*(0.047+0.094*flute);
    let aurora = (mix(FOAM,tint,0.58)*veil+tint*spray)*(0.48+1.62*fuel/(2.3+fuel));
    let colorRise = streaks+tint*(ridge*(0.083+0.17*fuel)+0.014*vapor)+aurora;
    let coverage = (1.0-smoothstep(26.0,90.0,reach))*(1.0-smoothstep(48.0*COAST,61.5*COAST,z));
    color = mix(color,body,coverage*stone)+coverage*colorRise;
  }
  return color;
}

// Taper a diamond section to a point. The four components are its
// sloping faces, all enclosing the region |x| + |z| + y <= 1.
fn finPlanes(p:vec3f) -> vec4f {
  let pair = vec2f(p.x+p.z,p.x-p.z);
  return vec4f(pair,-pair)+vec4f(p.y);
}

// Light refracts along planes within the dark stone. A small wave
// of gold picks out their moving edges, starting at the foot.
fn finLight(p:vec3f,q:vec3f,tide:vec2f,px:f32,ray:vec3f,normal:vec3f) -> vec3f {
  let dist = length(p.xz-INLET);
  let phase = 0.308*dist+tide.x+0.66*p.y;
  let taper = min(abs(q.x),abs(q.z));
  let bend = 0.49*ray.y+0.45*normal.z;
  let glass = p+min(0.41,1.12*taper)*ray+normal*bend*0.13;
  let a = noise(glass*vec3f(0.041,0.097,0.116),0.0);
  let b = noise(glass*vec3f(0.29,0.089,0.356)+0.13*a.zwy,clamp(log2(0.37+46.0*px),0.0,5.0));
  let lith = vec3f(0.73*p.x+0.45*p.y-1.22*p.z,0.667*p.y,0.164*p.z)+0.22*a.yxw;
  let c = noise(lith,clamp(log2(0.83+159.0*px),0.0,5.0));
  let current = tide.y*exp2(-6.1*(1.0-cos(phase+0.34*a.x)));
  let crest = tide.y*exp2(-94.0*(1.0-cos(phase+0.34*a.x+0.13*b.w)));
  let striation = 0.946*lith.x+0.176*b.y;
  let offset = vec2f(1.71*q.y+0.406*ray.y-0.47,1.34*abs(q.z)-0.82);
  let arcRadius = length(offset+0.098*a.yz);
  let orbit = seam(arcRadius-0.61,0.007,px)+0.313*seam(arcRadius-0.651,0.0041,px);
  let seam1 = seam(fract(striation)-0.5,0.023,1.64*px);
  let seam2 = seam(fract(3.0*striation)-0.5,0.031,4.92*px);
  let glow = exp2(clamp(5.132*a.y+5.05*b.w+4.82*c.z,-3.1,3.68));
  let split = seam(a.y+0.62*b.y+0.15*c.x,0.022,1.7*px);
  let arc = seam(taper,0.012,px)+0.31*seam(taper-0.036,0.0042,px);
  let rays = 0.039+0.169*seam1+0.11*seam2+0.43*orbit;
  let base = seam(p.y,0.024,px)+0.43*seam(p.y-0.117,0.007,px);
  let flash = (0.57*arc+0.109*split+1.33*base+0.118*orbit)*(0.56+current);
  let frost = rays*(0.106+0.57*current+1.91*crest)*glow;
  let glassLight = mix(vec3f(0.038,0.49,1.0),vec3f(1.0,0.417,0.07),current);
  let sky = mix(vec3f(0.036,0.31,0.51),vec3f(0.51,0.054,0.19),0.5+0.5*normal.x);
  let edge = reflect(ray,normal).y+0.15*normal.x+0.061*a.w+0.02*c.z;
  let spec = 0.014+0.071*exp2(-9.54*abs(edge))+0.119*seam(edge,0.014,px);
  let shade = exp2(1.68*b.z+2.64*a.x+2.3*c.w);
  return sky*spec*shade+glassLight*(frost+flash);
}

// The two landings determine the slant of the luminous arch crossing
// the channel. Each arch meets both spires at the waterline.
fn pier(cell:f32,side:f32) -> vec3f {
  let phase = 2.39996*cell+0.947*side;
  let echo = cos(1.587*phase);
  return vec3f(24.0*cell+5.7*side+1.35*echo,phase,echo);
}

fn spanLight(start:vec3f,d:vec3f,pixel:f32,span:vec3f,speed:f32) -> vec3f {
  let denom = d.z-span.y*d.x;
  let depth = span.x-start.z+span.y*start.x;
  if (abs(denom)<0.08 || depth*denom<=0.0) { return vec3f(0.0); }
  let reach = depth/denom;
  let scale = vec2f(1.0,span.z);
  let p = (start.xy+reach*d.xy)*scale;
  if (p.y<0.0 || max(abs(p.x),p.y)>6.68) { return vec3f(0.0); }
  let r = length(p);
  let h = r-5.58;
  if (abs(h)>1.1) { return vec3f(0.0); }
  // Project the sweep of the arc onto its radius for the shutter.
  let motion = 0.008*speed*abs(dot(p,d.xy*scale))/r;
  let px = 0.012+length(vec2f(motion,pixel*reach))/abs(denom);
  let line = seam(h,0.021,px)+0.36*seam(h-0.135,0.009,px);
  let phase = 0.84*p.x+0.27*p.y-1.45*f.drift.z+0.9*sin(0.45*p.x+0.53*f.drift.z);
  let light = 0.5+0.5*cos(phase);
  let color = mix(FOAM,DAWN,smoothstep(0.31,0.94,light));
  let fade = smoothstep(0.08,0.52,abs(denom))*smoothstep(0.0,0.31,p.y);
  let veil = exp2(-9.1*abs(h));
  let core = 1.53*line+0.135*veil;
  return color*core*fade*(0.46+1.34*light)*(1.0-smoothstep(0.62,1.1,abs(h)));
}

// Staggered spires grow from the banks. A ray traces just one cell
// on the side it faces, also when seen from the reflected eye.
fn breakwater(start:vec3f,d:vec3f,pixel:f32,tide:vec3f,sky:vec3f) -> vec3f {
  let angle = abs(d.x);
  let side = sign(d.x);
  let reach = (5.58-side*start.x)/max(0.001,angle);
  if (angle<0.12 || reach>25.0) { return sky; }
  let plane = start.yz+reach*d.yz;
  // Even at the minimum angle, the base projects at most 5.21
  // units either side. The tip and offset fit in the same half cell.
  let offset = 5.7*side;
  let cell = floor((plane.y-offset)/24.0+0.5);
  if (cell>19.0) { return sky; }
  let landing = pier(cell,side);
  let station = landing.x;
  let wave = sin(landing.y);
  let echo = landing.z;
  // The final pillars rise high enough to flank the eye on ascent.
  let rise = smoothstep(236.0,436.0,station);
  let height = 4.21+2.11*wave+0.91*echo+rise*(46.0+11.34*wave+9.7*echo);
  let fin = vec4f(station,height,1.53+0.37*echo-0.24*wave,1.41*sin(1.91*landing.y));
  // Project the four base corners and the tip onto the bank plane.
  // Reject empty water before dividing by the four face velocities.
  let slope = d.yz/angle;
  let radius = max(vec2f(0.0,fin.z),0.625*abs(slope));
  let tip = vec2f(fin.y,-fin.z*fin.w)-0.225*slope;
  let pad = max(0.038,2.8*pixel*reach)*(vec2f(1.0)+radius);
  let p = plane-vec2f(0.0,fin.x);
  if (any(p<min(-radius,tip)-pad) || any(p>max(radius,tip)+pad)) { return sky; }
  let inv = vec3f(1.6*side,1.0/fin.y,1.0/fin.z);
  let skew = vec3f(-0.36,0.0,fin.w)*inv.y;
  let origin = (start-vec3f(5.58*side,0.0,fin.x))*inv+skew*start.y;
  let ray = d*inv+skew*d.y;

  let gap = vec4f(1.0)-finPlanes(origin);
  let rate = finPlanes(ray);
  let enters = rate<vec4f(0.0);
  let times = gap/select(max(rate,vec4f(1e-6)),min(rate,vec4f(-1e-6)),enters);
  let near = select(vec4f(-1e5),times,enters);
  let far = select(times,vec4f(1e5),enters);
  let enter = max(max(near.x,near.y),max(near.z,near.w));
  let exit = min(min(far.x,far.y),min(far.z,far.w));
  if (enter<=0.0 || enter>32.0 || exit<0.0) { return sky; }
  let point = start+d*enter;
  let px = length(vec2f(0.0045*tide.z*inv.z,0.92*pixel*enter));
  // Evaluate signed thickness between the limiting planes. Its
  // zero contour is the silhouette, including the two grazing tips.
  let room = gap-rate*(enter+0.5*min(2.4,exit-enter));
  let edge = min(min(room.x,room.y),min(room.z,room.w));
  if (edge< -px || point.y< -2.0*px) { return sky; }
  let base = smoothstep(select(-px,-2.0*px,start.y<0.0),0.0,point.y);
  let air = smoothstep(0.12,0.22,angle)*(1.0-smoothstep(13.4,25.0,reach));
  let cover = base*air*smoothstep(-px,px,edge);
  let q = origin+ray*enter;
  let face = clamp(q.xz/max(px,1e-5),vec2f(-1.0),vec2f(1.0));
  let normal = normalize(vec3f(inv.x*face.x,inv.y+dot(face,skew.xz),inv.z*face.y));
  let grazing = 1.0-smoothstep(0.034,0.49,abs(dot(d,normal)));
  let sweep = 0.0067*tide.z+0.008*abs(d.x)+0.032*grazing;
  let filterWidth = sqrt(px*px+sweep*sweep);
  return mix(sky,finLight(point,q,tide.xy,filterWidth,d,normal),cover);
}

fn meridian(dir:vec3f,t:f32) -> vec4f {
  let eye = passageEye(t);
  // Until the doors part, the beacon and the solar gate are one light.
  // As the last return slips away the lens levels out over the water.
  var d = dir;
  if (t<29.2) {
    let lamp = HARBOR-eye;
    let shift = (1.0-smoothstep(25.3,29.2,t))*lamp.xy/lamp.z;
    d = normalize(vec3f(dir.xy+dir.z*shift,dir.z));
  }
  let pixel = 2.0*f.up.w/f.front.w;
  let tide = tidePhase(t);
  var ray = d;
  var origin = eye;
  var tint = vec3f(1.0);
  var wake = vec3f(0.0);
  var foam = 0.0;
  var blur = pixel;
  if (d.y<0.0) {
    let range = eye.y/max(0.00001,-d.y);
    let p = COAST*(eye.xz+d.xz*min(241.0,range));
    let px = pixel*COAST*range/max(0.02,-d.y);
    // Integrate sub-frame surface motion as well as the projected
    // footprint. Short ripples can sweep a reflected sun over a pixel.
    let speed = tide.z;
    let span = f32(textureDimensions(vapor).x)*0.146;
    let lod = clamp(log2((px+speed/46.0)*span),0.0,6.0);
    let wind = 33.5+0.84*(f.entry.w-133.0);
    let wave = noise(vec3f(p.x*0.016,p.y*0.036,0.032*wind),lod*0.57);
    let grain = noise(vec3f(p.x*0.061,p.y*0.146,0.072*wind)+0.039*wave.xyw,lod);
    let line = noise(vec3f(p.x*0.197,p.y*0.43,0.085*wind)+0.053*grain.zxw,lod+1.29);
    // A crosswind shears the front. Sample along the crest to
    // break up its reflection, filtering faster offshore ripples.
    let front = noise(vec3f(p.x*0.407,p.y*0.118,0.053*wind)+0.046*grain.yzx,max(0.0,lod-0.416));
    let height = vec2f(0.84,1.69)*(0.041*wave.yw+0.044*grain.xw+0.034*line.yz+0.011*front.zx);

    // Outward crests split the solar reflection into moving crescents.
    // Use the slope of the same wave that illuminates the shore.
    let delta = p-INLET;
    let radius = length(delta);
    let phase = 0.308*radius+tide.x+0.29*wave.x+0.21*grain.z+0.071*line.y;
    let swell = tide.y*smoothstep(0.9,3.8,radius)*(1.0-smoothstep(0.52,2.61,px));
    let crest = swell*exp2(-15.0*(1.0-cos(phase)));
    let tilt = height+0.181*sin(phase)*crest*delta/max(0.01,radius);
    let limit = max(0.001,-0.36*d.y);
    let slope = tilt*smoothstep(0.009,0.126,-d.y)*limit*inverseSqrt(limit*limit+dot(tilt,tilt));
    let normal = normalize(vec3f(slope.x,1.0,slope.y));
    ray = reflect(d,normal);

    // The reflected ray must meet the incident ray at this water hit.
    // A fixed virtual eye makes near objects slide across the ripples.
    origin.y = -origin.y;
    origin += range*(vec3f(d.x,-d.y,d.z)-ray);
    let gild = smoothstep(0.68,0.995,dot(ray,normalize(HARBOR-origin)));
    let lace = smoothstep(-0.28,0.31,grain.w+line.x+0.5*wave.y);
    // A pair of bright menisci ride out on each crest, split by a
    // trough of dark water. Their energy spreads over fast glints.
    let angle = sin(phase);
    // The flight crosses each approaching crest at nearly the sum
    // of their speeds. Spread the narrow lips over the shutter as
    // well as their footprint on the water.
    let band = 0.012+0.238*px+0.0086*(speed+2.86);
    let breakUp = 0.324*grain.y+0.316*line.z+0.397*front.z+0.23*wave.w;
    let edge = seam(angle+breakUp,0.0116,band);
    let echo = seam(angle-0.137+breakUp,0.016,band);
    let spray = exp2(clamp(8.51*grain.y+6.21*wave.z+7.22*line.x+10.9*front.y,-4.7,3.0));
    let cap = seam(angle+0.103+0.23*front.w+breakUp,0.0061,band);
    let trace = crest*(0.014+1.18*edge+0.53*echo+0.34*cap);
    let wash = crest*crest*(0.014+0.085*lace);
    let tintWave = mix(FOAM,vec3f(1.0,0.57,0.216),gild);
    wake = tintWave*(trace*(0.042+0.421*spray)+wash);
    tint = mix(vec3f(0.081,0.192,0.34),vec3f(1.0),exp2(4.95*d.y));
    foam = exp2(clamp(11.21*line.y+7.07*grain.x+6.82*wave.z-5.1,-11.0,0.0));
    blur += (0.0056+min(0.021,0.0031*px))*smoothstep(0.008,0.23,-d.y);
  }
  let toLight = HARBOR-eye;
  let mirrored = HARBOR-origin;
  let depth = eye.y/max(0.00001,-d.y);
  let horizon = eye.y/(112.0-eye.z);
  let glass = smoothstep(0.19*horizon,1.2*horizon,-d.y);
  let gaze = normalize(mix(d,ray,glass));
  let skyFocus = HARBOR-mix(eye,origin,glass);
  let orbitTime = f.drift.z;
  // A small change in the surface normal sweeps a much wider
  // patch of reflected storm across the pixel.
  let cone = pixel+glass*(blur-pixel)*3.25;
  var sky = daybreak(gaze,skyFocus,orbitTime,cone);
  // The gate is nearer than the far shore. The eye can see the
  // lower ring directly below the horizon, then in the mirror.
  sky += solarGate(d,toLight,t,pixel)/tint;
  if (depth>length(toLight)-15.02) {
    sky += meridians(toLight,d,orbitTime,pixel)/tint;
  }
  if (d.y<0.0) {
    sky += solarGate(ray,mirrored,t,blur);
    if (depth<length(mirrored)+15.02) {
      // Close ripples can sweep an entire fine orbit over a pixel.
      let sweep = 0.0088*smoothstep(0.053,0.31,-d.y);
      sky += meridians(mirrored,ray,orbitTime,blur+sweep);
    }
  }
  let along = eye.z*COAST;
  if (along>44.0 && along<318.0) {
    let first = select(vec3f(3.0,3.0,5.47),vec3f(6.0,5.0,7.76),along>101.5);
    let last = select(vec3f(9.0,9.0,10.18),vec3f(12.0,12.0,16.11),along>252.0);
    let pair = select(first,last,along>173.5);
    let left = pier(pair.x,-1.0).x;
    let right = pier(pair.y,1.0).x;
    let span = vec3f(0.5*(left+right),(right-left)/11.16,5.58/pair.z);
    let glint = 1.0-smoothstep(15.0,28.0,abs(along-span.x));
    sky += glint*spanLight(eye*COAST,d,pixel,span,tide.z)/tint;
    if (d.y<0.0) { sky += glint*spanLight(origin*COAST,ray,blur,span,tide.z); }
  }
  var color = shores(eye*COAST,d,origin*COAST,ray,orbitTime,vec2f(pixel,blur),tide,sky);
  if (d.y<0.0) { color = breakwater(origin*COAST,ray,blur,tide,color); }
  let gate = length(cross(d,HARBOR-eye));
  let under = smoothstep(0.63,1.0,abs(d.y));
  let space = 1.0-smoothstep(3.3,5.6,gate);
  let turn = smoothstep(40.9,43.01,t);
  let view = space*smoothstep(34.5,41.0,t)*smoothstep(0.03,0.93,d.z);
  let open = mix(view,1.0,turn);
  let sea = tint*color+wake+foam*FOAM*(0.094+0.13*under);
  return vec4f(breakwater(eye*COAST,d,pixel,tide,sea),open);
}
