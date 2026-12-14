// Mr Knuffi is the source of the lens. Trace directions about his
// center of mass so the ring, the lake and the singer remain registered
// when the pilot looks aside or circles him at the end of the fall.
const AMBER = vec3f(1.0,0.291,0.055);
const COBALT = vec3f(0.047,0.365,1.0);
const IVORY = vec3f(1.0,0.765,0.478);

fn palette(x:f32) -> vec3f {
  return mix(AMBER,COBALT,smoothstep(-0.57,0.81,x));
}

fn heavens(ray:vec3f,phase:f32) -> vec3f {
  let st = vec2f(atan2(ray.x,-ray.z)/TAU,0.5-2.0*asin(clamp(ray.y,-1.0,1.0))/TAU);
  let stars = textureSampleLevel(sky,linearRepeat,st+vec2f(0.763,0.0),0.25).rgb;
  let point = vec3f(turn(ray.xy,0.11*sin(phase)),ray.z);
  let a = noise(point*0.52,0.0);
  let b = noise(point*1.8+0.14*a.yzx,0.15);
  let c = noise(point*4.92+0.21*b.yzw,0.53);
  let cloud = exp2(clamp(5.8*a.x+3.9*b.z+2.81*c.y-5.1,-10.0,0.9));
  let color = mix(vec3f(0.45,0.068,0.05),vec3f(0.025,0.133,0.512),
                  smoothstep(-0.28,0.36,1.1*ray.x+0.63*a.z+0.35*b.w));
  return 7.4*stars*stars+color*cloud+vec3f(0.0012,0.0019,0.006);
}

// One last tightening pair of spiral arms. Carry the amber and
// blue light of the crystal back into the halo. Match its spin
// at the inner edge as the material runs out.
fn undertow(ray:vec2f,spin:vec2f,b:f32,px:f32) -> vec3f {
  let t = f.look.z;
  let age = exp2(0.89*(t+1.91));
  let u = b*age;
  let radius = 1.0+1.17*b;
  let coord = turn(spin,1.23-1.88*log2(radius));
  let lod = clamp(log2(0.22+px*(0.51*age+3.01/radius)*42.0),0.0,5.0);
  let haze = noise(vec3f(coord*0.41,0.21*u+0.039*b),lod);
  let clumps = noise(vec3f(coord*0.96+haze.yz*0.21,0.69*u+0.11*b),lod+0.93);
  let y = coord.y+0.52*haze.x+0.22*clumps.y;
  let width = 0.042+px*1.23/radius;
  let core = (0.081/width)*exp2(-abs(y-0.074*clumps.w)/width);
  let stream = exp2(-4.9*abs(y))+core;
  let flame = exp2(clamp(6.28*haze.w+4.97*clumps.x,-3.26,3.51));
  let glow = 0.023*flame+stream*(0.085+0.68*flame);
  let light = exp2(-0.76*u)*smoothstep(0.0,0.48,b)*(1.0-smoothstep(-2.95,-0.19,t));
  let tint = mix(palette(ray.x+0.25*haze.x),IVORY,0.091+0.073*clumps.x);
  return tint*(light*glow);
}

// Past the last arm even the hottest ripple contributes less
// than 0.00001 to the lake. The broad, smooth glow continues.
fn eddies(spin:vec2f,b:f32,px:f32) -> vec2f {
  if (b< -0.86 || b>7.4) { return vec2f(0.0); }
  let shear = 0.73*log2(1.0+max(b,0.0)*4.0);
  let gradient = clamp(log2(0.008+px*69.0),0.0,5.0);
  let swirl = noise(vec3f(turn(spin,-shear)*0.167,b*0.41),gradient);
  let bands = noise(vec3f(turn(spin,-shear*1.81)*0.288,0.92*b+swirl.w*0.062),gradient);
  let crest = b-0.078*swirl.z-0.045*bands.w;
  let wake = noise(vec3f(0.41*spin+0.08*swirl.xy,2.92*crest),gradient+0.37);
  let heat = exp2(clamp(4.38*swirl.x+3.71*bands.y+2.94*wake.x,-5.5,3.1));
  let outer = 0.22*exp2(-52.0*abs(crest-0.071))+0.045*exp2(-19.0*abs(crest-0.263));
  let stream = smoothstep(-0.014,0.038,b)*exp2(-2.64*b);
  return vec2f(heat*outer,stream*(0.146+0.59*heat));
}

