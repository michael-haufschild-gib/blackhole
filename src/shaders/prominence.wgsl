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
@group(0) @binding(4) var linearRepeat: sampler;
@group(0) @binding(6) var vapor: texture_3d<f32>;
@group(0) @binding(7) var fluid: texture_2d<f32>;
fn transport(uv:vec3f) -> vec4f { return vec4f(0.0); }
const TAU = 6.28318530718;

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
  let strand = instance/288u;
  // One strip per strand. The next draw starts at the following
  // vertex and uses four corners for each entrained knot of plasma.
  let knot = vertex>=66u;
  let surf = f.flight.y;
  if (knot && surf>=0.98) {return kill;}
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
  let ray = random(vec3f(sector+19.0,band+4.0,f32(strand)+0.71));
  let r = r0*(1.0+0.043*(parcel.y-0.5));
  let driftRate = 2.81/(r*sqrt(r))-2.81/(r0*sqrt(r0));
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
  let excitation = smoothstep(0.01,0.46,energy+0.38*parcel.z);
  let envelope = smoothstep(0.02,0.30,age)*(1.0-smoothstep(0.44,0.97,age));
  let fade = smoothstep(0.046,0.135,range)*(1.0-smoothstep(0.42,0.65,range))
           * (1.0-smoothstep(0.062,0.132,abs(f.eye.y)/rEye));
  let power = excitation*envelope*fade*smoothstep(0.001,0.010,abs(f.eye.y)/rEye)
            * (1.0-smoothstep(13.2,16.0,rEye));
  if (power<0.003) {return kill;}

  let spark = random(ray*vec3f(659.0,433.0,391.0));
  let cycle = fract(ray.x+age*(1.6+spark.y));
  let u = select(f32(vertex/2u)/32.0,cycle,knot);
  let x = 2.0*u-1.0;
  let top = 1.0-x*x;
  let spread = ray-vec3f(0.5);
  // High arches resolve into a bundle of filaments. Keep the lower
  // ejections, including knots, mapped to the footpoints instead.
  let arch = select(0.0, surf*smoothstep(0.22,0.50,seed.x), !knot && strand%3u!=2u);
  let size = 0.56+0.44*parcel.z;
  let span = mix((0.037+0.035*parcel.x)*size*(1.0+0.52*spread.x),
                 (0.034+0.041*seed.z)*(1.0+0.11*spread.x),arch);
  let lift = mix((0.010+0.041*age)*size*(1.0+0.83*spread.z),
                 (0.035+0.052*parcel.z+0.022*age)*(1.0+0.12*spread.z),arch);
  let lean = (0.032+0.068*arch)*(parcel.y-0.5);
  let drift = mix((0.032+0.042*ray.z)*age+0.019*spread.y,
                  (0.019+0.055*age+0.024*seed.y)+0.011*spread.y,arch);
  let torque = 0.014*spread.x+arch*0.066*(seed.z-0.5);
  let turn = 3.6+1.13*arch;
  let amplitude = 0.0024+0.0059*arch;
  let twist = turn*x+TAU*(seed.x-0.78*age)+(0.87+0.43*arch)*spread.z;
  let freq = 8.45+1.5*seed.y;
  let ripples = freq*x - 8.4*age + 5.65*seed.z + 0.83*spread.x;
  let ripple = arch*0.0028*sin(ripples);
  let curl = ripple+amplitude*sin(twist);
  let radialOffset = lean*x+0.011*spread.z+top*(torque+curl);
  let shear = -1.5*2.81*age*lifetime/(r*sqrt(r));
  let fold = arch*0.074*(seed.y+0.08);
  let along = x*span+shear*radialOffset+top*(drift+fold*x);
  let altitude = 0.013+top*(lift+curl);
  let plume = select(vec3f(0.0),vec3f(0.044,0.025,0.089)*(spark-vec3f(0.5,0.44,0.5)),knot);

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
  let rippleSlope = arch*0.0028*freq*cos(ripples);
  let dh = -2.0*x*curl+top*(rippleSlope+amplitude*turn*cos(twist));
  let dr = lean-2.0*x*torque+dh;
  let slope = tangent*(span-2.0*x*drift+shear*dr+fold*(1.0-3.0*x*x))+radial*dr;
  let direction = project(vec3f(slope.x,(dh-2.0*x*lift)*side,slope.y));
  let screen = q.xy/f.up.w;
  let d = direction.xy*q.z-q.xy*direction.z;
  let across = vec2f(-d.y,d.x)*inverseSqrt(max(1e-12,dot(d,d)));
  let edge = f32(vertex&1u)*2.0-1.0;
  let widthScale = mix(0.0018+0.006*ray.y*ray.y,0.0033+0.0044*ray.y,arch);
  let width = max(widthScale*size*r,9.0*f.up.w*q.z/f.front.w);
  var xy = screen+edge*across*width/f.up.w;
  let coords = vec2f(edge,2.0*f32((vertex&3u)/2u)-1.0);
  if (knot) {
    let orbit = project(vec3f(tangent.x,0.081*spread.z,tangent.y));
    let dir = orbit.xy*q.z-q.xy*orbit.z;
    let vx = dir*inverseSqrt(max(1e-12,dot(dir,dir)));
    let vy = vec2f(-vx.y,vx.x);
    let pixel = 2.0*q.z/f.front.w;
    let radius = max(pixel*1.65,0.000165*r/f.up.w);
    let lengthwise = radius*(2.1+3.6*ray.x);
    xy = screen+vx*coords.x*lengthwise+vy*coords.y*radius;
  }
  let clip = vec4f(xy.x/f.right.w,xy.y,q.z*0.5,q.z);
  let facing = smoothstep(0.007,0.025,length(d)/max(0.001,q.z));
  let visibility = facing*smoothstep(0.013,0.029,altitude)*smoothstep(0.099,0.19,q.z/r);
  let taper = exp2(-mix(82.0,9.0,arch)*max(altitude-0.023,0.0));
  // Estimate the depth to this strand only. The resolved gas buffer
  // also includes opaque material behind it, which must not occlude it.
  let mid = point+f.eye.xyz;
  let h = abs(mid.y)/max(length(mid.xz),0.1);
  let depth = max(0.0,length(delta)-0.3)*exp2(-1.32*h*h/(0.018*0.018));
  let transmission = power*exp2(-2.8*depth)*f.look.z;
  let wave = 0.53+0.42*sin(10.8*x+6.1*ray.z-11.2*age+1.41*cos(twist));
  let shine = mix(1.0,0.35*wave*smoothstep(0.18,0.31,q.z/r),arch);
  let intensity = shine*transmission*visibility*taper*(0.19+ray.x*ray.x);
  if (knot) {
    let glow = smoothstep(0.010,0.025,altitude+plume.y)*top*smoothstep(0.064,0.112,q.z/r);
    let value = (1.0-smoothstep(0.0,0.98,surf))*transmission*glow*(0.085+3.6*ray.y*ray.y*ray.y);
    return Strand(clip,vec4f(coords,-1.0,0.0),vec3f(1.0,0.66,0.34)*value);
  }
  let tint = mix(vec3f(1.0,0.23,0.055),vec3f(1.0,0.78,0.43),excitation*ray.z);
  return Strand(clip,vec4f(edge,u,age,ray.x+seed.y),mix(tint,vec3f(1.0,0.607,0.351),arch)*intensity);
}

