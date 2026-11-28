/** Offline SVG engraving. Coordinates and pitches are independent of screen pixels. */
import {measureCapacity,measureLength} from './model.mjs';
import {ENGRAVING_CLEFS,BRAVURA_STAFF_SPACE} from './assets/engraving/clefs.mjs';
export const SCORE_LAYOUT = Object.freeze({width:1100,left:112,right:38,top:148,lineGap:12,staffGap:126,systemPadding:80,bottomPadding:148,measuresPerSystem:4});
export const COMPACT_SCORE_LAYOUT = Object.freeze({...SCORE_LAYOUT,top:84,staffGap:100,systemPadding:54,bottomPadding:90});
export const getScoreLayout=score=>score.compact===true?COMPACT_SCORE_LAYOUT:SCORE_LAYOUT;
const INK='#243332', MUTE='#9ba7a3', ACCENT='#168477', PLAYING='#d77925';
const esc = value => String(value??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const num=n=>Math.round(n*100)/100;
const line=(x1,y1,x2,y2,extra='')=>`<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" ${extra}/>`;
const length=e=>!['note','rest'].includes(e.type)||e.grace?0:(4/e.duration)*(e.dots?1.5:1)*(e.tuplet>1?(e.tuplet===3?2:4)/e.tuplet:1);
const capacity=(s,m=0)=>measureCapacity(s,m);
const staffCount=s=>clamp(s.staffCount||2,1,6);
const systemHeight=s=>staffCount(s)*getScoreLayout(s).staffGap+getScoreLayout(s).systemPadding;
const count=s=>Math.max(1,s.measureCount||4);
const standardWidth=(SCORE_LAYOUT.width-SCORE_LAYOUT.left-SCORE_LAYOUT.right)/SCORE_LAYOUT.measuresPerSystem;
/** All drawing, hit testing and box selection share the same pickup bar geometry. */
export function measureGeometry(score,measure){
  const column=measure%4,hasPickup=score.pickupBeats>0,first=hasPickup?standardWidth*Math.max(.5,capacity(score,0)/measureLength(score)):standardWidth;
  const regular=hasPickup?(standardWidth*4-first)/3:standardWidth;
  const width=measure<4?(column===0?first:regular):standardWidth;
  const left=SCORE_LAYOUT.left+(measure<4?(column===0?0:first+(column-1)*regular):column*standardWidth);
  return {left,width,right:left+width,capacity:capacity(score,measure)};
}
const measureWidth=(s,m)=>measureGeometry(s,m).width;
const start=(s,m)=>measureGeometry(s,m).left;
const staffTop=(s,staff,m)=>getScoreLayout(s).top+Math.floor(m/4)*systemHeight(s)+staff*getScoreLayout(s).staffGap;
const eventX=(s,e)=>start(s,e.measure)+28+(e.beat/capacity(s,e.measure))*(measureWidth(s,e.measure)-48)-(e.grace?16:0);
const eventOrder=(a,b)=>a.measure-b.measure||a.beat-b.beat;
const CLEF_INDEX=Symbol('engraving-clef-index');
function clefIndex(score) {
  const rows=Array.from({length:staffCount(score)},()=>[]);
  for(const event of score.events||[])if(event.type==='symbol'&&['treble','bass'].includes(event.symbol)&&rows[event.staff])rows[event.staff].push(event);
  rows.forEach(row=>row.sort(eventOrder));
  return rows;
}
function clefAt(s,staff,measure,beat=0) {
  let clef=staff===0?'treble':'bass';
  for(const e of (s[CLEF_INDEX]||clefIndex(s))[staff]||[]) {
    if(e.measure<measure||(e.measure===measure&&e.beat<=beat))clef=e.symbol;
    else break;
  }
  return clef;
}
const topPitch=clef=>clef==='bass'?26:38;
function position(s,e) {
  const top=staffTop(s,e.staff,e.measure);
  return {x:eventX(s,e),y:top+(topPitch(clefAt(s,e.staff,e.measure,e.beat))-(e.pitch??32))*6,top};
}

/** Public layout helper for cursor overlays and automated checks. */
export function eventPosition(score,event) { return position(score,event); }

/** Select noteheads intersecting a viewBox rectangle, in stable score order. */
export function notesInRect(score,rectangle) {
  const values=[rectangle?.x1,rectangle?.y1,rectangle?.x2,rectangle?.y2];
  if(!values.every(Number.isFinite))return [];
  const [x1,x2]=[Math.min(values[0],values[2]),Math.max(values[0],values[2])];
  const [y1,y2]=[Math.min(values[1],values[3]),Math.max(values[1],values[3])];
  const view={...score,[CLEF_INDEX]:clefIndex(score)},angle=22*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  return (score.events||[]).filter(e=>{
    if(e.type!=='note')return false;
    const p=position(view,e),scale=e.grace ? .65 : e.small ? .75 : 1,rx=(e.duration===1?8:6.5)*scale,ry=4.5*scale;
    if(p.x>=x1&&p.x<=x2&&p.y>=y1&&p.y<=y2)return true;
    // Inverse-rotate and scale the box into the notehead's unit-circle space.
    // Checking its edges also catches partial noteheads with centers outside.
    const corners=[[x1,y1],[x2,y1],[x2,y2],[x1,y2]].map(([x,y])=>({x:((x-p.x)*c-(y-p.y)*s)/rx,y:((x-p.x)*s+(y-p.y)*c)/ry}));
    for(let i=0;i<4;i++){
      const a=corners[i],b=corners[(i+1)%4],dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
      const t=den?clamp(-(a.x*dx+a.y*dy)/den,0,1):0;
      if((a.x+t*dx)**2+(a.y+t*dy)**2<=1+1e-9)return true;
    }
    return false;
  }).map(e=>e.id);
}

const isDynamic=text=>/^(?:p{1,3}|m[pf]|f{1,3}|s?fz|sfp|fp|rfz)$/.test(text);
function textPlacement(score,e) {
  const {x,top}=position(score,e),dynamic=isDynamic(String(e.text||''));
  return {x:x-5,y:top+(dynamic?(score.compact?68:77):-19),fontSize:dynamic?(score.compact?22:24):15,dynamic};
}

/** Tight interaction regions keep annotations from hiding noteheads at the same beat. */
function eventBounds(score,e) {
  const {x,y,top}=position(score,e);
  if(e.type==='note')return {x:x-12,y:y-10,width:24,height:20};
  if(e.type==='rest')return {x:x-12,y:top+5,width:24,height:46};
  if(e.type==='text'){
    const p=textPlacement(score,e),width=Math.max(16,[...String(e.text||'')].reduce((w,c)=>w+(c.charCodeAt(0)>255?1:.58)*p.fontSize,0));
    return {x:p.x-2,y:p.y-p.fontSize*.86,width:width+4,height:p.fontSize*1.05};
  }
  if(e.symbol==='pedal')return {x:x-10,y:top+(score.compact?64:76),width:48,height:24};
  if(e.symbol==='pedalUp')return {x:x-10,y:top+(score.compact?65:79),width:20,height:20};
  if(e.symbol==='ottavaUp')return {x:x-6,y:top-43,width:Math.max(36,Math.min(start(score,e.measure)+measureWidth(score,e.measure)-12,x+122)-x+10),height:27};
  if(e.symbol==='ottavaDown')return {x:x-6,y:top+(score.compact?52:58),width:Math.max(36,Math.min(start(score,e.measure)+measureWidth(score,e.measure)-12,x+122)-x+10),height:29};
  if(e.symbol==='repeatStart')return {x:start(score,e.measure)-5,y:top-4,width:26,height:56};
  if(e.symbol==='repeatEnd')return {x:start(score,e.measure)+measureWidth(score,e.measure)-20,y:top-4,width:25,height:56};
  if(['doubleBar','finalBar'].includes(e.symbol))return {x:start(score,e.measure)+measureWidth(score,e.measure)-9,y:top-4,width:16,height:56};
  if(['treble','bass'].includes(e.symbol))return {x:x-14,y:top-9,width:35,height:77};
  return {x:x-12,y:top+60,width:45,height:24};
}

/** Return a quantized insertion point, or null for title/margins/outside the paper. */
export function hitTest(score,x,y) {
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<SCORE_LAYOUT.left||x>SCORE_LAYOUT.width-SCORE_LAYOUT.right)return null;
  const layout=getScoreLayout(score),sh=systemHeight(score), first=layout.top;
  const system=Math.floor((y-first+34)/sh);
  if(system<0||system>=Math.ceil(count(score)/4))return null;
  const relative=y-first-system*sh;
  const staff=clamp(Math.round((relative-24)/layout.staffGap),0,staffCount(score)-1);
  const top=first+system*sh+staff*layout.staffGap;
  if(y<top-34||y>top+82)return null;
  const column=[0,1,2,3].find(col=>x<=measureGeometry(score,system*4+col).right)??3;
  const measure=system*4+column;
  if(measure>=count(score))return null;
  const rawBeat=((x-start(score,measure)-28)/(measureWidth(score,measure)-48))*capacity(score,measure);
  const beat=clamp(Math.round(rawBeat*8)/8,0,Math.max(0,capacity(score,measure)-.125));
  const pitch=clamp(topPitch(clefAt(score,staff,measure,beat))-Math.round((y-top)/6),7,56);
  return {staff,measure,beat,pitch};
}

