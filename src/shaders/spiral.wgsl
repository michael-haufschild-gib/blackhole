// The last light in the water resolves into a stellar nursery.
// The two young suns, the gas and the stars orbit in the same frame.
const BLUE_NEST = vec3f(0.85,-0.22,-1.29);
const GOLD_NEST = vec3f(-0.34,0.16,1.64);
const AZURE = vec3f(0.039,0.48,1.0);
const CORAL = vec3f(1.0,0.193,0.068);

// After the gallery the first three bank slots are camera data.
// Apply each rotation as a cosine/sine pair in the original planes.
fn cloudTurn(p:vec2f,pair:vec2f) -> vec2f {
  return p.x*pair+p.y*vec2f(-pair.y,pair.x);
}

fn tiltCloud(p:vec3f) -> vec3f {
  let a = cloudTurn(p.xy,f.banks[1].xy);
  return vec3f(a.x,cloudTurn(vec2f(a.y,p.z),f.banks[1].zw));
}

fn orbitCloud(p:vec3f) -> vec3f {
  let xz = cloudTurn(p.xz,f.banks[2].xy);
  return vec3f(xz.x,p.y,xz.y);
}

fn spiralArm(p:vec2f,r:f32) -> vec2f {
  return turn(p,1.36*log2(r+0.47)+1.906);
}

fn winds(p:vec3f,age:f32,px:f32,texels:f32,cavities:vec2f) -> vec4f {
  let r = length(p.xz);
  let ridge = smoothstep(0.0,4.0,r)*(1.0-smoothstep(6.1,10.0,r));
  let uv = spiralArm(p.xz,r);
  let q = vec3f(uv,p.y);
  let footprint = 0.41+px*0.151*texels;
  let drift = age*vec3f(0.0031,-0.0007,0.0013);
  let large = vec3f(0.011,0.033,0.035)*q;
  let middle = vec3f(0.042,0.093,0.134)*q+drift;
  var mass:vec4f;
  var cloud:vec4f;
  var lod = 0.0;
  // Each field reaches its first mip separately. Keep a static
  // base-level read until that field needs two levels of detail.
  if (footprint<=1.0) {
    cloud = noise(middle,0.0);
  } else {
    lod = min(5.0,log2(footprint));
    cloud = noise(middle,lod);
  }
  if (lod<=1.46) { mass = noise(large,0.0); }
  else { mass = noise(large,lod-1.46); }
  let grain = noise(vec3f(0.154,0.221,0.273)*q+0.046*cloud.zxy-1.81*drift,lod+0.46);
  let vertical = p.y+0.36*mass.z+0.064*cloud.x+0.21*sin(3.77+0.86*uv.x)*ridge;
  let h = abs(vertical)/(0.14+0.17*ridge+0.072*px);
  let edge = (1.0-smoothstep(0.68,1.21,abs(p.y)))*(1.0-smoothstep(8.4,10.15,r));
  let radial = edge*(1.0-smoothstep(4.4,10.0,r+3.13*mass.w));
  let spiral = uv.y+1.49*mass.y+0.54*cloud.x;
  let arm = exp2(-1.47*abs(spiral)/(0.74+0.073*r));
  let spur = exp2(-1.93*abs(uv.x+0.37*uv.y+2.33*mass.w+0.41*cloud.z));
  let gap = spiral-0.39*clamp(uv.x,-1.0,1.0)-0.26*grain.w;
  let fold = seam(gap,0.218,1.81*px);
  let trace = 0.022+1.35*arm+0.48*spur;
  let dust = exp2(clamp(8.83*mass.x+7.42*cloud.z+9.81*grain.w,-6.46,4.74));
  let knots = exp2(clamp(7.51*cloud.y+12.32*grain.x+4.93*mass.w,-6.0,4.81));
  let oldStars = vec3f(1.0,0.173,0.053);
  let youngStars = vec3f(0.026,0.317,1.0);
  let cold = smoothstep(0.88,4.68,r+3.0*mass.x+2.6*cloud.w);
  let tint = mix(mix(oldStars,youngStars,cold),AZURE,cavities.x);
  let color = mix(tint,vec3f(1.0,0.13,0.31),cavities.y);
  let haze = mix(vec3f(0.031,0.009,0.141),vec3f(0.391,0.017,0.131),smoothstep(-0.18,0.19,mass.y));
  let body = exp2(-0.87*h*h)*radial;
  let streaks = 0.12*dust*trace+0.28*fold*knots;
  let clouds = (0.016+0.19*trace)*exp2(-0.58*h)*radial;
  let shade = exp2(-4.39*arm*max(0.0,cloud.y));
  let gas = 1.47*body*shade*(color*streaks+vec3f(0.33,0.49,1.0)*knots*trace*0.096);
  let mist = clouds*haze*(0.126+0.69*dust);
  let extinction = body*(0.83+0.51*dust)*trace;
  return vec4f(gas+mist,extinction);
}

