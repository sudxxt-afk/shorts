'use strict';
// Единый каталог для меню, демо и обеих версий Canvas (вкладка / воркер).
// strain — относительное укорочение до разрушения, limit — момент разрыва,
// load — уровень индикатора. Это художественные профили, не измерения.
window.PressItems = (() => {
  const items = {};
  function item(id,title,shape,width,height,hue,strain,limit,load,fill,sound,extra={}) {
    items[id]={id,title,shape,width,height,hue,strain,limit,load,fill,sound,...extra};
  }
  item('candy','Конфетница','jar',264,278,188,.045,.45,.69,'candy','rattle',{shell:true});
  item('melon','Арбуз','round',282,282,353,.25,.49,.66,'juice','splat');
  item('tv','Ретро-телевизор','box',346,235,194,.13,.53,.92,'sparks','zap',{shell:true});
  item('pig','Копилка','pig',342,256,328,.08,.51,.74,'coins','coins',{shell:true});
  item('choco','Шоколад с карамелью','box',312,250,27,.12,.43,.58,'caramel','snap',{grid:[5,4]});
  item('lava','Ядро вулкана','round',262,262,16,.061,.59,.98,'magma','blast',{shell:true});
  item('cake','Радужный торт','box',304,252,304,.49,.55,.42,'cream','splat',{grid:[7,7]});
  item('snow','Снежный шар','globe',274,286,199,.052,.5,.75,'snow','crack',{shell:true});
  item('cube','Цветной куб','box',264,264,126,.08,.54,.88,'blocks','clack',{grid:[3,3]});
  item('egg','Яйцо','egg',213,278,43,.12,.41,.38,'yolk','splat',{shell:true});
  item('potion','Зелье','flask',249,282,279,.058,.49,.72,'elixir','chime',{shell:true});
  item('brick','Кирпичная стена','box',388,254,19,.045,.48,.96,'dust','rumble',{grid:[4,6]});
  item('orange','Апельсин','round',271,271,33,.31,.52,.62,'juice','splat',{wedges:10});
  item('disco','Диско-шар','round',266,266,267,.04,.5,.81,'glitter','chime',{shell:true});
  item('can','Газировка','metal',185,291,350,.86,.67,.87,'soda','crumple');
  item('honey','Медовые соты','hex',307,263,38,.36,.48,.56,'honey','snap');
  item('ice','Ледяная глыба','ice',294,243,191,.075,.55,.78,'frost','crack');
  item('macaron','Пирожные макарон','stack',240,285,320,.27,.46,.54,'crumb','snap',{grid:[6,5]});
  item('coconut','Кокос','round',276,263,31,.1,.56,.85,'milk','crack');
  item('jelly','Радужное желе','soft',224,276,285,.88,.66,.49,'gel','boing');
  item('geode','Аметист','round',278,262,274,.047,.59,.97,'quartz','chime');
  item('kiwi','Киви','round',283,254,87,.34,.5,.55,'juice','splat',{wedges:16});
  item('donut','Пончик','round',288,272,334,.32,.5,.43,'sprinkle','snap');
  item('nova','Сверхновая','round',273,273,236,.15,.57,.99,'stars','blast',{shell:true});
  item('gem','Кристалл','gem',366,244,319,.042,.61,1,'prism','crack');
  const ids = Object.keys(items);
  const groups = {
    'С сюрпризом':['candy','pig','snow','potion','egg','tv'],
    'Сладости':['choco','donut','macaron','cake','honey','jelly'],
    'Фрукты':['melon','kiwi','orange','coconut'],
    'Кристаллы и свет':['lava','geode','nova','gem','disco','ice'],
    'Конструкции':['brick','cube','can']
  };
  const {PI, sin, cos, sqrt, abs, min, max, floor} = Math, TAU=2*PI;
  function outline(id) {
    const shape=items[id].shape;
    if(shape==='box'||shape==='stack') return [[-1,-1],[1,-1],[1,1],[-1,1]];
    if(shape==='hex') return [[-1,0],[-.5,-1],[.5,-1],[1,0],[.5,1],[-.5,1]];
    if(shape==='gem') return [[-.62,-1],[.62,-1],[1,-.34],[.96,-.16],[.18,1],[-.18,1],[-.96,-.16],[-1,-.34]];
    if(shape==='ice') return [[-1,-.8],[-.84,-1],[.8,-1],[1,-.78],[1,.8],[.84,1],[-.88,1],[-1,.86]];
    if(shape==='jar') return [[-.58,-1],[.58,-1],[.95,-.57],[1,-.42],[1,.81],[.84,1],[-.84,1],[-1,.81],[-1,-.42],[-.95,-.57]];
    if(shape==='flask') return [[-.4,-1],[.4,-1],[.98,-.1],[1,.52],[.72,1],[-.72,1],[-1,.52],[-.98,-.1]];
    if(shape==='pig'||shape==='globe') return [[-.67,-1],[.54,-1],[1,-.3],[1,.42],[.78,1],[-.78,1],[-1,.52],[-1,-.32]];
    return Array.from({length:56},(_,i)=>{
      const t=i*TAU/56;
      return [cos(t)*(shape==='egg'?(.96+.19*sin(t)):1),sin(t)];
    });
  }

  // Текстура создаётся один раз. После трещины её фрагменты движутся
  // с телами, сохраняя рисунок экрана, корки, глазури или граней.
  function texture(m,rand,hsl,empty=false) {
    const cv=document.createElement('canvas');
    cv.width=420; cv.height=420;
    const c=cv.getContext('2d');
    c.setTransform(1.4,0,0,1.4,210,210);
    c.lineJoin='round'; c.lineCap='round';
    const id=m.id, hue=m.hue;
    const tint=(l,h=hue)=>hsl(h,94,l);
    function stops(g,a) {a.forEach((v,i)=>g.addColorStop(i/(a.length-1),v));return g;}
    const grad=(x,y,u,v,...colors)=>stops(c.createLinearGradient(x,y,u,v),colors);
    const radial=(x,y,r,...colors)=>stops(c.createRadialGradient(x,y,0,x,y,r),colors);
    function finish(fill,stroke,d=2) {
      if(fill){c.fillStyle=fill;c.fill();}
      if(stroke){c.strokeStyle=stroke;c.lineWidth=d;c.stroke();}
    }
    function oval(x,y,r,h,fill,stroke,d,angle=0) {
      c.beginPath();c.ellipse(x,y,r,h,angle,0,TAU);finish(fill,stroke,d);
    }
    const disc=(r,fill,stroke,d)=>oval(0,0,r,r,fill,stroke,d);
    function rect(x,y,w,h,r,fill,stroke,d) {
      c.beginPath();c.roundRect(x,y,w,h,r);finish(fill,stroke,d);
    }
    function poly(points,fill,stroke,d) {
      c.beginPath();c.moveTo(...points[0]);for(let i=1;i<points.length;i++)c.lineTo(...points[i]);
      c.closePath();finish(fill,stroke,d);
    }
    function line(x,y,u,v,col,d=3) { c.beginPath();c.moveTo(x,y);c.lineTo(u,v);finish(null,col,d); }
    function arc(x,y,r,t,len,col,d) { c.beginPath();c.arc(x,y,r,t,t+len);finish(null,col,d); }
    function star(x,y,r,col) {
      poly(Array.from({length:8},(_,j)=>[x+cos(j*PI/4)*r*(j%2?.23:1),y+sin(j*PI/4)*r*(j%2?.23:1)]),col);
    }
    const gold=grad(-105,0,105,0,'#a04707','#ffbf23','#ffffb4','#ee8611','#ffdc5d','#883609');
    const mirror=grad(-100,0,100,0,'#33486a','#b3dcff','#ffffff','#5b779b','#badeff','#21324a');
    const white='#fbffff', navy='#10162a';
    const boundary=outline(id).map(([x,y])=>[150*x,150*y]);
    function glass(r) {
      disc(r,radial(-28,-28,r*1.35,'#84ffff00','#2948ae05','#316dc160','#cfffffff'),'#bdffff',3);
      arc(0,0,r-10,-2.86,1.02,'#ffffffcd',7);
      arc(0,0,r-17,.32,.81,'#78faff97',4);
      oval(-r*.53,-r*.6,22,8,'#ffffffab',null,0,-.63);
    }
    function candy(x,y,r,h) {
      oval(x,y,r,r,radial(x-r*.32,y-r*.38,r*1.35,tint(87,h),tint(56,h),tint(24,h)),'#27183899',1.8);
      oval(x-r*.35,y-r*.41,r*.28,r*.17,'#ffffffe3',null,0,-.55);
    }
    function sprinkles(x,y,w,h,n) {
      for(let j=0;j<n;j++){
        const u=x+rand()*w,v=y+rand()*h,t=rand()*TAU;
        line(u,v,u+cos(t)*9,v+sin(t)*9,tint(68,rand()*360),4);
      }
    }

    if(id==='candy') {
      rect(-99,-130,198,54,10,'#4286b0','#ddffff',4);
      rect(-145,-98,290,245,48,empty?'#79eeff30':grad(-145,0,145,0,'#6eace3','#112241','#132445','#729cd2'),'#b9fdff',6);
      c.save();c.clip();
      if(!empty) {
        m.candies=[];
        for(let j=0;j<7;j++)for(let i=0;i<8-(j%2);i++){
          if(j===6&&(i===0||i>5))continue;
          const x=-126+i*36+(j%2)*18,y=124-j*33+rand()*4;
          const h=[346,51,184,99,283,24][floor(rand()*6)];
          candy(x,y,18.3,h);
          m.candies.push({x,y,h});
        }
      }
      rect(-144,-98,290,248,48,grad(-145,0,145,0,'#00cdff99','#ffffff03','#b4cfff10','#21bbff55'));
      rect(-126,-77,14,164,9,'#ffffffa1');rect(-104,-78,5,85,4,'#ffffffb5');
      rect(99,-51,20,154,10,'#efffff42');c.restore();
      rect(-112,-148,224,45,11,grad(-112,0,112,0,'#a40c44','#ff497b','#ffaaaa','#fb1a5d','#710e46'),'#ff8095',3);
      for(let i=0;i<22;i++) line(-96+i*9,-137,-96+i*9,-116,'#6b123c70',4);
      rect(-104,-104,208,10,5,mirror);
    } else if(id==='pig') {
      const pink=radial(-38,-54,184,'#fff6f1','#ff9fb2','#fa457b','#94224e');
      for(const x of [-80,68]) rect(x-24,67,48,82,17,pink,'#c73664',4);
      arc(113,0,30,-1.2,5.1,'#ff709a',10);arc(109,-4,13,-1.5,5,'#ff709a',7);
      oval(5,2,127,116,pink,'#ff95bb',4);
      poly([[-97,-69],[-91,-146],[-27,-99]],'#ff80a4','#ffb9c9',5);
      poly([[-88,-91],[-85,-129],[-52,-100]],'#ae2850');
      oval(-111,20,37,43,grad(-119,-14,-92,59,'#ffbcc4','#ea3568'),'#ffb8ca',4);
      for(const x of [-127,-100]) oval(x,20,6,12,'#9b183d');
      oval(-64,-27,11,14,navy);oval(-68,-32,4,4,white);
      oval(-42,6,18,8,'#ff4572a8');
      rect(-12,-109,80,10,5,navy);rect(6,-149,42,42,19,gold,'#ffd651',3);
      oval(38,9,47,51,gold,'#fff1a7',4);
      oval(38,9,36,40,'#ec8510','#ffef88',4);
      c.font='900 57px Arial'; c.fillStyle='#fff399';c.fillText('$',22,28);
      arc(0,4,105,.24,.64,'#ffffff5c',8);
    } else if(id==='tv') {
      rect(-148,-147,296,282,28,grad(0,-149,0,137,'#ffcf7e','#fb763d','#a3314b'),'#542248',4);
      rect(-138,-132,278,250,21,grad(0,-120,0,113,'#482034','#171d31','#452b49'),navy,5);
      c.save();
      rect(-127,-117,201,218,35,'#101020','#ae8d8a',5);c.clip();
      ['#f5fff7','#ffe400','#00f0ff','#1ada52','#f91ad2','#f03528','#3a45ff'].forEach((col,i)=>rect(-127+i*29,-122,30,175,0,col));
      for(let j=0;j<7;j++) rect(-127+j*29,53,30,22,0,j%2?'#000':'#ece9ff');
      rect(-127,75,90,25,0,'#5460d9');
      for(let y=-111;y<109;y+=6)line(-130,y,84,y,'#09051e49',2);
      oval(-54,-75,90,20,'#ffffff55',null,0,-.38);
      rect(-127,-117,201,218,35,radial(-23,-35,137,'#00000000','#00000000','#05082496'));
      c.restore();
      for(const y of [-84,-20]) {
        oval(106,y,23,26,mirror);oval(106,y,17,20,navy);line(99,y+10,114,y-10,'#e1e7f2',5);
      }
      for(let y=23;y<97;y+=11)line(90,y,123,y,'#9a697e',5);
      for(const x of [-98,98])rect(x-19,131,38,19,4,navy);
    } else if(id==='egg') {
      poly(boundary,radial(-64,-74,264,'#fffdf3','#fff1d2','#e7b889','#9c5744'),'#fff1d8',4);
      c.save();c.clip();
      for(let i=0;i<230;i++){
        const x=rand()*300-150,y=rand()*300-150,r=rand()**3*3;
        oval(x,y,r,r*.75,'#ad623f69');
      }
      oval(-65,-65,24,51,'#ffffff70',null,0,.53);c.restore();
    } else if(id==='potion') {
      rect(-42,-147,84,86,6,grad(-43,0,42,0,'#834526','#ffc56f','#b36125'),'#734234',4);
      rect(-56,-127,112,23,7,mirror);rect(-47,-101,94,58,4,'#478bb7','#c7ffff',5);
      rect(-57,-95,114,20,9,gold);oval(0,-85,14,13,'#ea24ff','#ffe780',4);
      c.save();c.translate(0,30);
      disc(118,'#224471','#a5efff',4); c.save();c.clip();
      const liquid=grad(0,-65,0,120,'#ffe0ff','#ff3ed5','#9112ff','#43118b');
      const surface=Array.from({length:50},(_,j)=>[-125+j*5.2,-37+9*sin(j*.16)]);
      poly([...surface,[128,128],[-128,128]],liquid,'#ffd5fa',4);
      for(let j=0;j<33;j++) {
        const r=rand()*9+2;
        oval(rand()*200-100,rand()*170-54,r,r,'#ffffff38','#ffdfff9c',2);
      }
      star(0,30,57,'#fff5fe');star(40,-8,18,'#fff6c1');c.restore();glass(117);c.restore();
    } else if(id==='snow') {
      c.save();c.translate(0,-19);
      disc(129,grad(0,-125,0,110,'#040c47','#2372bc','#bcecff'));
      c.save();c.clip();
      disc(126,radial(0,32,144,'#78e6ff','#0d48b518'));
      oval(49,-59,28,28,'#fffada');
      poly([[-130,45],[-78,-42],[-25,27],[20,-13],[130,55],[130,130],[-130,130]],'#76a7ef');
      oval(0,94,125,30,white);
      for(const [x,y,scale] of [[-50,81,.5],[57,79,.62],[0,84,1]]) {
        c.save();c.translate(x,y);c.scale(scale,scale);
        for(let i=0;i<4;i++) {
          const width=62-i*11,base=-i*28;
          poly([[-width,base],[0,base-76],[width,base]],'#03635e','#0b4566',2);
          poly([[-width,base],[0,base-76],[width,base],[0,base-54]],'#f5fcff');
          for(let l=-1;l<=1;l++)oval(l*width*.34,base-17,4,4,l?'#ff5360':'#ffce17');
        }
        star(0,-151,22,'#ffdb3b');c.restore();
      }
      for(let i=0;i<75;i++){const r=rand()*3+1;oval(rand()*256-128,rand()*220-120,r,r,white);}
      c.restore();glass(128);c.restore();
      rect(-107,88,214,56,12,grad(-105,0,107,0,'#630b3e','#ff415d','#8d1334'));
      for(const y of [86,135])rect(-116,y,232,14,6,gold);
    } else if(id==='choco'||id==='cube'||id==='brick') {
      const [cols,rows]=m.grid, dx=300/cols, dy=300/rows;
      const cube=id==='cube',brick=id==='brick';
      rect(-150,-150,300,300,12,brick?'#d7c6ae':cube?'#131627':'#4e1b09');
      for(let j=0;j<rows;j++)for(let i=0;i<cols+(brick?1:0);i++){
        const x=i*dx-150-(brick&&j%2?dx/2:0),y=j*dy-150;
        if(cube) {
          const h=[5,201,56,131,25,339,214,353,159][i+j*3];
          rect(x+4,y+4,dx-8,dy-8,13,grad(x,y,x+dx*.35,y+dy,tint(82,h),tint(55,h),tint(36,h)),navy,3);
          rect(x+12,y+10,dx-24,7,4,'#ffffff95');
        } else if(brick) {
          rect(x+2,y+2,dx-4,dy-4,3,grad(x,y,x+10,y+dy,'#ffbc78',hsl(12+rand()*10,74,45+rand()*13),'#8f3227'));
          for(let k=0;k<32;k++)oval(x+5+rand()*(dx-10),y+5+rand()*(dy-10),rand()*2.2,1.8,'#60200f55');
        } else {
          rect(x+1,y+1,dx-2,dy-2,5,grad(x,y,x+18,y+dy,'#ffc386','#8b4321','#351508'));
          rect(x+8,y+8,dx-16,dy-16,4,grad(x,y,x+dx,y+dy,'#c87342','#64250f'),'#5f250c',1.6);
          line(x+10,y+8,x+dx-10,y+8,'#f4af74',2);
        }
      }
    } else if(id==='cake') {
      rect(-148,-111,296,260,14,'#ffeacf');
      for(let j=0;j<6;j++){
        const y=108-j*40,h=[273,212,162,69,32,354][j];
        rect(-147,y,294,32,5,grad(-145,0,144,0,tint(33,h),tint(66,h),tint(48,h),tint(29,h)));
        for(let i=0;i<53;i++)oval(rand()*282-141,y+rand()*27,2,2,'#fffddd53');
      }
      for(let i=0;i<10;i++)rect(-145+i*29,-114,30,29+rand()*44,15,'#fff4e5');
      rect(-150,-116,300,35,12,'#fff4e5');
      for(let i=0;i<9;i++){
        const x=i*32-128;
        oval(x,-113,19,18,'#fff1de','#ffceb9',3);candy(x,-131,15,350);
      }
      sprinkles(-137,-108,274,20,42);
    } else if(id==='macaron') {
      for(let j=0;j<5;j++){
        const y=j*60-150,h=[339,36,168,260,50][j];
        const shade=grad(-144,0,144,0,tint(39,h),tint(75,h),tint(57,h),tint(32,h));
        rect(-138,y+19,276,26,10,'#fff1c8');
        rect(-145,y+2,290,24,21,shade);
        rect(-145,y+37,290,21,16,shade);
        for(let i=0;i<46;i++){
          const x=i*6-135;
          oval(x,y+23-rand()*3,4,4,tint(60+rand()*21,h));
          oval(x,y+38+rand()*3,4,3,tint(55+rand()*20,h));
        }
      }
    } else if(id==='honey') {
      poly(boundary,'#ec7702','#ffec7a',6);c.save();c.clip();
      for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){
        const x=i*37.5,y=(j+(i%2)/2)*43.3;
        const hex=Array.from({length:6},(_,k)=>[x+25*cos(k*TAU/6),y+25*sin(k*TAU/6)]);
        poly(hex,grad(x-5,y-21,x,y+21,'#963202',hsl(28+rand()*15,100,49),'#ffed51'),'#ffde69',4);
        line(x-11,y+9,x-6,y+14,'#fffcad',3);
      }
      c.restore();
    } else if(id==='donut') {
      disc(148,radial(-21,-37,189,'#fff68d','#faac3a','#9b340c'),'#f7ac53',3);
      const loops=Array.from({length:150},(_,i)=>{
        const t=i*TAU/150,r=130+7*sin(9*t)+4*cos(16*t);return [r*cos(t),r*sin(t)];
      });
      poly(loops,radial(-47,-52,205,'#ffc1ec','#ff509e','#c51259'),'#ffe4f9',4);
      c.save();c.clip();sprinkles(-140,-139,276,276,150);c.restore();
      disc(51,grad(0,-50,0,51,'#931532','#ed8b2a','#ffdf8d'));
      c.save();c.globalCompositeOperation='destination-out';disc(34,white);c.restore();
      arc(0,0,118,-2.84,.93,'#fff5faac',7);
    } else if(id==='orange'||id==='kiwi'||id==='coconut') {
      const orange=id==='orange',kiwi=id==='kiwi';
      disc(149,orange?'#fa6306':kiwi?'#7b561e':'#672b18');
      for(let i=0;i<360;i++){
        const t=rand()*TAU,r=116+rand()*32;
        line(r*cos(t),r*sin(t),r*cos(t+.05),r*sin(t+.05),i%2?'#ffd4775c':'#3b0f133f',rand()*3);
      }
      if(orange) {
        disc(136,'#fff6c0');
        for(let i=0;i<10;i++){
          c.save();c.rotate(i*TAU/10);
          poly([[0,0],[119,-36],[126,0],[119,36]],grad(0,0,119,0,'#ffb311','#ff7b00','#ffc738'),'#fff5b4',4);
          for(let j=0;j<28;j++){
            const t=(rand()-.5)*.49,r=28+rand()*79;
            oval(r*cos(t),r*sin(t),9,2.4,'#fff67860',null,0,t);
          }
          c.restore();
        }
        disc(13,'#fff8c9');
      } else if(kiwi) {
        disc(141,radial(0,0,140,'#ffffad','#b4ec3d','#539b12'),'#c8fa62',4);
        for(let i=0;i<82;i++){
          const t=i*TAU/82,d=59+rand()*22;
          line(27*cos(t),27*sin(t),129*cos(t),129*sin(t),'#f7ff9188',3);
          if(i%2)oval(d*cos(t),d*sin(t),8,3.8,'#241625',null,0,t);
        }
        oval(0,0,35,51,'#fffabb');
      } else {
        disc(125,radial(-45,-60,185,'#fff','#f7eee3','#c89677'),'#3b1506',6);
        disc(85,grad(0,-90,0,75,'#53312a','#cea083','#fff1dd'));
        oval(0,34,76,45,'#fffdf7');oval(-20,17,42,4,white);
      }
      arc(0,0,143,-2.9,1.03,'#fffdce8c',5);
    } else if(id==='disco') {
      disc(149,'#0b1336');c.save();c.clip();
      for(let i=-9;i<9;i++) for(let j=-9;j<9;j++) {
        const project=(u,v)=>[150*sin(u*PI/18)*cos(v*PI/18),150*sin(v*PI/18)];
        const h=195+i*8+j*4+rand()*60;
        poly([project(i,j),project(i+.94,j),project(i+.94,j+.94),project(i,j+.94)],hsl(h,87,36+rand()*60),'#152354',1.2);
      }
      c.restore();glass(148);
      for(let i=0;i<14;i++)star(rand()*196-98,rand()*195-96,7+rand()*24,white);
    } else if(id==='nova') {
      disc(148,radial(0,0,149,'#9effff','#4361ff','#5d1db8','#090a31','#6e23b7'));
      c.save();c.clip();
      const galaxy=grad(-125,0,125,0,'#7bfaff','#fff','#ff95da','#f043e9');
      for(let i=0;i<1150;i++){
        const r=rand()*165,t=r*.038+(i%3)*TAU/3+(rand()-.5)*.8;
        const x=cos(t)*r,y=sin(t)*r*.58-x*.43;
        oval(x,y,1+rand()*2.6,.6+rand()*2.5,i%2?galaxy:'#83ccff85');
      }
      disc(86,radial(0,0,83,'#ffffff','#5cf6ff88','#840dff00'));
      star(0,0,69,white); c.restore();glass(148);
    } else if(id==='lava'||id==='geode') {
      const fire=id==='lava';
      const palette=fire?['#ffffb3','#ffc500','#ff4700','#aa1607']:['#ffffff','#ecafff','#8c31ff','#3e1178'];
      disc(150,radial(0,0,150,...palette));
      for(const part of m.cells) {
        const u=part.x*300/m.w,v=part.y*300/m.h;
        const d=Math.hypot(u,v);
        if(!fire && d<57)continue;
        const pts=part.local.map(([x,y])=>[u+x*277/m.w,v+y*277/m.h]);
        const shade=fire?hsl(7,33,7+rand()*13):hsl(242+rand()*56,92,42+rand()*33);
        poly(pts,shade,fire?'#e65304':'#d284ff',1.7);
        poly([pts[0],pts[1],[u,v]],fire?'#ce4b1f77':'#f5dfffbb');
        if(!fire&&d<125)poly([pts[0],pts[1],[u*.45,v*.45]],'#ac30ffde','#fad4ff',1);
      }
      if(fire) disc(79,radial(0,0,80,'#ffd13a79','#ff330000'));
      else star(0,0,35,white);
    }
    return cv;
  }
  // Общая для предпросмотра, экспорта и перемотки перестановка без повторов.
  function pick(material,index,count,seed=0) {
    if(Object.hasOwn(items,material)) return material;
    if(index===count-1) return 'gem';
    const cards=ids.slice(0,-1);
    let value=seed>>>0;
    if(value) for(let j=cards.length-1;j>0;j--){
      value=(Math.imul(value,1664525)+1013904223)>>>0;
      const l=value%(j+1);
      [cards[j],cards[l]]=[cards[l],cards[j]];
    }
    return cards[index%cards.length];
  }
  function timing(s) {
    const timed=s.story && s.duration>0;
    const auto=timed ? Math.round(s.duration/3.25) : Object.hasOwn(items,s.pressMaterial)?1:ids.length;
    const count=Math.max(1,Math.min(ids.length,Math.round(s.pressCycles)||auto));
    const duration=timed ? s.duration : count*3.25;
    return {count,duration,end:1-Math.min(.11,.65/duration)};
  }
  return {items,ids,groups,outline,texture,pick,timing};
})();