// The same critical radius shapes the photon ring, dark disk,
// lensed background and the reflection seen in the lake.
fn photonRadius() -> f32 {
  return 1.845+f.passage.x;
}

fn halo(p:vec2f,phase:f32,px:f32) -> vec3f {
  let r = max(1e-5,length(p));
  let coord = p/r;
  let spin = turn(coord,phase*3.0);
  let b = r-photonRadius();
  let gas = eddies(spin,b,px);
  // Spread the flux over a pixel at a distance. The thin line
  // broadens into an arc on the sustained notes.
  let width = 0.007+px*0.47+0.006*max(0.0,f.passage.y);
  let inner = exp2(-abs(b)/width)*(0.064/width);
  let plasma = (0.55+0.58*coord.y)*gas.y;
  let rim = exp2(-4.2*abs(b));
  let pulse = 0.86+0.14*f.vocals.w+0.08*f.vocals.z;
  let tint = palette(coord.x+0.32*sin(2.0*phase)+0.52*f.passage.w);
  let bright = max(f.passage.y,0.0);
  let color = mix(tint,IVORY,0.22+0.13*coord.y+0.17*bright);
  let edge = color*(inner+gas.x+0.14*rim);
  let air = tint*(plasma+0.23*rim+0.024*exp2(-0.7*abs(b)));
  var light = pulse*(edge+air)*(1.0+0.91*f.passage.y);
  if (bright>0.0) {
    // A fainter return separates from the primary at the top
    // of the phrase, then falls back into the main ring.
    let caustic = abs(b-0.112-0.21*bright*(0.57+0.43*spin.y));
    let width2 = 0.012+px+0.022*bright;
    let trailing = exp2(-caustic/width2)*0.024/width2;
    let focus = 0.32+1.48*spin.x*spin.x;
    light += bright*focus*(color*trailing+0.89*air+0.13*rim*IVORY);
  }
  if (f.look.z< -0.19 && b>0.0) { light+=undertow(coord,spin,b,px); }
  return light;
}

// The contact patch follows the foot, but a ripple stays behind where
// the toes struck. Project a pixel along the receding water as well.
fn landing(point:vec2f,foot:vec3f,side:f32,age:f32,grain:f32,px:f32) -> vec2f {
  let height = max(0.0,foot.y-0.105);
  let spread = 0.131+0.46*height;
  let q = (point-foot.xz-vec2f(0.013*side,0.055))*vec2f(1.0,0.66);
  let shadow = exp2(-dot(q,q)/(spread*spread)-13.2*height);
  let center = vec2f(side*0.304,0.243);
  let r = length(point-center)+0.014*grain;
  let time = clamp(age,0.0,0.5);
  let d = r-0.086-2.69*time;
  let fade = smoothstep(0.0,0.055,time)*(1.0-smoothstep(0.094,0.5,time));
  let width = 0.014+0.024*time+px;
  let wave = exp2(-abs(d)/width)+0.32*exp2(-abs(d+0.114)/width);
  return vec2f(shadow,wave*fade*0.018/width);
}

// Reflect a soft volume with a single ray in the part of the lake
// under the performer. A finite footprint blurs the reflected image
// with distance, keeping even tiny toes stable on a phone.
fn poolLight(p:vec3f,d:vec3f,size:vec3f,rough:f32) -> f32 {
  let s = 1.0/size;
  let x = p*s;
  let ray = d*s;
  let t = max(0.0,-dot(x,ray)/dot(ray,ray));
  let delta = x+t*ray;
  let spread = 0.48+rough*(0.67+t);
  let strength = exp2(-t*0.89);
  return strength*(1.0-smoothstep(0.51-spread,1.05+spread,dot(delta,delta)));
}