// Resolve the point spread function over a pixel. Fade the outermost
// tail before the adjacent cell takes over, even in a grazing view.
fn particles(st:vec2f,k:f32,px:f32) -> vec3f {
  var h = fract(vec3f(floor(st),k)*vec3f(0.0791,0.1051,0.1535));
  h += dot(h,h.zxy+17.43);
  let seed = fract((h.xxy+h.yxx)*h.zyx);
  let uv = fract(st);
  let center = 0.204+0.592*seed.xy;
  let delta = uv-center;
  let m = dot(delta,delta);
  // Both tapers are exactly zero outside their support.
  if (m>=0.0416 || px>=0.29) { return vec3f(0.0); }
  let size = 0.035+0.048*seed.z*seed.z;
  let area = 0.81*px*px+size*size;
  let point = exp2(-1.84*m/area);
  let halo = exp2(-0.156*m/area);
  // Close stars get a circular footprint too. Even the halo
  // vanishes before the nearest neighboring cell takes over.
  let fade = (1.0-smoothstep(0.117,0.29,px))*(1.0-smoothstep(0.018,0.0416,m));
  let square = seed.z*seed.z;
  let fourth = square*square;
  let energy = 1.27*(fourth*fourth*seed.z)*size*size/area;
  let tint = mix(vec3f(0.48,0.69,1.0),vec3f(1.0,0.61,0.37),seed.x);
  return tint*fade*energy*(point+0.041*halo);
}

fn clusters(eye:vec3f,d:vec3f,pixel:f32) -> vec3f {
  let side = select(-1.0,1.0,d.y>=0.0);
  let denom = max(0.0001,abs(d.y));
  let view = smoothstep(0.216,0.67,denom);
  if (view<=0.0) { return vec3f(0.0); }
  var col = vec3f(0.0);
  for (var j=0;j<4;j++) {
    let layer = f32(j)-1.5;
    let len = side*(0.19*layer-eye.y)/denom;
    if (len<=0.64) { continue; }
    let p = eye.xz+d.xz*len;
    let r = length(p);
    if (r>10.0) { continue; }
    let uv = spiralArm(p,r);
    let cloud = noise(vec3f(uv*vec2f(0.011,0.033),0.0067*layer),0.0);
    let arm = exp2(-1.37*abs(uv.y+1.49*cloud.y));
    let density = (0.098+arm*0.92)*exp2(clamp(cloud.w*7.0,-2.3,2.6));
    let grid = 2.184+2.33*f32(j);
    // A star sweeps farther over one exposure on the outer arms.
    // Combine that motion with the projected footprint in the plane.
    let width = pixel*len;
    let shutter = 0.0081+0.0038*r;
    let px = 0.71*grid*sqrt(width*width/denom+shutter*shutter);
    let stars = particles(p*grid,layer+13.0,px);
    let center = (1.0-smoothstep(5.3,10.0,r))*smoothstep(0.64,2.8,len);
    // The volume already carries curl noise in green and folded fronts
    // in alpha. Give the fronts more weight as their mip smooths them.
    let drift = 0.00289+0.000882*r;
    let lod = clamp(log2(0.43+129.0*max(width/denom,drift)),0.0,5.0);
    let filaments = noise(0.67*vec3f(uv,0.24*layer)+0.053*cloud.yzw,lod);
    let weights = mix(vec2f(0.69,0.52),vec2f(0.57,0.90),min(lod,1.0));
    let front = dot(filaments.yw,weights);
    let gold = vec3f(1.0,0.31,0.117);
    let light = mix(gold,vec3f(0.088,0.41,1.0),smoothstep(1.6,3.9,r+1.84*cloud.x));
    let rare = exp2(clamp(9.3*front+12.78*filaments.x+4.61*cloud.z,-5.0,5.1));
    let flame = exp2(-2.21*abs(uv.y+1.34*cloud.y+0.443*front));
    let body = (light+max(0.0,filaments.z))*(0.004+0.27*flame)*rare;
    let brightness = smoothstep(0.76,2.77,len);
    col+=center*(brightness*stars*min(12.7,1.26+10.33*density)+body);
  }
  return col*view;
}

