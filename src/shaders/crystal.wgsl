// Four successive whorls from a much longer avenue of moving crystals.
// Each shard is an octahedron, cut from four pairs of opposing planes.
const CUTS = array<vec3f,4>(
  vec3f(1,1,1),vec3f(1,1,-1),vec3f(1,-1,1),vec3f(1,-1,-1)
);

fn pivot(v:vec3f,angle:f32) -> vec3f {
  let p = turn(v.xz,angle);
  return vec3f(p.x,v.y,p.y);
}

// A finite sphere of light around the crowns. The reflection and
// the image trapped inside the gem visit different parts of this sky.
fn jewelSky(point:vec3f,ray:vec3f) -> vec3f {
  let p = point*0.119;
  let h = dot(p,ray);
  return p+ray*(sqrt(max(0.0,1.0-dot(p,p)+h*h))-h);
}

fn crystalLight(q:vec3f,blur:f32,split:f32) -> vec3f {
  let a = dot(q,vec3f(0.295,0.883,-0.365))+0.165*q.x*q.x-0.13;
  let b = dot(q,vec3f(0.855,-0.407,0.311));
  let tint = mix(vec3f(1.0,0.283,0.047),vec3f(0.028,0.297,1.0),smoothstep(-0.39,0.45,q.x-0.23*q.z));
  // Separate the narrow arc by wavelength only after refraction.
  // Preserve its integrated energy when it is narrower than a pixel.
  let w = 0.011+blur;
  let delta = vec3f(a-split,a,a+split);
  let fire = vec3f(0.156*w)/(vec3f(w*w)+delta*delta);
  let star = 11.7/(1.0+620.0*(a*a+b*b));
  let rail = seam(abs(b)-0.572,0.013,blur);
  let crest = b*b-0.37;
  let halo = 0.89/(1.0+218.0*a*a)+0.083/(1.0+184.0*crest*crest);
  let pale = vec3f(1.0,0.91,0.79);
  return tint*(0.013+halo)+(fire+pale*(star+2.91*rail))*mix(tint,pale,0.4);
}

// Project the four opposite pairs of planes together. Keep the same
// first-face rule on ties for the silhouette and both internal cuts.
fn planes(p:vec3f) -> vec4f {
  let pair = vec2f(p.x+p.y,p.x-p.y);
  return pair.xxyy+vec4f(p.z,-p.z,p.z,-p.z);
}

fn cutNormal(t:vec4f,side:vec4f,d:f32) -> vec3f {
  let top = select(CUTS[1]*side.y,CUTS[0]*side.x,t.x==d);
  let bottom = select(CUTS[3]*side.w,CUTS[2]*side.z,t.z==d);
  return select(bottom,top,t.x==d || t.y==d);
}

fn backCut(p:vec3f,d:vec3f) -> vec4f {
  let rate = planes(d);
  let side = select(vec4f(-1.0),vec4f(1.0),rate>vec4f(0.0));
  let reach = (vec4f(1.0)-planes(p)*side)/max(vec4f(1e-7),abs(rate));
  let far = min(min(reach.x,reach.y),min(reach.z,reach.w));
  return vec4f(cutNormal(reach,side,far),max(0.0,far));
}

fn cutGap(p:vec3f) -> f32 {
  let v = abs(p);
  return min(v.x,min(v.y,v.z));
}

// The inclusions are fixed in the stone. Sample the bowed vein inside
// the refracted segment, so the grains slip behind its moving facets.
fn inclusions(p:vec3f,seed:f32,px:f32,depth:f32,tint:vec3f) -> vec3f {
  let axis = sin(seed*1.4+0.47);
  let d = p.y+(0.24+0.42*axis)*p.x+0.29*p.z-0.17*p.x*p.x-0.205*axis;
  let vein = 1.0/(1.0+54.0*d*d);
  let uv = vec2f(p.x+0.32*p.z,p.y-0.23*p.x)*vec2f(5.57,3.94);
  let grains = particles(uv,seed+9.1,4.64*px);
  // The luminous band bends through a thicker patch of vapor
  // imprisoned in the crystal. Both coordinates follow the refracted
  // segment, so the folds slip at a different speed than the surface.
  let texels = f32(textureDimensions(vapor).x);
  let lod = max(0.0,log2(0.43+0.182*px*texels));
  let air = noise(p*vec3f(0.093,0.167,0.195)+seed,lod);
  let rift = d+0.29*air.z+0.093*air.w;
  let depthFade = smoothstep(0.015,0.26,depth);
  let ash = exp2(clamp(8.31*air.w+6.85*air.x,-4.7,3.1));
  let crust = seam(rift,0.008,1.4*px)+0.33*seam(rift-0.043,0.005,1.4*px);
  let ember = mix(vec3f(0.51,0.12,0.51),tint,smoothstep(-0.29,0.11,air.x));
  let light = ember*(0.014+0.147*vein+1.41*crust);
  return grains*(0.57+5.43*vein)+depthFade*ash*light+tint*0.046*depth;
}

