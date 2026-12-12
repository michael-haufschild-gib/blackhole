// Sub-cell shear follows the same angular velocity as the fluid grid.
// Sample both orbiting populations in 3D so ascending gas has a front,
// a lit interior and a receding face even on rays parallel to the disk.
fn turbulence(uv:vec2f,r:f32,h:f32,air:vec4f,base:vec4f,s:Stream,level:f32,fine:f32) -> vec4f {
  let rate = (12.0*8.4*2.81/TAU)/(r*sqrt(r));
  let shift = vec3f(rate,-0.083,0.19*clamp(h*76.0,-1.0,1.0));
  let key = vec3f(0.53471,0.83473,0.41421);
  let offset = vec3f(air.w+base.x,air.x+base.y,air.y+base.z)*vec3f(0.072,0.049,0.053);
  let p = vec3f(12.0*uv.x-2.7*uv.y,4.7*uv.y+1.1*h,5.35*h)+offset;
  let a = p-s.phase.x*shift+s.seed.x*key;
  let b = p-s.phase.y*shift+s.seed.y*key;
  let x = textureSampleLevel(vapor,linearRepeat,a,level);
  let y = textureSampleLevel(vapor,linearRepeat,b,level);
  let field = (mix(y,x,s.mixWeight)-vec4f(0.5))*s.gain;
  if (fine<=0.0) {return field;}
  let fold = 0.19*field.xyz;
  let fineA = textureSampleLevel(vapor,linearRepeat,a*vec3f(8.0,9.2,5.7)+fold,level);
  let fineB = textureSampleLevel(vapor,linearRepeat,b*vec3f(8.0,9.2,5.7)+fold,level);
  return field+0.83*fine*s.gain*(mix(fineB,fineA,s.mixWeight)-vec4f(0.5));
}