// A young sun eats a cavity into its parent cloud. The exposed edge
// glows on one side of each fold, in front of much colder dust. Keep
// the stars on the wall while the gas boils around them.
fn ionFront(n:vec3f,age:f32,seed:f32,tint:vec3f,px:f32,texels:f32) -> vec4f {
  let stream = vec3f(0.019*age,seed-0.011*age,0.008*age);
  let q = n*vec3f(0.312,0.443,0.217);
  let lod = clamp(log2(0.66+px*texels*0.51),0.0,5.0);
  var billow:vec4f;
  if (lod<=0.0) { billow = noise(q+stream,0.0); }
  else { billow = noise(q+stream,lod); }
  let grain = noise(q*4.307+0.157*billow.yxw-1.37*stream,lod+0.815);
  let fold = n.y+0.39*n.x-0.36*n.z+1.31*billow.x+0.274*grain.y;
  let web = billow.w-0.39*fold+0.386*grain.z;
  let veil = exp2(-2.91*abs(fold));
  let strand = seam(web,0.017,3.6*px);
  let edge = seam(fold,0.036,3.2*px)+0.33*seam(fold+0.114,0.014,4.6*px);
  let heat = exp2(clamp(9.72*billow.y+10.6*grain.w+5.38*grain.x,-6.0,4.52));
  let gas = mix(tint,vec3f(0.46,0.039,0.21),smoothstep(-0.17,0.22,billow.z));
  let dust = smoothstep(0.011,0.061,fold)*(1.0-smoothstep(0.19,0.55,fold));
  let smoke = dust*smoothstep(-0.26,0.03,billow.y+0.57*grain.w);
  let light = gas*(0.041+0.135*strand)*veil*(1.0-0.75*smoke);
  let glow = mix(tint,vec3f(0.89,0.83,0.77),0.19)*edge*(0.14+0.69*strand);
  let axis = 0.8*n.z-0.6*n.y;
  let coords = vec2f(n.x,0.8*n.y+0.6*n.z);
  let grid = 13.47+3.78*seed;
  let stars = particles(coords*grid,seed+select(37.0,51.0,axis>0.0),0.68*grid*px);
  let cluster = smoothstep(0.16,0.68,abs(axis))*(0.77+5.3*veil);
  return vec4f(heat*(light+glow)+cluster*stars,0.937*smoke);
}

