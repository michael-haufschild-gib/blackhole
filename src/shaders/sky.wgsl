// Project angular separations through the complete inverse Jacobian of the
// lens. The lens moves and duplicates stars. The camera's point spread is
// round, even where the angular magnification is highly anisotropic.
fn stars(uv:vec2f,dx:vec2f,dy:vec2f,latitude:f32,count:f32) -> vec3f {
  let bands = vec2f(count,0.5*count);
  let p = uv*bands;
  let cell = floor(p);
  var h = fract(cell.xyx*vec3f(0.1031,0.1030,0.0973));
  h += dot(h,h.yzx+33.33);
  let seed = fract((h.xxy+h.yzz)*h.zyx);
  let delta = fract(p)-0.19-0.62*seed.xy;
  let u = dx*bands;
  let v = dy*bands;
  let area = u.x*v.y-u.y*v.x;
  let jac = vec2f(delta.x*v.y-delta.y*v.x,delta.y*u.x-delta.x*u.y);
  let radius2 = dot(jac,jac)/max(1e-19,area*area);
  let footprint = max(length(u),length(v));
  let unresolved = 1.0-smoothstep(0.07,0.21,footprint);
  let magnitude = pow(seed.z,8.1)*latitude;
  let giant = magnitude*magnitude;
  let tint = mix(vec3f(0.497,0.749,1.0),vec3f(1.0,0.794,0.49),seed.y);
  let spot = exp2(-1.92*radius2) + 0.028*giant*exp2(-0.156*radius2);
  return tint*(spot*unresolved*magnitude*(0.56+2.9*giant));
}

fn universe(dir:vec3f,dx:vec3f,dy:vec3f) -> vec3f {
  let uv = vec2f(fract(0.6408521+bearing(dir.x,-dir.z)/TAU), 0.5-asin(clamp(dir.y,-1.0,1.0))/PI);
  let latitude = max(0.0001,length(dir.xz));
  let horizontal = vec3f(-dir.z,0.0,dir.x)/latitude;
  let vertical = cross(horizontal,dir);
  let lon = horizontal/(TAU*latitude);
  let lat = -vertical/PI;
  let u = vec2f(dot(dx,lon),dot(dx,lat));
  let v = vec2f(dot(dy,lon),dot(dy,lat));
  let dims = vec2f(textureDimensions(sky));
  let span = max(length(u*dims),length(v*dims));
  let lod = log2(max(1.0,span));
  // Longitude repeats but a footprint at either pole must not wrap
  // onto light from the other hemisphere.
  let edge = min(0.5,0.5*exp2(min(8.0,ceil(lod)))/dims.y);
  let point = vec2f(uv.x,clamp(uv.y,edge,1.0-edge));
  let nebula = textureSampleLevel(sky,linearRepeat,point,lod).rgb;
  let giants = stars(uv,u,v,latitude,462.0);
  let members = stars(uv,u,v,latitude,786.0);
  let density = 0.034+0.34*smoothstep(0.024,0.23,nebula.g);
  let lights = 0.69*giants + density*members;
  // Near a caustic, a tiny patch of diffuse light can cover half the
  // frame. Fade unresolved dust as the two derivatives become collinear.
  let jacobian = abs(u.x*v.y-u.y*v.x);
  let stretch = 1.0-smoothstep(0.0,0.18,jacobian/max(1e-12,dot(u,u)+dot(v,v)));
  let diffuse = pow(nebula,vec3f(1.61))*1.16*(1.0-0.75*stretch);
  return (diffuse+lights)*f.look.w;
}
