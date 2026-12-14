// Each rotating section of the vault is a pair of massive slabs. The
// open interval down the middle is always wider than the path of the
// camera. A ray can hit the entry face, the inner wall, or neither.
fn seam(distance:f32, width:f32, pixel:f32) -> f32 {
  let spread = max(pixel,width);
  return exp2(-abs(distance)/spread)*(width/spread);
}

fn inlay(uv:vec2f, side:f32, ray:vec2f, id:f32, t:f32, px:f32, flash:vec3f) -> vec3f {
  // Unwrap the front and the return together. Coordinate zero is the
  // corner. The central hot line lights both sides of the bevel.
  let x = uv.x;
  let y = uv.y;
  let position = 1.27*y+0.137*id;
  let tile = floor(position+0.5);
  let width = abs(fract(position+0.5)-0.5);
  // The bright inlay sweeps past in a fraction of a frame. Project
  // its travel across the front face and along the inner wall.
  let lineSpread = px+0.0127*f.passage.y*(0.74*side+0.26+0.52*abs(ray.x));
  let stripe = abs(fract(5.0*position+0.5)-0.5);
  let fade = 1.0-smoothstep(0.41-px,0.5,width);
  let phase = 0.5+0.5*fade*cos(2.61*tile+1.63*id);
  let cut = smoothstep(0.473-px,0.489+px,width);
  let grooved = 1.0-0.54*seam(stripe,0.027,3.8*px);
  let opening = 0.046+0.085*phase;
  let plate = smoothstep(opening-px,opening+px+0.012,abs(x));
  // The last cold pulse overtakes us and returns as dawn. Its
  // reflection reaches the near edge just as the passage opens.
  let advance = 1.36*(f.entry.w-80.0);
  let station = id-f.passage.x+0.89*abs(0.47*y+0.93*x);
  let blue = exp2(-1.3*abs(station-advance));
  let goldRay = exp2(-0.985*abs(2.31*(100.0-f.entry.w)-station));
  let path = 0.15+0.84*smoothstep(-0.3,0.96,cos(0.53*id-0.72*t+0.76*y));
  let bevel = seam(x,0.013,lineSpread);
  let light = seam(x+0.004,0.0032,lineSpread);
  let fine = seam(abs(x)-0.036,0.0018,lineSpread);
  let frame = seam(abs(x)-opening,0.003,lineSpread);
  let panel = seam(width-0.46,0.0032,1.27*lineSpread);
  let glint = seam(y-0.79*sin(1.37*id+0.51*t),0.105,px);
  let litPanel = fade*smoothstep(0.3,0.81,sin(2.7*tile+id*0.84-0.51*t));
  let slot = seam(abs(x)-opening-0.066,0.041,px);
  let stripes = litPanel*seam(stripe,0.051,6.35*lineSpread)*slot;
  let switches = litPanel*plate*slot*grooved;
  let segment = abs(fract((position+0.33*id)*2.0+0.5)-0.5);
  let joint = seam(segment,0.0039,px*2.54)*seam(abs(x)-0.047,0.053,px);

  // Specular reflection of the other bank in the smoked faces.
  let sky = noise(vec3f(0.083*x,0.138*y,0.102*id),1.5);
  let scar = noise(vec3f(0.9*x+0.049*sky.y,0.907*y,id*0.4),clamp(log2(max(1.0,px*74.0)),0.0,5.0));
  let shine = exp2(1.67*sky.x+3.43*scar.y);
  let arc = ray.x+0.23*ray.y+0.14*x+0.095*y+0.036*sky.z+0.011*scar.w;
  let glass = arc-0.64*sin(id*0.27+t*0.48);
  let image = seam(glass,0.047,px)+0.4*seam(glass-0.13,0.012,px);
  let bounce = 0.006+0.52*image+0.038*exp2(-1.32*abs(glass));
  // A shaft travels behind each length of dark glass. Its reflection
  // spreads across the return at the corners of the adjacent banks.
  let j = 0.21*id+0.63*t+0.37*y;
  let beam = 0.053+1.13*pow(0.5+0.5*sin(j),5.0);
  let veins = noise(vec3f(0.13*y,0.467*x+0.026*sky.w,0.02*id-0.014*t),clamp(log2(0.82+px*18.0),0.0,4.0));
  let lightWell = exp2(clamp(6.3*veins.w+5.12*scar.x+4.5*sky.z,-6.0,3.0));
  let ghost = (0.11*image+0.071*plate*exp2(-3.8*abs(x)))*lightWell;
  let mirrored = seam(abs(glass)+0.021*veins.y-0.26,0.0041,0.37*px);
  let rim = seam(abs(x)-0.064,0.006,lineSpread);
  let glare = 0.0016+0.018*exp2(-14.0*abs(x))+0.186*bevel;
  let edge = (5.8*light+2.05*fine+0.59*frame+0.981*rim)*path;
  let luster = 1.53*panel*plate+2.43*stripes+10.2*glint*bevel;
  let spark = 0.056*switches+1.92*joint+0.071*mirrored+ghost;
  // The entrance picks up the warm reflection of the passing hem.
  let amber = 2.31*(1.0-smoothstep(4.0,5.0,id));
  let bright = 0.5+0.5*sin(0.85*id+0.39*t+0.23*y-amber);
  let gold = vec3f(1.0,0.379,0.061);
  let ice = vec3f(0.063,0.456,1.0);
  let tint = mix(gold,ice,smoothstep(0.32,0.72,bright));
  let stone = mix(vec3f(0.005,0.016,0.039),vec3f(0.054,0.016,0.011),bright);
  let dark = (0.34+0.66*side)*(1.0-0.72*cut)*(0.5+0.75*phase)*shine;
  let reflected = stone*(0.52+bounce)+mix(ice,gold,bright)*(0.086*bounce);
  let mirror = 0.047+0.3*plate*grooved+0.116*shine;
  let casing = reflected*(0.136+0.96*plate*grooved)*dark+side*flash*(0.46+0.53*dark)*mirror;
  let reflection = goldRay*vec3f(1.0,0.284,0.052)+blue*vec3f(0.064,0.53,1.0);
  let lines = (tint+2.84*reflection)*(glare+edge+luster+spark)*(0.34+0.43*shine)*(0.66+beam);
  let caustic = 0.83*pow(max(0.0,1.0-abs(glass)*3.1),3.0);
  let glinting = reflection*lightWell*(0.013*plate+0.174*caustic+1.28*bevel);
  let spill = (light*path*4.63+0.67*joint+1.85*glint*bevel)*beam;
  return casing+lines+glinting+vec3f(1.0,0.88,0.62)*spill;
}

