// All character geometry uses the same camera and linear scene target
// as the singularity. Each row of a joint is a local-to-world transform.
struct Joint {
  x: vec4f,
  y: vec4f,
  z: vec4f,
  nx: vec4f,
  ny: vec4f,
  nz: vec4f,
  endX: vec4f,
  endY: vec4f,
  endZ: vec4f,
}
struct Singer {
  entry: vec4f,
  right: vec4f,
  up: vec4f,
  front: vec4f,
  light: vec4f,       // exposure, bloom, song time, emergence
  origin: vec4f,      // feet in camera-relative world coordinates, yaw
  voice: vec4f,       // aperture, vowel width, accent, beat
  steps: vec4f,
  flags: vec4f,       // RGBA8 marker, opening and closing pressure, ring light
  joints: array<Joint,26>,
}
@group(0) @binding(0) var<uniform> f: Singer;

struct Surface {
  @builtin(position) clip: vec4f,
  @location(0) local: vec3f,
  @location(1) eye: vec3f,
  @location(2) normal: vec3f,
  @location(3) paint: vec3f,
  @location(4) detail: vec3f,   // pixel width and visibility, or microphone filter widths
  @location(5) @interpolate(flat) kind: u32,
}

fn keyDirection() -> vec3f {
  return normalize(vec3f(-0.53,1.04,0.69));
}

// Approximate the area light with soft joint shadows. Smooth distances
// interpolate across the mesh and need neither shadow maps nor rays.
fn visibility(delta:vec3f, radius:f32) -> vec2f {
  let d = delta/radius;
  let d2 = dot(d,d);
  let axial = max(0.0,dot(keyDirection(),d));
  let near = 1.0-smoothstep(0.67,1.89,d2);
  let shade = 1.0-smoothstep(0.55,1.77,d2-axial*axial);
  let sun = 1.0-0.82*shade*smoothstep(0.0,0.54,axial);
  return vec2f(1.0-0.49*near,sun*(1.0-0.42*near));
}

fn contact(bone:u32, point:vec3f) -> vec2f {
  if (bone==1u || bone==12u || bone==21u) {
    let head = f.joints[2];
    let delta = vec3f(head.x.w,head.y.w,head.z.w)-point;
    return visibility(delta,0.856);
  }
  if (bone==15u || bone==16u || bone==24u || bone==25u) {
    let hips = f.joints[1];
    let delta = vec3f(hips.x.w,hips.y.w-0.084,hips.z.w)-point;
    let floorLight = 0.36+0.64*smoothstep(0.003,0.115,point.y);
    return floorLight*visibility(delta,0.681);
  }
  if (bone==11u || bone==20u) {
    let mic = f.joints[7];
    let delta = vec3f(mic.x.w,mic.y.w,mic.z.w)+0.463*vec3f(mic.x.y,mic.y.y,mic.z.y)-point;
    return visibility(delta,0.169);
  }
  return vec2f(1.0);
}

// Project a local texture gradient onto the visible tangent plane.
// Apply the common pixel scale and inverse determinant at the call site.
fn slope(j:Joint, g:vec3f, n:vec3f, ray:vec3f) -> vec2f {
  let world = vec3f(dot(j.nx.xyz,g),dot(j.ny.xyz,g),dot(j.nz.xyz,g));
  let plane = world+n*dot(world,ray);
  return vec2f(dot(f.right.xyz,plane),dot(f.up.xyz,plane));
}

// Combine the pixel and shutter variances across a line. Translation
// along the line leaves its detail intact, even on a fast downbeat.
fn footprint(g:vec2f, velocity:vec2f) -> f32 {
  let pixel = dot(g,g);
  let travel = dot(g,velocity);
  // During the turn one pixel can travel several wire pitches.
  // Only the component across this family of wires smears its detail.
  return sqrt(pixel+1.26*travel*travel);
}