fn paw(point:vec3f,d:vec3f,center:vec3f,axis:vec2f,side:f32,grain:f32) -> vec3f {
  let delta = point-center;
  let miss = delta-d*min(0.0,dot(delta,d));
  if (dot(miss,miss)>0.41) { return vec3f(0.0); }
  // Both toes point out by 0.14 radians, including during the spin.
  let u = 0.990216*axis+0.139543*side*vec2f(axis.y,-axis.x);
  let rotation = mat2x2f(u.x,-u.y,u.y,u.x);
  let height = max(0.0,center.y-0.105);
  let xz = rotation*delta.xz;
  let v = rotation*d.xz;
  let p = vec3f(xz.x,turn(vec2f(-center.y,xz.y),2.13*height));
  let dir = vec3f(v.x,turn(vec2f(d.y,v.y),2.13*height));
  let foot = poolLight(p,dir,vec3f(0.18,0.105,0.206),0.16);
  let heel = poolLight(p-vec3f(0.0,0.094,-0.112),dir,vec3f(0.216,0.169,0.183),0.48);
  var digits = 0.0;
  for (var k=-1;k<=1;k++) {
    let offset = vec3f(0.105*f32(k),-0.018,select(0.162,0.181,k==0));
    let toe = poolLight(p-offset,dir,vec3f(0.076,0.084,0.119),0.12);
    digits = max(digits,toe);
  }
  let tint = vec3f(0.72,0.194,0.143)*(0.54+0.5*grain);
  return IVORY*(0.095*heel)+tint*(0.27*foot+0.61*digits);
}

// Two soft lobes mirrored about a joint. The ripples spread a feature
// mostly in the vertical direction, reducing the peak of its image.
fn fleece(q:vec2f,offset:vec2f,size:vec2f,blur:f32) -> f32 {
  let inv = vec2f(1.0)/(size+vec2f(0.25,1.0)*blur);
  let a = q*inv;
  let b = offset*inv;
  let delta = dot(a,a)+dot(b,b)-2.0*abs(dot(a,b));
  return (1.0-smoothstep(0.18,1.32,delta))*size.y*inv.y;
}

// In the plane normal to the reflected ray, follow the broad motions
// of the rig. The lake resolves the bib and cheeks before the details
// of the face. The foot separation gives the turn while airborne.
fn plushLight(q:vec2f,across:vec2f,spin:vec2f,height:f32,lift:f32,blur:f32) -> vec3f {
  let depth = height*vec2f(-across.y,across.x);
  let up = vec2f(0.0,sqrt(max(0.0,1.0-height*height)));
  let side = vec2f(dot(spin,across),dot(spin,depth));
  let forward = vec2f(dot(vec2f(-spin.y,spin.x),across),side.x*height);
  let front = smoothstep(-0.18,0.54,side.x);
  let phase = TAU*f.look.z;
  let step = smoothstep(-0.84,0.0,f.look.z)*max(0.0,1.0-5.0*lift);
  let hop = step*(0.5-0.5*cos(2.0*phase-0.62));
  let line = sin(0.125*phase);
  let sway = step*(0.087*sin(phase-0.21)+0.039*line);
  let hips = vec2f(sway,0.041*line);
  let p = q-vec2f(dot(hips,across),dot(hips,depth))-up*(0.92+0.099*hop+lift);
  let belly = fleece(p,vec2f(0.0),vec2f(0.721,0.82),blur);
  let bib = fleece(p-0.26*forward,vec2f(0.0),vec2f(0.53,0.73),blur);
  let torso = belly*mix(AMBER,IVORY,bib*front);
  if (q.y<=0.54) { return torso; }

  let lean = 0.103*step*cos(phase-0.06)+0.029*cos(0.25*phase);
  let tilt = lean-0.065*step*cos(phase-0.91)+0.081*line;
  let shoulders = side+tilt*up;
  let crown = up-tilt*side;
  let head = p+lean*vec2f(across.x,depth.x)-up*(0.89+0.05*hop)-0.044*forward;
  let hood = fleece(head,vec2f(0.0),vec2f(0.923,0.787),blur);
  let ears = fleece(head-0.52*crown,0.617*shoulders,vec2f(0.247,0.274),blur);
  let cheeks = fleece(head+0.192*crown-0.46*forward,0.519*shoulders,vec2f(0.39,0.32),blur);
  let chin = fleece(head+0.15*crown-0.73*forward,vec2f(0.0),vec2f(0.47,0.31),blur);
  let eyes = fleece(head-0.143*crown-0.69*forward,0.395*shoulders,vec2f(0.19,0.22),blur);
  let fur = max(AMBER*hood,vec3f(1.0,0.325,0.226)*ears);
  let face = mix(fur,IVORY,front*max(cheeks,chin))*(1.0-0.97*front*eyes);
  return max(torso,face*smoothstep(0.54,1.18,q.y));
}