// Mirror the distant solar gate in the return of the slab. The paired
// arcs are concentric in space. Their reflections spread apart as the
// observer rises and the banks rotate, still tied to a single light.
fn specular(d:vec3f,n:vec2f,aperture:f32,eye:vec2f,travel:f32,t:f32,pixel:f32) -> vec3f {
  let centre = 2.0*aperture*sign(dot(n,d.xy))*n-eye;
  let reach = 0.2*(83.5-travel);
  let offset = d.xy-d.z*centre/reach;
  let radius = length(offset);
  let width = max(0.0034,pixel*1.46);
  let p = turn(offset,0.218*t);
  let orbit = length(vec2f(p.x*0.68,p.y));
  let arc = seam(radius-0.091,0.0031,width)+0.57*seam(orbit-0.123,0.0024,width);
  let glint = seam(orbit-0.083,0.01,width)*exp2(-14.9*abs(p.y));
  let ring = 0.086*exp2(-19.0*abs(radius-0.091));
  let ember = 0.00134/(0.00029+radius*radius)+0.158*exp2(-99.0*abs(offset.y)-6.1*abs(offset.x));
  let light = vec3f(1.0,0.38,0.069)*(arc+1.62*glint+ring)+vec3f(1.0,0.718,0.479)*ember;
  return light*smoothstep(0.06,0.52,d.z);
}

