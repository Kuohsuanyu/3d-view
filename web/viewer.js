/* 3D 檢視器（WebGL2，沒有用任何外部函式庫）。
   能同時畫：高斯潑濺、上色網格、貼圖網格，以及一台可以在場域裡開的車。 */
'use strict';

const Viewer = (() => {
  const FONT = '"Microsoft JhengHei UI","Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
  const PROJ = `vec4 proj(vec3 c){return vec4(F.x*c.x*2./S.x,-F.y*c.y*2./S.y,(c.z-.1)/(c.z+.1)*c.z,c.z);}`;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const DYE = `float hs(vec3 a){a=fract(a*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float ns(vec3 a){vec3 k=floor(a),f=fract(a);f=f*f*(3.-2.*f);vec2 e=vec2(0,1);
  return mix(mix(mix(hs(k),hs(k+e.yxx),f.x),mix(hs(k+e.xyx),hs(k+e.yyx),f.x),f.y),mix(mix(hs(k+e.xxy),hs(k+e.yxy),f.x),mix(hs(k+e.xyy),hs(k+e.yyy),f.x),f.y),f.z);}
vec3 dye(int id,vec3 p){          // 這個零件在這一點的漆色。圖案跟著車身的立體位置走，管子和曲面都連得起來
  vec3 A=PC[id].rgb,B=PQ[id*3],C=PQ[id*3+1],D=PQ[id*3+2];int m=int(PC[id].a+.5);
  if(m<2)return A;
  if(m==7){float t=clamp((p.x-G.x)/G.y,0.,1.)*2.;return t<1.?mix(A,B,t):mix(B,C,t-1.);}
  p=p/G.z+40.;
  if(m==4)return fract((p.x+p.y+p.z)/.11)<.5?A:B;
  if(m==5){vec3 w=floor(p/.11+.3);return mod(w.x+w.y+w.z,2.)<1.?A:B;}
  if(m==6)return sin(p.x*62.+7.*ns(p*7.))>.15+.9*ns(p*13.)-.3?B:A;
  float a,b,d;
  if(m==3){vec3 g=(floor(p/.036)+.5)*.036;a=.7*ns(g*8.)+.3*ns(g*27.);b=.7*ns(g*9.+17.)+.3*ns(g*29.);d=.7*ns(g*10.+31.)+.3*ns(g*31.);}
  else{vec3 g=p*9.+.9*ns(p*21.);a=ns(g+3.);b=ns(g*1.15+17.);d=ns(g*1.4+31.);}
  vec3 o=A;if(a>.54)o=B;if(b>.6)o=C;if(d>.68)o=D;return o;
}`;

  const SPLAT_VS = `#version 300 es
precision highp float;precision highp int;precision highp usampler2D;
uniform usampler2D T0,T1;uniform mat4 V;uniform vec2 F,S;uniform vec4 O,clipR,lowR;uniform float clipZ,lowZ;
uniform vec4 PC[32];uniform vec3 PQ[96];uniform vec2 PK[32];uniform vec3 G,LF[2];in vec2 q;in uint i;out vec4 vc;out vec2 vp;
${DYE}
void main(){
  bool car=(i&0x80000000u)!=0u;uint k=i&0x7fffffffu;ivec2 a=ivec2(int(k&1023u)*2,int(k>>10));
  uvec4 A,B;if(car){A=texelFetch(T1,a,0);B=texelFetch(T1,a+ivec2(1,0),0);}else{A=texelFetch(T0,a,0);B=texelFetch(T0,a+ivec2(1,0),0);}
  vec3 p=uintBitsToFloat(A.xyz);gl_Position=vec4(0,0,2,1);if(!car&&(p.z>clipZ||p.x<clipR.x||p.y<clipR.y||p.x>clipR.z||p.y>clipR.w||(p.z<lowZ&&p.x>lowR.x&&p.y>lowR.y&&p.x<lowR.z&&p.y<lowR.w)))return;
  vec2 u=unpackHalf2x16(B.x),v=unpackHalf2x16(B.y),w=unpackHalf2x16(B.z);
  mat3 C=mat3(u.x,u.y,v.x,u.y,v.y,w.x,v.x,w.x,w.y)/1e4*exp2(2.*float(B.w>>8));mat3 R=mat3(V);
  int id=int(B.w&31u);
  if(!car&&id>29){vec3 l=LF[id-30];             // 可以升降的管線：分界以下整條移動，以上的吊繩拉長
    if(p.z<l.x)p.z-=l.z;else{float k=1.+l.z/(l.y-l.x);p.z=l.y-(l.y-p.z)*k;C[2]*=k;C[0].z*=k;C[1].z*=k;C[2].z*=k;}}
  if(car){float cs=cos(O.w),sn=sin(O.w);mat3 Q=mat3(cs,sn,0,-sn,cs,0,0,0,1);p=Q*p+O.xyz;R=R*Q;}
  vec4 c=V*vec4(p,1.);float z=c.z;if(z<.08)return;
  vec3 vz3=vec3(R[0][2],R[1][2],R[2][2]);float nf=car?1.:smoothstep(1.,2.5,z/sqrt(max(dot(vz3,C*vz3),1e-8)));if(nf<=0.)return;   // 緊貼鏡頭的長條點會被拉成光條，淡掉
  vec2 tn=clamp(c.xy/z,-.65*S/F,.65*S/F);mat3 J=mat3(F.x/z,0,0,0,F.y/z,0,-F.x*tn.x/z,-F.y*tn.y/z,0);mat3 M=J*R;mat3 K=M*C*transpose(M);
  float a1=K[0][0]+.05,b=K[0][1],d=K[1][1]+.05,m=.5*(a1+d),r=length(vec2(.5*(a1-d),b)),l1=m+r,l2=max(m-r,.05);
  vec2 e=abs(b)<1e-6?(a1>=d?vec2(1,0):vec2(0,1)):normalize(vec2(b,l1-a1));
  vec2 x=min(sqrt(2.*l1),1024.)*e,y=min(sqrt(2.*l2),1024.)*vec2(e.y,-e.x);
  vc=vec4(A.w&255u,(A.w>>8)&255u,(A.w>>16)&255u,A.w>>24)/255.;vc.a*=nf;
  if(!car&&PC[id].a>0.){vec3 U=dye(id,p);          // 換色：保留原本的明暗，只換油漆的部分
    vec3 g=vc.rgb;float mx=max(g.r,max(g.g,g.b)),mn=min(g.r,min(g.g,g.b)),h;vec3 n;
    if(PK[id].x<.5||PK[id].x>2.5){float L=(g.r+g.g+g.b)/3.;h=smoothstep(.02,.10,vc.a);n=U*min(pow(L/PK[id].y,.8),1.+.7*(1.-max(U.r,max(U.g,U.b))));}   // 整個零件上色，只留明暗；邊緣很淡的點不染，才不會暈開
    else if(PK[id].x<1.5){h=smoothstep(id==1?.03:.10,id==1?.16:.32,(g.r-max(g.g,g.b))/max(g.r,.02));n=U*min(g.r/PK[id].y,1.5)+max(mn-.22*mx,0.)*.8;}
    else{float L=(g.r+g.g+g.b)/3.;h=(1.-smoothstep(.38,.62,(mx-mn)/max(mx,.02)))*(1.-smoothstep(.55,.8,L));n=U*min(pow(clamp(L/PK[id].y,.02,4.),.7),1.+.7*(1.-max(U.r,max(U.g,U.b))));}
    vc.rgb=mix(g,min(n,1.),h);
  }
  vp=q;vec2 o=vec2(F*c.xy/z)*2./S+(q.x*x+q.y*y)*2./S;
  gl_Position=vec4(o.x,-o.y,(z-.1)/(z+.1),1);
}`;
  const SPLAT_FS = `#version 300 es
precision highp float;in vec4 vc;in vec2 vp;out vec4 o;
void main(){float A=dot(vp,vp);if(A>4.5)discard;float a=exp(-A)*vc.a;o=vec4(vc.rgb*a,a);}`;

  const SKY_VS = `#version 300 es
in vec2 q;out vec2 n;void main(){n=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(n,1.,1.);}`;
  const SKY_FS = `#version 300 es
precision highp float;uniform mat4 V;uniform vec2 F,S;in vec2 n;out vec4 o;
float h2(vec2 a){vec3 k=fract(vec3(a.xyx)*.1031);k+=dot(k,k.yzx+33.33);return fract((k.x+k.y)*k.z);}
float n2(vec2 a){vec2 k=floor(a),f=fract(a);f=f*f*(3.-2.*f);return mix(mix(h2(k),h2(k+vec2(1,0)),f.x),mix(h2(k+vec2(0,1)),h2(k+vec2(1,1)),f.x),f.y);}
void main(){          // 掃描沒拍到的天空：由地平線的淡藍到頭頂的藍，加一點薄雲
  vec3 d=normalize(transpose(mat3(V))*vec3(n.x*S.x*.5/F.x,-n.y*S.y*.5/F.y,1.));float e=max(d.z,0.);
  vec3 c=mix(vec3(.78,.88,.96),vec3(.22,.50,.86),pow(e,.55));
  vec2 g=d.xy/(d.z+.12)*1.4;float w=n2(g)*.5+n2(g*2.1+7.)*.28+n2(g*4.3+3.)*.15+n2(g*9.+5.)*.07;
  c=mix(c,vec3(1.),smoothstep(.52,.86,w)*smoothstep(.02,.22,d.z)*.8);
  c=mix(c,vec3(.70,.74,.72),smoothstep(0.,-.12,d.z));o=vec4(c,1.);}`;

  const MESH_VS = `#version 300 es
precision highp float;uniform mat4 V;uniform vec2 F,S;uniform vec4 O;
in vec3 p;in vec4 c;in vec2 t,nr;out vec4 vc;out vec2 vt;out vec3 wp,lp,nn;${PROJ}
void main(){float cs=cos(O.w),sn=sin(O.w);vec3 m=vec3(nr,1.-abs(nr.x)-abs(nr.y));if(m.z<0.)m.xy=(1.-abs(m.yx))*vec2(m.x<0.?-1.:1.,m.y<0.?-1.:1.);nn=vec3(cs*m.x-sn*m.y,sn*m.x+cs*m.y,m.z);wp=vec3(cs*p.x-sn*p.y,sn*p.x+cs*p.y,p.z)+O.xyz;lp=p;vc=c;vt=t;gl_Position=proj((V*vec4(wp,1.)).xyz);}`;
  const MESH_FS = `#version 300 es
precision highp float;uniform sampler2D X;uniform float mode,clipZ,alpha;uniform vec3 eye;
uniform vec4 PC[32];uniform vec3 PQ[96];uniform vec3 G,mat,lampC;uniform vec2 lamp;uniform int part,lampId;uniform float smo;
in vec4 vc;in vec2 vt;in vec3 wp,lp,nn;out vec4 o;
${DYE}
vec3 room(vec3 r,float f){          // 反射到的攝影棚：下暗上亮，加兩片柔光燈
  float h=mix(.16,.62,smoothstep(-.5-f,.5+f,r.z));
  h+=.75*smoothstep(.30+f,.08,abs(r.z-.62))*smoothstep(-.35,.55,sin(atan(r.y,r.x)*2.+.7));
  return vec3(h*.985,h,h*1.02);
}
void clean(vec3 n,vec3 v){          // 乾淨的模型：vc.a 是角落的明暗，mat＝金屬、粗糙、發光
  bool on=part>=0&&PC[part].a>0.;vec3 b=on?dye(part,lp):vc.rgb;
  float s=max(dot(n,v),0.);
  if(mat.z>0.&&alpha<1.){o=vec4(b*pow(s,2.2)*alpha,0);return;}       // 光暈：只加亮，不遮東西
  if(mat.z>0.){o=vec4(mix(b*.8,mix(b,vec3(1),.62*s*s*mat.z),mat.z),1);return;}
  b*=b;vec3 r=reflect(-v,n);float q=dot(n,v),fr=pow(1.-max(q,0.),5.);
  if(mat.x>.6)b*=.965+.07*ns(lp*vec3(60.,60.,900.));       // 拉絲的細紋
  float l=.30+.42*max(dot(n,normalize(vec3(.45,-.35,.82))),0.)+.20*max(dot(n,normalize(vec3(-.5,.75,.25))),0.)+.20*max(q,0.);
  vec3 e=room(r,mat.y);if(smo>.5)e+=vec3(.90,.95,1.)*(1.-mat.y)*(.55*smoothstep(-.02,.03,r.z)+.8*smoothstep(.80,.86,r.z)*(1.-smoothstep(.93,.97,r.z)))-.30;      // 平滑的烤漆：地平線和頂燈的倒影
  vec3 F0=mix(vec3(.04),b,mat.x);
  vec3 c=b*l*(1.-.62*mat.x)+(F0+(1.-F0)*fr*(1.-mat.y)*.6)*max(e,0.)*mix((smo>.5?1.05:.55)*(1.-mat.y),1.05,mat.x);
  if(lamp.y>0.){vec3 L=lampId>=0&&PC[lampId].a>0.?dye(lampId,lp):lampC;float d=lp.z-lamp.x;c+=L*L*(b*.75+.05*mat.x)*exp(-abs(d)/lamp.y)*(d>0.?.62:.85);}      // 燈條照到旁邊的光
  c=sqrt(clamp(c*mix(.25,1.,vc.a),0.,1.));
  float a=alpha<1.?clamp(alpha+.5*fr+.10*smoothstep(.8,1.2,e.g),0.,.85):1.;o=vec4(c*a,a);
}
void main(){
  if(mode>3.5){vec3 n=normalize(smo>.5?nn:cross(dFdx(wp),dFdy(wp))),v=normalize(eye-wp);clean(dot(n,v)<0.?-n:n,v);return;}
  if(mode<1.5&&wp.z>clipZ)discard;
  if(mode>2.5){vec2 h=.5-abs(vt-.5);vec2 s=smoothstep(0.,.32,h);float a=.42*s.x*s.y;o=vec4(vec3(.08,.09,.11)*a,a);return;}
  vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));vec3 v=normalize(eye-wp);if(dot(n,v)<0.)n=-n;
  float l=.62+.3*max(dot(n,normalize(vec3(.35,.3,.9))),0.)+.12*max(dot(n,v),0.);
  if(mode<1.5){o=vec4(vc.rgb*l*alpha,alpha);return;}
  vec3 g=vt.x<0.?vec3(.13,.135,.14)*l:texture(X,vt).rgb*(.8+.25*l);o=vec4(g,1);
}`;

  // 一大群同樣的東西（模擬雞、番茄）：I＝位置和朝向，J＝大小、目前姿勢、下一個姿勢、混合量
  const CROWD_VS = `#version 300 es
precision highp float;uniform mat4 V;uniform vec2 F,S;uniform float blob;in vec3 p,p1,p2,p3,n0,n1,n2,n3;in vec4 c,I,J;out vec4 vc;out vec3 wp,nn;${PROJ}
void main(){vec3 a=p,n=n0;if(blob<=0.){vec4 w=vec4(equal(vec4(0,1,2,3),vec4(J.y)))*(1.-J.w)+vec4(equal(vec4(0,1,2,3),vec4(J.z)))*J.w;a=p*w.x+p1*w.y+p2*w.z+p3*w.w;n=n0*w.x+n1*w.y+n2*w.z+n3*w.w;}
else{a=p*blob;n=p;}
float cs=cos(I.w),sn=sin(I.w);wp=vec3(cs*a.x-sn*a.y,sn*a.x+cs*a.y,a.z)*J.x+I.xyz;if(blob>0.)wp.z+=.012;nn=blob<=0.?vec3(cs*n.x-sn*n.y,sn*n.x+cs*n.y,n.z):n;vc=c;gl_Position=proj((V*vec4(wp,1.)).xyz);}`;
  const CROWD_FS = `#version 300 es
precision highp float;uniform vec3 eye;uniform float blob,gloss;in vec4 vc;in vec3 wp,nn;out vec4 o;
void main(){if(blob>0.){o=vec4(0,0,0,.42*exp(-3.6*dot(nn.xy,nn.xy)));return;}
vec3 n=normalize(nn),v=normalize(eye-wp),b=vc.rgb*vc.rgb;float q=max(dot(n,v),0.),u=.5+.5*n.z;
vec3 c=b*(mix(.22,.80,u)+.16*q);c+=gloss*(pow(max(dot(n,normalize(v+vec3(.1,.15,1.))),0.),60.)*.5+pow(1.-q,4.)*.10*u);
o=vec4(sqrt(clamp(c*mix(.35,1.,vc.a),0.,1.)),1);}`;

  // 鋪在地上的東西（模擬墊料）：起伏的網格，貼一張可以重複的材質；兩個角度的貼圖混著用，看不出重複
  const GROUND_VS = `#version 300 es
precision highp float;uniform mat4 V;uniform vec2 F,S;in vec3 p,n0;in vec4 c;out vec4 vc;out vec3 wp,nn;${PROJ}
void main(){wp=p;nn=n0;vc=c;gl_Position=proj((V*vec4(p,1.)).xyz);}`;
  const GROUND_FS = `#version 300 es
precision highp float;uniform sampler2D X,Y;uniform vec3 eye;uniform float tile;in vec4 vc;in vec3 wp,nn;out vec4 o;
float h2(vec2 a){vec3 k=fract(vec3(a.xyx)*.1031);k+=dot(k,k.yzx+33.33);return fract((k.x+k.y)*k.z);}
float n2(vec2 a){vec2 k=floor(a),f=fract(a);f=f*f*(3.-2.*f);return mix(mix(h2(k),h2(k+vec2(1,0)),f.x),mix(h2(k+vec2(0,1)),h2(k+vec2(1,1)),f.x),f.y);}
void main(){const mat2 R=mat2(.8,.6,-.6,.8);vec2 u=wp.xy/tile,w=R*u*.94+vec2(.37,.71);
vec3 a=texture(X,u).rgb,b=texture(X,w).rgb,m=texture(Y,u).xyz*2.-1.,q=texture(Y,w).xyz*2.-1.;q.xy=q.xy*R;
float k=smoothstep(.38,.62,n2(wp.xy*2.3)*.7+n2(wp.xy*7.1)*.3+.35*(b.g-a.g));      // 亮的那片蓋在上面，交界跟著粗糠的形狀走
vec3 t=mix(a,b,k),d=mix(m,q,k),n=normalize(nn),v=normalize(eye-wp);n=normalize(vec3(n.xy+d.xy*.9,max(n.z*d.z,.05)));
// 站遠一點，單片粗糠比一個畫素還小，會變得像沙。遠處補上放大的明暗，看起來是一堆一堆的粗糠
float z=length(eye-wp),e=texture(X,u*.31+.2).g,g=texture(X,w*.13).g,A=max(textureLod(X,u,9.).g,.05);t*=mix(1.,clamp(1.+(e/A-1.)*1.1+(g/A-1.)*.7,.45,1.7),smoothstep(.8,3.2,z)*.75);
float l=.52+.50*max(dot(n,normalize(vec3(.30,-.22,.93))),0.)+.10*max(dot(n,v),0.);
o=vec4(t*vc.rgb*1.5*l*mix(.4,1.,vc.a),1);}`;

  return class {
    constructor(box, opts) {
      this.box = box;
      this.o = opts || {};
      this.cv = document.createElement('canvas');
      this.ov = document.createElement('canvas');
      this.cv.className = 'gl';
      this.ov.className = 'over';
      this.cv.tabIndex = 0;
      this.cv.setAttribute('role', 'img');
      this.cv.setAttribute('aria-label', '3D 預覽。拖曳轉動，滾輪縮放或前後走，右鍵拖曳平移；鍵盤方向鍵轉動，加減號縮放，WASD 移動。');
      box.append(this.cv, this.ov);
      this.ctx = this.ov.getContext('2d');
      const gl = this.gl = this.cv.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
      if (!gl) throw new Error('這個瀏覽器不支援 WebGL2，請改用新版 Chrome、Edge、Firefox 或 Safari。');
      this.PS = this.prog(SPLAT_VS, SPLAT_FS);
      this.PM = this.prog(MESH_VS, MESH_FS);
      this.PB = this.prog(SKY_VS, SKY_FS);
      this.PC = this.PG = null;     // 用到模擬的東西時才編譯
      this.floor = null;            // 鋪在地上的墊料
      this.floorNo = 0;
      this.crowds = {};
      this.sim = null;              // 每隔一小段時間呼叫一次，讓模擬的東西動
      this.reach = 0;               // 大場域：多少公尺外不畫，0＝全部都畫
      this.tour = null;             // 自動沿著路走：{ path:[[x,y]…], at 走到第幾公尺, speed }
      this.sky = false;             // 戶外：掃描沒拍到的天空補成藍天
      this.lift = null;             // 可以升降的管線：{ lines: [{split, top, down}], at 目前放下的比例, to 目標 }
      this.pos = { az: .75, el: .42, dist: 3, tg: [0, 0, .3] };
      this.limit = { near: .3, far: 60 };
      this.slots = [null, null];
      this.main = [];               // 主體的網格
      this.at0 = [0, 0, 0, 0];      // 主體的位置，運作模式會讓它來回走
      this.extra = [];              // 運作模式的滑軌
      this.car = null;              // {pose:[x,y,z,yaw], box, meshes:[], splat:bool}
      this.clip = null;
      this.inside = null;           // [x0,y0,z0,x1,y1,z1]：有設定時人只能在這個範圍裡走
      this.walk = null;             // 除了 inside，還可以走到的戶外空地，用 setWalk 設定
      this.at = null;               // 上一次站的位置
      this.gz = null;               // 腳下的地面高，走到高低不同的地方時跟著調整
      this.edge = { t: 50, b: 50 }; // 上下按鈕佔的高度，標示會避開
      this.pad = { t: 0, r: 0, b: 0 };   // 被按鈕和面板蓋住的邊，主體會移到剩下的空位置中
      this.pd = { ...this.pad };    // 目前用的值，慢慢移到 pad
      this.stick = [0, 0];          // 搖桿：[前後, 左右]，-1 到 1。跟車時開車，不跟車時走路
      this.keys = new Set();        // 按住的鍵
      this.follow = null;           // 跟在車後面：{az 偏移, el, dist}
      this.rail = null;
      this.area = null;             // 車子中心可以到的範圍 [x0,y0,x1,y1]
      this.colors = {};             // 零件編號 → {mode, set:[顏色…]}，mode 1＝單色，2 以上是圖案（見 dye）
      this.recolor = null;
      this.scale = 1;
      this.gen = 0;
      this.jobs = new Map();
      this.jobId = 0;
      this.last = null;
      this.ready = 0;
      this.dirty = true;
      this.token = 0;
      this.setup();
      const me = new URL(document.querySelector('script[src*="viewer.js"]').src);
      this.worker = new Worker(new URL('worker.js' + me.search, me));
      this.worker.onmessage = e => this.onWorker(e.data);
      this.controls();
      this.raf = requestAnimationFrame(t => this.frame(t));
      this.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (this.dead) return; if (!this.o.onLost || !this.o.onLost()) this.fail('顯示卡中斷了，請重新整理頁面。'); });
    }

    fail(m) { if (this.o.onError) this.o.onError(m); }

    prog(v, f) {
      const gl = this.gl, p = gl.createProgram();
      for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const o = gl.createShader(t);
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
        gl.attachShader(p, o);
      }
      ['q', 'i', 'p', 'c', 't', 'nr', 'n0', 'p1', 'p2', 'p3', 'n1', 'n2', 'n3', 'I', 'J'].forEach((n, k) => gl.bindAttribLocation(p, [0, 1, 0, 1, 2, 3, 3, 4, 5, 6, 7, 8, 9, 10, 11][k], n));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const n = gl.getActiveUniform(p, i).name;
        u[n.replace('[0]', '')] = gl.getUniformLocation(p, n);
      }
      return { p, u };
    }

    buf(kind, data, loc, size, type, norm, div) {
      const gl = this.gl, b = gl.createBuffer();
      gl.bindBuffer(kind, b);
      if (data) gl.bufferData(kind, data, gl.STATIC_DRAW);
      if (loc !== undefined) {
        gl.enableVertexAttribArray(loc);
        if (type === gl.UNSIGNED_INT) gl.vertexAttribIPointer(loc, size, type, 0, 0);
        else gl.vertexAttribPointer(loc, size, type, !!norm, 0, 0);
        if (div) gl.vertexAttribDivisor(loc, div);
      }
      return b;
    }

    setup() {
      const gl = this.gl, A = gl.ARRAY_BUFFER;
      this.vaoS = gl.createVertexArray();
      gl.bindVertexArray(this.vaoS);
      this.buf(A, new Float32Array([-2.12, -2.12, 2.12, -2.12, 2.12, 2.12, -2.12, 2.12]), 0, 2, gl.FLOAT);
      this.ib = this.buf(A, null, 1, 1, gl.UNSIGNED_INT, false, 1);
      this.quad = gl.createVertexArray();
      gl.bindVertexArray(this.quad);
      this.quadP = this.buf(A, new Float32Array(12), 0, 3, gl.FLOAT);
      this.buf(A, new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2, 2, gl.FLOAT);
      gl.bindVertexArray(null);
      this.blank = this.dataTex(new Uint32Array(8), 2, 1);
      this.white = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.white);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 200, 200, 255]));
    }

    dataTex(X, w, h) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, w, h, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, X);
      return t;
    }

    async imageTex(url, tiled) {
      const gl = this.gl, vault = window.IvwVault;
      if (vault) url = await vault.picture(url);
      return new Promise((ok, no) => {
        const im = new Image();
        im.onload = () => {
          const t = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
          const wrap = tiled ? gl.REPEAT : gl.CLAMP_TO_EDGE, X = gl.getExtension('EXT_texture_filter_anisotropic');
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
          if (X) gl.texParameterf(gl.TEXTURE_2D, X.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(X.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));      // 斜著看遠處才不會糊
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          if (!tiled) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
          ok(t);
        };
        im.onerror = () => no(new Error('貼圖載入失敗'));
        im.src = url;
      });
    }

    // ---------- 載入 ----------
    onWorker(m) {
      if (m.type === 'sorted') {
        this.busy = false;
        if (this.dead) return;
        if (m.g === this.gen) {
          const gl = this.gl;
          gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
          gl.bufferData(gl.ARRAY_BUFFER, m.O, gl.DYNAMIC_DRAW, 0, m.m);
          this.ready = m.m;
          this.wait = 0;
          this.dirty = true;
        }
        this.worker.postMessage({ cmd: 'back', O: m.O }, [m.O.buffer]);
        return;
      }
      const j = this.jobs.get(m.id);
      if (!j) return;
      if (m.type === 'progress') { j.p = m.p; j.w = m.w; return this.progress(); }
      this.jobs.delete(m.id);
      this.got = this.jobs.size ? (this.got || 0) + j.w : 0;
      if (m.type === 'done') j.ok(m.r); else j.no(new Error(m.message));
    }

    progress() {
      const a = [...this.jobs.values()], got = this.got || 0;       // 依檔案大小算，小檔先完成時進度才不會往回跳
      if (this.o.onProgress && a.length) this.o.onProgress((got + a.reduce((s, j) => s + j.p * j.w, 0)) / (got + a.reduce((s, j) => s + j.w, 0)));
    }

    ask(cmd, url) {
      return new Promise((ok, no) => {
        const id = ++this.jobId;
        const vault = window.IvwVault, job = { ok, no, p: 0, w: 1 };
        this.jobs.set(id, job);
        const seen = (p, w) => { job.p = p; job.w = w || 1; this.progress(); }, early = this.o.ahead && this.o.ahead(url, seen);      // 首頁就先下載好的檔
        if (!vault && !early) return this.worker.postMessage({ cmd, url: new URL(url, location.href).href, id });
        // 有密碼的展示網頁：先下載解密，再直接交給背景工作，不留第二份
        const plain = () => vault ? vault.data(url, seen) : fetch(url).then(r => { if (!r.ok) throw new Error('找不到檔案（' + r.status + '）'); return r.arrayBuffer(); });
        (early ? early.catch(plain) : plain()).then(data => {
          if (!this.dead) this.worker.postMessage({ cmd, data, id }, [data]);
        }).catch(e => { this.jobs.delete(id); if (!this.jobs.size) this.got = 0; no(e); });
      });
    }

    /** 場域分成近處和遠景兩個檔：放進同一張貼圖的不同列，一起排序 */
    parts(L) { const S = L.filter(l => l.splat).map(l => l.splat); return S.length ? S : null; }

    /** 一次傳幾列，手機不用同時準備一大塊記憶體 */
    splatTex(S, h) {
      const gl = this.gl, t = gl.createTexture(), step = 128;
      while (gl.getError()) { /* 清掉之前的 */ }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, 2048, h);
      let row = 0;
      for (const s of S) {
        for (let y = 0; y < s.h; y += step) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row + y, 2048, Math.min(step, s.h - y), gl.RGBA_INTEGER, gl.UNSIGNED_INT, s.X, y * 8192);
        row += s.h;
        s.X = null;
      }
      if (gl.getError() === gl.OUT_OF_MEMORY) { gl.deleteTexture(t); throw new Error('這台裝置的記憶體放不下這個版本，請改用標準版。'); }
      return t;
    }

    async layer(l) {
      if (l.type === 'splat') { const splat = await this.ask('splat', l.file); splat.lift = l.lift; return { splat }; }
      const r = await this.ask('mesh', l.file), gl = this.gl, A = gl.ARRAY_BUFFER, vao = gl.createVertexArray();
      const texture = r.uv && await this.imageTex(new URL(r.D.texture, new URL(l.file, location.href)).href);
      const bufs = [];
      gl.bindVertexArray(vao);
      bufs.push(this.buf(A, r.P, 0, 3, gl.FLOAT));
      if (r.uv) {
        const n = r.D.n - r.D.nfill, uv = new Float32Array(r.D.n * 2);
        for (let i = 0; i < uv.length; i++) uv[i] = i < n * 2 ? r.uv[i] / 65535 : -1;
        bufs.push(this.buf(A, uv, 2, 2, gl.FLOAT));
      } else {
        bufs.push(this.buf(A, r.col, 1, 4, gl.UNSIGNED_BYTE, true));
        bufs.push(this.buf(gl.ELEMENT_ARRAY_BUFFER, r.idx));
        if (r.nrm) bufs.push(this.buf(A, r.nrm, 3, 2, gl.SHORT, true));
      }
      gl.bindVertexArray(null);
      return { mesh: { vao, bufs, texture, n: r.D.n, groups: r.D.groups, lamp: r.D.lamp, smooth: !!r.nrm } };
    }

    freeMesh(m) {
      const gl = this.gl;
      m.bufs.forEach(b => gl.deleteBuffer(b));
      gl.deleteVertexArray(m.vao);
      if (m.texture) gl.deleteTexture(m.texture);
    }

    setSlot(k, S) {
      const gl = this.gl, h = S ? S.reduce((a, s) => a + s.h, 0) : 0;
      if (h > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('這台裝置的顯示晶片放不下這個版本，請改用標準版。');
      const next = S && { tex: this.splatTex(S, h), ref: S[0].D.ref || S[0].D.lum, lum: S[0].D.lum };
      if (this.slots[k]) gl.deleteTexture(this.slots[k].tex);
      this.slots[k] = next;
      let row = 0;
      const parts = S && S.map(s => { const base = row * 1024; row += s.h; return { P: s.P, base, lift: s.lift }; });
      this.worker.postMessage({ cmd: 'use', slot: k, parts }, S ? S.map(s => s.P.buffer) : []);
      this.gen++;
      this.busy = false;
      this.last = null;
      if (!this.slots[0] && !this.slots[1]) this.ready = 0;
      this.wait = this.ready ? performance.now() : 0;      // 新的順序排好之前，先留著上一個畫面
      this.dirty = true;
    }

    /** 換主體。layers：[{type:'splat'|'mesh', file}] */
    async show(layers) {
      const t = ++this.token, L = await Promise.all(layers.map(l => this.layer(l)));
      if (t !== this.token || this.dead) { L.forEach(l => l.mesh && this.freeMesh(l.mesh)); return false; }
      const mesh = L.filter(l => l.mesh).map(l => l.mesh);
      try { this.setSlot(0, this.parts(L)); } catch (e) { mesh.forEach(m => this.freeMesh(m)); throw e; }
      this.main.forEach(m => this.freeMesh(m));
      this.main = mesh;
      return true;
    }

    /** 放一台車進來。box：[x0,y0,z0,x1,y1,z1]，pose：[x,y,z,角度]，hang：吊著的車，最低點離地幾公尺（停在地上是 0） */
    async placeCar(layers, box, pose, hang = 0, eyes = null) {
      this.carToken = (this.carToken || 0) + 1;
      const t = this.carToken, L = await Promise.all(layers.map(l => this.layer(l)));
      if (t !== this.carToken || this.dead) { L.forEach(l => l.mesh && this.freeMesh(l.mesh)); return false; }
      this.dropCar();
      this.setSlot(1, this.parts(L));
      this.car = { pose: [...pose], box, hang, eyes, meshes: L.filter(l => l.mesh).map(l => l.mesh) };
      this.touch();
      return true;
    }

    dropCar() {
      if (!this.car) return;
      this.car.meshes.forEach(m => this.freeMesh(m));
      this.car = null;
      this.stick = [0, 0];
      this.setFollow(false);
      this.setSlot(1, null);
    }

    touch() { this.dirty = true; this.last = null; }

    /** 平滑的法線：同一個位置的面平均 */
    static normals(P, idx) {
      const n = P.length / 3, map = new Map(), id = new Uint32Array(n), N = new Float32Array(n * 3), out = new Int8Array(n * 4);
      for (let i = 0; i < n; i++) { const k = Math.round(P[i * 3] * 2e4) + ',' + Math.round(P[i * 3 + 1] * 2e4) + ',' + Math.round(P[i * 3 + 2] * 2e4); if (!map.has(k)) map.set(k, i); id[i] = map.get(k); }
      for (let t = 0; t < idx.length; t += 3) {
        const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], u = [0, 1, 2].map(k => P[b + k] - P[a + k]), w = [0, 1, 2].map(k => P[c + k] - P[a + k]);
        const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[id[v / 3] * 3 + k] += x[k];
      }
      for (let i = 0; i < n; i++) { const j = id[i] * 3, l = Math.hypot(N[j], N[j + 1], N[j + 2]) || 1; for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(N[j + k] / l * 127); }
      return out;
    }

    /** 加一群東西。files：一個網格，或四個頂點順序相同的姿勢。回傳 { set(I, J, n) }；set 之後才看得到 */
    async crowd(name, files, o = {}) {
      const L = await Promise.all(files.map(f => this.ask('mesh', f)));
      if (this.dead) return null;
      const gl = this.gl, A = gl.ARRAY_BUFFER;
      this.PC = this.PC || this.prog(CROWD_VS, CROWD_FS);
      this.dropCrowd(name);
      const X = { n: 0, o, bufs: [], vao: gl.createVertexArray(), blob: null, count: L[0].idx.length }, keep = b => { X.bufs.push(b); return b; };
      gl.bindVertexArray(X.vao);
      L.forEach((r, k) => { keep(this.buf(A, r.P, [0, 4, 5, 6][k], 3, gl.FLOAT)); keep(this.buf(A, this.constructor.normals(r.P, r.idx), [3, 7, 8, 9][k], 3, gl.BYTE, true)); gl.vertexAttribPointer([3, 7, 8, 9][k], 3, gl.BYTE, true, 4, 0); });
      keep(this.buf(A, L[0].col, 1, 4, gl.UNSIGNED_BYTE, true));
      X.I = keep(this.buf(A, null, 10, 4, gl.FLOAT, false, 1));
      X.J = keep(this.buf(A, null, 11, 4, gl.FLOAT, false, 1));
      keep(this.buf(gl.ELEMENT_ARRAY_BUFFER, L[0].idx));
      if (o.shadow) {
        X.blob = gl.createVertexArray();
        gl.bindVertexArray(X.blob);
        keep(this.buf(A, new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 0, 3, gl.FLOAT));
        for (const [b, k] of [[X.I, 10], [X.J, 11]]) { gl.bindBuffer(A, b); gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(k, 1); }
      }
      gl.bindVertexArray(null);
      this.crowds[name] = X;
      X.set = (I, J, n) => { gl.bindBuffer(A, X.I); gl.bufferData(A, I, gl.DYNAMIC_DRAW); gl.bindBuffer(A, X.J); gl.bufferData(A, J, gl.DYNAMIC_DRAW); X.n = n; this.dirty = true; };
      return X;
    }

    dropCrowd(name) {
      const X = this.crowds[name], gl = this.gl;
      if (!X) return;
      X.bufs.forEach(b => gl.deleteBuffer(b));
      [X.vao, X.blob].forEach(a => a && gl.deleteVertexArray(a));
      delete this.crowds[name];
      this.dirty = true;
    }

    /** 主體旁邊加一個不會動的網格（運作模式的滑軌）；null＝拿掉 */
    async setExtra(file) {
      const no = this.extraNo = (this.extraNo || 0) + 1, L = file ? [(await this.layer({ type: 'mesh', file })).mesh] : [];
      if (this.dead || no !== this.extraNo) { L.forEach(m => this.freeMesh(m)); return false; }
      this.extra.forEach(m => this.freeMesh(m));
      this.extra = L;
      this.dirty = true;
      return true;
    }

    /** 鋪上墊料。o：{ mesh, color, normal, tile 一張貼圖幾公尺, cut 這個高度以下的實拍地面不畫, area }；null＝收掉 */
    async setGround(o) {
      const no = ++this.floorNo, gl = this.gl, A = gl.ARRAY_BUFFER;
      const free = T => { T.bufs.forEach(b => gl.deleteBuffer(b)); if (T.vao) gl.deleteVertexArray(T.vao); gl.deleteTexture(T.color); gl.deleteTexture(T.normal); };
      let next = null;
      if (o) {
        const [r, color, normal] = await Promise.all([this.ask('mesh', o.mesh), this.imageTex(o.color, true), this.imageTex(o.normal, true)]);
        next = { color, normal, tile: o.tile, cut: o.cut, area: o.area, count: r.idx.length, bufs: [], vao: gl.createVertexArray() };
        if (this.dead || no !== this.floorNo) { free(next); return false; }
        this.PG = this.PG || this.prog(GROUND_VS, GROUND_FS);
        gl.bindVertexArray(next.vao);
        next.bufs.push(this.buf(A, r.P, 0, 3, gl.FLOAT), this.buf(A, r.col, 1, 4, gl.UNSIGNED_BYTE, true), this.buf(A, this.constructor.normals(r.P, r.idx), 3, 3, gl.BYTE, true));
        gl.vertexAttribPointer(3, 3, gl.BYTE, true, 4, 0);
        next.bufs.push(this.buf(gl.ELEMENT_ARRAY_BUFFER, r.idx));
        gl.bindVertexArray(null);
      }
      if (this.floor) free(this.floor);
      this.floor = next;
      this.dirty = true;
      return true;
    }

    /** 連畫 30 格，回傳一格要幾毫秒（中位數）。用來判斷這台裝置跑不跑得動更清楚的版本 */
    pace() { return new Promise(ok => { this.test = { ok, g: [] }; }); }

    destroy() {
      this.dead = true;
      removeEventListener('keydown', this.keyDown);
      removeEventListener('keyup', this.keyUp);
      removeEventListener('blur', this.keyOff);
      cancelAnimationFrame(this.raf);
      this.worker.terminate();
      this.main.concat(this.car ? this.car.meshes : []).forEach(m => this.freeMesh(m));
      this.slots.forEach(s => s && this.gl.deleteTexture(s.tex));
      const x = this.gl.getExtension('WEBGL_lose_context');
      if (x) x.loseContext();
      this.cv.remove();
      this.ov.remove();
    }

    // ---------- 鏡頭 ----------
    cam() {
      const { az, el, dist, tg } = this.pos, ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az);
      const e = [tg[0] + dist * ce * ca, tg[1] + dist * ce * sa, tg[2] + dist * se], z = [-ce * ca, -ce * sa, -se], x = [-sa, ca, 0];
      return { e, x, y: [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], z };
    }

    /** 平滑移到 [方位角, 仰角, 距離, [x,y,z]] */
    go(v, now) {
      if (this.tour) this.stop();
      this.spin = false;
      this.setFollow(false);
      const p = this.pos, d = ((v[0] - p.az + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      const fit = !this.inside && this.cv.clientHeight > this.cv.clientWidth ? 1.12 : 1;
      const b = { az: p.az + d, el: v[1], dist: v[2] * fit, tg: [...v[3]] };
      if (now) { this.pos = b; this.anim = null; this.keep(); } else this.anim = { t: performance.now(), a: { ...p, tg: [...p.tg] }, b };
      this.dirty = true;
    }

    // ---------- 開車 ----------
    /** 這台車可以用的鏡頭。吊在軌道上的車不看車尾，改看前方和往下 */
    get views() {
      const c = this.car;
      if (!c) return [];
      return c.hang ? [['front', '前方'], ...(c.eyes && c.eyes.down ? [['down', '往下看']] : []), ['side', '斜側面']] : [['back', '車後'], ['front', '前方'], ['side', '斜側面']];
    }

    setFollow(on, view) {
      if (on && !this.car) return;
      const was = this.follow;
      if (on) {
        this.stop();
        const c = this.car, B = c.box, L = B[3] - B[0], up = !!c.hang, all = this.views.map(v => v[0]), name = all.includes(view) ? view : all.includes(c.view) ? c.view : all[0];
        c.view = name;
        const F = this.follow = { name, az: 0, el: .5, dist: L * 1.7 + 1.2, zoom: 1, eye: null };
        if (name === 'front') { F.eye = c.eyes && c.eyes.front || [B[3] + .03, (B[1] + B[4]) / 2, B[2] + (B[5] - B[2]) * .85]; F.el = up ? .20 : .08; }
        if (name === 'down') { F.eye = c.eyes.down; F.el = 1.45; }
        if (name === 'side') {                       // 從斜前方看，選場地中間那一側，才不會貼著牆
          const G = this.inside || this.area && [this.area[0], this.area[1], 0, this.area[2], this.area[3], 0];
          const off = k => { const a = c.pose[3] + Math.PI + k; return G ? Math.hypot(c.pose[0] + Math.cos(a) * 2 - (G[0] + G[3]) / 2, (c.pose[1] + Math.sin(a) * 2 - (G[1] + G[4]) / 2) * 4) : 0; };
          F.az = off(2.05) <= off(-2.05) ? 2.05 : -2.05;
          F.el = up ? -.10 : .38;
          F.dist = L * 1.6 + (up ? 1.1 : 1.3);
        }
      } else {
        this.follow = null;
        if (was && this.inside) {                    // 下車走路：回到眼睛的高度、往前看
          const p = this.pos, { e } = this.cam();
          e[2] = clamp(1.6, this.inside[2], this.inside[5]) + this.floorAt(e[0], e[1]);
          p.el = clamp(p.el, -.2, .2);
          p.dist = 3;
          const { z } = this.cam();
          p.tg = e.map((v, i) => v + z[i] * p.dist);
        }
      }
      this.dirty = true;
      if (this.o.onFollow) this.o.onFollow(!!this.follow);
    }

    /** 整片戶外場域腳下的地面高；其他場域都是 0 */
    floorAt(x, y) { return this.walk && this.walk.all ? this.level(x, y) : 0; }

    nextView() { const all = this.views.map(v => v[0]); if (this.follow) this.setFollow(true, all[(all.indexOf(this.follow.name) + 1) % all.length]); }

    /** 每格處理一次按住的鍵和搖桿：跟車時開車，室內走路，其他時候環繞 */
    manual(dt) {
      const K = this.keys, on = k => K.has(k) ? 1 : 0, p = this.pos;
      if (!K.size && !this.stick[0] && !this.stick[1]) return;
      const f = clamp(this.stick[0] + on('arrowup') - on('arrowdown'), -1, 1), t = clamp(this.stick[1] + on('arrowright') - on('arrowleft'), -1, 1);
      const ws = on('w') - on('s'), ad = on('d') - on('a'), up = on('e') - on('q');
      if (this.follow) return this.drive(dt, clamp(f + ws, -1, 1), clamp(t + ad, -1, 1));
      this.anim = null;
      if (this.inside) {
        if (t) this.look(-t * 1.3 * dt, 0);
        const go = (this.walk && this.walk.speed || 1.8) * (on('shift') ? 2 : 1) * dt;
        this.step(clamp(f + ws, -1, 1) * go, ad * go);
        p.tg[2] += up * dt;
      } else {
        const s = Math.max(.6, p.dist * .5) * dt, c = Math.cos(p.az), n = Math.sin(p.az);
        p.az += t * 1.2 * dt;
        p.el += f * .8 * dt;
        p.tg[0] += (-c * ws - n * ad) * s;
        p.tg[1] += (-n * ws + c * ad) * s;
        p.tg[2] += up * s;
      }
      this.keep();
    }

    hold(key, down) {
      if (down) { this.stop(); this.keys.add(key); } else this.keys.delete(key);
      if (this.o.onKeys) this.o.onKeys(this.keys);
    }

    /** 滑軌：path 是 [x, y, 軌底高] 的折線，drop 是軌底到車子最低點，ends 是車子中心可以走的頭尾（公尺） */
    setRail(r) {
      if (!r) { this.rail = null; return; }
      const at = [0];
      for (let i = 1; i < r.path.length; i++) at.push(at[i - 1] + Math.hypot(r.path[i][0] - r.path[i - 1][0], r.path[i][1] - r.path[i - 1][1]));
      this.rail = { ...r, at };
    }

    railPoint(s) {
      const { path: P, at } = this.rail;
      let a = 0, b = at.length - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (at[m] <= s) a = m; else b = m; }
      const k = clamp((s - at[a]) / (at[b] - at[a]), 0, 1);
      return P[a].map((v, i) => v + (P[b][i] - v) * k);
    }

    /** 把吊著的車放到滑軌的第 s 公尺：前後兩個輪子都在軌道上，車身跟著轉 */
    toRail(s) {
      const c = this.car, R = this.rail, w = .12;
      c.s = clamp(s, R.ends[0], R.ends[1]);
      const a = this.railPoint(c.s - w), b = this.railPoint(c.s + w);
      c.pose = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - R.drop, Math.atan2(b[1] - a[1], b[0] - a[0])];
      c.hang = c.pose[2];
      this.touch();
    }

    drive(dt, f, t) {
      if (!f && !t) return;
      if (this.car.s !== undefined) {                   // 吊在滑軌上：只能前進後退
        this.toRail(this.car.s + f * 1.2 * dt);
        if (this.o.onCar) this.o.onCar();
        return;
      }
      const p = this.car.pose, A = this.area;
      p[3] -= t * 1.1 * dt;                            // 每秒最多轉 63 度
      p[3] = Math.atan2(Math.sin(p[3]), Math.cos(p[3]));
      const go = f * (this.walk && this.walk.all ? 5 : 1.2) * dt;      // 每秒最多 1.2 公尺；戶外大場域 5 公尺
      p[0] += Math.cos(p[3]) * go;
      p[1] += Math.sin(p[3]) * go;
      if (this.walk && this.walk.all) { [p[0], p[1]] = this.nearest(p[0], p[1]); p[2] = this.level(p[0], p[1]) + (this.car.hang || 0); }
      if (A) { p[0] = clamp(p[0], A[0], A[2]); p[1] = clamp(p[1], A[1], A[3]); }
      this.touch();
      if (this.o.onCar) this.o.onCar();
    }

    /** 鏡頭跟著車。eye：裝在車上往外看；其他是在車子外面跟著，室內時不會退到牆外，太近就抬高 */
    chase(dt) {
      if (this.follow.eye) {
        const { pose: o } = this.car, F = this.follow, q = F.eye, cs = Math.cos(o[3]), sn = Math.sin(o[3]), old = this.pos, az = o[3] + F.az + Math.PI, d = 1.5, ce = Math.cos(F.el);
        const at = [o[0] + cs * q[0] - sn * q[1], o[1] + sn * q[0] + cs * q[1], o[2] + q[2]], tg = [at[0] - d * ce * Math.cos(az), at[1] - d * ce * Math.sin(az), at[2] - d * Math.sin(F.el)];
        if (Math.abs(old.az - az) + Math.abs(old.el - F.el) + Math.abs(old.dist - d) + Math.hypot(...tg.map((v, i) => v - old.tg[i])) < 1e-5) return;
        this.pos = { az, el: F.el, dist: d, tg };
        this.dirty = true;
        return;
      }
      const c = this.car, F = this.follow, p = this.pos, a = c.pose[3] + Math.PI + F.az, B = this.inside, near = Math.cos(F.el) * F.dist;
      const at = [c.pose[0], c.pose[1], c.pose[2] + c.box[5] * .6], e = [at[0] + Math.cos(a) * near, at[1] + Math.sin(a) * near, at[2] + Math.sin(F.el) * F.dist];
      if (B) {
        const q = [clamp(e[0], B[0], B[3]), clamp(e[1], B[1], B[4])];
        const g = this.floorAt(q[0], q[1]);
        e[2] = clamp(e[2] + Math.hypot(e[0] - q[0], e[1] - q[1]) * .5, g + B[2], g + B[5]);
        e[0] = q[0];
        e[1] = q[1];
      }
      const now = this.cam().e, k = 1 - Math.exp(-dt * 5), mix = (u, v) => u + (v - u) * k;
      const E = now.map((v, i) => mix(v, e[i])), T = p.tg.map((v, i) => mix(v, at[i])), d = E.map((v, i) => v - T[i]), n = Math.max(.3, Math.hypot(...d));
      if (Math.hypot(...E.map((v, i) => v - now[i]), ...T.map((v, i) => v - p.tg[i])) < 1e-4) return;
      p.tg = T;
      p.dist = n;
      p.az = Math.atan2(d[1], d[0]);
      p.el = Math.asin(clamp(d[2] / n, -1, 1));
      this.dirty = true;
    }

    focal(w, h) { return Math.min(w, h * (this.tight && !this.inside ? 1.25 : 1.5)) * (this.inside ? .72 : 1.15) * (this.follow && this.follow.eye ? this.follow.zoom : 1); }   // 室內用比較廣的鏡頭

    /** 扣掉被蓋住的邊以後，畫面中心在哪裡、焦距多少。r：一個 CSS 像素等於幾個畫布像素 */
    lens(w, h, r) {
      const p = this.pd, fw = Math.max(w * .3, w - p.r * r), fh = Math.max(h * .3, h - (p.t + p.b) * r);
      return { f: this.focal(fw, fh), cx: fw / 2, cy: p.t * r + fh / 2 };
    }

    /** 主體移到空位中間；站在室內時畫面鋪滿，不用移 */
    settle(dt) {
      const a = this.pd, k = this.inside || !this.frames ? 1 : 1 - Math.exp(-dt * 12);
      for (const n of ['t', 'r', 'b']) {
        const to = this.inside ? 0 : this.pad[n], d = to - a[n];
        if (!d) continue;
        a[n] = Math.abs(d) < .5 ? to : a[n] + d * k;
        this.dirty = true;
      }
    }

    /** 室內：站在原地轉頭 */
    look(da, de) {
      const p = this.pos, { e } = this.cam();
      p.az += da;
      p.el = clamp(p.el + de, -1.2, 1.2);
      const { z } = this.cam();
      p.tg = e.map((v, i) => v + z[i] * p.dist);
      this.keep();
    }

    /** 室內：往前、往右走幾公尺，高度不變 */
    step(ahead, right) {
      const p = this.pos, c = Math.cos(p.az), s = Math.sin(p.az);
      p.tg[0] += -c * ahead - s * right;
      p.tg[1] += -s * ahead + c * right;
      this.keep();
    }

    zoomCar(k) { const F = this.follow; if (F.eye) F.zoom = clamp(F.zoom / k, .7, 3); else F.dist = clamp(F.dist * k, 1.2, 9); this.dirty = true; }

    pan(dx, dy) {
      const { x, y } = this.cam(), k = (this.inside ? 3 : this.pos.dist) / this.lens(this.cv.clientWidth, this.cv.clientHeight, 1).f;
      this.pos.tg = this.pos.tg.map((v, i) => v - (x[i] * dx + y[i] * dy) * k);
      this.keep();
    }

    keep() {
      const L = this.limit, p = this.pos;
      this.dirty = true;
      if (this.inside) {             // 人碰到牆就停住
        const { e } = this.cam();
        const q = this.stay(e);
        p.tg = p.tg.map((v, i) => v + q[i] - e[i]);
        return;
      }
      p.dist = clamp(p.dist, L.near, L.far);
      p.el = clamp(p.el, L.low || -.25, 1.55);
      if (L.box) p.tg = p.tg.map((v, i) => clamp(v, L.box[i], L.box[i + 3]));
    }

    /** 戶外可走的格子：walk 是 {lo:[x,y], cell, nx, ny, bits, step, ground, z0}，ground 每 step 格一個地面高（公分）。
        all：整個場域都照這張圖走，不是只有室內的外圍；deep：高低差超過 2.5 公尺，高度用兩個位元組存；speed：走路每秒幾公尺 */
    setWalk(w) {
      const raw = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
      this.walk = w ? { ...w, map: raw(w.bits), hgt: w.deep ? new Uint16Array(raw(w.ground).buffer) : raw(w.ground), gy: Math.ceil(w.ny / w.step) } : null;
      this.gz = this.at = null;
    }

    level(x, y) {                  // 地面高，四個點內插
      const W = this.walk, k = W.cell * W.step, gx = Math.ceil(W.nx / W.step), a = clamp((x - W.lo[0]) / k - .5, 0, gx - 1.001), b = clamp((y - W.lo[1]) / k - .5, 0, W.gy - 1.001);
      const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, h = (m, n) => W.hgt[m * W.gy + n] / 100 + W.z0;
      return (h(i, j) * (1 - v) + h(i, j + 1) * v) * (1 - u) + (h(i + 1, j) * (1 - v) + h(i + 1, j + 1) * v) * u;
    }

    /** 離這個位置最近、可以站的地方：室內範圍或戶外的空格 */
    nearest(x, y) {
      const B = this.inside, W = this.walk, k = W.cell, qx = clamp(x, B[0], B[3]), qy = clamp(y, B[1], B[4]);
      let best = [qx, qy], d = Math.hypot(x - qx, y - qy);
      if (W.all) d = 1e9; else if (!d) return best;
      const ci = Math.floor((x - W.lo[0]) / k), cj = Math.floor((y - W.lo[1]) / k);
      for (const r of [0, 2, 8, 40, 400]) {
        for (let i = Math.max(0, ci - r); i <= Math.min(W.nx - 1, ci + r); i++) {
          for (let j = Math.max(0, cj - r); j <= Math.min(W.ny - 1, cj + r); j++) {
            const n = i * W.ny + j;
            if (!(W.map[n >> 3] >> (7 - (n & 7)) & 1)) continue;
            const px = clamp(x, W.lo[0] + i * k, W.lo[0] + (i + 1) * k), py = clamp(y, W.lo[1] + j * k, W.lo[1] + (j + 1) * k), m = Math.hypot(x - px, y - py);
            if (m < d) { d = m; best = [px, py]; }
          }
        }
        if (d <= r * k) break;
      }
      return best;
    }

    /** 眼睛的位置 → 可以站的最近位置 */
    stay(e) {
      const B = this.inside, q = e.map((v, i) => clamp(v, B[i], B[i + 3]));
      if (!this.walk) return q;
      const a = this.at, far = a ? Math.hypot(e[0] - a[0], e[1] - a[1]) : 9;
      let s = null;
      if (this.anim || far > 1.5) s = this.nearest(e[0], e[1]);
      else for (let n = Math.ceil(far / .08) || 1, i = 1; i <= n; i++) {       // 一小步一小步走，才不會跳過牆
        const p = s || a;
        s = this.nearest(p[0] + (e[0] - a[0]) / n, p[1] + (e[1] - a[1]) / n);
      }
      this.at = s;
      [q[0], q[1]] = s;
      const out = Math.hypot(s[0] - clamp(s[0], B[0], B[3]), s[1] - clamp(s[1], B[1], B[4])), g = this.walk.all ? this.level(s[0], s[1]) : out ? this.level(s[0], s[1]) * Math.min(1, out / 1.2) : 0;
      const up = this.gz === null || this.anim ? 0 : g - this.gz;
      this.gz = g;
      q[2] = clamp(e[2] + up, g + B[2], g + B[5]);
      return q;
    }

    /** 自動沿著路線走一圈，從離目前最近的地方開始；null＝停 */
    setTour(path, speed = 3.2) {
      if (!path) { this.tour = null; return; }
      const { e } = this.cam(), P = path, d = P.map(p => Math.hypot(p[0] - e[0], p[1] - e[1])), len = P.map((p, i) => { const q = P[(i + 1) % P.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); });
      this.stop(); this.setFollow(false); this.tour = { P, len, i: d.indexOf(Math.min(...d)), k: 0, speed, h: 1.7 };
    }

    ride(dt) {
      const T = this.tour, p = this.pos, n = T.P.length, on = (i, k) => { const a = T.P[i % n], b = T.P[(i + 1) % n]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
      let s = T.speed * dt;
      while (s > (1 - T.k) * T.len[T.i]) { s -= (1 - T.k) * T.len[T.i]; T.k = 0; T.i = (T.i + 1) % n; }
      T.k += s / (T.len[T.i] || 1);
      let j = T.i, r = 9 + T.k * T.len[T.i];
      while (r > T.len[j]) { r -= T.len[j]; j = (j + 1) % n; }
      const a = on(T.i, T.k), b = on(j, r / T.len[j]), z = this.level(a[0], a[1]) + T.h, w = this.level(b[0], b[1]) + T.h, az = Math.atan2(a[1] - b[1], a[0] - b[0]), m = 1 - Math.exp(-dt * 2.2), first = !T.on;
      const turn = Math.atan2(Math.sin(az - p.az), Math.cos(az - p.az)), el = Math.atan2(z - w, Math.hypot(a[0] - b[0], a[1] - b[1]));
      p.az += turn * (first ? 1 : m); p.el += (clamp(el, -.25, .25) - p.el) * (first ? 1 : m); p.dist = 3; T.on = true;
      const { z: q } = this.cam(); p.tg = [a[0] + q[0] * 3, a[1] + q[1] * 3, z + q[2] * 3]; this.at = null; this.gz = this.level(a[0], a[1]); this.dirty = true;
    }

    stop() { if (this.tour) { this.tour = null; if (this.o.onTour) this.o.onTour(false); } if (this.spin) { this.spin = false; if (this.o.onSpin) this.o.onSpin(false); } this.anim = null; }

    controls() {
      const c = this.cv, pt = new Map();
      let pd = 0;
      const at = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      c.addEventListener('contextmenu', e => e.preventDefault());
      c.addEventListener('pointerdown', e => {
        try { c.setPointerCapture(e.pointerId); } catch (_) { /* 模擬事件沒有指標可抓 */ }
        pt.set(e.pointerId, at(e));
        this.stop();
        pd = 0;
      });
      c.addEventListener('pointermove', e => {
        const o = pt.get(e.pointerId), n = at(e);
        if (!o) return;
        pt.set(e.pointerId, n);
        const dx = n[0] - o[0], dy = n[1] - o[1];
        if (pt.size === 2) {
          const [a, b] = [...pt.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (pd && this.follow) this.zoomCar(pd / d);
          else if (pd && this.inside) this.step(Math.log(d / pd) * 4, 0);
          else if (pd) this.pos.dist *= pd / d;
          pd = d;
          if (!this.follow) this.pan(dx * .5, dy * .5);
        } else if (this.follow) {                // 開車時拖曳只改變看的方向，不會動到車
          const F = this.follow, k = e.pointerType === 'touch' ? -1 : 1;
          if (F.eye) { F.az += k * dx * .0045; F.el = clamp(F.el - k * dy * .004, -.9, 1.5); }
          else { F.az -= dx * .006; F.el = clamp(F.el + dy * .005, this.car.hang ? -.9 : .03, 1.35); }
        }
        else if (e.buttons & 6 || e.shiftKey) this.pan(dx, dy);
        else if (this.inside) { const s = e.pointerType === 'touch' ? -1 : 1; this.look(s * dx * .0045, -s * dy * .004); }   // 手機往哪邊滑就往哪邊看
        else { this.pos.az -= dx * .006; this.pos.el += dy * .005; this.keep(); }
      });
      for (const t of ['pointerup', 'pointercancel']) c.addEventListener(t, e => { pt.delete(e.pointerId); pd = 0; });
      c.addEventListener('wheel', e => {
        e.preventDefault();
        this.stop();
        const roll = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240);
        if (this.follow) return this.zoomCar(Math.exp(roll * .0011));
        if (this.inside) return this.step(-roll * .005, 0);
        this.pos.dist *= Math.exp(roll * .0011);
        this.keep();
      }, { passive: false });
      // 鍵盤：不必先點畫面，按住就會動
      const MOVE = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'q', 'e', 'shift'];
      this.keyDown = e => {
        const k = e.key.toLowerCase(), zoom = { '+': .9, '=': .9, '-': 1.11 }[k];
        if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA|VIDEO)$/.test(e.target.tagName)) return;
        if (k === 'c' && this.follow && !e.repeat) return this.nextView();       // C：換鏡頭
        if (!zoom && !MOVE.includes(k)) return;
        if (this.box.getBoundingClientRect().bottom < 160) return;      // 已經捲到下面看資料，方向鍵留給捲動
        e.preventDefault();
        if (!zoom) return this.keys.has(k) || this.hold(k, true);
        this.stop();
        if (this.follow) this.zoomCar(zoom);
        else if (this.inside) this.step(zoom < 1 ? .4 : -.4, 0);
        else { this.pos.dist *= zoom; this.keep(); }
      };
      this.keyUp = e => this.hold(e.key.toLowerCase(), false);
      this.keyOff = () => { this.keys.clear(); if (this.o.onKeys) this.o.onKeys(this.keys); };
      addEventListener('keydown', this.keyDown);
      addEventListener('keyup', this.keyUp);
      addEventListener('blur', this.keyOff);
    }

    // ---------- 畫面 ----------
    frame(ts) {
      if (this.dead) return;
      this.raf = requestAnimationFrame(t => this.frame(t));
      const dt = Math.min(.05, (ts - (this.ts || ts)) / 1e3), gap = ts - (this.ts || ts), p = this.pos;
      this.ts = ts;
      this.manual(Math.min(.12, gap / 1e3));
      if (this.follow) this.chase(Math.min(.12, gap / 1e3));
      else if (this.anim) {
        const k = Math.min(1, (ts - this.anim.t) / 900), s = k * k * (3 - 2 * k), { a, b } = this.anim, mix = (u, v) => u + (v - u) * s;
        this.pos = { az: mix(a.az, b.az), el: mix(a.el, b.el), dist: mix(a.dist, b.dist), tg: a.tg.map((v, i) => mix(v, b.tg[i])) };
        this.dirty = true;
        if (this.inside && (!this.walk || k === 1)) this.keep();      // 切換視角會穿過牆，到了再檢查
        if (k === 1) this.anim = null;
      } else if (this.tour) this.ride(dt);
      else if (this.spin && this.inside) {
        this.look(.1 * dt, 0);
      } else if (this.spin) {
        const R = this.spinRange;
        if (R) {                     // 在指定角度內來回
          const q = Math.atan2(Math.sin(p.az), Math.cos(p.az));
          this.dir = this.dir || 1;
          if (q >= R[1]) this.dir = -1;
          if (q <= R[0]) this.dir = 1;
          const edge = Math.min(R[1] - q, q - R[0]);
          p.az = q + this.dir * (edge < -.02 ? .9 : Math.max(.05, .24 * Math.min(1, (edge + .02) / .35))) * dt;
        } else p.az += .12 * dt;
        this.dirty = true;
      }
      this.settle(dt);
      const H = this.lift;
      if (H && H.at !== H.to) { H.at += clamp(H.to - H.at, -.4 * dt, .4 * dt); this.touch(); if (H.at === H.to && this.o.onCar) this.o.onCar(); }
      this.simT = this.sim ? (this.simT || 0) + dt : 0;
      const stir = this.simT > .032;
      if (stir) { this.sim(this.simT); this.simT = 0; }
      // 慢的電腦：動的時候降解析度，停下來再補清楚
      if (this.dirty && this.moving) {
        this.avg = (this.avg || 16) * .9 + Math.min(gap, 200) * .1;
        const low = clamp(560 / (this.cv.clientWidth * Math.min(devicePixelRatio || 1, 2)), .6, 1);
        if (this.avg > 42 && this.scale > low) { this.scale = Math.max(low, this.scale * .8); this.avg = 28; }
        else if (this.avg < 19 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.15); this.avg = 26; }
      }
      if (this.dirty) { this.moving = true; this.idle = ts; }
      else if (this.moving && ts - this.idle > 220) { this.moving = false; if (this.scale < 1) this.dirty = true; }
      if (stir) this.dirty = true;            // 雞在動不算鏡頭在動，畫面維持清楚
      const cw = this.cv.clientWidth, ch = this.cv.clientHeight;
      if (!cw || !ch) return;
      if (this.wait) {
        if (performance.now() - this.wait < 4000) return this.sortIfNeeded();
        this.wait = 0;
      }
      if (this.test) {
        const { ok, g } = this.test;
        this.dirty = true;
        if (g.push(gap) >= 30) { this.test = null; ok(g.slice(8).sort((a, b) => a - b)[11]); }
      }
      const dpr = Math.min(devicePixelRatio || 1, cw < 700 ? 1.5 : 2), r = dpr * (this.moving ? this.scale : 1);
      const w = Math.round(cw * r), h = Math.round(ch * r), ow = Math.round(cw * dpr), oh = Math.round(ch * dpr);
      if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; this.dirty = true; }
      if (this.ov.width !== ow || this.ov.height !== oh) { this.ov.width = ow; this.ov.height = oh; this.dirty = true; }
      if (!this.dirty) return;
      this.dirty = false;
      this.sortIfNeeded();
      this.draw(w, h);
      this.overlay(ow, oh, dpr);
      this.frames = (this.frames || 0) + 1;
    }

    sortIfNeeded() {
      if (this.busy || !(this.slots[0] || this.slots[1])) return;
      const { e, z } = this.cam(), L = this.last, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (L && far(L.z, z) < .01 && far(L.e, e) < .02 + .01 * this.pos.dist) return;
      this.last = { e, z };
      this.busy = true;
      this.worker.postMessage({ cmd: 'sort', reach: this.reach ? this.reach + 3 * Math.max(0, e[2] - this.floorAt(e[0], e[1])) : 0, d: z, e, pose: this.car && this.car.pose, use: [true, !!this.car], g: this.gen, lift: this.liftRows() });
    }

    /** 每條管線的 [分界高, 吊點高, 目前放下幾公尺] */
    liftRows() { const L = this.lift; return L ? L.lines.map(l => [l.split, l.top, l.down * L.at]) : null; }

    /** 管線放到某個比例：0＝收起，1＝放下 */
    setLift(to, now) {
      if (!this.lift) return;
      this.lift.to = to;
      if (now) this.lift.at = to;
      this.touch();
    }

    draw(w, h) {
      const gl = this.gl, { e, x, y, z } = this.cam(), { f, cx, cy } = this.lens(w, h, w / this.cv.clientWidth), clip = this.clip === null ? 1e6 : this.clip;
      const V = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
      const W = 2 * Math.max(cx, w - cx), H = 2 * Math.max(cy, h - cy);      // 比畫布大的視窗，中心對準空位中間
      gl.viewport(Math.round(cx - W / 2), Math.round(h - cy - H / 2), Math.round(W), Math.round(H));
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      const use = P => {
        gl.useProgram(P.p);
        gl.uniformMatrix4fv(P.u.V, false, V);
        gl.uniform2f(P.u.F, f, f);
        gl.uniform2f(P.u.S, W, H);
        gl.uniform1f(P.u.clipZ, clip);
        if (P.u.clipR) gl.uniform4fv(P.u.clipR, this.clip !== null && this.clipXY || [-1e6, -1e6, 1e6, 1e6]);
        return P.u;
      };
      if (this.sky) {
        use(this.PB);
        gl.disable(gl.DEPTH_TEST);
        gl.bindVertexArray(this.quad);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST);
      }
      let u = use(this.PM);
      gl.uniform3fv(u.eye, e);
      gl.uniform1i(u.X, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.white);
      const zero = [0, 0, 0, 0];
      const clean = m => m.groups && m.groups.some(g => g.mat);
      const dyes = on => {           // 換色只作用在主體，不作用在放進場域的車
        const pc = new Float32Array(128), pq = new Float32Array(288), X = this.dimBox || [-1, 0, 0, 1], len = X[3] - X[0];
        if (on) for (const [id, c] of Object.entries(this.colors)) { pc.set([...c.set[0], c.mode], id * 4); c.set.slice(1).forEach((x, n) => pq.set(x, id * 9 + n * 3)); }
        gl.uniform4fv(u.PC, pc);
        gl.uniform3fv(u.PQ, pq);
        gl.uniform3f(u.G, X[0], len, Math.max(1, len / 1.5));
      };
      const pass = (meshes, pose, clear) => meshes.forEach(m => {
        gl.uniform4fv(u.O, pose);
        if (clean(m)) {
          const L = m.lamp;
          gl.uniform1f(u.smo, m.smooth ? 1 : 0);
          dyes(meshes === this.main && this.recolor);
          gl.uniform2f(u.lamp, L ? L.z : 0, L ? L.fall : 0);
          gl.uniform1i(u.lampId, L ? L.part : -1);
          gl.uniform3fv(u.lampC, L ? L.color : zero.slice(1));
        }
        gl.bindVertexArray(m.vao);
        if (!m.groups) {
          if (clear) return;
          gl.uniform1f(u.mode, 2);
          gl.bindTexture(gl.TEXTURE_2D, m.texture);
          gl.drawArrays(gl.TRIANGLES, 0, m.n);
          return;
        }
        gl.uniform1f(u.mode, 1);
        m.groups.forEach(g => {
          if (g.alpha < 1 !== clear) return;
          gl.uniform1f(u.mode, g.mat ? 4 : 1);
          if (g.mat) { gl.uniform3fv(u.mat, g.mat); gl.uniform1i(u.part, g.part); }
          gl.uniform1f(u.alpha, g.alpha);
          gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.start * 4);
        });
      });
      pass(this.main, this.at0, false);
      pass(this.extra, zero, false);
      const T = this.floor;
      if (T) {
        u = use(this.PG);
        gl.uniform3fv(u.eye, e);
        gl.uniform1f(u.tile, T.tile);
        gl.uniform1i(u.X, 0);
        gl.uniform1i(u.Y, 1);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, T.normal);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, T.color);
        gl.bindVertexArray(T.vao);
        gl.drawElements(gl.TRIANGLES, T.count, gl.UNSIGNED_INT, 0);
        u = use(this.PM);
        gl.uniform3fv(u.eye, e);
        gl.bindTexture(gl.TEXTURE_2D, this.white);
      }
      const sb = this.car && this.main.length ? this.car.box : this.shadow;
      if (sb && e[2] > .02) {        // 腳下的影子
        const s = this.car && this.main.length ? this.car.pose : zero, q = .3, g = T ? T.cut + .05 : .012;
        gl.uniform1f(u.mode, 3);
        gl.uniform4f(u.O, s[0], s[1], s[2] - (s === zero ? 0 : this.car.hang), s[3]);
        gl.bindVertexArray(this.quad);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadP);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([sb[0] - q, sb[1] - q, g, sb[3] + q, sb[1] - q, g, sb[3] + q, sb[4] + q, g, sb[0] - q, sb[4] + q, g]), gl.DYNAMIC_DRAW);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
        gl.depthMask(true);
      }
      if (this.car) pass(this.car.meshes, this.car.pose, false);
      const herd = Object.values(this.crowds).filter(c => c.n);
      if (herd.length) {
        u = use(this.PC);
        gl.uniform3fv(u.eye, e);
        gl.uniform1f(u.blob, 0);
        herd.forEach(c => { gl.uniform1f(u.gloss, c.o.gloss || 0); gl.bindVertexArray(c.vao); gl.drawElementsInstanced(gl.TRIANGLES, c.count, gl.UNSIGNED_INT, 0, c.n); });
      }
      if (this.ready) {
        u = use(this.PS);
        gl.uniform1i(u.T0, 0);
        gl.uniform1i(u.T1, 1);
        [0, 1].forEach(k => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, this.slots[k] ? this.slots[k].tex : this.blank); });
        gl.uniform4fv(u.O, this.car ? this.car.pose : zero);
        gl.uniform1f(u.lowZ, T ? T.cut : -1e6);            // 被墊料蓋住的地面不畫，才不會透上來
        gl.uniform4fv(u.lowR, T && T.area || zero);
        const pc = new Float32Array(128), pq = new Float32Array(288), pk = new Float32Array(64).fill(1), R = this.recolor, { ref, lum } = this.slots[0] || {};
        if (R && ref) for (const [id, c] of Object.entries(this.colors)) { const k = R.kind[id] || 0; pc.set([...c.set[0], c.mode], id * 4); c.set.slice(1).forEach((x, n) => pq.set(x, id * 9 + n * 3)); pk.set([k, k === 1 || k === 2 ? ref[id] : lum[id]], id * 2); }
        const X = this.dimBox || [-1, 0, 0, 1], len = X[3] - X[0];
        gl.uniform4fv(u.PC, pc);
        gl.uniform3fv(u.PQ, pq);
        gl.uniform3f(u.G, X[0], len, Math.max(1, len / 1.5));       // 圖案大小跟著車長放大
        gl.uniform2fv(u.PK, pk);
        gl.uniform3fv(u.LF, (this.liftRows() || [[0, 1, 0], [0, 1, 0]]).flat());
        gl.depthMask(false);
        gl.bindVertexArray(this.vaoS);
        gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, this.ready);
        gl.activeTexture(gl.TEXTURE0);
      }
      if (herd.some(c => c.blob)) {  // 腳下的影子：蓋在實拍的地面上
        u = use(this.PC);
        gl.depthMask(false);
        herd.forEach(c => { if (c.blob) { gl.uniform1f(u.blob, c.o.shadow); gl.bindVertexArray(c.blob); gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, c.n); } });
      }
      u = use(this.PM);              // 玻璃、屋面最後畫
      gl.uniform3fv(u.eye, e);
      gl.bindTexture(gl.TEXTURE_2D, this.white);   // 0 號還綁著整數貼圖，不換掉會畫不出來
      gl.depthMask(false);
      pass(this.main, this.at0, true);
      if (this.car) pass(this.car.meshes.filter(clean), this.car.pose, true);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    }

    overlay(w, h, r) {
      const c = this.ctx, { e, x, y, z } = this.cam(), { f, cx: mx, cy: my } = this.lens(w, h, r);
      c.clearRect(0, 0, w, h);
      const P = a => { const d = [a[0] - e[0], a[1] - e[1], a[2] - e[2]], k = dot(d, z); return k > .1 ? [mx + f * dot(d, x) / k, my + f * dot(d, y) / k] : null; };
      const line = (a, b, col, wd) => { const m = P(a), n = P(b); if (!m || !n) return null; c.strokeStyle = col; c.lineWidth = wd * r; c.beginPath(); c.moveTo(...m); c.lineTo(...n); c.stroke(); return [m, n]; };
      const tag = (t, cx, cy, size) => {
        c.font = `600 ${size * r}px ${FONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        const tw = c.measureText(t).width + 16 * r, th = (size + 12) * r;
        cx = clamp(cx, tw / 2 + 4 * r, w - tw / 2 - 4 * r);
        c.fillStyle = 'rgba(255,255,255,.95)';
        c.fillRect(cx - tw / 2, cy - th / 2, tw, th);
        c.fillStyle = '#1d2126';
        c.fillText(t, cx, cy);
      };
      if (this.car && this.carState && !(this.follow && this.follow.eye)) {
        const { pose: p, box: b } = this.car, cs = Math.cos(p[3]), sn = Math.sin(p[3]), g = p[2] - this.car.hang + .02, col = this.carState.hit ? '#c8102e' : '#0b7a4b';
        const q = [[b[0], b[1]], [b[3], b[1]], [b[3], b[4]], [b[0], b[4]]].map(([a, d]) => [p[0] + cs * a - sn * d, p[1] + sn * a + cs * d, g]);
        q.forEach((a, i) => line(a, q[(i + 1) % 4], col, 2.5));
        const m = P([p[0], p[1], p[2] + b[5] + .3]);
        if (m) tag(this.carState.text, m[0], m[1], 14);
      }
      if (this.dims && this.dimBox) {
        const B = this.dimBox, k = Math.max(B[3] - B[0], B[4] - B[1]) * .055, sy = e[1] > (B[1] + B[4]) / 2 ? 1 : -1, sx = e[0] > (B[0] + B[3]) / 2 ? 1 : -1;
        const Y = sy > 0 ? B[4] + k : B[1] - k, X = sx > 0 ? B[3] + k : B[0] - k, Y2 = sy > 0 ? B[1] - k : B[4] + k, g = B[2] + .01;
        for (const [a, b, t] of [[[B[0], Y, g], [B[3], Y, g], this.dims[0]], [[X, B[1], g], [X, B[4], g], this.dims[1]], [[X, Y2, g], [X, Y2, B[5]], this.dims[2]]]) {
          const s = line(a, b, '#c8102e', 2);
          if (!s) continue;
          c.fillStyle = '#c8102e';
          s.forEach(q => { c.beginPath(); c.arc(q[0], q[1], 4 * r, 0, 7); c.fill(); });
          tag(t, (s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2, 15);
        }
      }
      if (this.labels) this.drawLabels(P, w, h, r);
    }

    drawLabels(P, w, h, r) {
      w -= this.pd.r * r;
      const c = this.ctx, E = this.edge, small = w / r < 640 || h / r - E.t - E.b < 340, H = (small ? 26 : 44) * r, top = (E.t + 14) * r + H / 2, bot = h - (E.b + (small ? 12 : 24)) * r - H / 2;
      const nf = `600 ${(small ? 12.5 : 14.5) * r}px ${FONT}`, df = `${12 * r}px ${FONT}`;
      const L = this.labels.map(t => ({ t, p: P(t.lift === undefined || !this.lift ? t.at : [t.at[0], t.at[1], t.at[2] - this.liftRows()[t.lift][2]]) })).filter(q => q.p && q.p[0] > 0 && q.p[0] < w && q.p[1] > 0 && q.p[1] < h).sort((a, b) => a.p[0] - b.p[0]);
      c.textBaseline = 'middle';
      c.textAlign = 'left';
      const mid = Math.ceil(L.length / 2);
      [L.slice(0, mid), L.slice(mid)].forEach((S, side) => {
        S.sort((a, b) => a.p[1] - b.p[1]);
        const gap = Math.min(H + 9 * r, (bot - top) / Math.max(1, S.length - 1));
        const Y = S.map(q => clamp(q.p[1], top, bot));
        for (let i = 1; i < Y.length; i++) Y[i] = Math.max(Y[i], Y[i - 1] + gap);
        for (let i = Y.length - 1, lim = bot; i >= 0; i--) { Y[i] = Math.min(Y[i], lim); lim = Y[i] - gap; }
        S.forEach((q, i) => {
          c.font = nf;
          let tw = c.measureText(q.t.name).width;
          c.font = df;
          if (!small && q.t.note) tw = Math.max(tw, c.measureText(q.t.note).width);
          tw += 18 * r;
          const bx = side ? w - 12 * r - tw : 12 * r, by = Y[i], ax = side ? bx : bx + tw;
          c.strokeStyle = '#1d2126';
          c.lineWidth = 1.5 * r;
          c.beginPath();
          c.moveTo(ax, by);
          c.lineTo(ax + (side ? -14 : 14) * r, by);
          c.lineTo(...q.p);
          c.stroke();
          c.beginPath();
          c.arc(q.p[0], q.p[1], 5 * r, 0, 7);
          c.fillStyle = '#c8102e';
          c.fill();
          c.strokeStyle = '#fff';
          c.stroke();
          c.fillStyle = 'rgba(255,255,255,.95)';
          c.fillRect(bx, by - H / 2, tw, H);
          c.fillStyle = '#1d2126';
          c.font = nf;
          const two = !small && q.t.note;
          c.fillText(q.t.name, bx + 9 * r, two ? by - 9 * r : by);
          if (two) { c.fillStyle = '#5d6670'; c.font = df; c.fillText(q.t.note, bx + 9 * r, by + 11 * r); }
        });
      });
    }

    /** 目前畫面存成 JPEG（給縮圖用） */
    snapshot(width, height) {
      this.draw(this.cv.width, this.cv.height);
      const k = document.createElement('canvas'), s = Math.max(width / this.cv.width, height / this.cv.height), g = k.getContext('2d');
      k.width = width;
      k.height = height;
      g.fillStyle = '#e6e9ec';
      g.fillRect(0, 0, width, height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(this.cv, (width - this.cv.width * s) / 2, (height - this.cv.height * s) / 2, this.cv.width * s, this.cv.height * s);
      return k.toDataURL('image/jpeg', .88);
    }
  };
})();