// Intersect both faces in world space. On entry the near wall passes
// behind the viewer. Looking back still shows the star through the far
// side. Soften the tangent and the patch crossing the eye separately.
fn nursery(eye:vec3f,d:vec3f,scale:vec3f,tint:vec3f,seed:f32,age:f32,pixel:f32,texels:f32) -> vec4f {
  let p = eye*scale;
  let v = d*scale;
  let vv = dot(v,v);
  let mid = -dot(p,v)/vv;
  let closest = p+v*mid;
  let h = 1.0-dot(closest,closest);
  if (h<=0.0) { return vec4f(0.0); }
  let incidence = sqrt(h);
  let chord = incidence*inverseSqrt(vv);
  if (mid+chord<=0.0) { return vec4f(0.0); }
  let z = -dot(eye,d);
  let distance = eye+d*z;
  let r2 = dot(distance,distance);
  let area = 0.000018+0.67*(z*pixel)*(z*pixel);
  let core = 0.00184*exp2(-1.491*r2/area)/area;
  let plane = dot(distance,vec3f(0.38-0.69*seed,0.846,-0.124));
  let width = max(0.0017,z*pixel);
  let line = 0.0017/width*exp2(-abs(plane)/width-61.7*r2);
  let halo = 0.0117*exp2(-9.18*r2)/(0.0018+r2);
  let star = (tint*(halo+0.71*line)+vec3f(1.0,0.87,0.81)*core)*1.75*smoothstep(0.0,0.23,z);
  let sun = star*smoothstep(0.03,0.47,incidence);
  // The core has a wider silhouette than the glowing wall.
  if (incidence<=0.19) { return vec4f(sun,0.0); }
  var color = vec3f(0.0);
  var through = 1.0;
  for (var i=0;i<2;i++) {
    // Accumulate from the eye outward. Only the near wall can
    // shadow the star. Behind it the far wall still catches light.
    if (i==1) { color+=through*sun; }
    let len = mid+select(-chord,chord,i==1);
    if (len<=0.278) { continue; }
    let n = p+v*len;
    let px = (0.0043+pixel*len)/max(0.154,incidence);
    let front = ionFront(n,age,seed,tint,px,texels);
    let view = smoothstep(0.278,0.915,len)*smoothstep(0.19,0.49,incidence);
    color+=through*front.rgb*view;
    through*=1.0-front.a*view;
  }
  return vec4f(color,1.0-through);
}

// Stagger each row independently, including when the shutter crosses
// a row boundary. A full turn must end on an exact cell boundary.
fn laneStar(uv:vec2f,turns:f32,seed:f32,radius:f32) -> vec3f {
  let offset = fract(0.61803*floor(uv.y));
  let x = fract(uv.x+offset/turns+0.5)-0.5;
  return particles(vec2f(x*turns,uv.y),seed,radius);
}

// Through the gap in the disk, the sunlit layers turn edge-on.
// Look outward across the far wall of each of the winding dust lanes.
fn rift(eye:vec3f,d:vec3f,age:f32,pixel:f32,texels:f32) -> vec4f {
  // Spherical shells are dense near the plane and meet the sky
  // above the clouds. Keep the polar cap clear of the azimuth seam.
  let span = dot(d,d);
  let b = dot(eye,d);
  let c = dot(eye,eye);
  let advance = orbitCloud(tiltCloud(f.passage.xyz));
  var color = vec3f(0.0);
  var through = 1.0;
  for (var i=0;i<3;i++) {
    let j = f32(i);
    let r = 1.37+1.07*j+0.38*j*j;
    let h = b*b-span*(c-r*r);
    if (h<=0.0) { continue; }
    let facing = sqrt(h);
    let reach = (facing-b)/span;
    if (reach<=0.34) { continue; }
    let p = eye+reach*d;
    let band = min(0.93*r,1.24);
    if (abs(p.y)>band) { continue; }
    let incidence = facing/r;
    if (incidence<=0.1) { continue; }
    let turns = 220.0+184.0*j;
    let grid = turns/(TAU*r);
    let height = abs(p.y)/band;
    let coverage = smoothstep(0.1,0.5,incidence)*smoothstep(0.34,1.55,reach);
    let weight = (1.0-smoothstep(0.28,1.0,height))*coverage;
    let px = (0.00185+reach*pixel)/max(0.12,incidence);
    let lod = clamp(log2(0.56+0.74*texels*px),0.0,5.0);
    let drift = p*vec3f(0.057,0.214,0.081)+0.0053*age;
    var air:vec4f;
    if (lod<=1.83) { air = noise(drift,0.0); }
    else { air = noise(drift,lod-1.83); }
    let clump = noise(p*vec3f(0.59,1.07,0.674)+0.191*air.xwy,lod);
    let density = 0.077+exp2(clamp(10.7*air.y+11.27*clump.w+4.54*air.z-1.75,-5.3,3.31));
    // Resolve the approaching points over the moving shutter, too.
    // A near star moves about 0.005 world radii during one exposure.
    let aperture = (0.0052+reach*pixel)/max(0.12,incidence);
    let radius = 0.677*grid*aperture;
    var point = vec3f(0.0);
    if (radius<0.29) {
      let angle = atan2(p.x,p.z);
      let phase = angle*6.0+2.61*j;
      let roll = 1.27+1.1*j;
      let uv = vec2f(angle/TAU,p.y*grid+roll*sin(phase)+7.72*j);
      // Differentiate the intersection along the sphere and project
      // its travel into the rolled cells. Leave slow points sharp.
      let tangent = advance-d*(dot(p,advance)/facing)+cross(f.drift.xyz,p);
      let spin = dot(tangent.xz,vec2f(p.z,-p.x))/dot(p.xz,p.xz);
      let sweep = vec2f(spin/TAU,grid*tangent.y+6.0*roll*cos(phase)*spin);
      let cells = vec2f(sweep.x*turns,sweep.y);
      let travel2 = dot(cells,cells);
      if (travel2<=radius*radius) {
        point = laneStar(uv,turns,35.4+j,radius);
      } else {
        // Two-point quadrature over the excess motion. Preserve the
        // energy and transverse width, even across the azimuth seam.
        let delta = sweep*sqrt((1.0-radius*radius/travel2)/8.0);
        point = 0.5*(laneStar(uv-delta,turns,35.4+j,radius)+laneStar(uv+delta,turns,35.4+j,radius));
      }
    }
    let halo = mix(vec3f(1.0,0.071,0.056),vec3f(0.031,0.428,1.0),smoothstep(-0.16,0.17,air.x));
    let belt = p.y+0.22*p.x-0.158*p.z-0.92*air.w+0.82*air.z;
    let fold = 1.7*air.y+0.52*clump.x+0.147*clump.z+0.39*air.x;
    let cool = 0.14+0.37*exp2(-4.7*abs(fold));
    let strand = seam(fold,0.036,3.51*px);
    let knife = seam(fold-0.13,0.019,4.48*px);
    let front = exp2(-2.27*abs(belt));
    let light = cool*(0.028+0.069*front+0.64*strand);
    let ash = smoothstep(-0.018,0.12,fold)*(1.0-smoothstep(0.13,0.43,fold));
    let smoke = (0.19+0.81*front)*ash;
    let mist = halo*light+vec3f(1.0,0.34,0.205)*knife*front*0.261;
    color+=through*weight*(point*min(15.0,0.33+6.63*density)+mist*density);
    through*=1.0-0.927*weight*smoke;
  }
  return vec4f(color,1.0-through);
}