function clefGlyph(clef,x,top,scale=1) {
  const glyph=ENGRAVING_CLEFS[clef==='bass'?'fClef':'gClef'],factor=12/BRAVURA_STAFF_SPACE*scale;
  const left=x-(glyph.bounds[0]+glyph.bounds[2])/2*factor,anchor=top+(clef==='bass'?12:36),f=Number(factor.toFixed(7));
  return `<g data-engraving-clef="${clef}" transform="translate(${num(left)} ${num(anchor)}) scale(${f} ${-f})" fill="currentColor"><path d="${glyph.path}"/></g>`;
}

function accidentalGlyph(kind,x,y) {
  if(kind==='sharp')return `<g transform="translate(${num(x)},${num(y)})" stroke="currentColor"><path d="M-3-11V12M3-13V10" stroke-width="1.3"/><path d="M-7-4L7-7M-7 4L7 1" stroke-width="3"/></g>`;
  if(kind==='flat')return `<path d="M${num(x-2)} ${num(y-16)}v26c16-9 13-22 0-12" fill="none" stroke="currentColor" stroke-width="1.8"/>`;
  return `<g transform="translate(${num(x)},${num(y)})" stroke="currentColor" fill="none"><path d="M-3-13V7L4 4V-7L-3-4M4-7V13" stroke-width="1.6"/><path d="M-3-3L4-6M-3 6L4 3" stroke-width="2.5"/></g>`;
}

