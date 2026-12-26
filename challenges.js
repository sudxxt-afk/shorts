'use strict';
// Сцены строятся по позиции на шкале. Перемотка не требует проигрывать
// пропущенные кадры. Единицы сцены — 1000 × 500, масштаб равномерный.
window.makeChallenges = function ({clamp, lerp, hsl, hexHue, drawSpriteBall, mulberry}) {
  const pi = Math.PI, tau = pi * 2, {sin, cos, floor, abs} = Math;
  const unit = x => clamp(x, 0, 1);
  const smooth = x => unit(x) ** 2 * (3 - 2 * unit(x));
  const hue = h => hsl(h, 94, 60);
  const white = '#f5fbff', ink = '#10152c';
  function tools(c, s, p, t) {
    const a = hexHue(s.color1), b = hexHue(s.color2);
    function box(x,y,w,h,color,r=0) {
      c.fillStyle=color;
      if (!r) return c.fillRect(x,y,w,h);
      c.beginPath(); c.roundRect(x,y,w,h,r); c.fill();
    }
    function line(x,y,u,v,color,width=4) {
      c.strokeStyle=color; c.lineWidth=width; c.beginPath();
      c.moveTo(x,y); c.lineTo(u,v); c.stroke();
    }
    function ring(x,y,r,color,width=4,start=0,end=tau) {
      c.strokeStyle=color; c.lineWidth=width; c.beginPath();
      c.arc(x,y,r,start,end); c.stroke();
    }
    function text(x,y,value,size,color=white) {
      c.textBaseline='middle'; c.textAlign='center';
      c.font='900 '+size+'px Arial'; c.fillStyle=color;
      c.strokeStyle='#091529ac'; c.lineWidth=size*.14; c.strokeText(value,x,y); c.fillText(value,x,y);
    }
    function ball(x,y,r,h=a) { drawSpriteBall(c,x,y,r,h); }
    function sparks(x,y,k,h=a,n=18) {
      if(k<=0 || k>=1) return;
      for(let i=0;i<n;i++) {
        const d=(60+i%7*18)*k, alpha=i*2.4;
        box(x+cos(alpha)*d,y+sin(alpha)*d+60*k*k,10*(1-k),15*(1-k),hue(h+i*3));
      }
    }
    return {c,s,p,t,a,b,box,line,ring,text,ball,sparks,size:clamp(s.size,.72,1.35)};
  }

  // Гонка на дистанцию. На каждой отсечке выбывают отстающие.
  // Вариант определяет стартовую решётку и момент ускорения каждого участника.
  let race;
  function distance(r,p) {
    return r.speed*p+.092*(sin(r.phase+p*r.freq)-sin(r.phase));
  }
  function knockout({c,p,t,ball,text,box,a,b,size,sparks,s}) {
    if(race?.seed!==s.count) {
      const rand=mulberry(745+s.count);
      const grid=Array.from({length:100},(_,j)=>({number:j+1,phase:rand()*tau,
        speed:3.85+rand()*.32,freq:9+rand()*16,lane:j%4}));
      const heats=[grid];
      for(let j=1;j<=10;j++) {
        const ranked=heats.at(-1).slice().sort((u,v)=>distance(v,j/10)-distance(u,j/10));
        heats.push(ranked.slice(0,[80,60,45,32,22,14,8,4,2,1][j-1]));
      }
      race={seed:s.count,heats};
    }
    const grid=race.heats[floor(p*10)],left=grid.length;
    const rx=355, ry=163;
    for(let i=0;i<5;i++) {
      const k=1-i*.116;
      c.beginPath(); c.ellipse(500,245,rx*k+65,ry*k+46,0,0,tau);
      c.strokeStyle=i===0||i===4?hue(i?a:b):'#293650'; c.lineWidth=i===0?7:3; c.stroke();
    }
    for(let i=0;i<6;i++) box(490+i*12,36,12,76,i%2?white:ink);
    for(const r of grid) {
      const phase=tau*(distance(r,p)+r.number*.001*(1-p))-pi/2;
      const k=1-(r.lane+.5)*.116;
      const x=500+(rx*k+65)*cos(phase), y=245+(ry*k+46)*sin(phase);
      ball(x,y,(left<=8?27:14)*size,a+r.number*47);
      if(left<=8) text(x,y+1,r.number,21);
    }
    text(500,247,left===1?'№ '+grid[0].number:left,76);
    if(left===1) sparks(500,225,(t*1.6)%1,a,36);
    return [left===1?'Победил № '+grid[0].number:'В гонке  '+left+' / 100',100-left,'break'];
  }

  function lava({p,t,a,b,box,ball,line,ring,size,sparks,s}) {
    const steps=clamp(Math.round(s.count/2),10,60), z=p*steps;
    const i=floor(z), k=z-i, x=j=>500+sin(j*2.26)*315;
    const y=j=>310-215*p+(z-j)*98;
    for(let j=Math.max(0,i-3);j<=Math.min(i+5,steps);j++) {
      const X=x(j),Y=y(j);
      box(X-86,Y,172,26,'#314166',10); box(X-83,Y,166,7,hue(j===steps?48:b),3);
      if(j===steps) ring(X,Y-44,42,'#ffe877',8);
    }
    ball(lerp(x(i),x(i+1),smooth(k)),y(i)-26-98*k-137*sin(pi*k),25*size,a);
    sparks(x(i),y(i),k*3,b);
    const level=455-275*p+18*sin(2*t);
    for(let j=0;j<1000;j+=8) {
      const Y=level+8*sin(j*.04+t*4)+5*sin(j*.07-t*3);
      box(j,Y,8,500-Y,'#db3216'); box(j,Y,8,19,'#ff8016'); box(j,Y,8,6,'#ffe279');
    }
    for(let j=0;j<25;j++) {
      const off=(t*80+j*153)%135;
      line((j*79)%990,level-off,(j*79)%990+3,level-off-7,'#ffb441',4);
    }
    return [i===steps?'Спасён!':'До выхода  '+(steps-i),i,'bounce'];
  }

  // Дерево коридоров с тупиками прямо у выхода. Маршрут включает
  // возвраты по тем же проходам, без пересечения стен.
  const path=[[0,4],[0,0],[4,0],[4,3],[8,3],[8,1],[12,1],[12,4],[11,4],
    [12,4],[12,1],[8,1],[8,3],[4,3],[4,5],[9,5],[9,4],[10,4],[10,6],[12,6],[12,5]];
  const route=[path[0]];
  for(const [x,y] of path.slice(1)) {
    let [u,v]=route.at(-1);
    while(u!==x||v!==y) { u+=Math.sign(x-u); v+=Math.sign(y-v); route.push([u,v]); }
  }
  function maze({p,t,a,b,line,ball,ring,size}) {
    const X=x=>92+68*x,Y=y=>45+68*y;
    const z=p*(route.length-1), i=floor(z), k=z-i;
    const corridor=(from,to,col,width)=>line(X(from[0]),Y(from[1]),X(to[0]),Y(to[1]),col,width);
    for(const [col,width] of [[hue(b),61],['#101932',51]]) {
      for(const branch of [[[0,2],[2,2],[2,4],[1,4],[1,6],[3,6]],[[4,1],[6,1],[6,2]],
        [[5,5],[5,6],[8,6]],[[7,3],[7,4],[5,4]],[[10,1],[10,3],[11,3]],[[8,1],[8,0],[6,0]] ,path]) {
        for(let j=1;j<branch.length;j++) corridor(branch[j-1],branch[j],col,width);
      }
    }
    for(let j=Math.max(1,i-7);j<=i;j++) corridor(route[j-1],route[j],hsl(a,99,66,(j-i+8)/10),9);
    ring(X(12),Y(5),19+3*sin(t*6),'#ffdf55',6);
    const [x,y]=route[i], [u,v]=route[i+1]||route[i];
    ball(X(lerp(x,u,k)),Y(lerp(y,v,k)),18*size,a);
    return [p===1?'Выход найден':i>=21&&i<34?'Тупик! Назад':'Найди выход',i,'peg'];
  }

  function slice({c,p,t,a,b,box,line,sparks,s}) {
    const n=clamp(Math.round(s.count/3),6,45),z=p*n,i=Math.min(n-1,floor(z)),k=z-i;
    const cut=smooth((k-.45)*2), x=790-i*580/n, w=580/n;
    box(80,370,840,35,'#253657',16); box(96,370,808,6,hue(b));
    for(let j=0;j<n;j++) {
      const fall=j<i?1:j===i?cut:0;
      c.save(); c.translate(790-(j+.5)*w+fall*75,256+fall*fall*410);
      c.rotate(fall*1.35);
      for(let l=0;l<9;l++) box(-w/2,-110+l*25,w+.3,25,hsl(a+l*14+j*3,87,62-l*2));
      box(-w/2,-110,4,225,'#ffffff45'); c.restore();
    }
    const y=95+280*sin(pi*k)**4;
    box(x-11,y-310,24,306,'#aac1db',6); line(x-10,y-260,x-10,y,white,5);
    box(x-25,y-280,52,115,hue(b),10);
    sparks(x,364,(k-.5)*3,a);
    return ['Срезы  '+floor(z)+' / '+n,floor(z+.5),'break'];
  }

  const press=window.makePress({clamp,lerp,hsl,mulberry});

  // Записываем захваты на фиксированной сетке времени, чтобы результат
  // не зависел от fps. Каждый шар отскакивает от чужого квадрата.
  let replay;
  function territory({p,a,b,box,ball,s,size}) {
    const cols=32,rows=16,frames=1200;
    if(!replay || replay.seed!==s.count) {
      const field=Uint8Array.from({length:cols*rows},(_,i)=>+(i%cols>=cols/2));
      const rand=mulberry(287+s.count);
      const balls=Array.from({length:6},(_,i)=>({x:i%2?26:5,y:2+rand()*12,
        dx:i%2?-.29:.29,dy:rand()*.45-.23,team:i%2}));
      const data=[];
      for(let f=0;f<=frames;f++) {
        for(const v of balls) {
          for(const axis of ['x','y']) {
            const vel='d'+axis, old=v[axis];
            v[axis]+=v[vel];
            const index=floor(v.y)*cols+floor(v.x);
            if(v[axis]<.4 || v[axis]>(axis==='x'?cols:rows)-.4 || field[index]!==v.team) {
              if(v[axis]>=0 && v[axis]<(axis==='x'?cols:rows)) field[index]=v.team;
              v[axis]=old; v[vel]*=-1;
              v.dy=clamp(v.dy+rand()*.08-.04,-.35,.35);
            }
          }
        }
        data.push({cells:field.slice(),points:balls.map(v=>[v.x,v.y])});
      }
      replay={seed:s.count,data};
    }
    const {cells,points}=replay.data[floor(p*frames)];
    let count=0;
    const colors=[hsl(a,78,40),hsl(b,78,40)];
    cells.forEach((v,i)=>{count+=v;box(36+i%cols*29,18+floor(i/cols)*29,28,28,colors[v],3);});
    points.forEach(([x,y],i)=>ball(36+x*29,18+y*29,16*size,i%2?b:a));
    const pct=Math.round(count*100/cells.length);
    return [(100-pct)+'%   /   '+pct+'%',floor(p*80),'peg'];
  }

  function domino({c,p,a,box,line,ball,s}) {
    const n=clamp(Math.round(s.count/3),8,22), total=n*4,z=p*(total+1);
    for(let row=0;row<4;row++) {
      const dir=row%2?-1:1, start=dir===1?115:885;
      line(66,111+row*120,934,111+row*120,'#405373',8);
      for(let i=n-1;i>=0;i--) {
        const j=row*n+i,k=smooth((z-j)/2), x=start+dir*i*770/(n-1);
        c.save(); c.translate(x,106+row*120); c.rotate(dir*k*1.35);
        box(-13,-100,26,100,hue(a+j*5),6); box(-9,-94,6,83,'#ffffff6b',3);
        box(-12,-47,24,4,ink); c.restore();
      }
      if(row<3) {
        const k=smooth((z-(row+1)*n+.6)/1.6);
        const x=500+dir*449,y=61+row*120;
        line(x,y,x,y+120,'#62759e',10); ball(x,y+k*120,21,48);
      }
    }
    return ['Цепочка  '+Math.min(total,floor(z))+' / '+total,floor(z),'peg'];
  }

  // Песок оседает кучками. В каждом столбце цвет зерна определяется
  // скрытой пиксельной картинкой, а высота — волной от движущейся струи.
  function sand({c,p,t,box,a,b}) {
    const cols=80,rows=40;
    const level=x=>clamp(rows*p+sin(pi*p)*(3*sin(x*.21-p*26)+2*cos(x*.09+p*14)),0,rows);
    const key=Math.round(a/6)+'|'+Math.round(b/6);
    if(sand.key!==key) {
      const cv=sand.cv || document.createElement('canvas');
      cv.width=cols; cv.height=rows;
      const g=cv.getContext('2d');
      for(let x=0;x<cols;x++) for(let y=0;y<rows;y++) {
        const u=(x-39.5)/15,v=(y-17)/14;
        const heart=(u*u+v*v-1)**3-u*u*v**3<0;
        const ridge=6+5*sin(x*.18)+2*cos(x*.42);
        g.fillStyle=heart?hsl(a+y*.8,97,53+y*.5):y<ridge?hsl(b,65,21+y):hsl(b+x*.45,68,46-y*.8);
        g.fillRect(x,rows-1-y,1,1);
      }
      sand.key=key; sand.cv=cv;
    }
    c.imageSmoothingEnabled=false;
    c.beginPath();
    for(let x=0;x<cols;x++) {
      const h=floor(level(x)+1e-6);
      c.rect(20+x*12,490-h*12,12,h*12);
    }
    c.save(); c.clip(); c.drawImage(sand.cv,20,10,960,480); c.restore();
    if(p<1) for(let j=0;j<90;j++) {
      const k=(j*.618+t*1.7)%1,x=39+36*sin(p*26-k*.5)+sin(j)*2;
      box(20+x*12,8+(39-level(x))*12*k*k,7,10,hue(a+j*3));
    }
    return ['Картина  '+floor(p*100)+'%',floor(p*20),'peg'];
  }

  function evolution({c,p,t,a,b,line,ring,ball,sparks,size,s}) {
    const hits=clamp(Math.round(s.count/6),4,14),z=p*hits*5,i=floor(z),k=z-i;
    const level=Math.min(5,floor(i/hits)),h=a+level*44;
    const pos=j=>[500+211*cos(j*2.35),247+211*sin(j*2.35)];
    const [u,v]=pos(i),[U,V]=pos(i+1);
    const x=lerp(u,U,k),y=lerp(v,V,k);
    ring(500,247,241,hue(b),7);
    for(let j=0;j<hits;j++) ring(500,247,227,j<i%hits||p===1?white:'#354163',7,j*tau/hits,j*tau/hits+tau/hits*.78);
    sparks(u,v,k*2,h);
    if(level>=1) line(u,v,x,y,hsl(h,100,65,.4),14);
    if(level>=2) for(const d of [-1,1]) ball(x+d*48*cos(t*5),y+d*48*sin(t*5),13,h+60);
    if(level>=3) ring(x,y,55,hue(h+90),5);
    if(level>=4) for(let j=0;j<6;j++) line(x,y,x+72*cos(t+j*pi/3),y+72*sin(t+j*pi/3),hue(h),4);
    ball(x,y,32*size,h);
    if(level) {
      c.beginPath();
      for(let j=0;j<=level+2;j++) {
        const ang=t+j*tau/(level+2);
        c.lineTo(x+31*cos(ang),y+31*sin(ang));
      }
      c.strokeStyle=white; c.lineWidth=4; c.stroke();
    }
    return [['Ядро','Комета','Спутники','Щит','Луч','Сверхновая'][level]+'   '+(level+1)+' / 6',i,'double'];
  }

  function fill({p,a,box,sparks}) {
    // Две комплементарные L-фигуры точно покрывают прямоугольник 3×2.
    const n=32,z=n*p,i=floor(z),k=z-i;
    box(140,12,720,480,'#202e48',10);
    for(let j=0;j<=Math.min(i,n-1);j++) {
      const X=140+180*(floor(j/2)%4),Y=372-120*floor(j/8);
      const cells=j%2?[[1,0],[2,0],[2,1]]:[[0,0],[0,1],[1,1]];
      const offset=j===i?(Y+140)*(1-k*k):0;
      for(const [x,y] of cells) {
        box(X+x*60+1,Y+y*60-offset+1,58,58,hue(a+j*43),7);
        box(X+x*60+6,Y+y*60-offset+4,48,7,'#ffffff77',3);
      }
      if(j===i-1) sparks(X+90,Y+55,k*3,a+j*43);
    }
    return ['Заполнено  '+Math.round(i/n*100)+'%',i,'gate'];
  }

  function prison({p,t,a,b,box,ball,line,ring,sparks,size,s}) {
    const walls=6,hits=clamp(Math.round(s.count/6),3,12),z=p*walls*hits;
    const i=floor(z/hits),k=z%1;
    for(let j=i;j<walls;j++) {
      const X=212+j*131;
      for(let r=0;r<9;r++) {
        const damage=j===i?floor(z%hits)/hits:0;
        if(abs(r-4)<damage*4) continue;
        box(X,68+r*43,46,40,hsl(b,38,53-r%2*9),4);
        box(X,68+r*43,46,5,'#ffffff55');
      }
    }
    const guard=38+131*i+35*k, x=i===walls?961:184+i*131-65*sin(k*pi);
    for(let j=0;j<8;j++) line(guard-j*18,252,guard-j*18,180+j*18,'#ff334580',8);
    ring(guard,252,34,'#ff3848',7); ball(guard,252,24,0);
    ball(x,252+sin(z*pi)*68,22*size,b);
    sparks(206+131*i,252,k*2,b);
    return [i===walls?'Побег удался':'Осталось стен  '+(walls-i),floor(z),'break'];
  }

  function merge({p,a,ball,text,sparks,size}) {
    // Соседние равные числа соединяются попарно по горизонтали и вертикали.
    // Несколько пар сходятся по очереди, чтобы поле не замирало между уровнями.
    const cuts=[0,.34,.58,.76,.9,1];
    const level=cuts.filter(v=>p>=v).length-1;
    const k=level===5?0:(p-cuts[level])/(cuts[level+1]-cuts[level]);
    const cols=8>>Math.ceil(level/2),rows=4>>floor(level/2);
    const value=2<<level,r=Math.min(112,38*1.30**level)*size;

    for(let i=0;i<cols*rows;i++) {
      const col=i%cols,row=floor(i/cols);
      const index=level%2?floor(row/2)*cols+col:row*cols/2+floor(col/2);
      const first=level%2?row%2===0:col%2===0;
      const pairs=cols*rows/2;
      const local=k*((pairs-1)*.65+1)-index*.65;
      const pull=smooth(local);
      const x=20+(col+.5+(level%2?0:(.5-col%2)*pull))*960/cols;
      const y=10+(row+.5+(level%2?(.5-row%2)*pull:0))*480/rows;
      if(pull===1) {
        if(first) {
          ball(x,y,r*1.3,a+(level+1)*46); text(x,y,value*2,r);
          sparks(x,y,(local-1)*2,a,12);
        }
      } else {
        ball(x,y,r,a+level*46);
        if(pull<.8||first) text(x,y,value,r*.85);
      }
    }
    return ['Слияние   '+value+' / 64',level,'double'];
  }

  return [
    ['knockout','Гонка на выбывание','🏆',knockout],
    ['lava','Шарик против лавы','🌋',lava],
    ['maze','Невозможный лабиринт','🧭',maze],
    ['slice','Разрезание предметов','🔪',slice],
    ['press','Гидравлический пресс','🗜️',press],
    ['territory','Территориальная война','⚔️',territory],
    ['domino','Домино','🀄',domino],
    ['sand','Песочная симуляция','⏳',sand],
    ['evolution','Эволюция шарика','🧬',evolution],
    ['fill','Идеальное заполнение','🧱',fill],
    ['prison','Побег из тюрьмы','🔓',prison],
    ['merge','Слияние шариков','🫧',merge],
  ].map(([id,name,icon,render])=>({id,name,icon,challenge:true,
    draw(c,x,y,w,h,t,s,p) {
      const scale=Math.min(w/1000,h/500);
      c.save(); c.translate(x+(w-1000*scale)/2,y+(h-500*scale)/2);
      c.scale(scale,scale); c.beginPath(); c.rect(0,0,1000,500); c.clip(); c.lineCap='round';
      const result=render(tools(c,s,p,t));
      c.restore(); return result;
    }
  }));
};