// Distance from the first hit to a crease, projected perpendicular
// to the ray. Project each local coordinate along the polished face
// before choosing the nearest edge. A side-on cut can be very short.
fn crease(p:vec3f,ray:vec3f,face:vec3f,basis:mat3x3f) -> f32 {
  let slope = (transpose(basis)*ray)/max(1e-6,-dot(ray,face));
  let dx = basis[0]+slope.x*face;
  let dy = basis[1]+slope.y*face;
  let dz = basis[2]+slope.z*face;
  let dist = abs(p)*inverseSqrt(max(vec3f(dot(dx,dx),dot(dy,dy),dot(dz,dz)),vec3f(1e-9)));
  return min(dist.x,min(dist.y,dist.z));
}

fn crystalSky(q:vec3f,blur:f32) -> vec3f {
  // Reuse the original galaxy as a distant band behind the light.
  // A continuous projection of the sphere avoids a longitude seam.
  let uv = vec2f(0.53+0.377*q.x-0.182*q.z,0.496-0.282*q.y-0.136*q.z);
  let lod = log2(max(1.0,0.145*blur*f32(textureDimensions(sky).x)));
  let cloud = max(vec3f(0.0),textureSampleLevel(sky,linearRepeat,uv,lod).rgb-vec3f(0.011));
  // Seen through the second cut the nebula carries two populations
  // of stars. Light near the band spreads into a colored caustic.
  let belt = dot(q,vec3f(0.44,0.73,0.51));
  let fold = 0.496*cloud.b+0.41*cloud.r+0.22*cloud.g;
  let wisp = belt+0.71*fold-0.13;
  let hot = smoothstep(0.04,0.54,fold+0.47*q.x);
  let ice = mix(vec3f(0.014,0.48,1.0),vec3f(1.0,0.119,0.032),hot);
  let spill = seam(wisp,0.015,3.91*blur);
  let gas = exp2(-8.1*abs(wisp));
  let glow = ice*(0.28*gas+1.71*spill);
  let galaxy = cloud*cloud/(vec3f(0.116)+cloud*cloud);
  let stars = particles(uv*vec2f(38.5,28.2),19.31,12.8*blur);
  return 3.54*galaxy+1.37*glow+stars*(0.64+3.14*gas);
}