function restGlyph(duration,x,y) {
  if(duration===1)return `<rect x="${num(x-7)}" y="${num(y-12)}" width="14" height="6" fill="currentColor"/>`;
  if(duration===2)return `<rect x="${num(x-7)}" y="${num(y-6)}" width="14" height="6" fill="currentColor"/>`;
  if(duration===4)return `<path d="M${num(x-2)} ${num(y-18)}l8 11-7 10 7 10c-11-5-17 1-10 10-12-6-9-16 1-16l-8-10 8-10Z" fill="currentColor"/>`;
  const flags=Math.max(1,Math.round(Math.log2(duration/4)));
  let out=`<path d="M${num(x+5)} ${num(y-12)}L${num(x-4)} ${num(y+18+(flags-1)*6)}" fill="none" stroke="currentColor" stroke-width="1.9"/>`;
  for(let i=0;i<flags;i++)out+=`<path d="M${num(x+5-i*1.8)} ${num(y-12+i*7)}c-3 9-14 10-14 3 0-6 8-6 8 0" fill="currentColor"/>`;
  return out;
}

const flags=e=>e.duration>=8?Math.round(Math.log2(e.duration/4)):0;
function beamLayout(score,events) {
  const map=new Map(), beams=[];
  for(let staff=0;staff<staffCount(score);staff++) {
    const list=events.filter(e=>e.staff===staff&&['note','rest'].includes(e.type)&&!e.grace).sort(eventOrder);
    let group=[];
    const finish=()=>{
      if(group.length>1){
        const poses=group.map(e=>position(score,e));
        const up=poses.reduce((a,p)=>a+p.y-p.top,0)/poses.length>=24;
        const end=up?Math.min(...poses.map(p=>p.y))-35:Math.max(...poses.map(p=>p.y))+35;
        group.forEach((e,i)=>map.set(e.id,{up,end,x:poses[i].x+(up?6:-6),beamed:true}));
        beams.push({events:[...group],up,end});
      }
      group=[];
    };
    for(const e of list){
      if(e.type!=='note'||!flags(e)||e.small){finish();continue;}
      const prev=group.at(-1);
      const beamUnit=score.beatUnit===8&&score.beats>=6&&score.beats%3===0?1.5:1;
      const beatOffset=e.measure===0?measureLength(score)-capacity(score,0):0;
      if(prev&&(prev.measure!==e.measure||Math.abs(prev.beat+length(prev)-e.beat)>.001||prev.tuplet!==e.tuplet||Math.floor((prev.beat+beatOffset+.001)/beamUnit)!==Math.floor((e.beat+beatOffset+.001)/beamUnit)))finish();
      group.push(e);
    }
    finish();
  }
  return {map,beams};
}