// Clip against the two faces of the disk and its outer radius. Concentrate
// samples at the midplane during the survey. Once inside the disk, spend
// them on the nearby clouds that have the most parallax.
fn spiralCloud(eye:vec3f,dir:vec3f,t:f32,pixel:f32,sky:vec3f) -> vec3f {
  let closest = -dot(eye,dir);
  let perpendicular = eye+dir*closest;
  let half2 = 110.25-dot(perpendicular,perpendicular);
  if (half2<=0.0) { return sky; }
  let reach = sqrt(half2);
  let slope = select(-1.0,1.0,dir.y>=0.0)/max(0.00001,abs(dir.y));
  let near = -eye.y*slope;
  let along = 1.21*abs(slope);
  let start = max(0.0,max(closest-reach,near-along));
  let end = min(closest+reach,near+along);
  if (end<=start) { return sky; }
  let focus = 1.0-smoothstep(0.19,1.24,abs(eye.y));
  // Expand the far and nearby spacing curves once. Their blend is a
  // cubic in normalized depth for every view, even at grazing angle.
  let spacing = mix(vec3f(1.91,-2.73,1.82),vec3f(0.091,0.909,0.0),focus);
  let texels = f32(textureDimensions(vapor).x);
  let count = select(10,8,texels<96.0);
  let depths = vec3f(closest,closest+dot(BLUE_NEST,dir),closest+dot(GOLD_NEST,dir));
  // Along a ray the squared distance to each nursery splits into
  // its fixed perpendicular component and an axial displacement.
  let span = dot(dir,dir);
  let centers = depths.yz/span;
  let ice = eye+dir*centers.x-BLUE_NEST;
  let fire = eye+dir*centers.y-GOLD_NEST;
  let gain = vec2f(2.6,1.9);
  let base = 1.0+gain*vec2f(dot(ice,ice),dot(fire,fire));
  // The score controls the reveal. Gas continues to flow in seconds
  // through the arms, the ionized walls and the innermost dust lanes.
  let age = f.entry.w-218.0;
  var dust = vec3f(0.0);
  var through = 1.0;
  var color = vec3f(0.0);
  var first = start;
  for (var i=0;i<count;i++) {
    let u = f32(i+1)/f32(count);
    let last = start+(end-start)*(u*(spacing.x+u*(spacing.y+u*spacing.z)));
    let stride = last-first;
    let len = (first+last)*0.5;
    let offset = centers-len;
    let cavities = 1.0/(base+gain*span*offset*offset);
    let light = winds(eye+dir*len,age,0.078*stride+pixel*len,texels,cavities);
    let optical = stride*light.a;
    let opacity = exp2(-optical);
    // Integrate dust only over the part of this interval between
    // the eye and each source. Keep the width floor at tangencies.
    let distance = clamp(depths-first,vec3f(0.0),vec3f(max(1e-5,stride)));
    dust+=distance*(min(1.0,1e5*stride)*light.a);
    color+=through*light.rgb*stride*sqrt(opacity);
    through*=opacity;
    first=last;
  }

  let transmit = exp2(-dust);
  let projected = length(perpendicular*vec3f(1.0,1.74,1.0));
  let k = projected*f.banks[2].z;
  let halo = 0.407*exp2(-1.42*k)/(0.084+k);
  let r2 = k*k;
  let nucleus = 3.67*exp2(-6.84*r2)+5.29*exp2(-43.1*r2);
  let nearField = smoothstep(-0.43,0.67,closest)*smoothstep(0.0,0.95,end-start);
  let burn = mix(vec3f(1.0,0.293,0.046),vec3f(1.0,0.65,0.36),smoothstep(0.46,4.0,nucleus));
  color+=burn*transmit.x*(halo+nucleus)*nearField;
  color+=sky*through+clusters(eye,dir,pixel)*(0.71+0.29*sqrt(through));

  let enter = 1.0-smoothstep(4.7,8.1,length(eye));
  if (enter<=0.0) { return color; }
  if (t>50.4) {
    let layer = rift(eye,dir,age,pixel,texels);
    // Looking out of the disk, the new column of gas starts
    // at zero length. The sky must keep its incident brightness.
    let inner = enter*f.banks[2].w*smoothstep(0.0,2.14,end-start);
    color = mix(color,color*vec3f(0.546,0.68,0.84)*(1.0-layer.a)+layer.rgb,inner);
  }
  let blue = nursery(eye-BLUE_NEST,dir,vec3f(1.04,1.35,0.69),AZURE,0.171,age,pixel,texels);
  let gold = nursery(eye-GOLD_NEST,dir,vec3f(0.685,1.12,0.588),CORAL,0.849,age,pixel,texels);
  let veil = (1.0-enter*blue.a*transmit.y)*(1.0-enter*gold.a*transmit.z);
  return color*veil+enter*(blue.rgb*transmit.y+gold.rgb*transmit.z);
}

fn spiral(d:vec3f,t:f32) -> vec3f {
  let path = f.banks[0];
  var offset = path.xy;
  // While the water is still visible, match the direction through
  // its gate before taking over the camera in the galaxy frame.
  if (t<42.52) {
    let gate = HARBOR-passageEye(t);
    let aim = path.z*gate.xy*inverseSqrt(gate.z*gate.z+1.21);
    offset = mix(aim,path.xy,path.w);
  }
  let origin = tiltCloud(vec3f(offset,path.z));
  let dir = tiltCloud(d);
  let pixel = 2.0*f.up.w/f.front.w;
  let field = particles(dir.xy*vec2f(32.7,31.3),25.82,0.74*pixel*32.7);
  let night = particles(dir.xz*vec2f(24.3,23.1),31.07,0.74*pixel*24.3);
  let sky = 0.77*heavens(dir,0.028*t)+0.38*field*dir.z*dir.z+0.21*night*dir.y*dir.y;
  return spiralCloud(orbitCloud(origin),orbitCloud(dir),t,pixel,sky);
}