fn reflectedSinger(p:vec2f,dir:vec3f,level:f32,grain:f32,px:f32,r:f32) -> vec3f {
  let xz = turn(dir.xz,f.stage.w);
  let across = vec2f(-xz.y,xz.x)/max(1e-5,length(xz));
  let range = dot(p,vec2f(-across.y,across.x));
  // At a shallow angle a single reflected point can be halfway across
  // the lake. Filter its normal toward the mean over the footprint.
  let height = mix(dir.y,level,0.614*smoothstep(1.2,7.5,range));
  let q = vec2f(dot(p,across),height*range);
  if (range< -0.86 || abs(q.x)>1.68 || q.y< -0.74 || q.y>3.65) { return vec3f(0.0); }
  let lift = 0.743*max(0.0,min(f.feet.y,f.ground.z)-0.105);
  var spin = vec2f(1.0,0.0);
  if (lift>0.0005) { spin = normalize(f.ground.yw-f.feet.xz); }
  var paws = vec3f(0.0);
  if (r<3.05) {
    let ray = vec3f(xz.x,dir.y,xz.y);
    let point = vec3f(p.x,0.0,p.y);
    let a = paw(point,ray,f.feet.xyz,spin,-1.0,grain);
    let b = paw(point,ray,f.ground.yzw,spin,1.0,grain);
    paws = (a+b)*(1.0-smoothstep(1.19,3.05,r));
  }
  if (range<=0.0) { return f.look.w*paws; }
  let blur = 0.043+0.008*range+0.39*px;
  let coat = plushLight(q,across,spin,height,lift,blur);
  let x = clamp(1.0-height,0.0,1.0);
  let shine = (0.058+0.537*x*x*x*x*x)*(1.0+0.91*grain);
  return f.look.w*(paws+coat*shine*smoothstep(0.0,0.46,range));
}

// Light coming from the halo also hits the low ripples. Intersect
// the reflected ray with the halo's plane at its actual distance.
fn reflection(p:vec3f,ray:vec3f,axis:vec3f) -> vec3f {
  let range = dot(vec3f(0.0,1.46,0.0)-p,axis)/max(0.055,dot(ray,axis));
  if (range<= -0.51) { return vec3f(0.0); }
  let point = p+ray*range-vec3f(0.0,1.46,0.0);
  let crest = length(point)-photonRadius();
  let shine = 0.58*exp2(-22.0*abs(crest))+0.16*exp2(-3.9*abs(crest));
  let tint = palette(point.x*0.64+0.52*f.passage.w);
  return tint*shine*(1.0+0.91*f.passage.y)*smoothstep(-0.51,0.11,range);
}

// Both feet land together after the spin. A single expanding wave
// carries that impulse out across the lake, curling the reflection.
fn swell(r:f32,grain:f32,px:f32) -> vec2f {
  if (f.drift.y<=0.0) { return vec2f(0.0); }
  let d = r-f.drift.x+0.092*grain;
  let width = 0.033+0.014*r+px;
  let front = exp2(-abs(d)/width);
  let wake = exp2(-abs(d+0.243)/width);
  let force = f.drift.y*(0.084/width)/(1.0+0.41*r);
  return force*vec2f(front-0.78*wake,front+0.32*wake);
}

