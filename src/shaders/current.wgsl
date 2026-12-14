// Radiance through the two wakes of the collapsed disk. The observer
// moves just off the centerline. Sample in radius, converting to the
// distance along each ray so near and far folds move in parallax.
fn currents(d:vec3f,t:f32) -> vec3f {
  let u = t-2.6;
  // The bend and the two wave fronts stay on their musical cues.
  // Between them we race through fresh material at flight speed.
  let cue = u*(0.56+0.198*u);
  let travel = cue+2.72*(f.entry.w-5.0-t);
  let radial = max(length(d.xy),1e-5);
  let axis = d.xy/radial;
  let pixel = 2.0*f.up.w/f.front.w;
  // Cross the channel once. The near and far wakes open around
  // the same light while fresh material continues at full speed.
  let shift = vec2f(0.34*sin(0.037*travel-0.87),0.28*cos(0.059*travel));
  let chord = dot(shift,axis);
  // The fine field travels about 0.012 texture lengths in one
  // exposure. Use the same physical texel pitch on both volumes.
  let fineLod = select(0.0,1.0,textureDimensions(vapor).x>96u);
  let crescent = smoothstep(3.4,8.8,t);
  let dawn = smoothstep(7.7,9.9,t);
  // As the pilot leans into the two wakes, turn the far side toward
  // the opposite bank first. Keep the near-field dust in world space.
  let bend = smoothstep(6.45,9.4,t);
  let sweep = bend*(1.0-smoothstep(0.37,0.95,abs(d.z)));
  let core = 0.014+0.15*dawn;
  let fire = 0.197+0.36*dawn;
  let pearly = vec3f(0.92,0.88,0.97)*core;
  let golden = vec3f(1.0,0.91,0.77)*(2.87*fire);
  var col = vec3f(0.0);
  var through = 1.0;
  for (var i=1;i<=7;i++) {
    let j = 1.125*f32(i);
    let r = 0.83+0.104*j+0.038*j*j;
    let path = (sqrt(chord*chord+r*r-dot(shift,shift))-chord)/radial;
    if (path>=41.0) { break; }
    let z = path*d.z;
    let world = travel+z;
    let p = shift+path*d.xy;
    let front = cue+z;
    let azimuth = 0.48*sin(0.213*world+0.062*r)+0.094*r-0.337
                  - bend*(4.15*smoothstep(7.6,21.5,front)+0.21*cos(0.82*world-0.44*r));
    let n = turn(p/r,azimuth);
    let q = vec3f(p*0.211,world*0.033);
    let spread = pixel*path/radial;
    let lod = clamp(log2(0.54+spread*15.0),0.0,5.0);
    let cloud = noise(q,0.0);
    let edge = n.y-0.19*sin(0.47*world+0.4*r)+(0.61+0.51*bend)*cloud.x;
    let knot = vec3f(p.x*0.26,edge*0.5,0.121*world);
    // As the two arms swap sides, the bright filaments near the
    // wave front cross the lens faster than the surrounding haze.
    let threads = noise(knot+0.118*cloud.zyx,max(lod,0.67*dawn*fineLod+0.86*sweep));
    let fine = noise(vec3f(1.18*p,0.53*world)+0.138*cloud.yzx,fineLod+0.32*sweep)/(1.0+27.0*spread);
    let crest = edge+0.35*threads.z+0.067*fine.x;
    let veil = exp2(-8.73*edge*edge);
    let skin = exp2(-49.0*crest*crest);
    // Integrate the thin white-hot edge over the flight shutter.
    // Preserve the area under its Gaussian as the eye rushes by.
    let glare = 0.55*exp2(-179.08*(crest+0.086)*(crest+0.086));
    let fuel = 7.61*cloud.y+5.9*threads.y+4.63*fine.z+1.07*fine.w;
    let body = exp2(clamp(fuel,-9.0,5.0));
    let dust = exp2(clamp(9.3*cloud.z+5.79*threads.x+4.11*fine.y,-8.0,4.1));
    let wave = exp2(-0.206*abs(front-14.56))*(0.92+0.21*cos(0.47*world));
    let heat = clamp(0.47+0.86*cloud.w+0.74*threads.w+0.68*fine.x+0.026*fuel,0.0,1.0);
    let copper = mix(vec3f(0.77,0.044,0.012),vec3f(1.0,0.435,0.088),heat);
    let dawnBlue = mix(vec3f(0.128,0.078,0.61),vec3f(0.025,0.536,0.938),heat);
    let dye = mix(copper,dawnBlue,smoothstep(-0.45,0.59,n.x+0.48*cloud.z));
    let rebound = exp2(-204.0*(crest-0.169)*(crest-0.169));
    let glow = skin*(1.0-core)+glare*(2.87*(1.0-fire))+0.53*rebound;
    let weight = veil*(0.0034+0.008*body)+0.221*body*glow;
    let shine = skin*pearly+glare*golden;
    let emit = (weight*dye+0.221*body*shine)*(0.18+1.82*wave);
    let gate = smoothstep(0.0,2.4,j)*(1.0-smoothstep(5.0,9.0,j));
    let visibility = gate*(1.0-smoothstep(11.0,41.0,path));
    let optical = visibility*veil*(1.15*dust+0.042*body);
    col += through*emit*visibility/(1.0+0.28*optical);
    through *= exp2(-optical);
  }
  let wind = noise(vec3f(axis*0.28,0.021*travel),0.0);
  let blue = mix(vec3f(0.73,0.24,0.074),vec3f(0.049,0.29,0.67),0.5+(0.5-bend)*axis.x);
  let rays = exp2(-6.3*abs(axis.y+0.69*wind.y)+5.3*wind.x);
  let haze = (0.038+0.46*rays)*blue*exp2(-4.71*radial);
  let sky = 0.39+0.61*smoothstep(-0.71,0.99,d.z);
  return sky*(col*(0.17+1.56*crescent)+through*haze);
}

