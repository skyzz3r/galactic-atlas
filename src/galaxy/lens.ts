import * as THREE from 'three'

/**
 * The last pass: glow and film curve, then glass, grain and lightspeed.
 *
 *   uStreak  stars stretching into starlines, 0..1; past COVER nothing else can be seen
 *   uLeap    how far the starlines have come
 *   uTunnel  inside hyperspace, 0..1, opening from the middle
 *   uFlash   the burst at either end, 0..1
 *   uRush    edge blur while the camera dives
 *
 * With STUDIO defined it also grades: exposure to grain, a LUT, a hologram, a see-through or
 * plain background. The map itself runs without any of that.
 */
export const COVER = 0.72
export const LENS = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, tGlow: { value: null as THREE.Texture | null }, uGlow: { value: 0 }, uGlowPx: { value: new THREE.Vector2() }, uStreak: { value: 0 }, uLeap: { value: 0 }, uTunnel: { value: 0 }, uFlash: { value: 0 }, uRush: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uEye: { value: new THREE.Vector2(0.5, 0.5) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse, tGlow; uniform float uGlow; uniform vec2 uGlowPx; uniform float uStreak, uLeap, uTunnel, uFlash, uRush, uTime, uAspect; uniform vec2 uEye; varying vec2 vUv;
    #ifdef STUDIO
      uniform highp sampler3D tLut; uniform float uExposure, uContrast, uFade, uSat, uTemp, uTint, uSplit, uLut, uWide, uAberr, uVig, uGrain, uSharp, uHolo, uLines, uGlitch, uCover, uBars, uClear, uBack, uPart; uniform vec3 uShadow, uLight, uHoloCol, uCoverCol, uBackCol; uniform vec2 uPix;
    #endif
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
    #ifdef STUDIO
      // Rows torn sideways, a few at a time, as a bad signal does.
      vec2 torn(vec2 p){ float t=floor(uTime*18.), row=floor(p.y*42.), band=floor(p.y*7.+h1(vec2(t,3.))*7.); float k=step(1.-uGlitch*.55,h1(vec2(band,t)))*(h1(vec2(row,t))-.5)*.11*uGlitch+(h1(vec2(row,t+9.))-.5)*.006*uGlitch; return vec2(clamp(p.x+k,0.,1.),p.y); }
      // The film curve and the screen's own, as three applies them to the map. Written out, for three leaves both off when it draws to anything but the screen.
      vec3 developed(vec3 c){
        c=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*(c*1.12/.6);
        c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); c=clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*c,0.,1.);
        return mix(pow(c,vec3(.41666))*1.055-vec3(.055),c*12.92,vec3(lessThanEqual(c,vec3(.0031308)))); }
      float grey(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
      vec3 grade(vec3 c){
        c=uContrast>0.?mix(c,c*c*(3.-2.*c)*mix(vec3(1.),c*.4+.6,.5),uContrast*1.15):mix(c,c*.55+.16,-uContrast); c=mix(vec3(grey(c)),c,uSat); c=max(c,0.);
        float g=clamp(grey(c),0.,1.); c=mix(c,c*mix(uShadow*1.6+.35,uLight*.75+.45,smoothstep(.05,.75,g))+uShadow*.045*(1.-g),uSplit);
        c=mix(c,vec3(.055,.065,.085)+c*.90,uFade); c=clamp(c,0.,1.);
        if(uLut>0.){ float n=float(textureSize(tLut,0).x); c=mix(c,texture(tLut,c*(n-1.)/n+.5/n).rgb,uLut); }
        return c; }
    #endif
    void main(){
      #ifdef STUDIO
        #define T uv
        vec2 uv=uGlitch>0.?torn(vUv):vUv; float A=1.;
      #else
        #define T vUv
      #endif
      vec2 d=T-uEye, q=vec2(d.x*uAspect,d.y); vec3 c=vec3(0.);
      float open=clamp(uTunnel*2.5-length(q)*1.25,0.,1.); open=open*open*(3.-2.*open);
      if(uStreak<${COVER}){
        if(uRush>.002){ float k=uRush*.16*smoothstep(.02,.55,dot(q,q)), w=0., j=h1(gl_FragCoord.xy*.017+fract(uTime)); /* dithered, or ten taps read as ten copies */ for(int i=0;i<10;i++){ float x=(float(i)+j)/10.; c+=texture2D(tDiffuse,uEye+d*(1.-x*k)).rgb*(1.-x*.6); w+=1.-x*.6; } c/=w; }
        else {
          vec2 o=(T-.5)*dot(T-.5,T-.5)*.0032;
          #ifdef STUDIO
            o=o*uAberr+vec2(uGlitch*.004*step(.8,h1(vec2(floor(uTime*18.),7.))),0.);
          #endif
          vec4 mid=texture2D(tDiffuse,T); c=vec3(texture2D(tDiffuse,T+o).r,mid.g,texture2D(tDiffuse,T-o).b);
          #ifdef STUDIO
            if(uSharp>0.) c=max(c+(c*4.-texture2D(tDiffuse,T+vec2(uPix.x,0.)).rgb-texture2D(tDiffuse,T-vec2(uPix.x,0.)).rgb-texture2D(tDiffuse,T+vec2(0.,uPix.y)).rgb-texture2D(tDiffuse,T-vec2(0.,uPix.y)).rgb)*uSharp*.45,0.);
          #endif
        }
        #ifdef STUDIO
          if(uClear>0.) A=texture2D(tDiffuse,T).a;
        #endif
        if(uGlow>0.){ vec2 g=uGlowPx*.75; c+=(texture2D(tGlow,T+g).rgb+texture2D(tGlow,T-g).rgb+texture2D(tGlow,T+vec2(g.x,-g.y)).rgb+texture2D(tGlow,T+vec2(-g.x,g.y)).rgb)*.25*uGlow; }
        #ifdef STUDIO
          // Light smeared sideways by the glass, as anamorphic lenses do; only what is really bright.
          if(uWide>0.){ vec3 w=vec3(0.); float j=h1(gl_FragCoord.xy*.013)-.5; for(int i=-9;i<=9;i++){ float x=(float(i)+j)/9.; vec3 s=texture2D(tGlow,T+vec2(x*abs(x)*.34,0.)).rgb; w+=s*s/(s+1.4)*exp(-x*x*2.2); } c+=w*vec3(.35,.62,1.)*uWide*.12; }
          c*=uExposure*vec3(1.+.34*uTemp+.08*uTint,1.+.03*uTemp-.16*uTint,1.-.36*uTemp+.12*uTint);
        #endif
        #ifdef STUDIO
          c=developed(c);
          if(uHolo>0.){ float g=pow(clamp(grey(c)*1.25+.02,0.,1.),.82), row=.5+.5*sin(vUv.y/uPix.y*1.2566), roll=smoothstep(.0,.5,fract(vUv.y*.7-uTime*.11))*smoothstep(1.,.5,fract(vUv.y*.7-uTime*.11));
            vec3 h=(uHoloCol*g*1.35+vec3(pow(g,4.))*.55)*(1.-uLines*.5*row)*(.90+.10*sin(uTime*37.)*sin(uTime*11.3))+uHoloCol*(.018+.03*roll)*(uClear>0.?0.:1.); c=mix(c,h,uHolo); }
          c=grade(c);
        #else
          #ifdef TONE_MAPPING
            c=toneMapping(c);
          #endif
          c=linearToOutputTexel(vec4(c,1.)).rgb;
        #endif
      }
      if(uStreak>.002&&open<.999){ vec3 back, l=starlines(q,uStreak,back); c=mix(c,back,smoothstep(.10,${COVER},uStreak))+l*smoothstep(0.,.25,uStreak); }
      if(open>.001) c=mix(c,tunnel(q),open);
      vec2 v=vUv-.5; float dark=smoothstep(.16,.62,dot(v,v)*1.55)*mix(.55,.2,open);
      #ifdef STUDIO
        c*=max(0.,1.-dark*uVig*(uClear>0.?0.:1.));
        c=mix(c,vec3(.86,.94,1.),uFlash*(.28+.72*exp(-dot(q,q)*3.5))); float jumping=max(max(smoothstep(.10,${COVER},uStreak),open),uFlash);
        if(uClear>0.) A=clamp(max(max(A,jumping),max(c.r,max(c.g,c.b))),0.,1.);
        c=clamp(c,0.,1.); c=mix(c,uCoverCol,uCover); A=mix(A,1.,uCover);
        // Bars down to 2.39 to 1.
        if(uBars>0.){ float shut=(1.-min(1.,uAspect/2.39))*.5*uBars, y=min(vUv.y,1.-vUv.y); if(y<shut){ c=vec3(0.); A=1.; } }
        // Seen in the studio: the plain colour behind, or squares where the export will be see-through.
        if(uBack>0.){ vec2 sq=floor(vUv/uPix/14.); vec3 b=uBack>1.5?vec3(mod(sq.x+sq.y,2.)<1.?.13:.19):uBackCol; c+=b*(1.-A); A=1.; }
        // One of several moments that make up a frame: they are added up as light, not as code values.
        if(uPart>0.){ gl_FragColor=vec4(pow(c,vec3(2.2)),A)*uPart; return; }
        c+=(h1(vUv*vec2(1613.,971.)+fract(uTime)*7.)-.5)*.016*uGrain;
        gl_FragColor=vec4(c,A);
      #else
        c*=1.-dark;
        c=mix(c,vec3(.86,.94,1.),uFlash*(.28+.72*exp(-dot(q,q)*3.5)));
        c+=(h1(vUv*vec2(1613.,971.)+fract(uTime)*7.)-.5)*.016;
        gl_FragColor=vec4(c,1.);
      #endif
    }`,
}