fn facet(p:vec3f,point:vec3f,ray:vec3f,normal:vec3f,basis:mat3x3f,
         seed:f32,px:f32,age:f32,spot:f32,rim:f32) -> vec4f {
  let ior = 2.38;
  let eye = clamp(-dot(ray,normal),0.0,1.0);
  let fresnel = 0.1667+0.8333*pow(1.0-eye,4.0);
  let blur = 0.002+2.0*f.up.w/f.front.w+0.046*px;
  let mirror = crystalLight(jewelSky(point,reflect(ray,normal)),blur,0.0);
  let aa = px+f.banks[3].y;
  let inside = refract(ray,normal,1.0/ior);
  let velocity = transpose(basis)*inside;
  let exit = backCut(p,velocity);
  let back = normalize(basis*exit.xyz);
  let stop = p+velocity*exit.w;
  let cosine = dot(inside,back);
  let critical = 1.0-ior*ior*(1.0-cosine*cosine);
  let focus = smoothstep(0.0,0.34+4.0*px,abs(critical));
  var clarity = smoothstep(0.0,1.25*aa/max(0.32,cosine),cutGap(stop));
  var hit = point+inside*exit.w;
  var path = exit.w;
  var outRay = ior*(inside-cosine*back)+sqrt(max(0.0,critical))*back;
  if (critical<0.0) {
    // Total internal reflection. Find the next polished face and use
    // its mirror image as a finite approximation of the remaining path.
    let bounce = reflect(inside,back);
    let v = transpose(basis)*bounce;
    let cut = backCut(stop,v);
    hit += bounce*cut.w;
    path += cut.w;
    outRay = reflect(bounce,normalize(basis*cut.xyz));
    clarity *= mix(1.0,smoothstep(0.0,1.36*aa,cutGap(stop+v*cut.w)),focus);
  }

  let q = jewelSky(hit,outRay);
  let split = 0.008+0.041*(1.0-abs(dot(back,normal)));
  let image = crystalLight(q,1.14*blur,split)+crystalSky(q,blur);
  let cool = smoothstep(-0.56,0.56,sin(0.36*age+seed));
  let tint = mix(vec3f(1.0,0.272,0.038),vec3f(0.023,0.31,0.97),cool);
  let attenuation = exp2(-2.126*path);
  let glass = mix(tint,vec3f(0.99,0.97,1.0),attenuation);
  // At the critical angle the image contracts to a caustic before
  // switching paths. At a crease both faces approach the same color.
  let pale = vec3f(1.0,0.91,0.79);
  let caustic = mix(pale,tint,0.39)*(0.21+0.895/(1.0+26.0*critical*critical));
  let trapped = mix(caustic,image*glass,focus);
  let bevel = 0.063*tint+0.049*pale;
  let dust = inclusions(mix(p,stop,0.46),seed,px,exit.w,tint);
  let body = mix(mix(bevel,trapped,clarity)+dust,mirror,fresnel);
  let glint = rim*0.84*(mix(tint,pale,0.32)+mirror);
  let creaseDist = crease(p,ray,normal,basis);
  let polish = smoothstep(0.0,1.34*spot+0.0019,creaseDist);
  // A near-tangent face can sweep a complete reflection through a pixel.
  let grazing = smoothstep(0.014,0.076+0.31*aa,eye);
  // The edges catch a travelling echo of the light at the center.
  let r = length(point.xy);
  let flare = 0.5+0.5*cos(4.91*r-2.59*age+0.61*seed);
  let film = mix(pale,tint,0.51)*(0.024+0.33*flare)+0.094*mirror;
  let ridge = seam(creaseDist,0.0044,1.18*spot);
  let light = mix(bevel,body,polish*grazing)+ridge*film;
  let transmission = (1.0-fresnel)*attenuation*(0.23+0.58*smoothstep(0.0,0.37,critical));
  return vec4f(light+glint*grazing,1.0-mix(0.24,transmission,polish*clarity*focus));
}

// Project the six opposite pairs of edges. Each pair contributes
// a band, with a signed distance in the plane perpendicular to
// the ray. The nearest edge determines the footprint even while
// the visible faces change.
fn border(p:vec3f,d:vec3f,basis:mat3x3f) -> f32 {
  let x = basis[0];
  let y = basis[1];
  let z = basis[2];
  let r = cross(p,d);
  let ax = d.y*z-d.z*y;
  let ay = d.z*x-d.x*z;
  let az = d.x*y-d.y*x;
  let plus = vec3f(dot(ay+az,ay+az),dot(ax+az,ax+az),dot(ax+ay,ax+ay));
  let minus = vec3f(dot(ay-az,ay-az),dot(ax-az,ax-az),dot(ax-ay,ax-ay));
  let hi = max(abs(d),abs(d.yzx-d.zxy))-abs(r.yzx+r.zxy);
  let lo = max(abs(d),abs(d.yzx+d.zxy))-abs(r.yzx-r.zxy);
  let dist = min(hi*inverseSqrt(max(plus,vec3f(1e-8))),lo*inverseSqrt(max(minus,vec3f(1e-8))));
  return max(0.0,min(dist.x,min(dist.y,dist.z)));
}

// The unit sphere encloses the eight faces. Reject a miss before
// testing any plane, with a small margin for the farthest crowns.
fn shard(p:vec3f,eye:vec3f,ray:vec3f,basis:mat3x3f,width:f32,seed:f32,age:f32) -> vec4f {
  let d = transpose(basis)*ray;
  let projection = min(0.0,dot(p,d));
  if (projection*projection<(dot(p,p)-1.02)*dot(d,d)) { return vec4f(0.0); }
  let rate = planes(d);
  let side = select(vec4f(1.0),vec4f(-1.0),rate>vec4f(0.0));
  let origin = planes(p)*side;
  let inv = vec4f(1.0)/max(vec4f(1e-7),abs(rate));
  let entry = (origin-vec4f(1.0))*inv;
  let exit = (origin+vec4f(1.0))*inv;
  let near = max(max(entry.x,entry.y),max(entry.z,entry.w));
  let far = min(min(exit.x,exit.y),min(exit.z,exit.w));
  if (far<=near || near<=0.0) { return vec4f(0.0); }
  let face = normalize(basis*cutNormal(entry,side,near));
  // Keep the shutter open for the faster passes. Axial motion projects
  // away from the center while the whorls sweep around it.
  let motion = mix(f.banks[3].z,f.banks[3].w,smoothstep(0.0,0.91,ray.z));
  let sweep = (0.013+0.0027*near)*length(ray.xy);
  let aperture = motion*(0.003+sweep);
  let spot = near*2.0*f.up.w/f.front.w+aperture;
  let px = (spot+0.0017)*0.76/(width*max(0.29,-dot(ray,face)));
  let chord = 1.40*border(p,d,basis);
  let rim = seam(chord,0.013,1.37*spot);
  let cover = smoothstep(0.0,spot*1.42+0.0023,chord);
  return cover*facet(p+d*near,eye+ray*near,ray,face,basis,seed,px,age,spot,rim);
}

