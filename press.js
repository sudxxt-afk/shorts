'use strict';
// Размеры в координатах сцены, время в долях одного хода.
// Деформация до разрыва задана профилем материала. После разрыва
// решаем движение обломков независимо от частоты кадров вывода.
window.makePress = function ({clamp, lerp, hsl, mulberry}) {
  const {sin,cos,PI,abs,sqrt,floor,min,max} = Math;
  const TAU=2*PI, deck=420;
  const unit=x=>clamp(x,0,1);
  const ease=x=>unit(x)**2*(3-2*unit(x));
  const {items:types,ids,outline,texture}=window.PressItems;
  function motion(m,k) {
    const preload=unit((k-.22)/(m.limit-.22));
    const release=ease((k-.765)/(m.id==='jelly'?.136:.215));
    const broken=k>=m.limit;
    let strain=m.strain*preload**1.25;
    if(m.id==='can') {
      // Сначала стенка держит нагрузку, затем последовательно заламывается.
      strain=m.strain*(preload*.36+(.64/4)*floor(preload*4)+.16*ease((preload*4)%1));
    }
    const drop=m.h*(1-strain);
    const crush=m.brittle ? ease((k-m.limit)/(m.grid?.174:.139)) : 0;
    const y=lerp(lerp(64,deck-lerp(drop,24,crush),ease(k/.22)),64,release);
    let load=m.load*(.05*ease(k/.22)+.95*preload**1.6);
    if(m.id==='can') load*=.8+.2*sin(preload*8*PI);
    if(m.brittle && broken) load*=1-.88*ease((k-m.limit)/.065);
    return {y,preload,release,broken,load:load*(1-release),strain};
  }

  // Отсекаем многоугольник серединными перпендикулярами соседних центров.
  // Все осколки составляют исходную форму без дыр и наложений.
  function cells(outline,w,h,n,rand) {
    const sites=Array.from({length:n},()=>[(rand()-.5)*w,(rand()-.5)*h]);
    const result=[];
    for(const a of sites) {
      let poly=outline;
      for(const b of sites) {
        if(a===b||!poly.length) continue;
        const dx=b[0]-a[0],dy=b[1]-a[1];
        const mid=(dx*(a[0]+b[0])+dy*(a[1]+b[1]))/2;
        const dist=v=>v[0]*dx+v[1]*dy-mid;
        const next=[];
        for(let i=0;i<poly.length;i++) {
          const u=poly[i],v=poly[(i+1)%poly.length],du=dist(u),dv=dist(v);
          if(du<=0) next.push(u);
          if((du<0)!==(dv<0)) next.push([lerp(u[0],v[0],du/(du-dv)),lerp(u[1],v[1],du/(du-dv))]);
        }
        poly=next;
      }
      if(poly.length<3) continue;
      const x=poly.reduce((z,v)=>z+v[0],0)/poly.length;
      const y=poly.reduce((z,v)=>z+v[1],0)/poly.length;
      const local=poly.map(([u,v])=>[u-x,v-y]);
      const radius=max(...local.map(([u,v])=>Math.hypot(u,v)));
      if(radius>4) result.push({x,y,local,radius,phase:rand(),delay:Math.hypot(x,y+h/2)/h});
    }
    return result;
  }

  function partition(m,rand) {
    if(!m.grid && !m.wedges)
      return cells(m.outline,m.w,m.h,m.shell?40:m.id==='gem'?46:34,rand);
    const pieces=[];
    function add(points) {
      const x=points.reduce((sum,v)=>sum+v[0],0)/points.length;
      const y=points.reduce((sum,v)=>sum+v[1],0)/points.length;
      const local=points.map(([u,v])=>[u-x,v-y]);
      const radius=max(...local.map(([u,v])=>Math.hypot(u,v)));
      pieces.push({x,y,local,radius,phase:rand(),delay:Math.hypot(x,y+m.h/2)/m.h});
    }
    if(m.wedges) {
      for(let j=0;j<m.wedges;j++) {
        const pts=[[0,0]];
        for(let l=0;l<=6;l++){
          const a=(j-.5+l/6)*TAU/m.wedges;
          pts.push([cos(a)*m.w/2,sin(a)*m.h/2]);
        }
        add(pts);
      }
    } else {
      const [cols,rows]=m.grid, dx=m.w/cols,dy=m.h/rows;
      for(let j=0;j<rows;j++) {
        const offset=m.id==='brick'&&j%2?.5:0;
        for(let l=0;l<cols+offset;l++) {
          const x=max(0,l-offset)*dx-m.w/2,y=j*dy-m.h/2;
          const u=min(cols,l+1-offset)*dx-m.w/2;
          add([[x,y],[u,y],[u,y+dy],[x,y+dy]]);
        }
      }
    }
    return pieces;
  }

  function makeObject(id,index,size) {
    const spec=types[id], h=spec.height*size, w=spec.width*size;
    const m={...spec,h,w,round:index,seed:index*721+ids.indexOf(id)*231+347,brittle:!['can','jelly'].includes(id)};
    if(m.brittle) {
      m.outline=outline(id).map(([x,y])=>[x*w/2,y*h/2]);
      m.cells=partition(m,mulberry(m.seed));
      if(!['ice','gem','melon'].includes(id)) m.texture=texture(m,mulberry(m.seed+19),hsl);
      m.widen=1+(m.fill==='juice'||m.fill==='cream'||m.fill==='honey'? .77 : .38)*m.strain;

    }
    return m;
  }

  // Атлас собирается один раз на ход. Отрисовка разлёта не требует
  // создавать маски и градиенты по количеству осколков на каждом кадре.
  function makeAtlas(m) {
    if(!m.texture) return null;
    const source=m.candies ? texture(m,mulberry(m.seed+19),hsl,true) : m.texture;
    const atlas=document.createElement('canvas'),s=1.28;
    let x=0,y=0,row=0;
    for(const part of m.cells) {
      const xs=part.local.map(v=>v[0]),ys=part.local.map(v=>v[1]);
      const l=min(...xs)-4,t=min(...ys)-4;
      const w=Math.ceil((max(...xs)-l+5)*s),h=Math.ceil((max(...ys)-t+5)*s);
      if(x+w>1024) { y+=row;row=0;x=0; }
      part.sprite={x,y,w,h,l,t};
      x+=w; row=max(row,h);
    }
    atlas.width=1024;atlas.height=y+row;
    const g=atlas.getContext('2d');
    for(const part of m.cells) {
      const {x,y,l,t}=part.sprite;
      g.save();g.setTransform(s,0,0,s,x-l*s,y-t*s);
      g.beginPath();g.moveTo(...part.local[0]);
      for(let j=1;j<part.local.length;j++)g.lineTo(...part.local[j]);
      g.closePath();g.clip();
      g.drawImage(source,-m.w/2-part.x,-m.h/2-part.y,m.w,m.h);
      g.globalCompositeOperation='source-atop';
      g.lineWidth=7;g.strokeStyle='#1d0d3260';g.stroke();
      g.lineWidth=2;g.strokeStyle='#fff9e7b0';g.stroke();
      g.restore();
    }
    return {atlas,s};
  }

  const splashColors={juice:'#ff234a',milk:'#f2faff',yolk:'#ffae09',elixir:'#d652ff',cream:'#fff0cc',honey:'#ffaf06',caramel:'#ff9435',soda:'#75eaff',magma:'#ff5604'};
  const colors=['#fe275d','#ffd733','#1beff8','#a96bff','#79ea38','#ff8921'];
  const electric=['sparks','stars','prism','magma','glitter','quartz','elixir'];
  function fragments(m) {
    const rand=mulberry(m.seed+5),sy=1-m.strain,sx=m.widen;
    const cy=deck-m.h*sy/2;
    const bodies=[];
    function add(x,y,r,cell,delay) {
      // У толстой стенки верхний ряд уже разлетается, когда нижний ещё цел.
      const dir=x<0?-1:1,soft=m.strain>.2, heavy=m.fill==='dust'||m.fill==='blocks';
      const speed=(cell?(heavy?.61:soft?.79:1):1.24)*(135+rand()*404+abs(x)*1.2);
      const b={x:500+x,y:cy+y,r,cell,angle:0,spin:dir*(rand()-.36)*(heavy?7:13),
        vx:dir*speed,vy:-(rand()*245+108)+y*1.52,
        restitution:soft?.21:heavy?.33:.47,shade:rand(),mass:r*r,delay};
      bodies.push(b);
      return b;
    }
    for(const part of m.cells) {
      const delay=m.grid?.27*unit(part.y/m.h+.5):m.wedges?0:.09*unit(part.delay);
      const piece=add(part.x*sx,part.y*sy,part.radius*.59,part,delay);
      piece.vertices=part.local.map(([x,y])=>[x*sx,y*sy]);
      if(m.shell) {piece.vx*=1.24;piece.vy-=65;}
    }
    const filled=m.fill==='candy'||m.fill==='coins';
    const n=m.candies?.length || (filled?38:m.fill==='snow'?72:41);
    for(let i=0;i<n;i++) {
      const drop=m.candies?.[i];
      const b=drop
        ? add(drop.x*m.w*sx/300,drop.y*m.h*sy/300,m.w*.061,null,.04+rand()*.16)
        : add((rand()-.5)*m.w*.77,(rand()-.5)*m.h*sy*.76,filled?9+rand()*8:2+rand()*6,null,.02+rand()*(filled?.34:.17));
      if(drop)b.hue=drop.h;
      if(filled) {
        b.restitution=m.fill==='coins'?.45:.76;
        b.vx*=.39+rand()*.65;
        b.vy-=rand()*380;
        b.spin*=1.9;
      }
    }
    return bodies;
  }

  // Фиксированный шаг, импульс с трением в точке контакта. При ударе углом
  // поступательная энергия частично переходит во вращение.
  function contact(b,sign,y,velocity) {
    let edge=sign*b.r,lever=0;
    if(b.vertices) {
      const s=sin(b.angle),c=cos(b.angle);
      edge=-sign*Infinity;
      for(const [u,v] of b.vertices) {
        const d=u*s+v*c;
        if(sign*d>sign*edge) {edge=d;lever=u*c-v*s;}
      }
    }
    if(sign*(b.y+edge-y)<=0) return;
    b.y=y-edge;
    const speed=b.vy+lever*b.spin-velocity;
    if(sign*speed<=0) return;
    const inertia=b.mass*.85;
    const j=-(1+b.restitution)*speed/(1+lever*lever/inertia);
    b.vy+=j;
    b.spin=clamp(b.spin+lever*j/inertia,-19,19)*.87;
    const friction=clamp((b.vx-edge*b.spin)*.24,-abs(j)*.34,abs(j)*.34);
    b.vx-=friction;
    b.spin=clamp(b.spin+edge*friction/inertia,-19,19);
  }
  function simulate(m,age) {
    const dt=1/120, target=floor(age/dt);
    if(!m.bodies || target<m.tick) {
      m.bodies=fragments(m); m.tick=0;
    }
    const bodies=m.bodies;
    while(m.tick<target) {
      const start=m.tick++*dt;
      const ram=t=>motion(m,m.limit+t/5).y;
      const y=ram(start+dt),speed=(y-ram(start))/dt;
      for(const b of bodies) {
        if(start<b.delay) continue;
        b.vy+=1420*dt;
        b.x+=b.vx*dt; b.y+=b.vy*dt; b.angle+=b.spin*dt;
        if(abs(b.x-500)<278 && b.y>y-b.r && !b.front) {
          if(deck-y<b.r*2.15 && (!b.cell || abs(b.x-500)>90)) {
            b.front=true; b.vx+=Math.sign(b.x-500)*185; b.vy=-245-195*b.shade;
          } else {
          contact(b,-1,y,speed);
          if(deck-y<b.r*2.35) b.vx+=Math.sign(b.x-500)*3500*dt;
          }
        }
        if(abs(b.x-500)<370 && b.y<deck+b.r) contact(b,1,deck,0);
      }
      // Крупные куски передают импульс друг другу. Мелкая крошка баллистическая.
      const count=m.fill==='candy'||m.fill==='coins'?bodies.length:m.cells.length;
      for(let i=0;i<count;i++) for(let j=0;j<i;j++) {
        const a=bodies[i],b=bodies[j],dx=b.x-a.x,dy=b.y-a.y,r=(a.r+b.r)*.83;
        if(abs(dx)>r || abs(dy)>r || start<a.delay || start<b.delay ||
           !!a.front!==!!b.front || !!a.cell!==!!b.cell) continue;
        const d=sqrt(dx*dx+dy*dy);
        if(d>=r || d<.001) continue;
        const nx=dx/d,ny=dy/d,q=b.mass/(a.mass+b.mass);
        const jn=max(0,(a.vx-b.vx)*nx+(a.vy-b.vy)*ny)*1.22;
        a.x-=nx*(r-d)*q; a.y-=ny*(r-d)*q;
        b.x+=nx*(r-d)*(1-q); b.y+=ny*(r-d)*(1-q);
        a.vx-=nx*jn*q; a.vy-=ny*jn*q;
        b.vx+=nx*jn*(1-q); b.vy+=ny*jn*(1-q);
      }
    }
    return bodies;
  }

  const steel=['#162335','#455873','#9eb3ce','#f7fcff','#7288a7','#35445a','#8196af','#192537'];
  const gold=['#fff2a1','#ffbc24','#e17d06'];
  const dark='#09121f';
  let chamber;
  function painter({c,box,line,ring,text,ball,a,b}) {
    function grad(x,y,u,v,colors) {
      const g=c.createLinearGradient(x,y,u,v);
      colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
      return g;
    }
    function poly(points,color,edge,width=2) {
      c.beginPath(); c.moveTo(...points[0]);
      for(let i=1;i<points.length;i++) c.lineTo(...points[i]);
      c.closePath();
      if(color) { c.fillStyle=color; c.fill(); }
      if(edge) {c.strokeStyle=edge;c.lineWidth=width;c.stroke();}
    }
    function oval(x,y,rx,ry,col,angle=0) {
      c.fillStyle=col;c.beginPath();c.ellipse(x,y,rx,ry,angle,0,TAU);c.fill();
    }
    function shine(x,y,r,col) {
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,col); g.addColorStop(1,'rgba(0,0,0,0)');
      box(x-r,y-r,2*r,2*r,g);
    }
    function bolt(x,y) {
      oval(x,y,11,11,dark);oval(x,y-1,8,8,grad(x,y-9,x,y+9,steel));
      line(x-3,y+3,x+3,y-3,dark,3);
    }
    function frame(st,m,k) {
      // Неподвижная часть станины рисуется один раз для всех материалов.
      if(!chamber) {
        chamber=document.createElement('canvas');
        chamber.width=1200;chamber.height=600;
        const g=chamber.getContext('2d');
        g.setTransform(1.2,0,0,1.2,0,0);
        const band=(x,y,w,h,vertical,inks,r=0)=>{
          const paint=g.createLinearGradient(x,y,x+(vertical?0:w),y+(vertical?h:0));
          inks.forEach((v,i)=>paint.addColorStop(i/(inks.length-1),v));
          g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=paint;g.fill();
        };
        band(0,0,1000,500,true,['#050912','#111932','#101930','#070b18']);
        const rand=mulberry(317);
        for(let x=0;x<1000;x+=26)for(let y=0;y<424;y+=30) {
          g.fillStyle='#9fbdfc0e';
          g.beginPath();g.arc(x+(y%60?13:0),y,3,0,TAU);g.fill();
        }
        for(const x of [0,807]){
          band(x,-16,193,455,false,['#091427','#172744','#263754','#050c17'],13);
          band(x+14,-10,164,437,false,['#020610','#132034','#040916'],9);
        }
        for(const x of [142,858]) {
          band(x-34,0,68,430,false,steel);
          for(let j=0;j<120;j++){
            g.fillStyle='#e2f5ff10';g.fillRect(x-30,rand()*420,rand()*60,1);
          }
          for(const y of [-12,351]) {
            band(x-47,y,94,83,false,['#121e36','#687c95','#243353','#0c1426','#2c465f'],8);
            for(let j=0;j<3;j++)band(x-45,y+10+j*17,90,11,true,['#96b2d8','#0c1525','#050c1b'],3);
            band(x-48,y+65,96,10,false,steel,4);
          }
          const side=x<500?56:944;
          band(side-32,49,64,340,false,['#1f3651','#6b7f91','#1e334a','#172033'],13);
          band(side-27,52,54,332,false,['#060817','#080d1a','#020614'],11);
          for(let l=0;l<14;l++) {
            band(side-17,355-l*22,34,13,true,['#152134','#28334c'],2);
          }
        }
        band(79,422,842,81,true,['#c2d6e8','#405573','#18283d','#0c1526','#354459'],11);
        band(119,412,762,18,true,['#12182c','#3e516b','#ceecff','#6b83a4'],5);
        band(193,439,614,48,true,['#111726','#0a101e','#647c98'],7);
        for(let x=260;x<=740;x+=24) {
          g.fillStyle='#0c1526';g.fillRect(x,454,14,8);
        }
      }
      c.drawImage(chamber,0,0,1000,500);
      const accent=m.hue;
      const charge=st.load;
      const led=charge>.84?'#ff3e37':charge>.55?'#ffb318':'#25f6cc';
      const bloom=m.brittle&&st.broken?max(0,1-(k-m.limit)*7):0;
      shine(500,282,360,hsl(accent,95,54,.36+.17*charge+.22*bloom));
      for(const x of [201,799]){
        const col=x<500?56:944;
        for(let l=0;l<Math.round(14*charge);l++) {
          const lit=l>11?'#ff4439':l>7?'#ffc135':'#1feec6';
          box(col-18,355-l*22,36,13,lit,3);
          box(col-16,356-l*22,32,3,'#ffffff8a');
        }
        if(charge>.1) shine(col,362-charge*299,80,led+'78');
        const neon=hsl(accent,100,70);
        box(x-6,32,12,351,neon,5);
        box(x-2,35,4,345,'#ffffffaa',2);
        for(let y=42;y<390;y+=53)box(x-7,y,14,9,'#0d1629');
        shine(x,st.y,95,hsl(accent,100,64,.55));
        for(const y of [26,403]) bolt(col,y);
        bolt(x<500?139:861,459);
      }
      for(let j=0;j<2;j++) {
        const d=218+j*37,t=k*(j?1.2:-1.6);
        for(let l=0;l<6;l++) {
          const start=l*PI/3+t;
          ring(500,262,d,hsl(accent,95,74,.15),j===0?2:5,start,start+.87);
        }
      }
      hazard(201,445,598,33);
      line(210,427,790,427,hsl(accent,100,75,.7),3);
      // Отражение объекта на рабочей поверхности.
      oval(500,416,251,8,hsl(accent,89,51,.65));
    }
    function hazard(x,y,w,h) {
      c.save();box(x,y,w,h,grad(0,y,0,y+h,gold),5);c.clip();
      for(let j=x-h;j<x+w;j+=58)poly([[j,y],[j+28,y],[j+28-h*.57,y+h],[j-h*.57,y+h]],'#121924');
      box(x,y,w,h*.26,'#ffffff30');box(x,y+h-5,w,5,'#30131256');
      c.restore();
    }
    function ram(y,load) {
      const lamp=load>.84?'#ff4a30':load>.55?'#ffbd2d':'#16efd6';
      box(399,-140,202,y+92,grad(399,0,601,0,steel));
      for(let j=0;j<4;j++)box(398,y-142-j*31,204,3,'#05122860');
      box(360,y-110,280,52,grad(360,0,640,0,['#19283c','#677c97','#354c6d','#12233b','#486484']),9);
      box(355,y-99,290,11,grad(355,0,645,0,steel),4);
      box(347,y-85,306,20,grad(347,0,653,0,steel),3);
      box(190,y-78,620,66,grad(0,y-78,0,y-12,['#c5dcf3','#45597c','#25324d','#11182a']),11);
      box(208,y-19,584,19,grad(208,0,792,0,steel),4);
      box(215,y-4,570,4,'#e5f4ff');
      hazard(245,y-66,510,37);
      for(const x of [219,781])bolt(x,y-48);
      poly([[385,y-75],[615,y-75],[600,y-20],[400,y-20]],'#09121e','#6b819a',3);
      for(const x of [412,588]) {
        box(x-3,y-63,6,30,lamp,3);
        shine(x,y-48,26,lamp+'59');
      }
      text(500,y-45,Math.round(load*100)+'%',40,lamp);
      if(load>.54) shine(500,y-9,115,lamp+'40');
    }

    function fruit(m) {
      const r=m.h/2,rand=mulberry(m.seed);
      oval(0,0,r,r,'#13633a');
      oval(0,0,r*.96,r*.96,'#86db3f');
      oval(0,0,r*.88,r*.88,'#fff6b8');
      oval(0,0,r*.82,r*.82,grad(-r,-r,r,r,['#ff9783','#ff3845','#d60739']));
      for(let i=0;i<17;i++) {
        const d=i<11?.63*r:.35*r,ang=TAU*(i<11?i/11:i/6);
        oval(cos(ang)*d,sin(ang)*d,4,9,'#440f22',ang-PI/2);
      }
      for(let i=0;i<65;i++) {
        const d=sqrt(rand())*r*.77,ang=rand()*TAU;
        oval(d*cos(ang),d*sin(ang),2.6,1.8,'#ffe7c344');
      }
      oval(-r*.57,-r*.51,30,6,'#ffffff8c',-.83);
    }
    function jewel(m) {
      const w=m.w,h=m.h,ice=m.id==='ice';
      const base=ice?195:a;
      const tint=(offset,l)=>hsl(base+offset,96,l);
      poly(m.outline,grad(-w/2,-h/2,w/2,h/2,[tint(9,94),tint(23,46),tint(-22,70)]));
      if(ice) {
        for(const part of m.cells) {
          c.save(); c.translate(part.x,part.y);
          poly(part.local,hsl(185+part.phase*31,100,48+part.phase*42,.4),'#a6f6ff54',1.5); c.restore();
        }
        c.save(); poly(m.outline);c.clip();
        for(const x of [-w*.58,-w*.31,.3*w]) poly([[x,-h/2],[x+40,-h/2],[x-80,h/2],[x-120,h/2]],'#ffffff42');
        c.restore();
        const rand=mulberry(m.seed);
        for(let j=0;j<24;j++) oval((rand()-.5)*w*.78,(rand()-.5)*h*.82,1+rand()*4,3,'#e5ffffac');
      } else {
        const corners=[[-.5,-.17],[-.31,-.5],[-.21,-.17],[0,-.5],[.21,-.17],[.31,-.5],[.5,-.17]];
        const pts=corners.map(([x,y])=>[x*w,y*h]);
        for(let j=0;j<5;j++) poly(pts.slice(j,j+3),tint(17*j-50,[64,85,51,79,49][j]),'#ffffff9c');
        for(let j=0;j<3;j++) {
          const left=pts[j*2],right=pts[2*j+2],mid=[(left[0]+right[0])/2,h*.06];
          poly([left,mid,right],tint(20*j,80),'#ffedffa1');
          const tip=[(j-1)*w*.09,h*.5];
          poly([left,mid,tip],tint(-45+j*14,40),'#faebff85');
          poly([mid,right,tip],tint(30-j*24,61),'#faebff85');
        }
      }
      poly(m.outline,null,'#efffff',5);
    }
    function glint(x,y,r) {
      if(r<=0) return;
      shine(x,y,r*1.6,'#dafbffa8');
      poly([[x-r,y],[x-r*.12,y-r*.12],[x,y-r*1.4],[x+r*.12,y-r*.12],
        [x+r,y],[x+r*.12,y+r*.12],[x,y+r*1.4],[x-r*.12,y+r*.12]],'#ffffff');
    }
    // Поперечные струи распадаются на капли. Для вязких материалов
    // нити между расходящимися фрагментами вытягиваются до разрыва.
    function liquid(m,age) {
      const thick=['caramel','honey','cream'].includes(m.fill);
      const shade=m.fill==='juice'?hsl(m.hue,96,55):splashColors[m.fill];
      const rand=mulberry(m.seed+892);
      const height=deck-m.h*(1-m.strain)*.45;
      for(let i=0;i<10;i++){
        const d=i%2?1:-1,t=age-i*.014;
        const x=500+d*(m.w*.25+rand()*53),y=height-27+rand()*54;
        const speed=(thick?220:350)+rand()*300,up=-(120+rand()*(thick?280:470));
        if(t<=0||t>1.15)continue;
        let lastX=x,lastY=y;
        for(let j=0;j<=13;j++){
          const q=max(0,t-(13-j)*.023), v=x+speed*d*q, u=min(423,y+up*q+645*q*q);
          const r=(thick?14:10)*(1-.68*j/13)*unit(1.75-t*1.7);
          if(j && r>.3 && (thick||t<.42||j%3)) {
            line(lastX,lastY,v,u,shade,2*r);
            line(lastX,lastY-r*.42,v,u-r*.42,'#ffffff66',r*.44);
          }
          lastX=v;lastY=u;
        }
      }
      if(thick) {
        const length=unit((age-.05)*2.1);
        for(let i=0;i<12;i++){
          const d=i%2?1:-1, x=500+d*(55+rand()*235);
          const tip=deck+length*(12+rand()*60);
          line(x,deck,x,tip,shade,8);oval(x,tip,6,8,shade);
        }
      }
    }

    function burstFX(m,age) {
      const magic=electric.includes(m.fill);
      const wet=splashColors[m.fill];
      if(age<=0||age>1.55)return;
      const rand=mulberry(m.seed+87);
      const y0=deck-85;
      if(wet) liquid(m, age);
      if(magic && age<.64) {
        const power=unit(1-age/.64);
        c.save();c.globalAlpha=power;
        const wave=70+age*695;
        const hue=m.fill==='sparks'?35:m.hue;
        c.beginPath();c.ellipse(500,y0,wave,wave*.53,0,0,TAU);
        c.strokeStyle=hsl(hue,100,85,.74);c.lineWidth=4*power;c.stroke();
        shine(500,y0,180+age*280,hsl(hue,98,70,.65*power));
        c.restore();
      }
      const n=wet?60:magic?64:32;
      for(let i=0;i<n;i++) {
        const d=i%2?1:-1, speed=160+rand()*660;
        const q=age-rand()*.19;
        const x=500+d*(rand()*105+speed*q);
        const vy=-(105+rand()*(magic?945:755));
        const y=y0+rand()*61+vy*q+730*q*q;
        const r=(.35+rand()*.65)*unit((1.23-q)*2);
        if(q<0 || y>490 || r<.02 || x<0 || x>1000)continue;
        if(wet) {
          const base=m.fill==='juice'?hsl(m.hue,97,57):wet;
          oval(x,y,r*6,r*12,i%9?base:'#fff6ac',Math.atan2(vy+1460*q,d*speed)+PI/2);
          oval(x-2,y-2,2*r,3*r,'#ffffffa8');
        } else if(magic || m.fill==='frost') {
          const len=r*unit(1.3-q)*.059;
          const hot=['sparks','magma'].includes(m.fill);
          const hue=hot?22+i%28:m.hue+i*1.4;
          line(x,y,x-d*speed*len,y-(vy+1460*q)*len,hsl(hue,99,66,.65),r*4.8);
          line(x,y,x-d*speed*len*.62,y-(vy+1460*q)*len*.62,hot?'#fff39f':'#ebffff',r*2.7);
          if(i%7===0)glint(x,y,r*17);
        } else if(m.fill==='dust'||m.fill==='crumb') {
          if(i%2===0)shine(x,y,68*r,m.fill==='dust'?'#ffbd8652':'#ffe4b241');
        } else if(m.fill==='sprinkle') {
          line(x,y,x+12*cos(i+q*12),y+12*sin(i+q*12),colors[i%6],5*r);
        }
      }
    }

    function payload(m,d) {
      const {x,y,r,angle,shade}=d;
      switch(m.fill) {
        case 'coins': {
          const stretch=.16+.84*abs(cos(angle));
          c.save();c.translate(x,y);c.rotate(sin(angle*.3)*.8);c.scale(stretch,1);
          oval(0,2,r,r,'#b46403');
          oval(0,0,r,r,'#ffec75');
          oval(0,0,r*.78,r*.78,'#f4a209');
          line(-r*.34,-r*.51,r*.23,-r*.51,'#fff5b2',2);
          c.restore();break;
        }
        case 'candy':
          ball(x,y,r,d.hue);break;
        case 'snow':
          oval(x,y,r,r,'#d7faff');break;
        case 'sprinkle':case 'crumb':case 'glitter':
          line(x,y,x+cos(angle)*r*3,y+sin(angle)*r*3,colors[floor(shade*6)],r);break;
        default: {
          const juice=m.fill==='juice';
          const col=juice?(shade>.88?'#411523':hsl(m.hue,94,55)):
            splashColors[m.fill]||hsl(m.hue+shade*25,90,73);
          oval(x,y,r,r*(juice?1.55:.66),col,angle);
        }
      }
    }

    function drawFragments(m,age,front) {
      const bodies=simulate(m,age);
      for(const d of bodies) {
        if(d.y>565||abs(d.x-500)>583)continue;
        const part=d.cell;
        if(!part) {
          if((m.candies||age>=d.delay) && (!!d.front || (m.shell&&!m.candies))===front)payload(m,d);
          continue;
        }
        if(!!d.front!==front)continue;
        c.save(); c.translate(d.x,d.y); c.rotate(d.angle);
        if(m.shards) {
          const {atlas,s}=m.shards,{x,y,w,h,l,t}=part.sprite;
          c.scale(m.widen,1-m.strain);
          c.drawImage(atlas,x,y,w,h,l,t,w/s,h/s);
          if(m.shell&&age-d.delay>.1&&age-d.delay<.55) {
            line(...part.local[0],...part.local[1],hsl(m.hue,100,85,.64),2.6);
          }
        } else if(m.id==='melon') {
          const skin=Math.hypot(part.x,part.y)>m.h*.41;
          poly(d.vertices,skin?'#88d929':hsl(351+part.phase*15,96,46+18*d.shade),skin?'#dbff86':'#ffa18d',2);
          if(!skin&&part.phase>.55)oval(0,0,3,7,'#440d27');
        } else {
          const base=m.id==='gem'?a+part.x*.21:194;
          poly(d.vertices,hsl(base+d.shade*30,95,46+part.phase*33),'#d0fcff',2.4);
          poly([[0,0],...d.vertices.slice(0,3)],'#ffffff64');
        }
        c.restore();
      }
    }

    function brittle(m,st,k) {
      if(st.broken) {
        drawFragments(m,(k-m.limit)*5,false);
        return;
      }
      const sy=1-st.strain,sx=1+(m.widen-1)*st.strain/m.strain;
      c.save();c.translate(500,deck-m.h*sy/2);c.scale(sx,sy);
      if(m.texture) c.drawImage(m.texture,-m.w/2,-m.h/2,m.w,m.h);
      else if(m.id==='melon')fruit(m);
      else jewel(m);
      const glossy=m.shell||m.id==='ice'||m.id==='gem'||m.id==='geode';
      if(glossy) {
        const beam=m.w*(k*2.7-.58);
        c.save();poly(m.outline);c.clip();
        poly([[beam-60,-160],[beam+12,-160],[beam-100,160],[beam-172,160]],'#ffffff31');
        c.restore();
        glint(-m.w*.28,-m.h*.43,25*abs(sin(k*14)));
        glint(m.w*.39,-m.h*.17,18*abs(cos(k*16)));
      }
      const start=m.strain>.19?.68:.33;
      const progress=unit((st.preload-start)/(1-start));
      if(progress>0) {
        c.save();poly(m.outline);c.clip();
        const hot=m.fill==='magma'||m.fill==='stars';
        for(const cell of m.cells) {
          const split=unit((progress*1.38-cell.delay)*4);
          if(!split||(m.strain>.19 && abs(cell.x)>m.w*.19))continue;
          c.save();c.globalAlpha=split*.83;
          c.translate(cell.x,cell.y);
          poly(cell.local,null,hot?'#ff6502':'#180b31b8',hot?7:4);
          if(glossy)poly(cell.local,null,hot?'#fff892':'#eeffff',2);
          c.restore();
        }
        c.restore();
      }
      c.restore();
    }
    function jelly(m,st,k) {
      // Стопка почти несжимаемых дисков расширяется в стороны.
      // При разгрузке каждый слой колеблется с небольшим сдвигом фазы.
      const dt=max(0,k-.765);
      const rebound=k<.765 ? 1 : 1-.88*Math.exp(-dt*13)*cos(dt*42);
      const h=min(deck-st.y,m.h*rebound);
      let bottom=deck;
      for(let j=0;j<6;j++) {
        const height=h/6, squeeze=1-h/m.h;
        const slide=sin(j*3.9+m.seed)*squeeze*57+sin(j+dt*56)*Math.exp(-dt*14)*dt*550;
        const w=min(528,222*sqrt(m.h/h))*(1+.035*sin(j*3));
        const x=500+slide-w/2,y=bottom-height;
        const hue=a+j*51+m.seed%37;
        const tint=l=>hsl(hue,99,l);
        box(x,y,w,height,grad(x,y,x,bottom,[tint(83),tint(61),tint(43),tint(29)]),height*.45);
        box(x+w*.12,y+height*.09,w*.62,height*.13,'#ffffff82',6);
        box(x+w*.08,y+height*.17,w*.07,height*.46,'#ffffff6b',6);
        oval(x+w*.87,y+height*.37,8,height*.18,'#ffffff70');
        bottom=y;
      }
    }

    function can(m,st) {
      const h=m.h*(1-st.strain),half=m.h*.33;
      const tint=l=>hsl(a,88,l);
      const red=grad(500-half,0,500+half,0,[tint(22),tint(54),tint(76),tint(52),tint(38),tint(20),tint(62)]);
      const d=(h-24)/10;
      let left=500-half+18,right=500+half-18;
      for(let i=0;i<10;i++) {
        const y=deck-12-i*d;
        const crush=ease(st.preload*5-floor(i/2));
        const f=(i%2===0?36:-21)*crush;
        const lean=crush*14*sin(i*2+m.seed);
        const L=500-half-f+lean+(i===9?18:0),R=500+half+f+lean-(i===9?18:0);
        const points=[[left,y],[right,y],[R,y-d],[L,y-d]];
        poly(points,red,tint(45),1);
        if(crush>0) {
          poly(points,i%2?hsl(a,90,9,.68*crush):hsl(a,98,90,.5*crush));
          poly([[L,y-d],[(L+R)/2,y],[left,y]],hsl(a,99,15,.35*crush));
        }
        left=L;right=R;
      }
      for(const y of [deck-12,deck-h]) box(500-half+9,y,half*2-18,12,grad(500-half,0,500+half,0,steel),5);
      c.save();c.translate(500,deck-h*.54);c.scale(1,h/m.h);
      ring(0,0,52,'#fff2e4',5);
      poly([[9,-43],[-29,6],[-4,6],[-14,43],[30,-9],[5,-9]],'#fff9cd');
      c.restore();
    }

    function header(m,next,count,pace,w,top) {
      const hue=m.hue, accent=hsl(hue,100,73);
      const n=m.round+1, cy=top*.456;
      box(0,0,w,top,grad(0,0,w,0,['#131e35','#080d1b','#111d32']));
      const pad=w*.026, size=top*.659;
      if(count>1) {
        box(pad,cy-size/2,w*.165,size,hsl(hue,86,60,.17),size*.25);
        c.textBaseline='middle';c.textAlign='center';
        c.font='800 '+Math.round(top*.435)+'px Arial, sans-serif';
        c.fillStyle=accent;
        c.fillText(String(n).padStart(2,'0')+' / '+String(count).padStart(2,'0'),w*.108,cy+1,w*.15);
        if(next) {
          c.font='700 '+Math.round(top*.28)+'px Arial, sans-serif';
          c.fillStyle='#b9c9e6';c.textAlign='right';
          c.fillText('ДАЛЕЕ',w*.886,cy,w*.092);
          for(let j=0;j<2;j++) {
            const x=w*.895+j*8, color=j?'#b8d5f9':'#567295';
            line(x,cy-top*.09,x+6,cy,color,3);
            line(x+6,cy,x,cy+top*.09,color,3);
          }
          c.save();
          c.translate(w*.949,cy);
          const z=top*.69/max(next.w,next.h);
          c.scale(z,z);c.translate(-500,-deck+next.h*.5);
          const st=motion(next,0);
          if(next.id==='can')can(next,st);
          else if(next.id==='jelly')jelly(next,st,0);
          else if(next.texture)c.drawImage(next.texture,500-next.w/2,deck-next.h,next.w,next.h);
          else {
            c.translate(500,deck-next.h*.5);
            if(next.id==='melon')fruit(next);else jewel(next);
          }
          c.restore();
        } else {
          c.font='900 '+Math.round(top*.36)+'px Arial, sans-serif';
          c.fillStyle='#ffdc75';c.fillText('ФИНАЛ',w*.895,cy,w*.145);
        }
      }
      c.font='900 '+Math.round(top*.56)+'px Arial, sans-serif';
      c.textBaseline='middle';c.textAlign='center';c.fillStyle='#f6fbff';
      c.fillText(m.title,w*.5,cy+1,w*(count>1?.56:.91));
      const d=w/count, gap=count===1?0:4;
      for(let j=0;j<count;j++){
        const span=d-gap;
        box(j*d,top-7,span,7,'#35445e');
        const q=unit(pace*count-j);
        if(q>0)box(j*d,top-7,span*q,7,j===n-1?accent:'#67d6d1');
      }
    }

    return (m,k,last,next,count,pace)=>{
      const st=motion(m,k);
      const since=k-m.limit;
      const jolt=since>=0?Math.exp(-since*38)*sin(since*159)*(m.brittle?7:2):0;
      c.save();c.translate(0,jolt);
      // Небольшой наезд при наборе давления.
      const zoom=1+.075*st.load;
      c.translate(500,290);c.scale(zoom,zoom);c.translate(-500,-290);
      frame(st,m,k);
      oval(500,417,200,7,'#020613a0');
      c.save();
      if(!last && k>.89) c.translate(800*ease((k-.89)/.11),0);
      if(k<.115 && m.round>0) c.translate(-800*(1-ease(k/.115)),0);
      if(m.id==='can') can(m,st);
      else if(m.id==='jelly') jelly(m,st,k);
      else brittle(m,st,k);
      c.restore();
      ram(st.y,st.load);
      if(m.brittle && st.broken) {
        const age=since*5;
        c.save();
        if(!last && k>.89)c.translate(800*ease((k-.89)/.11),0);
        drawFragments(m,age,true);
        burstFX(m,age);
        c.restore();
      } else if(m.id==='can' && k>.46)burstFX(m,(k-.46)*4);
      c.restore();
      return (w,top)=>header(m,next,count,pace,w,top);
    };
  }

  let cache;
  return function press(view) {
    const {s,p,size}=view;
    const n=window.PressItems.timing(s).count;
    const z=p*n,i=min(n-1,floor(z)),last=i===n-1;
    const id=window.PressItems.pick(s.pressMaterial,i,n,s.pressSeed);
    const scale=.9+(size-.72)*.32;
    const nextId=last ? null : window.PressItems.pick(s.pressMaterial,i+1,n,s.pressSeed);
    const key=[id,nextId,i,scale].join('|');
    if(cache?.key!==key) {
      const warm=cache?.next;
      const m=warm?.id===id && warm.round===i && cache.scale===scale ? warm : makeObject(id,i,scale);
      if(m.texture)m.shards=makeAtlas(m);
      const next=nextId ? makeObject(nextId,i+1,scale) : null;
      cache={key,m,next,scale};
    }
    const m=cache.m;
    // Последний разрыв оставляем видимым в момент подведения итога.
    const stop=m.id==='jelly'?.946:m.limit+.19;
    let k=last ? min(1,(z-i)*stop+(s.finale||0)*.09) : z-i;
    if(s.pressSlow!==false && m.brittle) {
      const f=m.limit,span=.16;
      if(k<f) k=k/f*(f-.016);
      else if(k<f+span) k=f-.016+(k-f)*.45;
      else k=lerp(f+.056,1,(k-f-span)/(1-f-span));
    }
    const header=painter(view)(m,k,last,cache.next,n,p);
    let event=0,sound='hydraulic';
    if(k>=.22) event=1;
    if(k>=.22+(m.limit-.22)*.52) {
      event=2; sound=m.id==='can'?'crumple':m.brittle?'stress':'boing';
    }
    if(k>=m.limit) {event=3;sound=m.sound;}
    if(k>=.765) {event=4;sound=m.id==='jelly'?'boing':'hydraulic';}
    return [m.title,i*5+event,event?sound:null,header];
  };
};