fn nickel(j:Joint, local:vec3f, n:vec3f, point:vec3f, px:f32, velocity:vec2f, isGrille:bool) -> vec3f {
  let ray = point/max(0.12*length(point),-dot(n,point));
  let scale = px/dot(j.x.xyz,j.nx.xyz);
  let radius = max(0.005,length(local.xz));
  let longitude = slope(j,vec3f(-local.z,0.0,local.x),n,ray)*(scale/(radius*radius));
  if (!isGrille) { return vec3f(footprint(longitude,velocity),1.0,1.0); }
  let seam = slope(j,vec3f(0.0,1.0,0.0),n,ray)*scale;
  let latitude = seam*(0.148/0.157)/radius;
  let weave = vec2f(footprint(longitude+latitude,velocity),footprint(longitude-latitude,velocity));
  // Longitude is undefined at the poles. Resolve to the mean there.
  let pole = 0.56*(1.0-smoothstep(0.006,0.024,radius));
  return vec3f(max(1e-5,footprint(seam,velocity)),max(vec2f(pole),weave*(0.798*3.50140875)));
}

fn inset(kind:u32) -> bool {
  return kind==3u || kind==4u || kind==5u || kind==11u;
}

// For details whose backing surface has already drawn, integrate the
// projected contour over that surface. The distance of a view ray from
// the center of a unit ball is one at its silhouette. Transform the ray
// by the inverse joint and the local radii, then interpolate its nearest
// point over the enlarged triangles. No screen derivatives at seams.
fn contour(j:Joint, kind:u32, n:vec3f, profile:vec3f, eye:vec3f, pad:f32) -> vec4f {
  var ray = eye.x*j.nx.xyz+eye.y*j.ny.xyz+eye.z*j.nz.xyz;
  var size = profile*0.25;
  if (kind==11u) {
    // Brows store a tangent and radius. Measure the projected
    // cross section of each tube normal to its curved spine.
    let axis = normalize(profile);
    ray -= dot(ray,axis)*axis;
    size = vec3f(length(profile)/32.0);
  }
  let direction = ray/size;
  let support = normalize(size*n);
  let nearest = support-direction*(dot(support,direction)/max(1e-7,dot(direction,direction)));
  let gradient = vec3f(dot(j.nx.xyz,n),dot(j.ny.xyz,n),dot(j.nz.xyz,n));
  let margin = pad*length(gradient)/(length(size*n)*dot(j.x.xyz,j.nx.xyz));
  return vec4f(nearest*(1.0+margin),1.0/margin);
}