function noteGlyph(score,e,beam) {
  const {x,y,top}=position(score,e), s=e.grace ? .65 : e.small ? .75 : 1;
  const up=beam?.up??(y>=top+24), sign=up?-1:1;
  const stemX=x+(up?6:-6)*s, end=beam?.end??y+sign*34*s;
  let out='';
  // Ledger lines belong to the score, and remain full-sized for small notes.
  if(y<=top-12)for(let ly=top-12;ly>=y-.1;ly-=12)out+=line(x-11,ly,x+11,ly,'stroke="currentColor" stroke-width="1.15"');
  if(y>=top+60)for(let ly=top+60;ly<=y+.1;ly+=12)out+=line(x-11,ly,x+11,ly,'stroke="currentColor" stroke-width="1.15"');
  if(e.accidental)out+=accidentalGlyph(e.accidental,x-19*s,y);
  const hollow=e.duration<=2;
  out+=`<ellipse cx="${num(x)}" cy="${num(y)}" rx="${num(e.duration===1?8*s:6.5*s)}" ry="${num(4.5*s)}" transform="rotate(-22 ${num(x)} ${num(y)})" fill="${hollow?'#fffefb':'currentColor'}" stroke="currentColor" stroke-width="${hollow?1.8:1}"/>`;
  if(e.duration!==1){
    out+=line(stemX,y,stemX,end,'stroke="currentColor" stroke-width="1.4"');
    if(!beam?.beamed)for(let i=0;i<flags(e);i++){
      const fy=end-sign*i*6*s;
      out+=`<path d="M${num(stemX)} ${num(fy)}c${num(12*s)} ${num(-sign*4*s)} ${num(16*s)} ${num(-sign*16*s)} ${num(7*s)} ${num(-sign*23*s)}c${num(4*s)} ${num(sign*12*s)} ${num(-5*s)} ${num(sign*13*s)} ${num(-7*s)} ${num(sign*15*s)}Z" fill="currentColor"/>`;
    }
    if(e.grace)out+=line(stemX-6,y+sign*12,stemX+9,y+sign*27,'stroke="currentColor" stroke-width="1.4"');
  }
  if(e.dots)out+=`<circle cx="${num(x+13*s)}" cy="${num(y-(Math.round((y-top)/6)%2===0?5:0))}" r="2.2" fill="currentColor"/>`;
  return out;
}