fn gas(uv:vec2f,r:f32,h:f32,orbit:Stream,base:vec4f,air:vec4f,level:f32,core:f32,detail:f32,fine:f32,view:vec2f,limb:f32) -> vec4f {
  let wind = vec2f(0.011,0.004)*air.xw + vec2f(0.019,0.007)*base.xy;
  let rise = air.z*clamp(82.0*h,-1.0,1.0);
  let lift = max(0.0,rise*0.11+0.007*air.y+0.009*base.w);
  var normal = vec3f(0.0);
  var extinction = 0.0;
  if (detail<1.0) {
    let far = view.x;
    let grazing = view.y;
    // At orbital distances the hot filaments fan out above the disk.
    // Both faces share the same lane at the equator.
    let altitude = mix(0.365*h,-0.074*abs(h),far);
    let flow = current(uv,r,altitude,wind,orbit,level+1.25+0.95*core-1.57*far);
    let hot = air.y+0.6*base.w;
    let clump = flow + 0.35*air.w+0.34*base.z;
    let reach = smoothstep(-0.1,0.34,clump+0.1*hot);
    let mid = 0.012*air.w+0.021*base.z+0.013*flow;
    let scale = 0.008+0.009*core+lift+0.012*reach+0.0104*far;
    let z = abs(h-mid)/scale;
    let density = 2.44*base.z+2.68*air.x+4.8*flow-1.44*z*z;
    let ignition = smoothstep(0.085,0.40,clump+0.29*hot);
    // A nearly tangent view samples cooler, outer gas first. Account
    // for the diffuse light it intercepts from the much hotter inner flow.
    let diffuse = 1.71*(1.0-core)*exp2(-0.98*z*z);
    let flux = heatProfile(r)+6.25*flow+2.14*hot+1.78*ignition-1.36*z-1.15+diffuse;
    let power = exp2(clamp(flux,-13.0,4.88));
    normal = thermal(flux-0.61+0.5*air.y)*power;
    extinction = (0.265+1.86*core)*exp2(clamp(density,-17.0,3.35));
    // The dense midplane carries most of the column mass. Integrate
    // it separately from the vertically extended, turbulent atmosphere.
    if (far>0.0) {
      let curl = eddies(uv,r,h,wind,orbit,max(0.0,level-1.85));
      let storm = 0.99*flow+0.24*air.x+0.29*base.z+0.39*curl.z;
      let band = exp2(clamp(1.73*storm-1.5*z*z,-16.0,1.75));
      let z0 = (h-0.004*base.z-0.003*air.x-0.004*curl.y)/0.013;
      let dense = exp2(clamp(0.87*storm-1.26*z0*z0,-18.0,1.0));
      let ridge = exp2(clamp(1.6*curl.z+air.x+1.2*curl.w-1.04*z*z,-16.0,1.24));
      let depth = far*(15.0*band+6.5*ridge+(96.0-81.0*grazing)*dense)/r;
      let heart = 1.44*exp2(-1.42*z*z);
      let pocket = vec2f(0.023,0.013)*curl.xz+vec2f(0.003,0.0017)*vec2f(base.w,air.w);
      let twist = 0.5*curl.w+0.38*base.w+0.41*air.y+curl.z;
      let front = exp2(-78.0*(twist+0.03)*(twist+0.03));
      let streak = current(uv,r,-0.105*abs(h),wind+pocket,orbit,level-1.45);
      let stress = 0.23*(1.0-core)+0.88*grazing;
      let heat = 3.35*storm + 5.92*streak + 2.46*curl.w + 1.27*hot;
      let glow = -0.63-0.56*max(0.0,r-5.72)+heat-1.67*z+heart+stress+2.03*front;
      let flux0 = mix(min(flux+0.46,glow),glow,0.54+0.46*limb);
      let interior = exp2(clamp(flux0,-10.0,4.56))*thermal(flux0-0.08);
      normal = (normal*extinction + depth*interior)/max(1e-8,extinction+depth);
      extinction += depth;
    }
    if (detail<=0.0) { return vec4f(normal,extinction); }
  }
  let cloud = turbulence(uv,r,h,air,base,orbit,max(level-1.78,0.0),fine);
  // Resolve the pressure fronts and low-density, hot gas above them.
  let p = vec2f(uv.x*12.0-6.0*uv.y,uv.y*8.6+h*4.3)+wind+vec2f(0.054,0.022)*cloud.xz;
  let velocity = vec2f((12.0*8.4*2.81/TAU)/(r*sqrt(r)),-0.23);
  let key = vec2f(0.381966,0.321);
  let a = fibers(p-orbit.phase.x*velocity+orbit.seed.x*key,level+0.83);
  let b = fibers(p-orbit.phase.y*velocity+orbit.seed.y*key,level+0.83);
  let filament = mix(b,a,orbit.mixWeight)*orbit.gain;
  // Hot columns open above the orbit where gas pressure and magnetic
  // stress drive material up. Vertical velocity sets the launch direction.
  let mass = cloud.x+0.53*air.x+0.37*base.z+0.21*filament;
  let energy = 0.76*cloud.y+1.17*air.y+0.78*base.w+0.44*cloud.w;
  let magnetic = air.w*air.w;
  let burst = smoothstep(0.19,0.62,air.y+0.6*base.w+0.35*air.x+3.9*rise+2.6*magnetic);
  let loft = 0.010+0.007*core+0.009*burst+0.73*lift;
  let altitude = abs(h-0.011*cloud.z-0.009*air.w)/loft;
  let height = max(0.0,altitude-0.64*mass-0.41*energy);
  let tau = exp2(clamp(4.4*mass-1.32*height*height,-16.0,3.4));
  let ridge = smoothstep(0.14,0.53,cloud.z+0.52*mass+0.56*energy);
  // Break the hot skin into narrow current sheets along folds in the
  // magnetic field. Brightest where the hot gas rises through denser gas.
  let pinch = 0.68*cloud.x+cloud.z+air.w-0.14;
  let layer = exp2(-346.0*pinch*pinch);
  let surf = f.flight.y;
  let shock = (4.17-1.37*surf)*energy+1.2*mass+(10.51+4.0*surf)*filament+2.71*ridge+1.89*cloud.w;
  let heat = heatProfile(r)*0.41+shock-0.66*height-3.20+1.39*burst;
  let jet = exp2(clamp(heat,-11.0,4.25));
  let tint = thermal(heat-0.46+1.15*air.y);
  let arc = layer*exp2(clamp(11.4*filament+3.6*energy+1.42*burst-height-1.16,-18.0,4.05));
  let light = jet*tint + vec3f(0.68,0.51,0.45)*arc + vec3f(0.001,0.003,0.006);
  // A dense, thermally emitting midplane sits beneath the broken corona.
  // Scale extinction inversely with r to keep vertical optical depth
  // independent of local scale height. Mix emissivities before absorption.
  let z0 = (h-0.008*base.z-0.005*air.x-0.007*cloud.x)/0.0068;
  let body = (320.0/r)*exp2(-1.38*z0*z0);
  let bodyFlux = 0.32*heatProfile(r)+(4.55-1.62*surf)*energy+(10.8+4.8*surf)*filament+1.86*mass-1.34+1.92*ridge;
  let furnace = thermal(bodyFlux+0.29)*exp2(clamp(bodyFlux,-7.2,3.9));
  // Dense gas cools as it expands above a few pressure scale heights.
  // Keep compressed outflows bright near their base, with a transparent
  // upper atmosphere between the finer, magnetically confined strands.
  let skin = abs(h)-0.011*core-0.003*burst;
  let envelope = 1.0-smoothstep(0.022,0.043,skin);
  let atmosphereDepth = (3.43+0.97*core)*tau*envelope;
  let total = body+atmosphereDepth;
  let photosphere = mix(1.0,0.29+0.15*core,surf);
  let corona = mix(1.0,0.20+0.096*core,surf);
  let source = (body*furnace*photosphere+atmosphereDepth*light*corona)/max(1e-6,total);
  return vec4f(mix(normal,source,detail),mix(extinction,total,detail));
}

