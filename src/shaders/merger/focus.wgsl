// A few seconds before entry, a new light finds a way through.
// Each image of it follows a different family of rays. The same
// petal can glow in blue and gold on opposite sides of a fold.
// Complex multiplication adds angular harmonics without an azimuth seam.
fn product(p:vec2f,q:vec2f) -> vec2f {
  return vec2f(p.x*q.x-p.y*q.y,p.x*q.y+p.y*q.x);
}

fn membrane(a:vec2f,rad:f32,t:f32,depth:f32,px:f32) -> vec3f {
  let scaled = rad*(3.8+1.34*depth);
  let theta = (0.41-0.336*depth)*t+0.839*depth+2.26/(0.61+scaled);
  let uv = turn(a,theta);
  let two = product(uv,uv);
  let three = product(two,uv);
  let five = product(three,two);
  let eight = product(five,three);
  let y = 2.0/(1.0+scaled*scaled);
  let q = vec3f(uv*scaled*y,1.0-y);
  let k = q.z;
  let age = t-14.2-0.81*depth;
  let mature = smoothstep(1.25,5.67,age);
  let g = 0.5+0.5*sin(0.78*t+depth);
  let tilt = 0.53*two.x+0.47*three.y;
  let fold = 0.71*five.x+0.42*eight.y;
  let warp = mix(tilt,fold,0.169+0.695*mature);
  let ridge = k+0.37*warp+0.316*three.x+0.32*five.y*g;
  let grid = f32(textureDimensions(vapor).x);
  let spread = min(0.5,0.004+px/(0.083+rad));
  let level = max(0.0,log2(0.38+1.32*spread*grid));
  let wind = noise(0.189*q+0.034*age,0.0);
  let gas = noise(0.927*q+0.117*wind.xzy-0.0263*t,max(0.0,level-0.95));
  let mist = noise(2.41*q+0.129*gas.yzx+0.11*age,level+0.2);
  let front = ridge+0.051*wind.x+0.023*gas.y;
  let vein = front-0.104-0.079*gas.z-0.151*wind.y+0.012*mist.w;
  let width = 0.009+1.23*spread;
  let wall = seam(front,0.017,width);
  let slash = seam(vein,0.0072,width);
  let light = seam(front+0.017,0.0043,width);
  let rib = seam(vein+0.128-0.036*mist.z,0.028,width);
  let haze = exp2(-8.34*abs(front));
  let mistGlow = exp2(-2.54*abs(front));
  let shimmer = exp2(clamp(6.7*wind.z+5.71*gas.x+4.05*mist.w-0.81,-4.7,2.8));
  let gold = vec3f(1.0,0.379,0.079);
  let violet = vec3f(0.214,0.077,1.0);
  let teal = vec3f(0.017,0.823,1.0);
  let tint = mix(violet,teal,smoothstep(-0.71,0.73,three.x));
  let amber = smoothstep(-0.78,0.54,uv.x+0.29*two.y-0.29*five.y);
  let shade = mix(tint,gold,amber);
  let edge = mix(shade,SNOW,0.21+0.34*wall);
  let caustics = 2.12*wall+2.68*slash+0.57*rib+6.3*light;
  let hot = edge*caustics*(0.316+1.184*shimmer);
  let fire = shade*(0.036*mistGlow+0.551*haze*shimmer);
  let shadows = exp2(-0.51*depth);
  let base = smoothstep(0.0,0.384,scaled)*(1.0-smoothstep(2.61,6.71,scaled));
  return (fire+hot)*shadows*base;
}

fn iris(tangent:vec3f,radial:vec3f,d:f32,t:f32,px:f32) -> vec3f {
  let horizontal = normalize(cross(radial,vec3f(0.0,1.0,0.0)));
  let vertical = cross(horizontal,radial);
  let pair = vec2f(dot(tangent,horizontal),dot(tangent,vertical));
  let outer = membrane(pair,d,t,0.0,px);
  let echo = membrane(pair,d,t,1.0,px);
  let inner = membrane(pair,d,t,2.0,px);
  let spot = smoothstep(13.17,15.51,t);
  let lamp = 0.00043/(0.000056+d*d);
  return (outer+echo+inner*spot+lamp*SNOW)*spot;
}