function barGlyph(symbol,x,top) {
  const bottom=top+48;
  if(symbol==='repeatStart')return line(x,top,x,bottom,'stroke="currentColor" stroke-width="4"')+line(x+6,top,x+6,bottom,'stroke="currentColor" stroke-width="1.2"')+`<circle cx="${num(x+13)}" cy="${top+18}" r="2.5"/><circle cx="${num(x+13)}" cy="${top+30}" r="2.5"/>`;
  if(symbol==='repeatEnd')return line(x-6,top,x-6,bottom,'stroke="currentColor" stroke-width="1.2"')+line(x,top,x,bottom,'stroke="currentColor" stroke-width="4"')+`<circle cx="${num(x-14)}" cy="${top+18}" r="2.5"/><circle cx="${num(x-14)}" cy="${top+30}" r="2.5"/>`;
  return line(x-5,top,x-5,bottom,'stroke="currentColor" stroke-width="1.2"')+line(x+1,top,x+1,bottom,`stroke="currentColor" stroke-width="${symbol==='finalBar'?4:1.2}"`);
}

function symbolGlyph(score,e,events) {
  const {x,top}=position(score,e), symbol=e.symbol;
  if(['treble','bass'].includes(symbol))return clefGlyph(symbol,x,top,.82);
  if(['repeatStart','repeatEnd','doubleBar','finalBar'].includes(symbol))return barGlyph(symbol,symbol==='repeatStart'?start(score,e.measure):start(score,e.measure)+measureWidth(score,e.measure),top);
  if(symbol==='pedal')return `<text x="${num(x-8)}" y="${top+(score.compact?82:96)}" font-family="Georgia,serif" font-size="${score.compact?20:22}" font-style="italic">Ped.</text>`;
  if(symbol==='pedalUp')return `<g transform="translate(${num(x)},${top+(score.compact?75:89)})" stroke="currentColor" stroke-width="1.4">${[0,45,90,135].map(a=>`<path d="M-7 0H7" transform="rotate(${a})"/>`).join('')}<circle r="3" fill="#fffefb"/></g>`;
  if(symbol==='ottavaUp'||symbol==='ottavaDown'){
    const isUp=symbol==='ottavaUp', y=top+(isUp?-25:score.compact?70:76), end=Math.min(start(score,e.measure)+measureWidth(score,e.measure)-12,x+122);
    return `<text x="${num(x-4)}" y="${y+5}" font-size="18" font-family="Georgia,serif" font-style="italic">8${isUp?'va':'vb'}</text>`+line(x+25,y,end,y,'stroke="currentColor" stroke-dasharray="5 4"')+line(end,y,end,y+(isUp?8:-8),'stroke="currentColor"');
  }
  if(symbol==='tie'||symbol==='slur'){
    const source=events.find(n=>n.id===e.startId)||[...events].filter(n=>n.type==='note'&&n.staff===e.staff&&(n.measure<e.measure||(n.measure===e.measure&&n.beat<=e.beat))).sort(eventOrder).at(-1);
    const end=events.find(n=>n.id===e.endId);
    if(!source||!end)return `<path d="M${num(x-10)} ${top+67}q20 14 40 0" stroke="currentColor" stroke-width="1.5" fill="none" stroke-dasharray="4 3"/>`;
    return connection(score,source,end,symbol);
  }
  return '';
}

function connection(score,source,target,kind) {
  const a=position(score,source),b=position(score,target), offset=kind==='tie'?12:20;
  const curve=(x1,y1,x2,y2)=>{
    const span=x2-x1,depth=kind==='tie'?Math.min(18,Math.max(10,span*.16)):Math.min(36,Math.max(22,span*.22));
    return `<path d="M${num(x1)} ${num(y1)}C${num(x1+span*.25)} ${num(y1+depth)} ${num(x2-span*.25)} ${num(y2+depth)} ${num(x2)} ${num(y2)}" fill="none" stroke="currentColor" stroke-width="${kind==='tie'?1.8:1.4}" stroke-linecap="round"/>`;
  };
  if(Math.floor(source.measure/4)===Math.floor(target.measure/4))return curve(a.x+5,a.y+offset,b.x-5,b.y+offset);
  return curve(a.x+5,a.y+offset,SCORE_LAYOUT.width-SCORE_LAYOUT.right,a.y+offset)+curve(SCORE_LAYOUT.left,b.y+offset,b.x-5,b.y+offset);
}