fn vault(d:vec3f,t:f32) -> vec3f {
  let travel = f.passage.x;
  let speed = f.passage.y;
  let base = f.passage.z;
  let angle = f.passage.w;
  let drift = f.drift.xy;
  let dz = abs(d.z);
  let outer = length(d.xy);
  // On an end face one unit of travel moves the intersection by
  // d.xy / d.z. Limit the reach where the two silhouettes meet.
  let across = 0.012*max(0.0,outer/max(0.213,dz)-1.31);
  let signZ = select(-1.0,1.0,d.z>=0.0);
  let pixel = 2.0*f.up.w/f.front.w;
  let ramp = smoothstep(16.0,24.0,t);
  let grazing = 1.0-smoothstep(0.0,0.032+pixel,dz);
  let width = smoothstep(21.8,24.28,t)*(1.0-smoothstep(26.9,29.4,t));
  var col = vec3f(0.0);
  var through = 1.0;
  for (var i=0; i<16; i++) {
    let id = base+signZ*f32(i);
    let z = signZ*(id-travel);
    if (z>16.0*dz+0.5 || through<0.018) { break; }
    let bank = f.banks[15+select(-i,i,d.z>=0.0)];
    let axis = bank.xy;
    let aperture = bank.z;
    let halfDepth = bank.w;
    let tangent = vec2f(-axis.y,axis.x);
    let vx = dot(axis,d.xy);
    let vy = dot(tangent,d.xy);
    let dx = abs(vx);
    let x = aperture-sign(vx)*dot(axis,drift);
    let intercept = dx*(z+halfDepth)-x*dz;
    let blur = (0.0116+0.225*across)*speed*dx+0.66*grazing*pixel*x+(0.005+0.009*width)*dz;
    let backWidth = pixel*length(vec2f(x,z+halfDepth))+blur;
    if (intercept < -backWidth) { continue; }
    // Looking exactly sideways, either face can be the last one
    // in the footprint. Integrate both silhouettes symmetrically.
    let frontWidth = pixel*length(vec2f(x,z-halfDepth))+blur;
    let entry = x*dz-dx*(z-halfDepth);
    let entrance = smoothstep(-frontWidth,frontWidth,entry);
    let exit = smoothstep(-backWidth,backWidth,intercept);
    let front = (z-halfDepth)/max(0.33*pixel,dz);
    let inner = x/max(1e-5,dx);
    let dist = inner+max(0.0,front-inner)*(1.0-grazing);
    if (dist>=16.0) { continue; }
    let cover = exit*mix(1.0,entrance,grazing)*(1.0-smoothstep(9.0,16.0,dist));
    let inside = mix(entrance,1.0,grazing);
    let u = dx*dist-x+abs(dz*dist-z)-halfDepth;
    let v = dot(drift,tangent)+dist*vy;
    let uv = vec2f(u,v);
    // Widen the narrow metal filaments by their swept footprint over
    // half an exposure. Preserve line energy as the observer speeds up.
    let footprint = 0.61*pixel*dist/max(0.10,mix(dz,dx,inside));
    let shutter = speed*(0.0076*(0.55+0.52*inside+min(1.51,0.12*dist))
      +across*(1.0-0.48*inside))+0.0091*width;
    // Both faces can reach a pixel near a sideways view. Include the
    // front when measuring motion too, even if the bank lies behind.
    let rear = 1.0-smoothstep(backWidth,2.1*backWidth,intercept);
    let frontEdge = 1.0-smoothstep(frontWidth,2.1*frontWidth,entry);
    let corner = max(rear,grazing*frontEdge);
    let px = sqrt(footprint*footprint+shutter*shutter*(1.0+2.3*corner));
    let flash = specular(d,axis,aperture,drift,travel,t,pixel);
    let surface = inlay(uv,inside,vec2f(vx,vy),id,t,px,flash);
    let fog = 1.0-exp2(-0.039*dist);
    let amber = vec3f(0.24,0.064,0.017);
    let blue = vec3f(0.011,0.052,0.19);
    let haze = mix(blue,amber,ramp)*fog*min(1.0,0.07*dist);
    col += through*cover*(surface*(1.0-0.69*fog)+haze);
    through *= 1.0-cover;
  }
  // Look through a gap into the far wall. A sliver of the beacon
  // remains visible along the vanishing line of the open corridor.
  let axis = d.xy/max(0.0001,outer);
  let edge = vec3f(turn(axis,angle)*0.61,0.097*(travel+5.1*d.z/max(0.13,outer)));
  let haze = noise(edge,0.0);
  let glow = exp2(clamp(7.5*haze.x+3.5*haze.z,-5.0,3.5));
  let tint = mix(vec3f(0.028,0.23,0.51),vec3f(0.94,0.28,0.016),ramp);
  let beyond = mix(vec3f(0.063),0.049*glow*tint,smoothstep(0.04,0.46,outer));
  return col+through*beyond;
}
