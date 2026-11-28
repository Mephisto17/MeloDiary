export const SCHEMA_VERSION = 1;
export const uid = () => globalThis.crypto?.randomUUID?.() || `md-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;
export const DURATIONS = [1,2,4,8,16,32];
export const SYMBOLS = ['treble','bass','pedal','pedalUp','ottavaUp','ottavaDown','repeatStart','repeatEnd','doubleBar','finalBar','tie','slur'];
export const PIANO_TONES = ['studio','soft','bright'];
const EPSILON = 1e-6;
const MAX_MEASURES = 256;
const MAX_EVENTS = 12000;
export const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
export function createScore(title='未命名的旋律', options={}) {
  return {version:SCHEMA_VERSION,id:uid(),title:title.trim().slice(0,80)||'未命名的旋律',subtitle:'',tempo:96,beats:4,beatUnit:4,staffCount:2,measureCount:4,pickupBeats:0,pianoTone:'studio',events:[],createdAt:Date.now(),updatedAt:Date.now(),...options};
}
export const measureLength = score => score.beats * 4 / score.beatUnit;
// Beats use quarter-note units. A pickup changes only measure zero, on every staff.
export const measureCapacity = (score,measure) => measure===0 ? (score.pickupBeats||measureLength(score)) : measureLength(score);
export const measureStart = (score,measure) => measure===0 ? 0 : measureCapacity(score,0)+(measure-1)*measureLength(score);
export const eventLength = e => (e.type === 'note' || e.type === 'rest') && !e.grace ? (4/e.duration)*(e.dots?1.5:1)*(e.tuplet>1?(e.tuplet===3?2:e.tuplet===5?4:4)/e.tuplet:1) : 0;
export const pitchedName = pitch => `${['C','D','E','F','G','A','B'][((pitch%7)+7)%7]}${Math.floor(pitch/7)}`;
export function nextPosition(score,staff,measure) {
  const used = score.events.filter(e=>e.staff===staff&&e.measure===measure&&eventLength(e)>0);
  const beat = used.reduce((max,e)=>Math.max(max,e.beat+eventLength(e)),0);
  return {staff,measure,beat};
}
export function insertEvent(score, input) {
  const e = {id:uid(),type:'note',duration:4,dots:0,pitch:32,accidental:null,tuplet:1,grace:false,small:false,...input};
  const length = eventLength(e), nominalCapacity = measureLength(score);
  if(score.events.length>=MAX_EVENTS)return {error:'当前最多支持 12000 个乐谱元素。'};
  if(!Number.isInteger(e.staff)||e.staff<0||e.staff>=score.staffCount||!Number.isInteger(e.measure)||e.measure<0||!Number.isFinite(e.beat)||e.beat<0)return {error:'乐谱元素位置无效。'};
  if(!['note','rest','symbol','text'].includes(e.type))return {error:'乐谱元素类型无效。'};
  if(e.velocity!==undefined&&(!Number.isInteger(e.velocity)||e.velocity<1||e.velocity>127))return {error:'音符力度必须是 1 到 127 的整数。'};
  if(['note','rest'].includes(e.type)&&(!DURATIONS.includes(e.duration)||![0,1].includes(e.dots)||![1,3,5,6].includes(e.tuplet)||typeof e.grace!=='boolean'||typeof e.small!=='boolean'||!Number.isInteger(e.pitch)||e.pitch<7||e.pitch>56||![null,'sharp','flat','natural'].includes(e.accidental)))return {error:'音符数据无效。'};
  if(e.type==='symbol'&&!SYMBOLS.includes(e.symbol))return {error:'不支持的记谱符号。'};
  if(e.type==='text'&&(typeof e.text!=='string'||e.text.length>200))return {error:'文字内容无效或过长。'};
  if(length > nominalCapacity+EPSILON) return {error:'这个时值超过一小节，请选择更短的音符。'};
  if(length>0) {
    // Insert in time order; existing rhythmic events are never silently overwritten.
    // Every collision moves past an existing event, so at most events.length
    // collisions are possible. A fixed bound could silently create beat=4
    // in a full 4/4 measure once a score contained more than 1000 notes.
    let foundSpace=false;
    for(let attempt=0;attempt<=score.events.length;attempt++) {
      const capacity=measureCapacity(score,e.measure);
      if(e.beat>=capacity-EPSILON||e.beat+length>capacity+EPSILON){e.measure++;e.beat=0;}
      if(e.measure>=MAX_MEASURES)return {error:'当前最多支持 256 小节。'};
      const overlap=score.events.find(n=>n.staff===e.staff&&n.measure===e.measure&&eventLength(n)>0&&e.beat<n.beat+eventLength(n)-EPSILON&&e.beat+length>n.beat+EPSILON);
      if(!overlap){foundSpace=true;break;}
      e.beat=overlap.beat+eventLength(overlap);
    }
    if(!foundSpace)return {error:'无法找到可用拍位，请选择其他位置。'};
  } else if(e.beat>=measureCapacity(score,e.measure)-EPSILON) {
    // Grace notes and annotations occupy no rhythmic time, but still need a
    // valid position inside their measure for a reliable file round trip.
    e.measure++;e.beat=0;
  }
  if(e.measure>=MAX_MEASURES)return {error:'当前最多支持 256 小节。'};
  score.measureCount=Math.max(score.measureCount,e.measure+1);
  score.events.push(e);score.updatedAt=Date.now();
  return {event:e,cursor:{staff:e.staff,measure:e.measure,beat:e.beat+length}};
}
export function removeEvent(score,id) {
  score.events=score.events.filter(e=>e.id!==id).map(e=>{
    if(e.endId!==id)return e;
    const copy={...e};delete copy.endId;delete copy.linkType;return copy;
  });
  score.updatedAt=Date.now();
}
export function validateScore(raw) {
  if(!raw || typeof raw!=='object'||raw.version!==1)throw Error('文件格式不支持，请选择 MeloDiary 的 .melo.json 文件。');
  if(typeof raw.title!=='string'||raw.title.length>80||!Array.isArray(raw.events)||raw.events.length>MAX_EVENTS)throw Error('乐谱内容无效或过大。');
  for(const [key,min,max] of [['staffCount',1,6],['measureCount',1,256],['beats',1,12]]) {
    if(!Number.isInteger(raw[key])||raw[key]<min||raw[key]>max)throw Error('乐谱设置无效。');
  }
  if(![2,4,8].includes(raw.beatUnit)||!Number.isInteger(raw.tempo)||raw.tempo<20||raw.tempo>300)throw Error('拍号或速度无效。');
  if(raw.pickupBeats!==undefined&&(!Number.isFinite(raw.pickupBeats)||raw.pickupBeats<0||raw.pickupBeats>=measureLength(raw)||!Number.isInteger(raw.pickupBeats*8)))throw Error('弱起长度需为小于完整小节的正拍数，并以三十二分音符（0.125 拍）递增；0 表示无弱起。');
  if(raw.pianoTone!==undefined&&!PIANO_TONES.includes(raw.pianoTone))throw Error('钢琴音色无效。');
  if(raw.masterVolume!==undefined&&(!Number.isFinite(raw.masterVolume)||raw.masterVolume<0||raw.masterVolume>1))throw Error('总音量必须在 0 到 1 之间。');
  const byId=new Map(),voices=new Map();
  for(const e of raw.events) {
    if(!e||typeof e!=='object'||Array.isArray(e)||typeof e.id!=='string'||!e.id||byId.has(e.id))throw Error('乐谱元素编号无效。');byId.set(e.id,e);
    const capacity=measureCapacity(raw,e.measure);
    if(!['note','rest','symbol','text'].includes(e.type)||!Number.isInteger(e.staff)||e.staff<0||e.staff>=raw.staffCount||!Number.isInteger(e.measure)||e.measure<0||e.measure>=raw.measureCount||!Number.isFinite(e.beat)||e.beat<0||e.beat>=capacity)throw Error('乐谱元素位置无效。');
    if(e.velocity!==undefined&&(!Number.isInteger(e.velocity)||e.velocity<1||e.velocity>127))throw Error('音符力度必须是 1 到 127 的整数。');
    if(['note','rest'].includes(e.type)&&(!DURATIONS.includes(e.duration)||![0,1].includes(e.dots)||![1,3,5,6].includes(e.tuplet)||typeof e.grace!=='boolean'||typeof e.small!=='boolean'||!Number.isInteger(e.pitch)||e.pitch<7||e.pitch>56||![null,'sharp','flat','natural'].includes(e.accidental)||e.beat+eventLength(e)>capacity+EPSILON))throw Error('音符数据无效。');
    if(e.type==='symbol'&&!SYMBOLS.includes(e.symbol))throw Error('不支持的记谱符号。');
    if(e.type==='text'&&(typeof e.text!=='string'||e.text.length>200))throw Error('文字内容无效。');
    if(eventLength(e)>0){
      const key=`${e.staff}:${e.measure}`;
      if(!voices.has(key))voices.set(key,[]);
      voices.get(key).push(e);
    }
  }
  for(const events of voices.values()){
    events.sort((a,b)=>a.beat-b.beat);
    let end=0;
    for(const e of events){
      if(e.beat<end-EPSILON)throw Error('同一谱表中的音符或休止符时值重叠。');
      end=e.beat+eventLength(e);
    }
  }
  const time=e=>measureStart(raw,e.measure)+e.beat;
  for(const e of raw.events){
    if(e.endId===undefined&&e.linkType===undefined)continue;
    const end=byId.get(e.endId);
    if(!['tie','slur'].includes(e.linkType)||!end||e.type!=='note'||end.type!=='note'||e.staff!==end.staff||time(end)<=time(e)+EPSILON)throw Error('连线需要同一谱表中按时间先后排列的两个音符。');
    if(e.linkType==='tie'&&(e.pitch!==end.pitch||e.accidental!==end.accidental||Math.abs(time(end)-time(e)-eventLength(e))>EPSILON))throw Error('延音线需要连接相邻、同音高且同变音记号的音符。');
  }
  const validTimestamp=value=>Number.isFinite(value)&&value>=0&&value<=8.64e15;
  const now=Date.now();
  return {...raw,id:typeof raw.id==='string'&&raw.id?raw.id:uid(),title:raw.title.trim()||'未命名的旋律',subtitle:typeof raw.subtitle==='string'?raw.subtitle.slice(0,200):'',pickupBeats:raw.pickupBeats??0,pianoTone:raw.pianoTone??'studio',createdAt:validTimestamp(raw.createdAt)?raw.createdAt:now,updatedAt:validTimestamp(raw.updatedAt)?raw.updatedAt:now};
}
export function sampleScore() {
  const s=createScore('风经过窗台',{subtitle:'一个安静午后的旋律片段',tempo:84});
  const pitches=[32,34,36,35,34,32,31,32];
  pitches.forEach((pitch,i)=>insertEvent(s,{staff:0,measure:Math.floor(i/4),beat:i%4,pitch}));
  [21,24,20,23].forEach((pitch,i)=>insertEvent(s,{staff:1,measure:Math.floor(i/2),beat:(i%2)*2,pitch,duration:2}));
  insertEvent(s,{type:'text',staff:0,measure:0,beat:0,text:'mp'});
  insertEvent(s,{type:'symbol',staff:1,measure:0,beat:0,symbol:'pedal'});
  return s;
}