function textGlyph(score,e) {
  const {x,y,fontSize,dynamic}=textPlacement(score,e),text=String(e.text||'');
  return `<text x="${num(x)}" y="${num(y)}" font-family="${dynamic?'Georgia,serif':'system-ui,sans-serif'}" font-size="${fontSize}"${dynamic?' font-weight="bold" font-style="italic"':''}>${esc(text)}</text>`;
}

function tuplets(score,events) {
  let out='';
  for(let staff=0;staff<staffCount(score);staff++){
    let group=[];
    const finish=()=>{
      if(!group.length)return;
      const poses=group.map(e=>position(score,e)), x1=poses[0].x-7,x2=poses.at(-1).x+8;
      const y=score.compact?Math.min(poses[0].top-20,...poses.map(p=>p.y-18)):Math.min(...poses.map(p=>p.y),poses[0].top)-47;
      const mid=(x1+x2)/2;
      out+=`<g fill="${INK}" stroke="${INK}" stroke-width="1"><path d="M${num(x1)} ${num(y+6)}V${num(y)}H${num(mid-10)}M${num(mid+10)} ${num(y)}H${num(x2)}V${num(y+6)}" fill="none"/><text x="${num(mid)}" y="${num(y+5)}" text-anchor="middle" font-family="Georgia,serif" font-size="16" font-style="italic" stroke="none">${group[0].tuplet}</text></g>`;
      group=[];
    };
    for(const e of events.filter(e=>e.staff===staff&&['note','rest'].includes(e.type)).sort(eventOrder)){
      if(!(e.tuplet>1)||e.grace){finish();continue;}
      const prev=group.at(-1);
      if(prev&&(prev.measure!==e.measure||prev.tuplet!==e.tuplet||Math.abs(prev.beat+length(prev)-e.beat)>.001))finish();
      group.push(e);
      if(group.length===e.tuplet)finish();
    }
    finish();
  }
  return out;
}