// Once the front has passed, its light winds around the remnant.
// The two folds sample a common luminous shell at different azimuths.
// Integrate caustics across the pixel and the sweep of the shutter.
fn caustic(p:vec3f,epoch:f32,px:f32,order:f32) -> vec3f {
  let angle = 0.491*epoch-1.622*order;
  let uv = vec3f(turn(p.xy,angle),p.z);
  let axis = 0.58*sin(0.71*epoch+order);
  let q = vec3f(uv.x,turn(uv.yz,axis));
  let grid = f32(textureDimensions(vapor).x);
  let level = clamp(log2(0.86+0.651*px*grid),0.0,6.0);
  let base = vec3f(q.x,0.315*q.y,q.z);
  let w = noise(base*0.219+vec3f(0.055*epoch,0.43,0.0),max(0.0,level-2.12));
  let n = noise(0.76*base+0.146*w.xzy-epoch*0.024,max(0.0,level-0.87));
  let g = noise(2.15*base+0.152*n.yxw+0.041*epoch,level);
  let lane = q.y+0.471*q.x*q.z-0.114+0.168*w.x+0.053*n.z;
  let bridge = lane-0.079+0.089*n.y+0.017*g.w;
  let width = 0.0041+0.81*px;
  let crest = seam(lane,0.016,width);
  let core = seam(lane+0.02*g.x,0.0053,width);
  let edge = seam(bridge,0.0074,width);
  let swath = exp2(-16.8*abs(lane-0.115*w.y));
  let mist = exp2(-5.8*abs(lane));
  let filament = exp2(clamp(7.34*w.z+5.838*n.x+4.84*g.y-0.34,-3.82,3.1));
  let cyan = smoothstep(-0.56,0.23,0.933*q.x-0.37*q.z+0.41*w.y+0.343*order);
  let color = mix(vec3f(1.0,0.168,0.035),vec3f(0.028,0.351,1.0),cyan);
  let rim = mix(vec3f(1.0,0.725,0.32),vec3f(0.119,0.944,1.0),cyan);
  let shape = (1.05+q.z)*(1.05+q.z);
  let heat = 0.25+0.58*filament;
  let gas = (0.036*mist+(0.296*swath+1.17*edge)*filament)*color;
  let beam = rim*(1.14*crest+2.73*core)*(0.71+0.53*heat);
  return (gas+beam)*(0.21+0.38*shape);
}

fn gravityRay(radial:vec3f,tangent:vec3f,c:f32,s:f32,a:f32) -> vec3f {
  let u = turn(vec2f(c,s),-a);
  return radial*u.x+tangent*u.y;
}

// The light is mapped by its impact parameter within the local
// celestial sphere. A stereographic radius stays finite through 90°,
// so the aperture passes the camera and shrinks into the rear view.
fn throat(eye:vec3f,d:vec3f,light:vec3f,stars:vec3f,t:f32,px:f32) -> vec3f {
  let distance = length(eye);
  let radial = -eye/distance;
  let c = dot(radial,d);
  let v = d-radial*c;
  let s = length(v);
  let tangent = v/max(s,1e-5);
  let size = 0.009+0.109*smoothstep(8.05,14.1,t)+0.421*smoothstep(13.38,22.58,t);
  let scale = distance/size;
  let metric = 2.0*scale/max(0.0001,1.0+c);
  // Use the complementary expression in the rear hemisphere
  // to avoid subtracting nearly equal cosines at the pole.
  let r = select(2.0*scale*(1.0-c)/max(s,1e-6),s*metric,c>0.0);
  let delta = r-1.0;
  let edge = abs(delta);
  let brush = sqrt(px*px*metric*metric+0.000074*r*r);
  let outside = smoothstep(-1.43*brush,0.53*brush,delta);
  let open = smoothstep(7.92,10.97,t);
  let complete = smoothstep(9.6,14.3,t);
  var escape = vec3f(0.0);
  if (outside>0.0) {
    let bend = 1.41*log(1.0+1.05/(0.019+edge));
    let slope = 1.48/((1.069+edge)*(0.019+edge));
    let span = min(0.51,0.71*brush*slope+px+0.0059+0.011*abs(sin(bend)));
    let first = gravityRay(radial,tangent,c,s,bend);
    let twist = gravityRay(radial,tangent,c,s,bend*0.686-0.223/(1.0+0.048*edge*edge));
    let primary = caustic(first,t,span,0.0);
    let secondary = caustic(twist,t,span,1.0);
    let dawn = smoothstep(9.44,13.78,t);
    escape = primary+secondary*(0.312+0.436*dawn);
  }
  let border = seam(delta,0.135,brush);
  let ring = seam(delta,0.016,brush);
  let core = seam(delta,0.0042,brush);
  let pulse = 0.44+0.56*pow(0.5+0.5*sin(0.93*t),4.0);
  let hue = smoothstep(-0.49,0.59,tangent.x+0.72*tangent.z);
  let tint = mix(vec3f(1.0,0.173,0.051),vec3f(0.031,0.592,1.0),hue);
  let haze = tint*border*(0.267+0.43*pulse);
  let cut = mix(tint,SNOW,0.688)*(1.89*ring+4.93*core);
  let glow = (cut+haze)*(0.81+0.72*sin(3.8*tangent.y+0.571*t));
  let flood = 1.0-smoothstep(2.8,13.4,r);
  let o = mix(light,stars,complete);
  let matter = o+escape*mix(flood,1.0,complete);
  var heart = vec3f(0.0013,0.0019,0.004);
  if (r<1.0 && t>13.17) {
    let foci = iris(tangent,radial,r,t,brush);
    heart += foci*(1.0-smoothstep(0.728,0.982,r));
  }
  let background = mix(heart,matter,outside);
  return mix(light,background+glow,open);
}