@vertex fn vs(
  @location(0) vertex:vec4f,
  @location(1) surface:vec4f,
  @location(2) pigment:vec3f,
  @location(3) bristle:vec4f,
) -> Surface {
  let bone = u32(vertex.w);
  let j = f.joints[bone];
  var p = vec4f(vertex.xyz,1.0);
  var n = surface.xyz;
  var local = vertex.xyz;
  if (bone==10u || bone==19u) {
    // The closed eyelid is a little arch. Sink the modeled highlights
    // below it so there is no flashing white line at the end of a wink.
    let axis = vec3f(j.x.y,j.y.y,j.z.y);
    let aperture = length(axis);
    let shut = 1.0-smoothstep(0.062,0.532,aperture);
    let u = p.x/0.165;
    p.y += (0.034-0.079*u*u)*shut/max(0.029,aperture);
    if (surface.w==5.0) { p.z -= 0.105*shut; }
    local.x = shut;
  }
  if (bone==14u && p.y>0.062) {
    // The fingertips unfurl at slightly different times in the wave.
    let phase = f.light.z*12.56637+11.4*p.x;
    let curl = smoothstep(0.062,0.151,p.y)*(0.264+0.185*sin(phase)-0.133*f.voice.z);
    let bend = mat2x2f(cos(curl),sin(curl),-sin(curl),cos(curl));
    let pivot = vec2f(0.062,0.047);
    p = vec4f(p.x,bend*(p.yz-pivot)+pivot,1.0);
    n = vec3f(n.x,bend*n.yz);
  }
  var end = p;
  if (surface.w==8.0) {
    // The displaced air moves the tips more slowly than the
    // plosive that sets them in motion. Track both shutter endpoints.
    let phase = f.light.z*12.56637+3.1*p.x-4.0*p.y;
    let flutter = sin(vec2f(phase,phase+0.10471976));
    let flex = p.x*p.x*(0.083*f.flags.yz+0.035*flutter-0.031);
    p.y += flex.x;
    end.y += flex.y;
  }
  let model = vec3f(dot(j.x,p),dot(j.y,p),dot(j.z,p));
  let normal = normalize(vec3f(dot(j.nx.xyz,n),dot(j.ny.xyz,n),dot(j.nz.xyz,n)));
  let point = f.origin.xyz + model;
  let depth = dot(f.front.xyz,point);
  var image = vec2f(dot(f.right.xyz,point),dot(f.up.xyz,point));
  let px = 2.0*max(0.25,depth)*f.up.w/f.front.w;
  // Integrate each feature along its own projected motion. A long
  // whisker sweeps a different distance than its attachment point.
  let after = f.origin.xyz+vec3f(dot(j.endX,end),dot(j.endY,end),dot(j.endZ,end));
  let next = vec2f(dot(f.right.xyz,after),dot(f.up.xyz,after));
  let velocity = (next*(depth/max(0.25,dot(f.front.xyz,after)))-image)/px;
  if (bristle.w!=0.0) {
    // Widen each tapered strand across its projected spine, including
    // off-axis views. Radius is stored in steps of 0.0001 world units.
    let t = bristle.xyz;
    let dir = vec3f(dot(j.x.xyz,t),dot(j.y.xyz,t),dot(j.z.xyz,t));
    let axis = vec2f(dot(f.right.xyz,dir),dot(f.up.xyz,dir))
             - image*(dot(f.front.xyz,dir)/max(0.25,depth));
    let span = max(0.0001,length(axis));
    let radius = abs(bristle.w)*0.0127/px;
    let across = vec2f(-axis.y,axis.x)/span;
    let drift = dot(across,velocity);
    let limit = select(4.6,26.0,surface.w==8.0);
    let width = sqrt(0.644+min(limit,0.89*drift*drift));
    let edge = sign(bristle.w)*(radius+width);
    image += across*(edge*px);
    // Normalize both edges in units of the filter radius. Both sides
    // of a tip meet at zero coverage along the spine.
    let taper = select(1.0,0.0,abs(bristle.w)<0.092);
    local = vec3f(vec2f(edge,radius)/width,taper*min(1.0,4.0*span));
  }
  var detail = vec3f(px,contact(bone,model));
  if (surface.w==0.0) { detail.x *= sqrt(1.0+min(1.86,0.247*dot(velocity,velocity))); }
  if (bone==7u) { detail = nickel(j,local,normal,point,px,velocity,surface.w==10.0); }
  if (inset(u32(surface.w))) {
    let radial = vec2f(dot(f.right.xyz,normal),dot(f.up.xyz,normal));
    let drift = dot(radial,velocity);
    // Thin features cross several pixels when he spins. A broader
    // footprint resolves a moving brow without blurring the still one.
    let pad = px*sqrt(0.645+min(14.7,0.653*drift*drift));
    let edge = contour(j,u32(surface.w),n,bristle.xyz,-point,pad);
    image += radial*pad;
    detail = edge.xyz;
    local.z = edge.w;
  }
  let clip = vec4f(image/vec2f(f.right.w,1.0)/f.up.w,depth-0.25,depth);
  return Surface(clip,local,-point,normal,pigment,detail,u32(surface.w));
}

fn sat(x:f32) -> f32 {
  return clamp(x,0.0,1.0);
}

fn hash4(x:vec4f) -> vec4f {
  let a = fract(x*0.1031);
  let b = a*(a+33.33);
  return fract(2.0*b*b);
}

// Low-contrast fibers in the undercoat. The field stays in the local
// coordinates of each joint. Filter away subpixel detail in long shots.
fn nap(p:vec3f, px:f32) -> f32 {
  let q = p*vec3f(112.0,19.0,108.0)+p.y*vec3f(19.0,0.0,7.0);
  let cell = floor(q);
  let a = fract(q);
  let u = a*a*(3.0-2.0*a);
  let k = dot(cell,vec3f(1.0,71.0,213.0))+vec4f(0.0,1.0,71.0,72.0);
  let values = mix(hash4(k),hash4(k+213.0),u.z);
  let y = mix(values.xy,values.zw,u.y);
  let fiber = mix(y.x,y.y,u.x)-0.5;
  return 0.918+0.67*fiber*(1.0-smoothstep(0.005,0.014,px));
}