/** SVG contains no external fonts, images, scripts, or remote references. */
export function renderScore(score,{selectedId,selectedIds,activeIds,zoom=1}={}) {
  // Index only the clef changes once per render, rather than re-sorting all notes.
  // This is a local view object and never modifies the persisted score.
  score={...score,[CLEF_INDEX]:clefIndex(score)};
  const events=score.events||[],sc=staffCount(score),systems=Math.ceil(count(score)/4);
  const selectedSet=new Set(selectedIds instanceof Set||Array.isArray(selectedIds)?selectedIds:[]);
  if(selectedId!==undefined&&selectedId!==null)selectedSet.add(selectedId);
  const activeSet=new Set(activeIds instanceof Set||Array.isArray(activeIds)?activeIds:[]);
  const occupied=new Set(events.filter(e=>['note','rest'].includes(e.type)).map(e=>`${e.staff}:${e.measure}`));
  const layout=getScoreLayout(score),height=layout.top+(systems-1)*systemHeight(score)+(sc-1)*layout.staffGap+layout.bottomPadding;
  const {map,beams}=beamLayout(score,events);
  let out=`<svg xmlns="http://www.w3.org/2000/svg" class="score-svg" width="${num(1100*zoom)}" height="${num(height*zoom)}" viewBox="0 0 1100 ${height}" role="img" aria-label="${esc(score.title)}，${sc} 行五线谱，${count(score)} 小节"><title>${esc(score.title)}</title><rect width="1100" height="${height}" fill="#fffefb"/><g fill="${INK}" stroke-linecap="round">`;
  out+=`<text x="550" y="${score.compact?30:55}" text-anchor="middle" font-size="${score.compact?22:27}" font-weight="600" font-family="system-ui,sans-serif">${esc(score.title||'未命名的旋律')}</text>`;
  if(score.subtitle)out+=`<text x="550" y="${score.compact?48:81}" text-anchor="middle" font-size="${score.compact?11:13}" fill="#7c8985" font-family="system-ui,sans-serif">${esc(score.subtitle)}</text>`;
  // The metronome marking is also drawn as vector note + text for full offline support.
  const tempoY=score.compact?65:121;
  out+=`<g fill="${INK}"><ellipse cx="116" cy="${tempoY-4}" rx="4.7" ry="3.3" transform="rotate(-22 116 ${tempoY-4})"/>${line(120,tempoY-4,120,tempoY-23,`stroke="${INK}" stroke-width="1.2"`)}<text x="130" y="${tempoY}" font-family="Georgia,serif" font-size="16">= ${esc(score.tempo||96)}</text></g>`;
  for(let system=0;system<systems;system++){
    const measureStart=system*4,columns=Math.min(4,count(score)-measureStart);
    const top=staffTop(score,0,measureStart), bottom=staffTop(score,sc-1,measureStart)+48;
    out+=`<text x="44" y="${top-18}" fill="${MUTE}" font-size="12" font-family="system-ui,sans-serif">${score.pickupBeats>0?(measureStart===0?'弱起':measureStart):measureStart+1}</text>`;
    if(sc===2)out+=`<path d="M34 ${top-3}C15 ${top+21} 39 ${top+54} 23 ${(top+bottom)/2}C39 ${bottom-54} 15 ${bottom-21} 34 ${bottom+3}" fill="none" stroke="${INK}" stroke-width="2.1"/>`;
    out+=line(44,top,44,bottom,`stroke="${INK}" stroke-width="1.1"`);
    for(let staff=0;staff<sc;staff++){
      const st=staffTop(score,staff,measureStart);
      for(let i=0;i<5;i++)out+=line(44,st+i*12,measureGeometry(score,measureStart+columns-1).right,st+i*12,'stroke="#89948f" stroke-width="0.85"');
      out+=`<g color="${INK}">${clefGlyph(clefAt(score,staff,measureStart,-.001),66,st)}</g>`;
      if(system===0)out+=`<text x="96" y="${st+20}" text-anchor="middle" font-family="Georgia,serif" font-size="23" font-weight="bold">${score.beats||4}</text><text x="96" y="${st+43}" text-anchor="middle" font-family="Georgia,serif" font-size="23" font-weight="bold">${score.beatUnit||4}</text>`;
      for(let col=0;col<columns;col++){
        const measure=measureStart+col,{left,right,width}=measureGeometry(score,measure);
        out+=`<rect class="measure-hit" data-staff="${staff}" data-measure="${measure}" data-measure-number="${score.pickupBeats>0?measure:measure+1}" x="${left}" y="${st-32}" width="${width}" height="112" fill="transparent"/>`;
        out+=line(right,st,right,st+48,`stroke="${INK}" stroke-width="${measure===count(score)-1?1.6:.9}"`);
        if(!occupied.has(`${staff}:${measure}`))out+=`<g color="#a2ada7">${restGlyph(1,left+width/2,st+24)}</g>`;
      }
    }
  }
  for(const e of events){
    if(e.staff<0||e.staff>=sc||e.measure<0||e.measure>=count(score))continue;
    const p=position(score,e),bounds=eventBounds(score,e),selected=selectedSet.has(e.id),active=activeSet.has(e.id),color=active?PLAYING:selected?ACCENT:INK;
    out+=`<g class="score-event${selected?' is-selected':''}${active?' is-active':''}" data-event-id="${esc(e.id)}" data-staff="${e.staff}" data-measure="${e.measure}" data-beat="${num(e.beat)}" color="${color}" fill="currentColor" role="button" tabindex="0" aria-label="${esc(e.type==='note'?'音符':e.type==='rest'?'休止符':e.type==='text'?e.text:e.symbol)}">`;
    if(selected||active)out+=`<rect x="${num(bounds.x-4)}" y="${num(bounds.y-4)}" width="${num(bounds.width+8)}" height="${num(bounds.height+8)}" rx="8" fill="${color}" opacity=".10" pointer-events="none"/>`;
    out+=`<rect class="event-hit" x="${num(bounds.x)}" y="${num(bounds.y)}" width="${num(bounds.width)}" height="${num(bounds.height)}" fill="transparent"/>`;
    if(e.type==='note')out+=noteGlyph(score,e,map.get(e.id));
    else if(e.type==='rest'){
      out+=restGlyph(e.duration,p.x,p.top+24);
      if(e.dots)out+=`<circle cx="${num(p.x+13)}" cy="${p.top+18}" r="2.2"/>`;
    }
    else if(e.type==='symbol')out+=symbolGlyph(score,e,events);
    else if(e.type==='text')out+=textGlyph(score,e);
    if(e.type==='note'&&e.endId){const target=events.find(n=>n.id===e.endId);if(target)out+=connection(score,e,target,e.linkType||e.connection||'tie');}
    out+='</g>';
  }
  for(const beam of beams){
    const {events:group,up,end}=beam,sgn=up?1:-1;
    const first=map.get(group[0].id),last=map.get(group.at(-1).id);
    out+=`<g fill="${INK}"><path d="M${num(first.x)} ${num(end)}H${num(last.x)}v${sgn*4.3}H${num(first.x)}Z"/>`;
    for(let level=2;level<=Math.max(...group.map(flags));level++){
      const y=end+sgn*(level-1)*7;
      for(let i=0;i<group.length;i++){
        if(flags(group[i])<level)continue;
        const current=map.get(group[i].id),next=group[i+1]&&map.get(group[i+1].id);
        if(next&&flags(group[i+1])>=level)out+=`<path d="M${num(current.x)} ${num(y)}H${num(next.x)}v${sgn*4}H${num(current.x)}Z"/>`;
        else if(!i||flags(group[i-1])<level){const partial=current.x+(i===group.length-1?-9:9);out+=`<path d="M${num(current.x)} ${num(y)}H${num(partial)}v${sgn*4}H${num(current.x)}Z"/>`;}
      }
    }
    out+='</g>';
  }
  out+=tuplets(score,events);
  return out+'</g></svg>';
}

