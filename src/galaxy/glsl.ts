/**
 * GLSL shared by every procedural surface: noise, cells, tone helpers.
 *
 * Every loop's end is a value the compiler cannot know. Given a constant, Direct3D's
 * compiler writes each turn out in full, and the planets took eight seconds to build.
 */
export const NOISE = /* glsl */ `
vec3 hash3(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float hash1(float n){ return fract(sin(n*127.1)*43758.5453); }
float noise(vec3 x){
  vec3 i=floor(x), f=fract(x), u=f*f*f*(f*(f*6.-15.)+10.);
  #define G(o) dot(hash3(i+o)*2.-1., f-o)
  return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),u.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),u.x),u.y),
             mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),u.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),u.x),u.y),u.z);
}
float fbm(vec3 p,int o){ float s=0.,a=.5; int n=p.x<1e9?o:0; for(int i=0;i<n;i++){ s+=a*noise(p); p=p*2.03+vec3(17.1,3.7,9.2); a*=.5; } return s; }
float ridged(vec3 p,int o){ float s=0.,a=.5,w=1.; int n=p.x<1e9?o:0; for(int i=0;i<n;i++){ float r=1.-abs(noise(p))*1.7; r*=r; s+=a*r*w; w=clamp(r*1.6,0.,1.); p=p*2.07+vec3(5.3,1.1,7.9); a*=.5; } return s; }
/** Nearest and second-nearest feature distance, plus the nearest cell's own hash. */
vec3 cells(vec3 x){
  vec3 i=floor(x), f=fract(x); float a=9.,b=9.,h=0.;
  int n=x.x<1e9?27:0;
  for(int k=0;k<n;k++){
    vec3 g=vec3(k%3,(k/3)%3,k/9)-1., r=hash3(i+g), d=g+r-f; float l=dot(d,d);
    if(l<a){ b=a; a=l; h=r.x; } else if(l<b) b=l;
  }
  return vec3(sqrt(a),sqrt(b),h);
}
`

/** World size of one screen pixel at a given view distance. Needs uPx = 2·tan(fov/2)/height. */
export const MIN_PX = /* glsl */ `uniform float uPx; float pxAt(float dist){ return uPx*dist; }`