// Light from the converging rings alternates between copper and cyan.
fn backlight(n:vec3f) -> vec3f {
  let travel = 0.24*sin(0.39269908*f.light.z);
  let copper = vec3f(3.54,0.59,0.16);
  let cyan = vec3f(0.108,1.46,3.51);
  let rim = mix(copper,cyan,smoothstep(-0.62,0.51,n.x+travel));
  return rim*(0.86+0.14*f.voice.w+0.08*f.voice.z+0.84*f.flags.w);
}

fn softLight(mask:vec2f, n:vec3f) -> vec3f {
  let sky = 0.5+0.5*n.y;
  let fill = vec3f(0.43,0.32,0.42)+(sky*sky+0.16)*vec3f(0.46,0.62,1.037);
  let lake = max(-n.y,0.0)*vec3f(0.632,0.26,0.107);
  let key = sat(0.116+0.887*dot(keyDirection(),n));
  let warm = (4.75+0.151*f.voice.z)*vec3f(1.0,0.888,0.777);
  return (fill+lake)*mask.x+warm*(key*mask.y);
}

fn gloss(r:vec3f) -> f32 {
  let sun = sat(dot(r,keyDirection()));
  return pow(sun,48.0);
}

// The two modeled catchlights are backed by a moving amber arc and
// a cool secondary image of the surrounding Einstein ring.
fn eye(p:Surface, n:vec3f, r:vec3f, edge:f32) -> vec3f {
  let iris = vec3f(0.164,0.038,0.007)*smoothstep(0.13,0.89,-n.y);
  let ring = abs(length(r.xy-vec2f(0.018,0.19))-0.817);
  let shade = 0.045+0.285*smoothstep(0.04,0.8,r.y);
  let arc = exp2(-41.0*ring)*shade*smoothstep(0.0,0.48,r.z);
  let sky = pow(sat(n.y),3.0)*vec3f(0.056,0.104,0.189);
  let glint = gloss(r)*vec3f(0.5,0.38,0.27);
  let wet = p.paint+iris+sky+glint+backlight(n)*(arc+0.061*edge);
  return mix(wet,vec3f(0.046,0.011,0.008),p.local.x);
}

fn grille(p:Surface) -> f32 {
  let u = p.local-vec3f(0.0,0.463,0.0);
  let x = atan2(u.z,u.x+1e-7);
  let y = asin(clamp(u.y/0.157,-1.0,1.0));
  let mesh = abs(fract(vec2f(x+y,x-y)*3.50140875)-0.5);
  // Integrate each wire and its nearest neighbor against a smooth
  // kernel. A family of wires covers exactly 30% at every footprint.
  let w = clamp(p.detail.yz,vec2f(0.077),vec2f(0.5));
  let wire = smoothstep(-w,w,vec2f(0.15)-mesh)-smoothstep(-w,w,vec2f(-0.15)-mesh)
           + smoothstep(-w,w,mesh-vec2f(0.85));
  let gaps = mix(vec2f(1.0)-wire,vec2f(0.7),smoothstep(vec2f(0.289),vec2f(0.556),p.detail.yz));
  let screen = 1.0-gaps.x*gaps.y;
  let pitch = 0.91*p.detail.x;
  let seam = 1.0-smoothstep(0.0105-pitch,0.0105+pitch,abs(p.local.y-0.452));
  return mix(0.047+0.953*screen,1.29,seam);
}