@fragment fn fs(s:Strand) -> @location(0) vec4f {
  let width = min(1.0,fwidth(s.params.x));
  if (s.params.z<0.0) {
    let intensity = exp2(-10.0*dot(s.params.xy,s.params.xy));
    return vec4f(s.light*intensity,0.0);
  }
  let surf = f.flight.y;
  let t = s.params.y;
  let phase = s.params.w;
  let speed = s.params.z;
  let w = s.params.x;
  let uv = vec3f(phase+(0.27+0.47*surf)*t-0.19*speed,0.076*w,phase+0.11*speed);
  // Match the turbulence bandwidth to the projected width. Preserve
  // subpixel energy without letting the narrow cores break into dots.
  let lod = log2(max(1.0,(0.062-0.042*surf)*width*f32(textureDimensions(vapor).x)));
  let flow = textureSampleLevel(vapor,linearRepeat,uv,lod)-vec4f(0.5);
  let sub = textureSampleLevel(vapor,linearRepeat,4.3*uv+0.094*flow.yzx,lod+0.55)-vec4f(0.5);
  let edge = w+(0.82+0.64*surf)*flow.y+0.26*sub.z;
  let d = edge*edge;
  let heat = (11.9*flow.x+6.9*sub.y+3.8*sub.w)*(1.0+0.11*surf);
  let strength = 1.13*exp2(clamp(heat-1.2,-9.0,5.0))*(1.0-smoothstep(0.57,1.0,abs(w)));
  let aa = inverseSqrt(1.0+31.0*width*width);
  let falloff = (0.62-0.25*surf)*aa*exp2(-134.0*aa*aa*d)+0.17*exp2(-8.0*d);
  let knots = smoothstep(0.12,0.51,sub.w+0.41*flow.w);
  return vec4f(s.light*falloff*strength*(1.0+3.2*knots),0.0);
}
