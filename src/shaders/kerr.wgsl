// Backward Kerr geodesics in Mino time. Distances in M, return in Rs.
// E is the angular direction in a basis co-rotating with frame drag.
// Integrate E in Cartesian coordinates to avoid singularities at the pole.
struct RayConstants {
  h:f32, spin:f32, xi:f32, b:f32, q:f32, c:f32,
}
// The radial coordinate is u = M/r. Integrate its second-order
// polynomial directly through turning points. The first three lanes
// carry the direction on a unit sphere with the axial drag removed.
// Velocities and accelerations already include h and h², respectively.
fn force(x:vec4f,k:RayConstants)->vec4f {
  let u=x.w;
  let a2=k.spin*k.spin;
  let weight=k.b+2.0*a2*x.y*x.y;
  let acc=u*((a2-k.b)+u*(3.0*k.c-2.0*a2*k.q*u));
  return (k.h*k.h)*vec4f(vec3f(0.0,a2*x.y,0.0)-weight*x.xyz,acc);
}
fn dragRate(u:f32,k:RayConstants)->f32 {
  let au = k.spin*u;
  return -au*(2.0-k.xi*au)/max(0.0001,1.0-2.0*u+au*au);
}
fn spinY(p:vec3f,theta:f32)->vec3f {
  let c=cos(theta);
  let s=sin(theta);
  return vec3f(p.x*c+p.z*s,p.y,p.z*c-p.x*s);
}
fn traceKerr(radial:vec3f,ray:vec3f,R:f32,a:f32)->LightPath {
  let y=vec3f(0.0,1.0,0.0);
  let azimuth=cross(y,radial);
  let st=length(azimuth);
  let east=select(vec3f(1.0,0.0,0.0),azimuth/max(1e-9,st),st>1e-7);
  let north=cross(radial,east);
  let pphi=dot(ray,east);
  let ptheta=dot(ray,north);
  let dr=dot(ray,radial);
  let ct2=radial.y*radial.y;
  let a2=a*a;
  let RR=R*R;
  let D=RR-2.0*R+a2;
  let S=RR+a2*ct2;
  let A=(RR+a2)*(RR+a2)-a2*D*st*st;
  let w=2.0*a*R/A;
  // Initial constants of motion in the locally nonrotating tetrad.
  // xi is Lz/E, q is Carter's Q/E², b = q+xi². Photon momentum is
  // opposite the traced direction. Work in M, not Schwarzschild radii.
  let signed=-pphi*sqrt(A/S);
  let energy=sqrt(D*S/A)+w*signed*st;
  let xi=signed*st/energy;
  let vertical=ptheta*sqrt(S)/energy;
  let horizontal=-signed/energy;
  let b=vertical*vertical+horizontal*horizontal-a2*ct2;
  let q=b-xi*xi;
  let h=0.158/sqrt(max(1.0,b+a2));
  let k=RayConstants(h,a,xi,b,q,b+a2-2.0*a*xi);
  let horizon=1.0/(1.0+sqrt(max(0.0,1.0-a2)));
  var x=vec4f(radial,1.0/R);
  var v=h*vec4f(east*horizontal+north*vertical,-dr*sqrt(D*S)/(RR*energy));
  var drag=0.0;
  var trace:LightPath;
  trace.L = -0.5*xi;
  var n=0;
  var yawRate=h*dragRate(x.w,k);
  // Most rays finish after a few dozen steps. Skimming the prograde
  // orbit at near-extreme spin can require many extra turns.
  for(var j=0;j<384;j++){
    // Fourth-order three-stage Runge-Kutta-Nystrom.
    let first=force(x,k);
    let xm=x+0.5*v+0.125*first;
    let mid=force(xm,k);
    let last=force(x+v+0.5*mid,k);
    let next=x+v+(first+2.0*mid)/6.0;
    let vn=v+(first+4.0*mid+last)/6.0;
    let middleRate=h*dragRate(xm.w,k);
    let endRate=h*dragRate(next.w,k);
    let angular=(yawRate+4.0*middleRate+endRate)/6.0;
    let escaped=next.w<=0.0;
    let crosses=((x.y>=0.0)!=(next.y>=0.0)) && n<3;
    if (crosses || escaped) {
      // Hermite dense output for the equator and outgoing sky.
      let p=3.0*(next-x)-2.0*v-vn;
      let l=2.0*(x-next)+v+vn;
      for(var m=0;m<2;m++) {
        if ((m==0 && !crosses) || (m==1 && !escaped)) {continue;}
        let component=1+2*m;
        var s=clamp(x[component]/(x[component]-next[component]),0.0,1.0);
        let slope=v[component]+s*(2.0*p[component]+3.0*s*l[component]);
        if (abs(slope)>1e-12) {
          s=clamp(s-(x[component]+s*(v[component]+s*(p[component]+s*l[component])))/slope,0.0,1.0);
        }
        let hit=x+s*(v+s*(p+s*l));
        let linear=2.0*middleRate-1.5*yawRate-0.5*endRate;
        let quadratic=angular-yawRate-linear;
        let rot=drag+s*(yawRate+s*(linear+s*quadratic));
        let pos=spinY(hit.xyz,rot);
        if (m==1) {
          trace.sky=normalize(pos);
        } else if(hit.w>0.0 && hit.w<horizon) {
          let phi=(f32(j)+s)*h*sqrt(max(0.0,b));
          trace.hit[n]=vec4f(pos.xz*0.5/hit.w,2.0*hit.w,phi);
          // Keep all positions for screen derivatives. Velocity is only
          // used when a crossing lies within the photosphere.
          if (emitting(1.0/(2.0*hit.w))) {
            let vel=(v+s*(2.0*p+3.0*s*l))/h;
            let speed=spinY(vel.xyz,rot)+dragRate(hit.w,k)*cross(y,pos);
            trace.velocity[n]=hit.w*speed-vel.w*pos;
          }
          n++;
        }
      }
    }
    if (escaped || next.w>=horizon) {break;}
    x=next;
    v=vn;
    drag+=angular;
    yawRate=endRate;
  }
  return trace;
}

// Keep the two calls to scene specialized to their own solver.
// At full weight only Kerr contributes. During Auto's transition,
// retire the long central rays first and blend radiance in a soft band.
@fragment fn spinning(@location(0) uv:vec2f) -> @location(0) vec4f {
  let ray=sight(uv);
  let R=length(f.eye.xyz);
  let veil=incomingGas(uv);
  let visible=needsPath(veil);
  var path:LightPath;
  let p=uv-vec2f(0.5);
  let delay=0.76*min(1.0,2.25*dot(p,p));
  let quick=smoothstep(delay,delay+0.24,1.0-f.spin.w);
  let trace=visible && quick<1.0;
  if (trace) {path=traceKerr(f.eye.xyz/R,ray,2.0*R,f.spin.z);}
  let primary=scene(veil,ray,true,path,trace);
  if (f.spin.w>=1.0) {return primary;}
  var empty:LightPath;
  let fallback=scene(veil,ray,false,empty,visible && quick>0.0);
  return primary*(1.0-quick)+quick*fallback;
}