// The last debris has spread into a shallow mirrored disk. A scuff
// from a foot sends out a small, damped travelling wave across it.
fn water(p:vec2f,ray:vec3f,axis:vec3f,phase:f32,px:f32) -> vec3f {
  let r = max(1e-6,length(p));
  let dir = p/r;
  let lod = clamp(log2(0.03+px*44.0),0.0,5.0);
  let grain = noise(vec3f(turn(dir,phase*2.0)*0.091,0.252*r),lod);
  let foam = noise(vec3f(0.196*turn(dir,phase)+0.075*grain.xy,1.817*r+0.16*grain.x),lod);
  let skin = exp2(clamp(4.7*grain.z+3.12*foam.w,-5.0,3.4));
  let q = turn(p,f.stage.w);
  let pixel = 0.56*px/max(0.058,abs(ray.y));
  let wave = swell(r,foam.y,pixel);
  var ripple = 0.0;
  var contact = 1.0;
  if (r<3.05) {
    let left = landing(q,f.feet.xyz,-1.0,fract(f.look.z+0.5),foam.y,pixel);
    let right = landing(q,f.ground.yzw,1.0,f.feet.w,foam.y,pixel);
    ripple = (left.y+right.y)*smoothstep(-0.62,0.0,f.look.z)*(1.0-smoothstep(2.5,3.05,r));
    contact = (1.0-0.955*min(1.0,left.x+right.x))*(1.0-0.84*exp2(-2.9*r*r));
  }
  let slope = (0.053*grain.xy+0.108*foam.wz)*(0.43+0.58*smoothstep(0.18,1.47,r));
  let surface = slope+0.17*wave.x*dir;
  let normal = normalize(vec3f(surface.x,1.0,surface.y));
  let bounce = reflect(ray,normal);
  let mirror = reflection(vec3f(p.x,0.0,p.y),bounce,axis);
  let high = exp2(-0.91*abs(r-1.45));
  let tint = palette(p.x+0.19*grain.y+0.31*f.passage.w);
  let glow = 0.048*high+0.13*exp2(-39.0*abs(r-1.38));
  let pool = mix(vec3f(0.36,0.084,0.159),tint,0.79)*(0.036+glow*(0.31+skin))*(1.0+f.passage.y);
  let wash = wave.y*(0.65*IVORY+1.33*tint)*(0.22+0.98*skin);
  let image = reflectedSinger(q,bounce,-ray.y,foam.x,px,r);
  let shadow = contact*(pool+mirror*(0.79+foam.y));
  let reflection = image*mix(0.34,0.94,contact);
  return shadow+reflection+wash+ripple*IVORY*(0.49+0.14*skin);
}

fn singularity(ray:vec3f) -> vec3f {
  let phase = TAU*f.look.z/32.0;
  let eye = -f.stage.xyz;
  let toCenter = vec3f(0.0,1.46,0.0)-eye;
  let distance = length(toCenter);
  let axis = toCenter/distance;
  // Opaque water hides the halo and its sky within the inner lake.
  // A ray above the horizon never reaches the ground.
  let px = distance*2.0*f.up.w/f.front.w;
  let path = eye.y/max(0.01,-ray.y);
  let point = eye.xz+ray.xz*path;
  let radius = select(19.0,length(point),ray.y < -0.01);
  var energy = vec3f(0.0);
  if (radius>3.1) {
    energy = stageSky(ray,axis,distance,phase,px);
  }
  if (radius<19.0) {
    let weight = 1.0-smoothstep(3.1,19.0,radius);
    energy = mix(energy,water(point,ray,axis,phase,px),weight);
  }
  return energy;
}

fn stageSky(ray:vec3f,axis:vec3f,distance:f32,phase:f32,px:f32) -> vec3f {
  let forward = dot(ray,axis);
  let right = normalize(cross(axis,vec3f(0.0,1.0,0.0)));
  let up = cross(right,axis);
  let p = vec2f(dot(ray,right),dot(ray,up))*distance/max(0.055,forward);
  let r = length(p);
  let cone = smoothstep(0.09,0.76,forward);
  let curve = min(1.73,photonRadius()*photonRadius()/max(0.091,r*distance))*cone;
  let bend = normalize(ray-axis*forward+vec3f(1e-6));
  let warped = normalize(ray-bend*curve);
  let shadow = (1.0-smoothstep(-0.07,0.057,r-photonRadius()))*cone;
  var energy = heavens(warped,phase)*(1.0-0.92*shadow);
  if (cone>0.0 && r<14.0) {
    energy += cone*halo(p,phase,px)*(1.0-smoothstep(7.1,14.0,r));
  }
  return energy;
}