/** Shared vector icons for the notation toolbar; all fit a 40×40 viewBox. */
export function toolGlyph(kind,value) {
  let inner='';
  if(kind==='note'){
    const s={staffCount:1,measureCount:1,beats:4,beatUnit:4,events:[]};
    const e={id:'icon',type:'note',staff:0,measure:0,beat:0,pitch:34,duration:Number(value)||4,dots:0};
    const p=position(s,e);
    inner=`<g transform="translate(20 29) scale(.72) translate(${-p.x} ${-p.y})">${noteGlyph(s,e)}</g>`;
  } else if(kind==='rest')inner=`<g transform="translate(20 20) scale(.78)">${restGlyph(Number(value)||4,0,0)}</g>`;
  else if(value==='treble')inner=clefGlyph('treble',20,-13,.4);
  else if(value==='bass')inner=clefGlyph('bass',20,2,.7);
  else if(['repeatStart','repeatEnd','doubleBar','finalBar'].includes(value))inner=`<g transform="translate(7 4) scale(.65)">${barGlyph(value,19,0)}</g>`;
  else if(value==='pedal')inner='<text x="20" y="28" text-anchor="middle" font-family="Georgia,serif" font-size="18" font-style="italic">Ped.</text>';
  else if(value==='pedalUp')inner='<g transform="translate(20 21)" stroke="currentColor" stroke-width="1.5"><path d="M-10 0H10M0-10V10M-7-7L7 7M-7 7L7-7"/><circle r="4" fill="none"/></g>';
  else if(value==='ottavaUp'||value==='ottavaDown')inner=`<text x="7" y="24" font-family="Georgia,serif" font-size="18" font-style="italic">${value==='ottavaUp'?'8va':'8vb'}</text><path d="M7 30H33V25" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="3 2"/>`;
  else if(value==='tie'||value==='slur')inner=`<path d="M5 15Q20 ${value==='tie'?30:38} 35 15" fill="none" stroke="currentColor" stroke-width="1.8"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40" class="tool-glyph" fill="currentColor" stroke-linecap="round" aria-hidden="true">${inner}</svg>`;
}