fn petal(eye:vec3f,ray:vec3f,projected:vec2f,crown:Crown,age:f32,slope:f32,radial:f32) -> vec4f {
  let index = round((atan2(projected.y,projected.x)-crown.plane.z)/crown.plane.w);
  let blade = f.blades[u32(crown.bounds.w+index)];
  if (slope<blade.below.w*radial || slope>blade.origin.w*radial) { return vec4f(0.0); }
  let basis = mat3x3f(blade.along.xyz,blade.across.xyz,blade.below.xyz);
  return shard(blade.origin.xyz,eye,ray,basis,blade.along.w,blade.across.w,age);
}

// The same ring of light that surrounds the singer shines through
// the widening gap. It throws its light along the moving blade edges.
fn corona(d:vec3f,age:f32) -> vec3f {
  if (d.z<=0.0 || age>=16.78) { return vec3f(0.0); }
  let r = max(0.0001,length(d.xy));
  let theta = turn(d.xy/r,0.16*age);
  let mist = noise(vec3f(theta*0.29,age*0.107),0.0);
  let dust = noise(vec3f(theta*1.05,age*0.069)+0.08*mist.xyz,0.4);
  let rays = exp2(clamp(5.7*mist.z+3.04*dust.y,-2.71,2.52));
  let crest = exp2(-0.36*(age-13.76)*(age-13.76));
  let radius = 1.845/length(f.stage.xz);
  let gap = r-radius;
  let spread = smoothstep(9.1,12.38,age);
  let open = smoothstep(-0.35*radius,0.0,gap);
  let flare = exp2(-67.0*abs(gap));
  let core = exp2(-520.0*abs(gap));
  let fall = 0.0078/(0.0094+r*r);
  let shaft = (0.27+0.73*open)*(0.58+0.42*rays);
  let plume = (0.38+4.52*crest)*fall*shaft;
  let fire = mix(vec3f(1.0,0.42,0.096),vec3f(0.22,0.71,1.0),smoothstep(-0.61,1.0,theta.x));
  let rim = vec3f(1.0,0.82,0.62)*(2.53*flare+7.6*core);
  let light = mix(1.0,open,spread)*smoothstep(0.0,0.48,d.z)*(1.0-smoothstep(13.53,16.78,age));
  return light*(fire*plume+rim);
}

fn crystal(d:vec3f,t:f32) -> vec4f {
  let age = t-60.0;
  let clock = f.banks[3].x;
  let fade = smoothstep(56.5,60.9,t)*(1.0-smoothstep(75.7,78.2,t));
  let a = turn(d.xz,f.passage.x);
  let local = vec3f(a.x,turn(vec2f(d.y,a.y),f.passage.y));
  let ray = pivot(vec3f(turn(local.xy,f.passage.z),local.z),f.passage.w);
  // Signed squares keep the two cones ordered through the origin.
  let slope = ray.z*abs(ray.z);
  let eye = vec3f(f.drift.x,0.0,f.drift.z);
  let head = i32(f.drift.y);
  var col = vec3f(0.0);
  var trans = 1.0;
  for (var j=0;j<4;j++) {
    // Traverse the circular buffer from the eye out on either side.
    let crown = f.crowns[(head+select(3-j,j,ray.z>0.0))&3];
    let projected = vec2f(ray.x+crown.plane.y*ray.z,ray.y);
    let radial = dot(projected,projected);
    if (slope<crown.bounds.x*radial || slope>crown.bounds.y*radial || crown.bounds.z<=0.0) { continue; }
    let surface = crown.bounds.z*petal(eye,ray,projected,crown,clock,slope,radial);
    col += trans*surface.rgb;
    trans *= 1.0-surface.a;
  }
  col += (0.21+0.79*trans)*corona(local,age);
  return fade*vec4f(col,1.0-trans);
}