// Between suspended caustics. Sheet normals fan out, so turning the
// camera reveals the side and back of the folds. Filter the hem and
// the narrow shafts separately as they disappear into the distance.
fn ribbons(d:vec3f,t:f32) -> vec3f {
  let u = t-9.3;
  // Stretch the corridor, keeping the curtains close enough to
  // skim both hems. The outer folds slowly fan open into the vault.
  let cue = u*(1.53+u*(0.108-0.013*u));
  let age = f.entry.w-40.0;
  let travel = 1.81*age+0.68*sin(0.37*age);
  // Filter each curtain over the distance it sweeps during a frame.
  // The last fold passes close to the eye as the vault comes into view.
  let shutter = 0.0082*(1.81+0.2516*cos(0.37*age));
  let drift = vec2f(0.46,0.89);
  let rate = vec2f(0.066,0.106);
  let phase = travel*rate+vec2f(-0.4,1.34);
  let velocity = drift*rate*cos(phase);
  // Skim the cold lip, drop below the curtains, then climb alongside
  // the opposite hem before the first stone return comes into view.
  let bank = -0.76+2.2*smoothstep(9.7,14.58,t)-0.83*smoothstep(14.6,17.16,t);
  let dir = turn(d.xy,bank);
  let eye = drift*sin(phase);
  let pitch = select(0.0,1.0,textureDimensions(vapor).x>96u);
  let pixel = 2.0*f.up.w/f.front.w;
  var col = vec3f(0.0);
  var trans = 1.0;
  for (var i=0;i<4;i++) {
    let l = f32(i);
    // Fixed folds in space. Inclining each outer pair along the path
    // reveals the next layer through the opening between the first.
    let axis = vec2f(vec4f(1.0,0.928477,0.743294,0.447214)[i],
                     vec4f(0.0,0.371391,-0.668965,0.894427)[i]);
    let slope = vec4f(0.0,0.047,-0.121,0.21)[i];
    let across = dot(axis,dir)+slope*d.z;
    let offset = dot(axis,eye)+slope*(cue-6.0);
    let side = select(-1.0,1.0,across>0.0);
    let radius = 0.91+0.73*l+0.09*l*l;
    let width = max(abs(across),0.0001);
    let dist = (radius-side*offset)/width;
    if (dist>=68.0) { continue; }
    let world = travel+d.z*dist;
    let x = side*radius;
    let y = dot(vec2f(-axis.y,axis.x),eye+dist*dir);
    let uv = vec3f(x*0.079,y*0.019,world*0.031);
    let curl = noise(uv,0.0);
    let u0 = 0.42*world+0.64*x;
    let wave = sin(u0+0.83*cos(0.39*world-0.34*x))+0.66*cos(0.23*world+2.98*x);
    let ridge = (0.71+0.29*radius)*wave+side*0.33;
    // Lateral motion changes both the height of the hit and how
    // quickly it sweeps along the folds, especially at grazing angles.
    let slide = -side*dot(axis,velocity)/width;
    let swept = vec2f(1.0+d.z*slide,dot(vec2f(-axis.y,axis.x),velocity+dir*slide));
    let exposure = shutter*min(7.0,length(swept));
    let px = (pixel*dist+0.11*exposure)/width;
    let lod = clamp(log2(0.53+px*14.6+exposure*17.11),0.0,5.0);
    // Far below the hem even the broadest filtered line is dark.
    // Include the shutter width in this bound for grazing views.
    if (y-ridge<(-3.64-6.31*px)*sqrt(radius)) { continue; }
    let twist = 0.067*sin(0.97*y+u0)+0.127*curl.z;
    // The fine field travels twice as far per second as the cords.
    // Limit both by distance travelled, even right beside the eye.
    let cords = noise(vec3f(x*0.13,0.019*y,world*0.164+twist),max(lod,0.69*pitch));
    let fibers = 0.346*world+1.77*twist+0.021*curl.x;
    let lace = noise(vec3f(x*0.19,fibers,0.052*y+0.039*curl.x),max(lod,pitch))/(1.0+px*30.0+13.0*exposure);
    let h = (y-ridge+0.31*curl.y)/sqrt(radius);
    let edge = h+0.066*cords.x+0.018*lace.y;
    let corona = exp2(-0.48*abs(h)-9.1*max(0.0,-h));
    let fuel = 5.1*curl.x+8.27*cords.y+9.54*lace.x+5.93*lace.w;
    let power = exp2(clamp(fuel,-6.1,3.7));
    let fall = (1.0-smoothstep(16.0,68.0,dist))*exp2(-0.41*l);
    let spray = exp2(-8.73*abs(edge));
    let inverseRim = 1.0/(0.0023+px*0.45+0.694*exposure);
    let streak = exp2(-abs(edge)*inverseRim);
    let after = exp2(-abs(h+0.143+0.056*lace.y+0.093*cords.z)*inverseRim);
    let profile = (0.011*streak+0.004*after)*inverseRim+0.14*spray;
    let distant = smoothstep(2.0,19.0,cue+d.z*dist);
    let rose = mix(vec3f(1.0,0.19,0.029),vec3f(0.129,0.067,0.64),distant);
    let teal = mix(vec3f(0.023,0.19,0.72),vec3f(0.046,0.63,0.89),distant);
    let sky = mix(rose,teal,0.5+0.25*side+0.22*sin(x+0.21*world));
    let cool = vec3f(0.22,0.78,1.0);
    let warm = vec3f(1.0,0.368,0.132);
    let tint = mix(warm,cool,smoothstep(-0.43,0.76,side+curl.y+0.42*cords.z));
    // The fine filaments bend with the same eddies as the broad folds.
    // Filter their spacing by both projected size and motion.
    let slopePhase = world+0.28*sin(0.96*world+0.45*y)+0.156*sin(1.98*world-1.46*y)+0.89*twist;
    let thread = abs(fract(15.6*slopePhase+0.5)-0.5);
    let blur = 0.022+16.8*px+12.15*exposure;
    let spike = exp2(-thread/blur)/(blur+1.41*px);
    let glimmer = (0.352+0.61*lace.w)*spike;
    let film = exp2(-3.7*abs(h-0.11));
    // Each filament carries 37% scattered light from the sky.
    // Accumulate both weights before applying their spectra.
    let filament = corona*glimmer*(0.022+0.152*power);
    let backlight = corona*(0.006+0.141*power)+0.081*film+0.37*filament;
    let line = profile*(0.052+0.67*power)+0.63*filament;
    col += trans*fall*(sky*backlight+tint*line);
    trans *= exp2(-fall*(1.73*corona*power+2.32*film));
  }
  let flare = exp2(-7.8*abs(d.y)-1.88*abs(d.x));
  return (0.27+0.73*smoothstep(-0.92,0.68,d.z))*(col+vec3f(0.023,0.049,0.16)*flare);
}
