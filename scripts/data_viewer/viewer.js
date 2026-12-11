'use strict';
const data=window.DUNGEON_DATA;
const categories=Object.fromEntries(Object.entries(data.categories).filter(([key])=>!['pot','cache'].includes(key)));
const pvpCategories=data.pvpCategories||{};
const $=id=>document.getElementById(id);
const {msg,bind}=window.I18n;
const colors={egg:'#f3d76d',chest_gold:'#dfb65b',chest_glass:'#9de9f4',stellarys_boss:'#87dcff',rock_boss:'#e9a66f',raye_boss:'#f6d263',entrance:'#79e1c0',exit:'#ff8798',key_orange:'#ffb46e',challenge:'#82d2e5',cocoon:'#e8cb78',pvp_chest:'#f4ca63',pvp_purple_chest:'#bc92ee',team_pink:'#fa96bc',team_yellow:'#f4df75',team_blue:'#89d8e4'};
const canvas=$('map-canvas'), ctx=canvas.getContext('2d');
const mapLayer=document.createElement('canvas'),mapContext=mapLayer.getContext('2d');
const pinLayer=document.createElement('canvas'),pinContext=pinLayer.getContext('2d');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
let mapDirty=true,frameRequest=0,rippleTimer=0;
let current, image, visible=[], selected=null, scale=1, tx=0, ty=0, width=1, height=1, drag=null;
let gameMode='pve', lastPveMap='', lastPvpMap='41003';
const activeCategories=()=>gameMode==='pvp'?pvpCategories:categories;
const activeMaps=()=>gameMode==='pvp'?(data.pvpMaps||[]):data.maps;
let loadToken=0;
let tracking=null;
let route=null;
let languageViewport=null;
window.addEventListener('languagechange',()=>{const box=canvas.getBoundingClientRect();languageViewport={width:box.width,height:box.height};});
window.getRouteSnapshot=()=>$('best-route')?.checked&&route?{mapId:current.id,...structuredClone(route)}:null;
window.getTrackingSnapshot=()=>tracking?structuredClone(tracking):null;
function renderTrackingStatus(){
  const label=$('player-status'),button=$('locate-player');if(!label||!button)return;
  const valid=tracking&&tracking.mapId===current?.id;
  button.disabled=!valid;
  button.hidden=!valid;
  label.dataset.state=valid?(tracking.stale?'stale':'live'):'waiting';
  bind(label,msg(valid?(tracking.stale?'tracking.stale':'tracking.position'):$('tracking-button')?.getAttribute('aria-checked')==='true'?'tracking.wait':'tracking.off'));
  bind(button,msg(!valid?'tracking.noPosition':tracking.stale?'tracking.centerLast':'tracking.center'),'title');
  bind(button,msg(!valid?'tracking.noPosition':tracking.stale?'tracking.centerLast':'tracking.center'),'attr:aria-label');
}
window.addEventListener('tracking-update',event=>{
  const next=event.detail;
  if(!next){tracking=null;renderTrackingStatus();draw(false);return;}
  if(!Array.isArray(next.pixel)||next.pixel.length!==2||!next.pixel.every(v=>Number.isFinite(v)&&v>=0&&v<=2048)||!Number.isFinite(next.at))return;
  if(tracking&&next.mapId===tracking.mapId&&next.at<tracking.at)return;
  tracking={...next,stale:!!next.stale||Date.now()-next.at>1500};
  renderTrackingStatus();draw(false);
});
window.addEventListener('tracking-stale',()=>{if(tracking&&!tracking.stale){tracking.stale=true;renderTrackingStatus();draw(false);}});
window.addEventListener('tracking-ui',renderTrackingStatus);
$('locate-player')?.addEventListener('click',()=>{if(tracking&&tracking.mapId===current?.id){tx=width/2-tracking.pixel[0]*scale;ty=height/2-tracking.pixel[1]*scale;draw();}});
const iconImages=new Map();
for(const [key,asset] of Object.entries(data.icons.assets)){
  const icon=new Image();icon.onload=()=>draw();
  icon.onerror=()=>bind($('icon-status'),msg('error.assets'));
  iconImages.set(key,icon);icon.src=asset.image;
}
function iconElement(key){const icon=document.createElement('img');icon.className='marker-icon';icon.src=data.icons.assets[key].image;icon.alt='';icon.setAttribute('aria-hidden','true');return icon;}
function pinSize(pin){const primary=gameMode==='pvp'||pin.isBoss||['egg','entrance','exit'].includes(pin.category);const categoryScale=pin.category==='key_orange'?1.5:1;const overlayScale=document.body.classList.contains('overlay')?(window.overlaySizeRatio||1):1;return (primary?28:Math.min(22,Math.max(14,20*Math.sqrt(scale))))*Number($('icon-size').value)/100*categoryScale*overlayScale;}
window.addEventListener('overlay-size-changed',()=>draw());
function renderIconSize(){const value=$('icon-size').value+'%';$('icon-size-value').value=value;$('icon-size').setAttribute('aria-valuetext',value);draw();}
const mapLabel=map=>map.names?.[I18n.locale]||map.names?.['zh-TW']||msg('map.name',{id:map.id});
window.addEventListener('languagechange',()=>{
  if(gameMode!=='pvp')return;
  for(const option of $('map').options){
    const map=data.pvpMaps.find(item=>String(item.id)===option.value);
    if(map)option.textContent=mapLabel(map);
  }
  if(current)$('map-title').textContent=mapLabel(current);
});
function fillMapOptions(selected){
  $('map').replaceChildren();
  for(const map of activeMaps()){
    const option=document.createElement('option');option.value=map.id;
    if(gameMode==='pvp')option.textContent=mapLabel(map);
    else bind(option,msg('map.name',{id:map.id}));
    $('map').append(option);
  }
  if(selected&&[...$('map').options].some(option=>option.value===String(selected)))$('map').value=String(selected);
}
for(const [mode,group] of [['pve',categories],['pvp',pvpCategories]])for(const key of Object.keys(group)){
  const label=document.createElement('label');label.className='check';
  label.dataset.gameMode=mode;
  const input=document.createElement('input');input.type='checkbox';input.checked=true;input.dataset.category=key;input.addEventListener('change',update);
  const swatch=iconElement(data.icons.categories[key]||data.pvpIcons.categories[key]);
  swatch.dataset.categoryIcon=key;
  const text=document.createElement('span');bind(text,msg('category.'+key));
  const count=document.createElement('span');count.className='count';count.id='count-'+key;
  label.append(input,swatch,text,count);$('filters').append(label);
}
function setGameMode(mode){
  if(mode!=='pve'&&mode!=='pvp'||mode==='pvp'&&!data.pvpMaps?.length)return;
  if(gameMode==='pve')lastPveMap=$('map').value;
  else lastPvpMap=$('map').value;
  gameMode=mode;
  if(mode==='pvp'&&$('manual-map-dialog')?.open)$('manual-map-dialog').close();
  document.body.classList.toggle('mode-pvp',mode==='pvp');
  for(const name of ['pve','pvp']){$('mode-'+name).setAttribute('aria-selected',String(name===mode));$('mode-'+name).tabIndex=name===mode?0:-1;}
  $('map-panel').setAttribute('aria-labelledby','mode-'+mode);
  fillMapOptions(mode==='pve'?lastPveMap:lastPvpMap);
  loadMap();
  window.dispatchEvent(new CustomEvent('game-mode-change',{detail:{mode}}));
}
window.setGameMode=setGameMode;
window.getGameMode=()=>gameMode;
window.getPveMap=()=>gameMode==='pve'?$('map').value:lastPveMap;
window.getPvpMap=()=>gameMode==='pvp'?$('map').value:lastPvpMap;
window.rememberPvpMap=id=>{if(data.pvpMaps?.some(map=>String(map.id)===String(id)))lastPvpMap=String(id);};
for(const mode of ['pve','pvp'])$('mode-'+mode).addEventListener('click',()=>setGameMode(mode));
document.querySelector('.game-mode-tabs').addEventListener('keydown',event=>{
  const next=event.key==='ArrowRight'||event.key==='End'?'pvp':event.key==='ArrowLeft'||event.key==='Home'?'pve':null;
  if(!next)return;
  event.preventDefault();$('mode-'+next).focus();setGameMode(next);
});
function candidatePins(){return current.pins.filter(p=>activeCategories()[p.category]&&(gameMode==='pvp'||p.difficultyCandidates.includes(Number($('difficulty').value))&&($('supplements').checked||p.provenance==='scene_reference')));}
function update(){
  if(!current)return;
  const routes=gameMode==='pve'?current.routes?.[$('supplements').checked?'supplements':'direct']:null;
  const routeSelection=routes?.selections?.[$('route-start').value],number=$('route-number');
  number.options[1].disabled=!!routeSelection&&!routeSelection['2'];
  if(number.value==='2'&&number.options[1].disabled)number.value='1';
  route=routeSelection?.[number.value]||null;
  const enabled=new Set([...document.querySelectorAll(`[data-game-mode="${gameMode}"] [data-category]:checked`)].map(x=>x.dataset.category));
  const candidates=candidatePins();visible=candidates.filter(p=>enabled.has(p.category)).sort((a,b)=>Number(b.category.startsWith('chest_'))-Number(a.category.startsWith('chest_')));
  for(const key of Object.keys(activeCategories()))$('count-'+key).textContent=candidates.filter(p=>p.category===key).length;
  bind($('filter-total'),msg('filters.total',{count:visible.length}));
  if(selected&&!visible.some(p=>p.id===selected.id))selected=null;
  draw();
}
function fit(){if(!current)return;const [x1,y1,x2,y2]=current.bounds,padding=document.body.classList.contains('overlay')?28:64;scale=Math.min((width-padding)/(x2-x1),(height-padding)/(y2-y1));scale=Math.max(.05,scale);tx=(width-(x1+x2)*scale)/2;ty=(height-(y1+y2)*scale)/2;draw();}
function zoom(factor,cx=width/2,cy=height/2){const next=Math.min(5,Math.max(.05,scale*factor));tx=cx-(cx-tx)*next/scale;ty=cy-(cy-ty)*next/scale;scale=next;draw();}
function draw(mapChanged=true){
  mapDirty=mapDirty||mapChanged;
  if(!frameRequest)frameRequest=requestAnimationFrame(renderFrame);
}
function paintMap(ctx){
  ctx.clearRect(0,0,width,height);
  if(image){
    if(current.regionPolygon?.length){
      ctx.save();ctx.beginPath();
      current.regionPolygon.forEach(([x,y],index)=>index?ctx.lineTo(x*scale+tx,y*scale+ty):ctx.moveTo(x*scale+tx,y*scale+ty));
      ctx.closePath();ctx.clip();
    }
    ctx.drawImage(image,tx,ty,current.size[0]*scale,current.size[1]*scale);
    if(current.regionPolygon?.length)ctx.restore();
  }
  paintRoute(ctx);
}
function paintRoute(ctx){
  if(gameMode==='pvp'||!$('best-route')?.checked||!route)return;
  const point=p=>[p[0]*scale+tx,p[1]*scale+ty];
  const stroke=(points,color,dash=[])=>{
    if(points.length<2)return;
    ctx.beginPath();points.forEach((p,i)=>{const [x,y]=point(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
    ctx.strokeStyle='#102630e8';ctx.lineWidth=6;ctx.setLineDash(dash);ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.stroke();ctx.setLineDash([]);
  };
  ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
  stroke(route.points,'#87e4f4');
  // Direction arrows follow the polyline's travel order, including backtracking.
  let untilArrow=64;
  for(let i=1;i<route.points.length;i++){
    const a=point(route.points[i-1]),b=point(route.points[i]),length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(!length)continue;
    for(;untilArrow<length;untilArrow+=88){
      const x=a[0]+(b[0]-a[0])*untilArrow/length,y=a[1]+(b[1]-a[1])*untilArrow/length,angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.moveTo(-5,-4);ctx.lineTo(0,0);ctx.lineTo(-5,4);ctx.strokeStyle='#caf6fb';ctx.lineWidth=2;ctx.stroke();ctx.restore();
    }
    untilArrow-=length;
  }
  for(const stairs of route.stairs||[])stroke(stairs.points,'#f0d99b',[2,6]);
  if(route.optionalDoor){stroke(route.optionalDoor.points,'#ffb46e',[7,5]);for(const stairs of route.optionalDoor.stairs||[])stroke(stairs.points,'#f0d99b',[2,6]);}
  ctx.restore();
}
function paintRouteStops(ctx){
  if(gameMode==='pvp'||!$('best-route')?.checked||!route)return;
  ctx.save();ctx.font='600 13px "Segoe UI",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  route.stops.filter(s=>s.kind==='glass').forEach((stop,i)=>{
    const x=stop.pixel[0]*scale+tx+20,y=stop.pixel[1]*scale+ty-20;
    ctx.fillStyle='#17333e';ctx.strokeStyle='#87e4f4';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,13,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle='#e8fbff';ctx.fillText(String(i+1),x,y);
  });
  if(route.optionalDoor){
    const [px,py]=route.optionalDoor.chestPixel,x=px*scale+tx+20,y=py*scale+ty-20;
    ctx.fillStyle='#17333e';ctx.strokeStyle='#ffb46e';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,13,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle='#ffd4ae';ctx.fillText('+1',x,y);
  }
  ctx.restore();
}
function paintPins(ctx){
  ctx.clearRect(0,0,width,height);
  for(const pin of visible){
    const x=pin.pixel[0]*scale+tx,y=pin.pixel[1]*scale+ty;
    const size=pinSize(pin),r=size/2,icon=iconImages.get(pin.iconKey);
    if(x<-size||y<-size||x>width+size||y>height+size)continue;
    const iconWidth=icon?.naturalWidth||icon?.width,iconHeight=icon?.naturalHeight||icon?.height;
    if(iconWidth&&iconHeight){
      const ratio=Math.min(size/iconWidth,size/iconHeight),w=iconWidth*ratio,h=iconHeight*ratio;
      ctx.save();ctx.shadowColor='#07131f';ctx.shadowBlur=3;ctx.shadowOffsetY=1;
      ctx.drawImage(icon,x-w/2,y-h/2,w,h);ctx.restore();
    }
    ctx.lineWidth=1.2;
    if(pin.category.startsWith('chest_')||pin.category==='pvp_chest'||pin.category==='pvp_purple_chest'){ctx.strokeStyle=colors[pin.category];ctx.beginPath();ctx.arc(x,y,r+1,0,Math.PI*2);ctx.stroke();}
    if(pin.category.startsWith('chest_')&&pin.floor===2){
      const bx=x+r-10,by=y+r-8;
      ctx.fillStyle='#102630';ctx.strokeStyle='#d7f6fb';ctx.lineWidth=1;
      ctx.beginPath();ctx.roundRect(bx,by,18,13,4);ctx.fill();ctx.stroke();
      ctx.fillStyle='#f4fbff';ctx.font='700 9px "Segoe UI",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText('2F',bx+9,by+6.5);
    }
    if(pin.provenance==='template_supplement'){ctx.strokeStyle=colors[pin.category];ctx.setLineDash([2,2]);ctx.beginPath();ctx.arc(x,y,r+3,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
  }
  if(selected){ctx.strokeStyle='#ffffff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(selected.pixel[0]*scale+tx,selected.pixel[1]*scale+ty,pinSize(selected)/2+4,0,Math.PI*2);ctx.stroke();}
  paintRouteStops(ctx);
}
function paintTracking(now){
  if(!tracking||tracking.mapId!==current?.id)return false;
  if(!tracking.stale&&Date.now()-tracking.at>1500){tracking.stale=true;renderTrackingStatus();}
  const x=tracking.pixel[0]*scale+tx,y=tracking.pixel[1]*scale+ty;
  const overlayScale=document.body.classList.contains('overlay')?(window.overlaySizeRatio||1):1;
  const maxRadius=Math.max(38,Number($('icon-size').value)*.2+14)*overlayScale;
  const animated=!tracking.stale&&!reducedMotion.matches&&!document.hidden;
  if(x<-maxRadius||y<-maxRadius||x>width+maxRadius||y>height+maxRadius)return false;
  ctx.save();ctx.setLineDash([]);
  if(animated){
    for(const offset of [0,.5]){
      const phase=(now/1600+offset)%1;
      ctx.strokeStyle=`rgba(245,201,90,${.65*(1-phase)})`;ctx.lineWidth=2*overlayScale;
      ctx.beginPath();ctx.arc(x,y,12*overlayScale+(maxRadius-12*overlayScale)*phase,0,Math.PI*2);ctx.stroke();
    }
  }
  // Original high-contrast marker: an opaque dark disc, mint rim and center.
  ctx.fillStyle='#102127';ctx.beginPath();ctx.arc(x,y,12*overlayScale,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle=tracking.stale?'#a5bac4':'#79e1c0';ctx.lineWidth=2*overlayScale;
  ctx.beginPath();ctx.arc(x,y,10*overlayScale,0,Math.PI*2);ctx.stroke();
  if(!tracking.stale){ctx.fillStyle='#79e1c0';ctx.beginPath();ctx.arc(x,y,5*overlayScale,0,Math.PI*2);ctx.fill();}
  ctx.restore();return animated;
}
function renderFrame(now=performance.now()){
  frameRequest=0;
  clearTimeout(rippleTimer);rippleTimer=0;
  if(mapDirty){
    for(const layer of [mapLayer,pinLayer])if(layer.width!==canvas.width||layer.height!==canvas.height){layer.width=canvas.width;layer.height=canvas.height;}
    const ratio=window.devicePixelRatio||1;
    for(const context of [mapContext,pinContext])context.setTransform(ratio,0,0,ratio,0,0);
    paintMap(mapContext);paintPins(pinContext);mapDirty=false;
  }
  ctx.clearRect(0,0,width,height);
  if(mapLayer.width&&mapLayer.height)ctx.drawImage(mapLayer,0,0,mapLayer.width,mapLayer.height,0,0,width,height);
  if(pinLayer.width&&pinLayer.height)ctx.drawImage(pinLayer,0,0,pinLayer.width,pinLayer.height,0,0,width,height);
  // Player marker and golden ripples are drawn above all reward icons.
  const animated=paintTracking(now);
  if(animated)rippleTimer=setTimeout(()=>draw(false),33);
}
reducedMotion.addEventListener('change',()=>draw(false));
document.addEventListener('visibilitychange',()=>{clearTimeout(rippleTimer);rippleTimer=0;if(!document.hidden)draw(false);});
function selectPin(pin){
  selected=pin;draw();
}
function loadMap(){
  current=activeMaps().find(m=>m.id===Number($('map').value));if(!current)return;selected=null;image=null;
  if(gameMode==='pvp')lastPvpMap=$('map').value;
  document.body.classList.toggle('pvp-image-only',gameMode==='pvp'&&current.mapKind==='dungeon');
  if(tracking&&tracking.mapId!==current.id)tracking=null;renderTrackingStatus();
  bind(document.querySelector('.notice'),msg(gameMode==='pvp'&&current.mapKind==='dungeon'?'pvp.imageOnly':gameMode==='pvp'?'pvp.markerHint':'notice'));
  bind($('map-id'),msg(gameMode==='pvp'?'mode.pvp':'mode.pve'));
  if(gameMode==='pvp')$('map-title').textContent=mapLabel(current);
  else bind($('map-title'),msg('map.name',{id:current.id}));
  bind($('load-status'),msg('map.loading'));const token=++loadToken;const nextImage=new Image();
  nextImage.onload=()=>{if(token!==loadToken)return;image=nextImage;$('load-status').textContent='';fit();};
  nextImage.onerror=()=>{if(token!==loadToken)return;bind($('load-status'),msg('error.assets'));};
  nextImage.src=current.image;update();fit();
}
$('map').addEventListener('change',loadMap);
for(const id of ['difficulty','supplements','best-route','route-start','route-number'])$(id)?.addEventListener('change',update);
for(const name of ['input','change'])$('icon-size').addEventListener(name,renderIconSize);
// Accumulate small touchpad deltas; one mouse-wheel notch selects one option.
const selectWheels=new WeakMap();
document.addEventListener('wheel',event=>{
  const select=event.target.closest?.('select');
  if(!select||select.disabled||event.ctrlKey||event.metaKey||!event.deltaY||Math.abs(event.deltaX)>Math.abs(event.deltaY))return;
  event.preventDefault();
  const now=performance.now(),direction=Math.sign(event.deltaY);
  let wheel=selectWheels.get(select);
  if(!wheel||now-wheel.at>180||wheel.direction!==direction)wheel={delta:0,direction};
  wheel.at=now;wheel.delta+=Math.abs(event.deltaY)*(event.deltaMode===1?40:event.deltaMode===2?200:1);selectWheels.set(select,wheel);
  if(wheel.delta<40)return;wheel.delta=0;
  let index=select.selectedIndex+direction;
  while(index>=0&&index<select.options.length&&(select.options[index].disabled||select.options[index].hidden||select.options[index].parentElement.disabled))index+=direction;
  if(index<0||index>=select.options.length)return;
  select.selectedIndex=index;select.dispatchEvent(new Event('change',{bubbles:true}));
},{passive:false});
for(const [id,checked] of [['all',true],['none',false]])$(id).onclick=()=>{for(const x of document.querySelectorAll(`[data-game-mode="${gameMode}"] [data-category]`))x.checked=checked;update();};
$('zoom-in')?.addEventListener('click',()=>zoom(1.35));$('zoom-out')?.addEventListener('click',()=>zoom(1/1.35));$('fit').onclick=fit;
canvas.addEventListener('wheel',event=>{event.preventDefault();const box=canvas.getBoundingClientRect();zoom(event.deltaY<0?1.12:1/1.12,event.clientX-box.left,event.clientY-box.top);},{passive:false});
canvas.addEventListener('pointerdown',event=>{drag={x:event.clientX,y:event.clientY,tx,ty};canvas.setPointerCapture(event.pointerId);canvas.classList.add('dragging');});
canvas.addEventListener('pointermove',event=>{if(!drag)return;tx=drag.tx+event.clientX-drag.x;ty=drag.ty+event.clientY-drag.y;draw();});
canvas.addEventListener('pointerup',event=>{
  if(!drag)return;const moved=Math.hypot(event.clientX-drag.x,event.clientY-drag.y);drag=null;canvas.classList.remove('dragging');
  if(moved>4)return;const box=canvas.getBoundingClientRect(),x=event.clientX-box.left,y=event.clientY-box.top;
  const nearest=visible.map(p=>[p,Math.hypot(p.pixel[0]*scale+tx-x,p.pixel[1]*scale+ty-y)]).filter(v=>v[1]<Math.max(13,pinSize(v[0])/2)).sort((a,b)=>a[1]-b[1]);
  if(nearest.length)selectPin(nearest[0][0]);
});
canvas.addEventListener('pointercancel',()=>{drag=null;canvas.classList.remove('dragging');});
canvas.addEventListener('keydown',event=>{if(['+','=','-','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','0'].includes(event.key))event.preventDefault();if(event.key==='+'||event.key==='=')zoom(1.2);else if(event.key==='-')zoom(1/1.2);else if(event.key==='0')fit();else if(event.key==='ArrowUp')ty+=30;else if(event.key==='ArrowDown')ty-=30;else if(event.key==='ArrowLeft')tx+=30;else if(event.key==='ArrowRight')tx-=30;draw();});
new ResizeObserver(()=>{
  const box=canvas.getBoundingClientRect(),keepView=languageViewport&&box.width===languageViewport.width&&box.height===languageViewport.height;
  if(keepView){tx+=(box.width-width)/2;ty+=(box.height-height)/2;}
  languageViewport=null;width=box.width;height=box.height;
  const ratio=window.devicePixelRatio||1,pixelWidth=Math.round(width*ratio),pixelHeight=Math.round(height*ratio);
  if(canvas.width!==pixelWidth)canvas.width=pixelWidth;if(canvas.height!==pixelHeight)canvas.height=pixelHeight;
  ctx.setTransform(ratio,0,0,ratio,0,0);if(keepView)mapDirty=true;else fit();
  if(frameRequest){cancelAnimationFrame(frameRequest);frameRequest=0;}renderFrame();
}).observe(canvas);
fillMapOptions();loadMap();
