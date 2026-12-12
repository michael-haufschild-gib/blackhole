// An extended compression front is swept back in azimuth as it rises.
// Integrate the cool, opaque upstream side as well as the hot current
// sheets on its face. Coordinates are angular and logarithmic in r.
fn eruption(uv:vec2f,r:f32,h:f32,base:vec4f,air:vec4f,level:f32,weight:f32) -> vec4f {
  let z = abs(h);
  let t = f.flight.w;
  let radial = uv.y*1.89-log(8.8/2.44);
  let orbit = uv.x - (0.114/TAU)*t;
  let foot = vec3f(4.0*orbit,1.29*radial,1.78*z-0.014*t)+vec3f(0.637,0.183,0.744);
  let field = textureSampleLevel(vapor,linearRepeat,foot,0.42)-vec4f(0.5);
  let sweep = z*(1.86 + 6.9*z + 1.28*field.z);
  let curve = 0.244*radial + 0.36*radial*radial + 0.074*field.y + 0.006*air.w;
  let along = orbit - (sweep + curve)/TAU;
  let delta = fract(35.0*along+0.278)-0.5;
  let top = 0.046+0.104*field.x+0.013*base.w+0.017*air.y;
  let life = smoothstep(0.004,0.018,z)*(1.0-smoothstep(top*0.36,max(0.025,top+0.018),z));
  let fade = life*weight*(1.0-smoothstep(0.25,0.44,abs(delta)));
  if (fade<0.001) {return vec4f(0.0);}
  let shear = 2.81/(r*sqrt(r));
  let lag = (0.114-shear)*sin(t*0.9)*0.54/TAU;
  let p = vec3f(17.0*(orbit+lag),5.68*radial,0.66*delta)
        +vec3f(-0.039,-0.005,-0.023)*t+0.115*field.zxy+0.043*air.xwy;
  let folds = textureSampleLevel(vapor,linearRepeat,p,level)-vec4f(0.5);
  let q = p+0.077*folds.zxy;
  let sub = textureSampleLevel(vapor,linearRepeat,vec3f(5.0,5.65,3.84)*q,level)-vec4f(0.5);
  let strands = vec3f(684.0*(orbit+lag),174.0*radial,304.0*z-36.0*along+0.73*t);
  // The smallest filaments exceed a pixel even near the ship.
  // Prefilter once and match RMS energy on the 64³ and 128³
  // tiles. The alpha channel contains finer, higher-variance detail.
  let nearGain = select(vec4f(1.035,1.035,1.035,1.22),vec4f(1.06,1.06,1.06,1.3),textureDimensions(vapor).x==64u);
  let fadeMip = smoothstep(0.0,0.47,level);
  let detailUV = strands+1.62*folds.xyz+1.11*field.xyz;
  let fine = textureSampleLevel(vapor,linearRepeat,detailUV,max(1.0,level+0.53))-vec4f(0.5);
  let detail = fine*mix(nearGain,vec4f(1.0),fadeMip);
  let eddy = folds+0.54*sub+0.17*detail;
  let depth = delta+0.124*eddy.z;
  let inlet = depth+0.087;
  let face = depth-0.043+0.065*sub.z;
  let hot = 0.66*base.w+0.51*air.y+2.2*sign(h)*air.z+0.45*abs(air.w);
  let mass = 1.56*eddy.x+1.82*eddy.z+0.84*base.z+1.12*air.x+1.36*field.x;
  let rho = exp2(clamp(mass-188.0*depth*depth,-18.0,2.2));
  let shock = exp2(-615.0*face*face);
  let shadow = exp2(-308.0*inlet*inlet);
  let trace = 1.73*sub.z+1.82*detail.x+1.72*detail.w;
  // Gas slips along the moving front. Very narrow strands carry
  // the brightest energy while the column itself stays in silhouette.
  let path = vec2f(24.0*(orbit+lag)-1.6*radial-0.187*t,1.32*delta+0.56*radial);
  let lane = fibers(path+vec2f(0.12,0.067)*folds.xy+0.011*sub.zw,level+1.04);
  let flux = 3.41*eddy.y+3.7*eddy.w+1.56*hot+2.96*shock-2.6*shadow+trace+8.7*lane-3.49;
  let color = mix(thermal(flux+0.34),vec3f(0.76,0.84,1.0),0.079+0.076*eddy.y);
  let source = exp2(clamp(flux,-8.0,4.7))*color;
  let tau = (69.0/r)*fade*rho;
  return vec4f(source*tau,tau);
}
