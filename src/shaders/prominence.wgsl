// Nearby bundles of hot gas follow curved flux tubes. The vertical
// solver supplies their excitation. The geometry below is a local model
// for unresolved strands, not field lines traced through a vector grid.
struct Camera {
  eye: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  look: vec4f,
  flight: vec4f,
  drivesA: vec4f,
  drivesB: vec4f,
  optics: vec4f,
}
@group(0) @binding(0) var<uniform> f: Camera;
@group(0) @binding(3) var nearGas: texture_2d<f32>;
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
@group(0) @binding(7) var fluid: texture_2d<f32>;
fn transport(uv:vec3f) -> vec4f { return vec4f(0.0); }
const TAU = 6.28318530718;
// Strip and instance layout shared with render/flow.ts.
const SEGMENTS = 48u;
const KNOTS = 4u;

struct Strand {
  @builtin(position) clip: vec4f,
  @location(0) params: vec4f,
  @location(1) light: vec3f,
}

fn random(seed: vec3f) -> vec3f {
  var p = fract(seed*vec3f(0.1031,0.1030,0.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}

fn project(dir:vec3f) -> vec3f {
  return vec3f(dot(dir,f.right.xyz),dot(dir,f.up.xyz),dot(dir,f.front.xyz));
}

@vertex fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Strand {
  let kill = Strand(vec4f(-2.0,0.0,0.0,1.0),vec4f(0.0),vec3f(0.0));
  let time = f.flight.w;
  let rEye = length(f.eye.xyz);
  let azimuth = atan2(f.eye.x,f.eye.z);
  let group = instance%288u;
  let indexInGroup = instance/288u;
  // One strip per strand. The next draw starts at the following
  // vertex and uses four corners for each entrained knot of plasma.
  let knot = vertex>=2u*(SEGMENTS+1u);
  let strand = select(indexInGroup,indexInGroup/KNOTS,knot);
  let band = f32(group/18u);
  // Follow 18 of 64 sectors spanning the observer. The -9/+9 handoff
  // is outside the visible radius. Hash wrapped indices, never eye space.
  let r0 = 3.4*exp(0.085*band);
  let spin = time*2.81/(r0*sqrt(r0));
  let index = floor(64.0*(azimuth-spin)/TAU)+f32(group%18u)-8.0;
  let sector = index-64.0*floor(index/64.0);
  let key = vec3f(sector,band,17.0);
  let seed = random(key);
  let lifetime = 2.1+2.4*seed.y;
  let phase = time/lifetime+seed.z;
  let age = fract(phase);
  let parcel = random(key+vec3f(0.0,0.0,floor(phase)));
  let r = r0*(1.0+0.043*(parcel.y-0.5));
  let omega = 2.81/(r*sqrt(r));
  let driftRate = omega-2.81/(r0*sqrt(r0));
  let angle = spin+TAU*(index+parcel.x)/64.0+age*lifetime*driftRate;
  let radial = vec2f(sin(angle),cos(angle));
  let tangent = vec2f(radial.y,-radial.x);
  let center = radial*r;
  let range = distance(center,f.eye.xz)/r;
  if (range>0.65 || range<0.046 || age<0.02 || age>0.97) {return kill;}

  let side = select(-1.0,1.0,f.eye.y>=0.0);
  let uv = vec2f(angle/TAU,log(r/2.44)/1.89);
  let state = textureSampleLevel(fluid,linearRepeat,uv,0.0)*2.0-vec4f(1.0);
  let air = transport(vec3f(uv,0.5+0.065*side));
  let energy = state.w+0.41*state.z+0.68*air.y+abs(air.w)+2.3*side*air.z;
  let excitation = smoothstep(-0.04,0.53,energy+0.38*parcel.z);
  let envelope = smoothstep(0.02,0.30,age)*(1.0-smoothstep(0.44,0.97,age));
  let fade = smoothstep(0.046,0.135,range)*(1.0-smoothstep(0.42,0.65,range))
           * (1.0-smoothstep(0.062,0.132,abs(f.eye.y)/rEye));
  let power = excitation*envelope*fade*smoothstep(0.001,0.010,abs(f.eye.y)/rEye)
            * (1.0-smoothstep(13.2,16.0,rEye));
  if (power<0.003) {return kill;}

  let ray = random(vec3f(sector+19.0,band+4.0,f32(strand)+0.71));
  let fleck = vec3f(0.37,0.88,0.77)*f32(indexInGroup%KNOTS);
  let spark = random(ray*vec3f(659.0,433.0,391.0)+fleck);
  let cycle = fract(spark.x+age*(1.28+0.87*spark.y));
  let u = select(f32(vertex/2u)/f32(SEGMENTS),cycle,knot);
  let x = 2.0*u-1.0;
  let top = 1.0-x*x;
  let spread = ray-vec3f(0.5);
  // Keep some lower currents at the foot of each arch. The knots
  // travel along their parent strand, independent of camera mode.
  let raised = smoothstep(0.17,0.55,seed.x);
  let arch = raised*select(0.33,1.0,strand%3u!=2u);
  let size = 0.56+0.44*parcel.z;
  let span = mix((0.037+0.035*parcel.x)*size*(1.0+0.52*spread.x),
                 (0.037+0.066*seed.z)*(1.0+0.11*spread.x),arch);
  let lift = mix((0.010+0.041*age)*size*(1.0+0.83*spread.z),
                 (0.017+0.047*parcel.z+0.054*age)*(1.0+0.12*spread.z),arch);
  let lean = (0.043+0.086*arch)*(parcel.y-0.5);
  let drift = mix((0.032+0.042*ray.z)*age+0.019*spread.y,
                  (0.009+0.092*age+0.041*seed.y)+0.011*spread.y,arch);
  let torque = 0.018*spread.x+arch*0.066*(seed.z-0.5);
  let turn = 3.6+1.13*arch;
  let amplitude = 0.0022+0.0072*arch;
  let twist = turn*x+TAU*(seed.x-0.78*age)+(0.87+0.43*arch)*spread.z;
  let freq = 6.1+1.37*seed.y;
  let ripples = freq*x - 8.4*age + 5.65*seed.z + 0.83*spread.x;
  let ripple = arch*0.0036*sin(ripples);
  let curl = ripple+amplitude*sin(twist);
  let radialOffset = lean*x+0.011*spread.z+top*(torque+curl);
  let shear = -1.5*omega*age*lifetime;
  let fold = arch*0.074*(seed.y+0.08);
  let along = x*span+shear*radialOffset+top*(drift+fold*x);
  let altitude = 0.013+top*(lift+curl);
  let plume = select(vec3f(0.0),vec3f(0.007,0.004,0.013)*(spark-vec3f(0.5,0.44,0.5)),knot);

  let horizontal = center+r*((along+plume.z)*tangent+radial*(radialOffset+plume.x));
  let point = vec3f(horizontal.x,side*(altitude+plume.y)*r,horizontal.y);
  let axis = f.eye.xyz/rEye;
  let delta = point-f.eye.xyz;
  let normal = dot(delta,axis)*axis;
  let transverse = delta-normal;
  let bend = 0.75*dot(transverse,transverse)/(rEye*rEye);
  let q = project(normal+transverse*sqrt(1.0-1.0/rEye)+bend*axis);
  // Differentiate the whole bend to preserve ribbon width even
  // on foreshortened loops and at the crest of the wave.
  let rippleSlope = arch*0.0036*freq*cos(ripples);
  let dh = -2.0*x*curl+top*(rippleSlope+amplitude*turn*cos(twist));
  let dr = lean-2.0*x*torque+dh;
  let slope = tangent*(span-2.0*x*drift+shear*dr+fold*(1.0-3.0*x*x))+radial*dr;
  let direction = project(vec3f(slope.x,(dh-2.0*x*lift)*side,slope.y));
  let screen = q.xy/f.up.w;
  let d = direction.xy*q.z-q.xy*direction.z;
  let across = vec2f(-d.y,d.x)*inverseSqrt(max(1e-12,dot(d,d)));
  let edge = f32(vertex&1u)*2.0-1.0;
  let widthScale = mix(0.0018+0.0045*ray.y*ray.y,0.00248+0.0063*ray.y,arch);
  let width = max(widthScale*size*r,9.0*f.up.w*q.z/f.front.w);
  var xy = screen+edge*across*width/f.up.w;
  let coords = vec2f(edge,2.0*f32((vertex&3u)/2u)-1.0);
  if (knot) {
    let orbit = project(vec3f(tangent.x,0.061*spread.z,tangent.y));
    // Combine travel along the tube with its orbital motion.
    let motion = orbit*omega + direction*((2.56+1.74*spark.y)/lifetime);
    let dir = motion.xy*q.z-q.xy*motion.z;
    let vx = dir*inverseSqrt(max(1e-12,dot(dir,dir)));
    let vy = vec2f(-vx.y,vx.x);
    let pixel = 2.0*q.z/f.front.w;
    let radius = max(pixel*1.38,0.000082*(1.0+0.37*spark.x)*r/f.up.w);
    let sweep = 0.0035*r*length(dir)/(max(q.z,0.001)*f.up.w);
    let lengthwise = radius+clamp(sweep,radius,8.4*radius);
    xy = screen+vx*coords.x*lengthwise+vy*coords.y*radius;
  }
  let clip = vec4f(xy.x/f.right.w,xy.y,q.z*0.5,q.z);
  let facing = smoothstep(0.007,0.025,length(d)/max(0.001,q.z));
  let visibility = facing*smoothstep(0.013,0.029,altitude)*smoothstep(0.099,0.19,q.z/r);
  let taper = exp2(-mix(82.0,9.0,arch)*max(altitude-0.023,0.0));
  // Estimate the remaining path beyond the near integral. Avoid
  // absorbing light in the gas behind the strand.
  let mid = point+f.eye.xyz;
  let h = abs(mid.y)/max(length(mid.xz),0.1);
  let depth = max(0.0,length(delta)-0.068*rEye)*exp2(-1.32*h*h/(0.018*0.018));
  let transmission = power*exp2(-2.8*depth)*f.look.z;
  let wave = 0.53+0.459*sin(14.8*x+6.1*ray.z-15.2*age+1.41*cos(twist));
  let shine = mix(1.0,1.45*wave*smoothstep(0.18,0.31,q.z/r),arch);
  let intensity = shine*transmission*visibility*taper*(0.24+ray.x*ray.x);
  if (knot) {
    let glow = smoothstep(0.010,0.025,altitude+plume.y)*top*smoothstep(0.064,0.112,q.z/r);
    let hot = spark.z*spark.z*spark.z;
    let value = transmission*glow*(0.07+20.2*hot)*(0.21+0.88*wave);
    return Strand(clip,vec4f(coords,-1.0,0.0),mix(vec3f(1.0,0.323,0.15),vec3f(0.99,0.89,0.86),spark.z)*value);
  }
  let tint = mix(vec3f(1.0,0.23,0.055),vec3f(1.0,0.78,0.43),excitation*ray.z);
  return Strand(clip,vec4f(edge,u,age,ray.x+seed.y),mix(tint,vec3f(1.0,0.653,0.552),arch)*intensity);
}

@fragment fn fs(s:Strand) -> @location(0) vec4f {
  // The nearest bright arc is beyond the hull. Its light must pass
  // through the same gas, even when no spacecraft is in view.
  let pixel = s.clip.xy/vec2f(f.right.w*f.front.w,f.front.w);
  let edgeUV = 0.5/vec2f(textureDimensions(nearGas));
  let coord = clamp(pixel,edgeUV,vec2f(1.0)-edgeUV);
  let light = s.light*textureSampleLevel(nearGas,linearRepeat,coord,0.0).a;
  let width = min(1.0,fwidth(s.params.x));
  let gradient = fwidth(s.params.y);
  if (s.params.z<0.0) {
    let intensity = exp2(-7.4*s.params.x*s.params.x-15.1*s.params.y*s.params.y);
    return vec4f(light*intensity,0.0);
  }
  let t = s.params.y;
  let phase = s.params.w;
  let age = s.params.z;
  let w = s.params.x;
  let uv = vec3f(phase+0.674*t-0.20*age,0.076*w,phase+0.11*age);
  // Match the turbulence bandwidth to the projected width. Preserve
  // subpixel energy without letting the narrow cores break into dots.
  let lod = log2(max(1.0,max(0.042*width,0.58*gradient)*f32(textureDimensions(vapor).x)));
  let flow = textureSampleLevel(vapor,linearRepeat,uv,lod)-vec4f(0.5);
  let sub = textureSampleLevel(vapor,linearRepeat,4.3*uv+0.094*flow.yzx,lod+0.55)-vec4f(0.5);
  let edge = w+1.46*flow.y+0.26*sub.z;
  let d = edge*edge;
  let heat = (11.9*flow.x+6.9*sub.y+3.8*sub.w)*1.11;
  let strength = 1.13*exp2(clamp(heat-1.2,-9.0,5.0))*(1.0-smoothstep(0.57,1.0,abs(w)));
  let aa = inverseSqrt(1.0+65.0*width*width);
  let falloff = 0.45*aa*exp2(-109.0*aa*aa*d)+0.16*exp2(-7.4*d);
  let knots = smoothstep(0.12,0.51,sub.w+0.41*flow.w);
  return vec4f(light*falloff*strength*(1.0+3.2*knots),0.0);
}
