import * as THREE from 'three'

/**
 * The last pass: glow and film curve, then glass, grain and lightspeed.
 *
 *   uStreak  stars stretching into starlines, 0..1; past COVER nothing else can be seen
 *   uLeap    how far the starlines have come
 *   uTunnel  inside hyperspace, 0..1, opening from the middle
 *   uFlash   the burst at either end, 0..1
 *   uRush    edge blur while the camera dives
 */
export const COVER = 0.72
export const LENS = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, tGlow: { value: null as THREE.Texture | null }, uGlow: { value: 0 }, uGlowPx: { value: new THREE.Vector2() }, uStreak: { value: 0 }, uLeap: { value: 0 }, uTunnel: { value: 0 }, uFlash: { value: 0 }, uRush: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uEye: { value: new THREE.Vector2(0.5, 0.5) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tGlow; uniform float uGlow; uniform vec2 uGlowPx; uniform float uStreak, uLeap, uTunnel, uFlash, uRush, uTime, uAspect; uniform vec2 uEye; varying vec2 vUv;
    float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    // Value noise that closes up on itself after per cells across, so it wraps round a tunnel.
    float vn(vec2 p,float per){ vec2 i=floor(p), f=fract(p), u=f*f*(3.-2.*f); float x0=mod(i.x,per), x1=mod(i.x+1.,per);
      return mix(mix(h1(vec2(x0,i.y)),h1(vec2(x1,i.y)),u.x),mix(h1(vec2(x0,i.y+1.)),h1(vec2(x1,i.y+1.)),u.x),u.y); }

    // Walls of cloud going by, combed into threads by their speed, and one bright way out ahead.
    vec3 tunnel(vec2 q){
      float t=uTime; q+=vec2(.055*sin(t*.83),.035*cos(t*.61));
      float r=length(q)+1e-4, z=1.15*pow(r,-.55), a=atan(q.y,q.x)/6.28318+.5+z*.008+t*.016;
      float w=vn(vec2(a*4.,z*.8+t*1.0),4.);
      float big=vn(vec2(a*4.+w*.7,z*.8+t*1.3+7.),4.), n=vn(vec2(a*7.+w*1.1,z*1.5+t*2.4),7.)*.46+vn(vec2(a*17.+w*1.6,z*2.7+t*4.1),17.)*.32+vn(vec2(a*41.+w*2.,z*4.3+t*6.3),41.)*.22;
      float comb=vn(vec2(a*190.,z*1.1+t*4.5),190.)*.55+vn(vec2(a*430.,z*.8+t*6.),430.)*.45, far=smoothstep(.05,.42,r);
      n=n*.72+big*.36;
      vec3 c=mix(vec3(.008,.055,.24),vec3(.03,.19,.52),smoothstep(.28,.60,n));
      c=mix(c,vec3(.17,.42,.80)*(.72+.55*comb),smoothstep(.52,.70,n)*mix(.6,.92,far));
      c=mix(c,vec3(.58,.84,1.)*(.80+.40*comb),smoothstep(.62,.84,n)*mix(.8,.9,far));
      c+=vec3(.07,.16,.36)*(comb-.48)*far*.5;
      c*=mix(vec3(.30,.36,.46),vec3(1.1),smoothstep(.22,.52,big));
      // The way out: a white hole in torn cloud.
      float l=log(r), puff=vn(vec2(a*7.+w*.7,-l*1.3+t*.9),7.)*.42+vn(vec2(a*17.+w*1.1,-l*2.3+t*1.5),17.)*.33+vn(vec2(a*43.+w*1.5,-l*3.6+t*2.3),43.)*.25;
      c+=vec3(.40,.70,1.)*smoothstep(.38,.74,puff)*exp(-pow((r-.02)/(.05+.14*big),2.))*1.1;
      return c+vec3(.08,.27,.62)*exp(-r*7.)*.8+vec3(.50,.80,1.)*exp(-r*r*420.)*.9+vec3(1.)*exp(-r*r*1500.);
    }
    // Every star runs its own straight line out of the middle; at speed each point of light is a long stroke.
    // rgb: the strokes and their shine. The slate they are drawn on comes in back.
    vec3 starlines(vec2 q,float s,out vec3 back){
      float r=length(q)+1e-4, a=atan(q.y,q.x)/6.28318+.5, px=fwidth(q.y); vec3 c=vec3(0.);
      float fan=vn(vec2(a*9.,2.),9.)*.6+vn(vec2(a*31.,5.),31.)*.4;
      back=mix(vec3(.16,.26,.34),vec3(.40,.57,.67),smoothstep(.28,.70,fan)*smoothstep(1.7,.2,r))*mix(.82,1.,smoothstep(.0,.10,r));
      for(int L=0;L<6;L++){
        float F=float(L), N=47.+F*31., x=a*N+F*.37, id=mod(floor(x),N), f=abs(fract(x)-.5)*2., n=h1(vec2(id,F*7.+3.)), m=h1(vec2(id,F*3.+11.));
        float k=(.10+.62*n)*1.5, u=k/r+uLeap*(.7+.6*m)+m*31., cell=floor(u), y=fract(u), h=h1(vec2(cell+.5,id*1.7+F));
        if(h<mix(.72,.20,smoothstep(.28,.60,fan))) continue;
        // Close to the middle strokes are smaller than a pixel: there, show how much of the way they fill.
        float fine=k*px/(r*r), fill=mix(.05,.30+.62*h,smoothstep(.05,.95,s)), dash=mix(smoothstep(0.,.05+fine,y)*smoothstep(fill,fill*.86-fine,y),fill*.7,smoothstep(.35,1.1,fine));
        float wide=max((.0013+.0125*m*m*m)*(.35+.65*s)*N/3.14159,1.1*px*N/(6.28318*r)*2.), line=smoothstep(wide,wide*.45,f), shine=pow(max(0.,1.-f),3.);
        c+=dash*(mix(vec3(.62,.82,.89),vec3(1.),step(.5,fract(h*7.)))*line*(.6+.4*h)*mix(.55,1.,smoothstep(.05,.3,r))+vec3(.26,.46,.56)*shine*.40*s*smoothstep(.05,.35,r));
      }
      return c*smoothstep(.012,.06,r);
    }
    void main(){
      vec2 d=vUv-uEye, q=vec2(d.x*uAspect,d.y); vec3 c=vec3(0.);
      float open=clamp(uTunnel*2.5-length(q)*1.25,0.,1.); open=open*open*(3.-2.*open);
      if(uStreak<${COVER}){
        if(uRush>.002){ float k=uRush*.16*smoothstep(.02,.55,dot(q,q)), w=0., j=h1(gl_FragCoord.xy*.017+fract(uTime)); /* dithered, or ten taps read as ten copies */ for(int i=0;i<10;i++){ float x=(float(i)+j)/10.; c+=texture2D(tDiffuse,uEye+d*(1.-x*k)).rgb*(1.-x*.6); w+=1.-x*.6; } c/=w; }
        else { vec2 o=(vUv-.5)*dot(vUv-.5,vUv-.5)*.0032; c=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b); }
        if(uGlow>0.){ vec2 g=uGlowPx*.75; c+=(texture2D(tGlow,vUv+g).rgb+texture2D(tGlow,vUv-g).rgb+texture2D(tGlow,vUv+vec2(g.x,-g.y)).rgb+texture2D(tGlow,vUv+vec2(-g.x,g.y)).rgb)*.25*uGlow; }
        #ifdef TONE_MAPPING
          c=toneMapping(c);
        #endif
        c=linearToOutputTexel(vec4(c,1.)).rgb;
      }
      if(uStreak>.002&&open<.999){ vec3 back, l=starlines(q,uStreak,back); c=mix(c,back,smoothstep(.10,${COVER},uStreak))+l*smoothstep(0.,.25,uStreak); }
      if(open>.001) c=mix(c,tunnel(q),open);
      vec2 v=vUv-.5; c*=1.-smoothstep(.16,.62,dot(v,v)*1.55)*mix(.55,.2,open);
      c=mix(c,vec3(.86,.94,1.),uFlash*(.28+.72*exp(-dot(q,q)*3.5)));
      c+=(h1(vUv*vec2(1613.,971.)+fract(uTime)*7.)-.5)*.016;
      gl_FragColor=vec4(c,1.);
    }`,
}