// Integrate the incoming half of each curved ray in a single depth order.
// No infinite sheet at zero inclination. Gas along a grazing ray absorbs
// light from deeper layers as well as all higher-order lensed images.
// d²p/dλ² = -3 b² p / (2 r⁵), and |dp/dλ|² = 1 + b²/r³.
fn atmosphere(radial:vec3f,tangent:vec3f,dr:f32,b:f32,invR:f32,pixel:f32) -> VolumeSample {
  let clear = vec4f(0.0,0.0,0.0,1.0);
  let empty = VolumeSample(clear,clear);
  let eye = f.eye.xyz;
  let outer = 14.55;
  let lowAngle = b*max(0.0,1.0/outer-invR);
  // y/r is a sinusoid in orbital angle. If both endpoints clear
  // the atmosphere on the same side so does the entire near arc.
  let firstY = cos(lowAngle)*radial.y+sin(lowAngle)*tangent.y;
  if (dr>=0.0 && invR<1.0/outer) {return empty;}
  let ceiling = 0.12+0.04*f.flight.y;
  if (min(firstY,tangent.y)>ceiling || max(firstY,tangent.y)<-ceiling) {return empty;}

  let orbit = currents();
  let grav = -1.5*b*b;
  let L = (radial.z*tangent.x-radial.x*tangent.z)*b;
  var p = eye;
  var v = dr*radial+(b*invR)*tangent;
  var r = 1.0/invR;
  var g = grav/(r*r*r*r*r);
  var dist = 0.0;
  var prev = 0.0;
  var moment = 0.0;
  var light = vec3f(0.0);
  var transmit = 1.0;
  var foreground = clear;
  // Chase coordinates use a miniature hull. Set its optical distance
  // within the gas, and stop integrating the nearer column at that depth.
  let shipDepth = 0.068/invR;
  // Flight blends modes exponentially. Finish fading the extra samples
  // before the long, almost invisible tail of the transition to free flight.
  let mode = f.flight.y*smoothstep(0.125,0.40,f.flight.y);
  let surf = mode*(1.0-smoothstep(0.125,0.205,abs(radial.y)));
  let far = smoothstep(13.3,19.1,r);
  let grazing = 1.0-smoothstep(0.035,0.44,abs(radial.y));
  let view = vec2f(far,grazing);
  let stride = 0.034-0.008*far;
  for (var i=0; i<108; i++) {
    let away = dot(p,v);
    let depth = dot(p,radial);
    if (r<2.35 || depth<0.0 || (away>=0.0 && r>outer) || transmit<0.001) { break; }
    let h = p.y/r;
    let skin = abs(h);
    let detail = 1.0-smoothstep(0.32,0.69,dist/r);
    let core = 1.0-smoothstep(5.4,8.44,r);
    let extent = 0.071+0.041*core;
    // Skip empty local space above the pressure envelope while
    // retaining the full integration domain in the distant gas.
    let cutoff = select(extent,0.046+0.011*core,detail>=1.0);
    let region = surf*(1.0-smoothstep(0.19,0.35,dist/r));
    let outside = max((skin-extent)*r,r-outer);
    let inPlume = region>0.0001 && skin>0.004 && skin<0.152 && r<outer;
    // Use a continuous step size. Avoid noisy world-space shell boundaries
    // from rounding to a fixed distance or randomly shifting ray origins.
    let close = 1.0-smoothstep(0.2,0.73,dist/r);
    let angularStep = r*(stride-0.012*close)*inverseSqrt(1.0+52.0*v.y*v.y);
    // Spend the most samples on gas between the lens and hull.
    let baseline = min(angularStep,0.037+dist*0.045);
    let step = min(0.19*r,max(baseline,0.76*outside));
    let plumeStep = min(angularStep,0.0051*r+dist*0.069);
    var ds = mix(step,plumeStep,region);
    if (i==0) { ds *= 0.5; }
    if (((outside<0.0 && skin<cutoff) || inPlume) && dist>min(0.085,0.008*r)) {
      let uv = polar(p.xz,r);
      let base = column(uv);
      let air = transport(vec3f(uv,0.5+h/0.24));
      let level = log2(max(1.0,max(dist*pixel,ds*0.009)*1780.0/r));
      let fine = 1.0-smoothstep(0.25,0.42,dist/r);
      let edge = (1.0-smoothstep(0.63*extent,extent,skin))*smoothstep(0.0,0.36,depth/r);
      let cover = edge*smoothstep(0.085,0.75,dist);
      var source = vec4f(0.0);
      if (skin<cutoff && cover>0.0) {
        let cell = gas(uv,r,h,orbit,base,air,level,core,detail,fine,view,smoothstep(0.02,0.57,depth/r));
        source = vec4f(cell.rgb,1.0)*(cell.a*cover);
      }
      if (inPlume) {
        let weight = region*smoothstep(0.008,0.036,dist/r);
        source += eruption(uv,r,h,base,air,max(0.0,level-1.0),weight);
      }
      let cellWidth = 0.5*(prev+ds);
      let tau = cellWidth*bounds(r)*source.a;
      let opacity = 1.0-exp2(-tau);
      let color = transmit*source.rgb/max(1e-7,source.a);
      if (surf>0.0 && dist-0.5*prev<shipDepth) {
        var through = 1.0-opacity;
        if (dist+0.5*ds>shipDepth) {
          through = exp2(-tau*((shipDepth-dist+0.5*prev)/cellWidth));
        }
        foreground = vec4f(light+(1.0-through)*color,transmit*through);
      }
      let emission = opacity*color;
      light += emission;
      moment += emission.r*r;
      transmit *= 1.0-opacity;
    }
    prev = ds;
    dist += ds;
    v += 0.5*ds*g*p;
    p += ds*v;
    r = max(0.1,length(p));
    g = grav/(r*r*r*r*r);
    v += 0.5*ds*g*p;
  }
  let radius = clamp(moment/max(1e-6,light.r),2.35,outer);
  let gain = f.look.z*clamp(1.0-0.105*L,0.53,1.58);
  let nearGas = mix(clear,vec4f(spectral(foreground.rgb,1.0/invR,L)*gain,foreground.a),smoothstep(0.0,0.4,surf));
  return VolumeSample(vec4f(spectral(light,radius,L)*gain,transmit),nearGas);
}