fn microphone(p:Surface, n:vec3f, r:vec3f, edge:f32) -> vec3f {
  let band = exp2(-13.0*abs(r.y-0.59*r.z));
  let sky = pow(sat(0.5+0.5*r.y),3.0);
  let spec = 0.81*sky+1.18*band+6.57*gloss(r);
  let color = p.paint*(softLight(vec2f(1.0),n)*0.31+spec)+vec3f(0.157,0.133,0.118)*spec;
  let reflected = color+backlight(n)*(edge*0.327+0.136*band);
  if (p.kind==10u) { return reflected*grille(p); }
  // Integrate the thin reflection on the handle. The reflected ray
  // turns twice as far as the surface normal over the same pixel.
  let width = max(0.001,27.0*p.detail.x);
  let bounds = vec2f(27.0*(r.x+0.376*r.z))+vec2f(-width,width);
  let area = sign(bounds)*(vec2f(1.0)-exp2(-abs(bounds)));
  let strip = (area.y-area.x)/(1.38629436*width);
  let grip = 0.29+0.71*smoothstep(0.066,0.177,abs(p.local.y));
  return grip*(reflected+strip*(0.32+1.07*p.paint));
}

fn plush(p:Surface, n:vec3f, edge:f32) -> vec3f {
  var tint = p.paint;
  if (p.kind==0u) { tint *= nap(p.local,p.detail.x); }
  let scatter = backlight(n)*edge*(0.43+0.65*abs(n.x))*p.detail.y;
  let fuzz = sat(dot(n,keyDirection())+0.33);
  let sun = vec3f(0.084,0.053,0.032)*(fuzz*p.detail.z);
  return tint*softLight(p.detail.yz,n)+sun+scatter*(0.477+0.499*tint);
}

fn shade(p:Surface, n:vec3f, v:vec3f) -> vec3f {
  let r = reflect(-v,n);
  let rim = 1.0-sat(dot(n,v));
  let edge = rim*rim;
  if (p.kind<=1u) { return plush(p,n,edge); }
  if (p.kind==4u) { return eye(p,n,r,edge); }
  if (p.kind==5u) { return p.paint*6.5; }
  if (p.kind==9u || p.kind==10u) { return microphone(p,n,r,edge); }
  if (p.kind==3u) {
    let lip = smoothstep(0.038,0.131,-p.local.y);
    return p.paint*(0.63+0.99*lip+0.68*edge);
  }
  if (p.kind==8u) { return p.paint*1.41+0.18*backlight(n); }
  if (p.kind==11u) { return p.paint*(0.77+0.32*n.y); }
  let lit = p.paint*softLight(p.detail.yz,n);
  if (p.kind==7u) { return lit*1.19+0.44*gloss(r); }
  if (p.kind==6u) { return lit+0.88*gloss(r)+backlight(n)*edge*0.111; }
  let rose = vec3f(1.0,0.165,0.092);
  let skin = rose*(0.27*edge+0.063)+backlight(n)*(0.161*edge);
  return lit+p.detail.y*(skin+0.2*gloss(r));
}

@fragment fn fs(p:Surface) -> @location(0) vec4f {
  let n = normalize(p.normal);
  let light = shade(p,n,normalize(p.eye));
  let emergence = f.light.w;
  let onset = 0.21*emergence+0.79*smoothstep(0.103,0.98,emergence);
  let energy = onset*light;
  // On the normalized render target, keep the caramel and ivory
  // distinct even when the stage lights are at full intensity.
  let ldr = energy/(0.84+energy);
  var coverage = 1.0;
  if (inset(p.kind)) {
    // The hidden half of a shell must not add a second layer.
    let radius = p.local.z;
    let d = radius*length(p.detail);
    let area = smoothstep(-1.0,1.0,radius-d)-smoothstep(-1.0,1.0,-radius-d);
    coverage = select(0.0,area,dot(n,p.eye)>0.0);
    if (p.kind==5u) { coverage *= radius*radius/(radius*radius+0.2); }
  }
  if (p.kind==1u || p.kind==8u) {
    // Difference of the integrated filter at the two edges preserves
    // the energy of fine tapers narrower than a single pixel.
    let d = abs(p.local.x);
    let r = p.local.y;
    let area = smoothstep(-1.0,1.0,r-d)-smoothstep(-1.0,1.0,-r-d);
    coverage = area*smoothstep(0.0,0.31,p.local.z);
  }
  // Fade premultiplied coverage as well as light. A fully opaque,
  // still unlit face would punch a dark hole through the first glow.
  let opacity = coverage*smoothstep(0.0,0.32,emergence);
  return vec4f(select(energy,ldr,f.flags.x>0.5),1.0)*opacity;
}
