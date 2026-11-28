import {createScore,uid,validateScore,sampleScore,insertEvent,removeEvent,eventLength,measureLength,measureCapacity,measureStart,pitchedName,clamp} from './model.mjs';
import {renderScore,hitTest,toolGlyph,notesInRect} from './score.mjs';
import {compilePlayback} from './playback.mjs';
import {PianoPlayer} from './piano.mjs';
import {installCanvasGestures,shouldSuppressCanvasClick} from './gestures.mjs';

// Keep the offline host usable on older, still-supported Android WebViews.
if(!globalThis.structuredClone)globalThis.structuredClone=value=>JSON.parse(JSON.stringify(value));
if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{value:function(index){return this[index<0?this.length+index:index];}});

const $=s=>document.querySelector(s);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={note:'M9 18V5l10-2v13 M9 8l10-2 M9 18c0 2-5 3-5 0s5-3 5 0 M19 16c0 2-5 3-5 0s5-3 5 0',plus:'M12 5v14 M5 12h14',folder:'M3 7h7l2 2h9l-2 11H3z M3 7V4h7l2 3h7v2',book:'M4 3h14v18H4z M7 3v18 M10 7h5 M10 11h5',back:'M15 5l-7 7 7 7',undo:'M8 5 3 10l5 5 M3 10h11a6 6 0 0 1 0 12',redo:'M16 5l5 5-5 5 M21 10H10a6 6 0 0 0 0 12',export:'M12 15V3 M7 8l5-5 5 5 M4 14v7h16v-7',settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',close:'M6 6l12 12 M18 6 6 18',check:'M5 12l4 4L19 6',info:'M12 11v6 M12 7v.1 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',select:'m5 3 14 10-7 1-3 7z',text:'M4 4h16 M12 4v16 M8 20h8',symbol:'M8 3c-5 2-5 8 0 10s5 8 0 10 M3 8h10 M3 17h10',more:'M5 12h.1 M12 12h.1 M19 12h.1',clock:'M12 7v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',lock:'M6 10h12v11H6z M8 10V6a4 4 0 0 1 8 0v4',trash:'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',pencil:'m4 16 12-12 4 4L8 20H4z M13 7l4 4',rotate:'M3 12a9 9 0 0 1 16-6 M19 2v5h-5 M21 12a9 9 0 0 1-16 6 M5 22v-5h5',staff:'M3 5h18 M3 9h18 M3 13h18 M3 17h18 M3 21h18',download:'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4'};
Object.assign(paths,{play:'m8 4 13 8-13 8z',stop:'M5 5h14v14H5z',region:'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M8 8h8v8H8z',speaker:'M4 9h4l5-5v16l-5-5H4z M17 8q6 4 0 8'});
const icon=(name)=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.note}"/></svg>`;
const brand=()=>`<div class="brand"><span class="brand-mark"><img src="./assets/brand/app-icon.png" alt="" width="37" height="37"></span><div><div class="brand-name">MeloDiary</div><div class="brand-sub">旋 律 手 记</div></div></div>`;
const button=(action,label,cls='secondary',i='',attrs='')=>`<button type="button" class="btn ${cls}" data-action="${action}" ${attrs}>${i?icon(i):''}${label}</button>`;
const ib=(action,label,i,disabled=false)=>`<button type="button" class="icon-btn" data-action="${action}" aria-label="${label}" title="${label}" ${disabled?'disabled':''}>${icon(i)}</button>`;
const STORAGE='melodiary.library.v1';
const DEVICE_SETTINGS='melodiary.device.v1';
let orientationPreference='auto';
try{const preference=JSON.parse(localStorage.getItem(DEVICE_SETTINGS)||'{}').orientation;if(['auto','portrait','landscape'].includes(preference))orientationPreference=preference;const nativePreference=window.AndroidBridge?.getOrientation?.();if(['auto','portrait','landscape'].includes(nativePreference))orientationPreference=nativePreference;}catch{}
function applyOrientation(preference){if(!['auto','portrait','landscape'].includes(preference))return;orientationPreference=preference;try{localStorage.setItem(DEVICE_SETTINGS,JSON.stringify({orientation:preference}));}catch{toast('方向偏好未能保存。');}window.AndroidBridge?.setOrientation?.(preference);}
let storageOK=true,library=[];
try{const data=JSON.parse(localStorage.getItem(STORAGE)||'[]');if(!Array.isArray(data))throw Error();library=data.map(s=>validateScore(s));}catch{storageOK=false;}
const state={screen:'home',score:null,tab:'notes',type:'note',duration:4,dots:0,tuplet:1,grace:false,small:false,accidental:null,symbol:null,text:'mp',selectedId:null,selectedIds:[],selectionMode:false,playing:false,audioLoading:false,audioLoad:{loaded:0,total:0},activeIds:[],playTime:0,cursor:{staff:0,measure:0,beat:0},zoom:1,history:[],future:[],pendingLink:null};
let suppressTransportRender=false;
const player=new PianoPlayer({onProgress:updatePlaybackProgress,onLoading:updateAudioLoading,onError:error=>toast('钢琴音色未能加载：'+error.message),onState:status=>{const playing=status==='playing';if(state.playing===playing)return;state.playing=playing;if(!playing){state.activeIds=[];state.playTime=0;}if(state.screen==='editor'&&!suppressTransportRender)renderEditor();}});
function transportLabel(){return state.audioLoading?'取消准备音色':state.playing?'停止播放':'播放整首乐谱';}
function loadLabel(){return state.audioLoad.total?`准备音色 ${state.audioLoad.loaded}/${state.audioLoad.total}`:'正在读取钢琴音色…';}
function updateAudioLoading({loading,loaded=0,total=0}){const changed=state.audioLoading!==loading;state.audioLoading=loading;state.audioLoad={loaded,total};if(changed&&state.screen==='editor'&&!suppressTransportRender)renderEditor();else document.querySelectorAll('[data-load-progress]').forEach(el=>el.textContent=loadLabel());}
let timelineCache=null,timelineScore=null,timelineStamp=0,timelineError=null;
function timeline({strict=false}={}){if(timelineScore!==state.score||timelineStamp!==state.score.updatedAt){try{timelineCache=compilePlayback(state.score);timelineError=null;}catch(error){timelineError=error;timelineCache={notes:[],duration:0,scoreDuration:0};}timelineScore=state.score;timelineStamp=state.score.updatedAt;}if(strict&&timelineError)throw timelineError;return timelineCache;}
function selectedNotes(){const ids=new Set(state.selectedIds.length?state.selectedIds:[state.selectedId]);return state.score?.events.filter(e=>e.type==='note'&&ids.has(e.id))||[];}
function effectiveVelocity(e){return e.velocity??timeline().notes.find(n=>n.eventIds.includes(e.id))?.velocity??80;}
function velocityInfo(){const notes=selectedNotes(),values=notes.map(effectiveVelocity);return {notes,value:values[0]??80,mixed:new Set(values).size>1,inherited:notes.length>0&&notes.every(e=>e.velocity===undefined)};}
function clockText(value){const seconds=Math.max(0,Math.floor(value||0));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;}
function updatePlaybackProgress({time,duration,activeIds=[]}){
  state.playTime=time;state.activeIds=activeIds;
  const active=new Set(activeIds);document.querySelectorAll('.score-page .score-event').forEach(el=>el.classList.toggle('is-playing',active.has(el.dataset.eventId)));
  document.querySelectorAll('[data-play-time]').forEach(el=>el.textContent=`${clockText(time)} / ${clockText(duration)}`);
  const current=$('.score-page .is-playing'),viewport=$('.score-viewport');if(current&&viewport){const r=current.getBoundingClientRect(),v=viewport.getBoundingClientRect();if(r.top<v.top+6||r.bottom>v.bottom-6)current.scrollIntoView({block:'nearest',inline:'nearest'});}
}
function stopPlayback(quiet=false){const wasActive=state.playing||state.audioLoading;suppressTransportRender=quiet;player.stop();suppressTransportRender=false;state.audioLoading=false;state.activeIds=[];state.playTime=0;if(quiet&&wasActive){document.querySelectorAll('[data-action="play"]').forEach(el=>{el.innerHTML=icon('play');el.setAttribute('aria-label','播放整首乐谱');el.setAttribute('title','播放整首乐谱');el.classList.remove('active');});document.querySelectorAll('.score-page .is-playing,.score-page .is-active').forEach(el=>el.classList.remove('is-playing','is-active'));}}
async function togglePlayback(){
  if(state.playing||state.audioLoading){stopPlayback();return;}
  try{const compiled=timeline({strict:true});if(!compiled.notes.length){toast('先在谱面上写几个音符，再开始播放。');return;}await player.play(compiled,{tone:state.score.pianoTone||'studio',volume:state.score.masterVolume??.8});}catch(error){if(error.name!=='AbortError')toast('播放未能开始：'+error.message);}
}
let toastTimer;
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3200);}
function save(){
  if(!state.score)return;
  state.score.updatedAt=Date.now();
  const at=library.findIndex(s=>s.id===state.score.id);
  if(at<0)library.unshift(structuredClone(state.score));else library[at]=structuredClone(state.score);
  try{localStorage.setItem(STORAGE,JSON.stringify(library));storageOK=true;}catch{storageOK=false;toast('本机存储空间不足，请导出乐谱备份。');}
}
function mutate(fn){stopPlayback(true);state.history.push(JSON.stringify(state.score));if(state.history.length>80)state.history.shift();state.future=[];fn();timelineScore=null;state.selectedIds=state.selectedIds.filter(id=>state.score.events.some(e=>e.id===id));save();renderEditor();}
function openScore(score){stopPlayback();state.score=structuredClone(score);const initialDuration=score.pickupBeats?[1,2,4,8,16,32].find(d=>4/d<=score.pickupBeats)||32:4;Object.assign(state,{screen:'editor',tab:'notes',type:'note',duration:initialDuration,dots:0,tuplet:1,grace:false,selectedId:null,selectedIds:[],selectionMode:false,history:[],future:[],pendingLink:null,cursor:{staff:0,measure:0,beat:0},zoom:1});save();render();}
const selected=()=>state.score?.events.find(e=>e.id===state.selectedId);
const viewScore=()=>({...state.score,compact:matchMedia('(max-height: 520px) and (orientation: landscape)').matches});
function barLabel(measure){return state.score.pickupBeats&&measure===0?'弱起小节':`第 ${measure+(state.score.pickupBeats?0:1)} 小节`;}
function paperBaseWidth(){const side=innerWidth>1050?208:0,padding=innerHeight<520&&innerWidth>innerHeight?32:innerWidth<=700&&innerHeight>innerWidth?28:44;return Math.max(650,innerWidth-side-padding);}
function paperWidth(){return Math.round(paperBaseWidth()*state.zoom);}
function paperMinHeight(){return Math.round(Math.max(220,($('.score-viewport')?.clientHeight??innerHeight-185)-28)*state.zoom);}
function applyCanvasZoom(zoom,anchor){
  zoom=clamp(zoom,.4,3.5);const page=$('.score-page'),viewport=$('.score-viewport');if(!page||!viewport)return;
  const svg=page.querySelector('svg'),old=svg.getBoundingClientRect(),v=viewport.getBoundingClientRect(),clientX=anchor?.clientX??(v.left+v.width/2),clientY=anchor?.clientY??(v.top+v.height/2),fx=(clientX-old.left)/old.width,fy=(clientY-old.top)/old.height;
  state.zoom=zoom;page.style.width=paperWidth()+'px';page.style.minHeight=paperMinHeight()+'px';const next=svg.getBoundingClientRect();viewport.scrollLeft+=next.left+fx*next.width-clientX;viewport.scrollTop+=next.top+fy*next.height-clientY;document.querySelectorAll('[data-zoom-label]').forEach(el=>el.textContent=Math.round(zoom*100)+'%');
}
const durationName=d=>({1:'全音符',2:'二分音符',4:'四分音符',8:'八分音符',16:'十六分音符',32:'三十二分音符'}[d]);
const symbolName=s=>({treble:'高音谱号',bass:'低音谱号',pedal:'踩下踏板',pedalUp:'释放踏板',ottavaUp:'高八度',ottavaDown:'低八度',repeatStart:'反复起点',repeatEnd:'反复终点',doubleBar:'双小节线',finalBar:'终止线',tie:'延音线',slur:'连音线'}[s]||s);
function noteGlyph(d=4,rest=false){
  if(rest){const p=d===1?'<path d="M7 19h25v2H7z M12 19v7h15v-7z"/>':d===2?'<path d="M7 24h25v2H7z M12 18v7h15v-7z"/>':d===4?'<path d="m21 6 5 8-8 5 6 8c-10-5-14 3-4 7-16-3-10-14-3-16l-3-5z"/>':`<path d="M24 9 16 34" fill="none" stroke="currentColor" stroke-width="2.3"/><circle cx="16" cy="13" r="4"/><path d="M16 16c6 3 8-2 8-7" fill="none" stroke="currentColor" stroke-width="2"/>${d>=16?'<circle cx="13" cy="21" r="3.5"/><path d="M13 24q7 2 8-7" fill="none" stroke="currentColor" stroke-width="2"/>':''}${d>=32?'<circle cx="10" cy="29" r="3"/>':''}`;return `<svg width="29" height="29" viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">${p}</svg>`;}
  return `<svg width="29" height="29" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="${d===1?20:16}" cy="28" rx="6.6" ry="4.4" transform="rotate(-20 ${d===1?20:16} 28)" fill="${d<=2?'none':'currentColor'}" stroke="currentColor" stroke-width="${d<=2?2.2:1}"/>${d!==1?'<path d="M22 27V5" fill="none" stroke="currentColor" stroke-width="1.6"/>':''}${d>=8?'<path d="M22 5q13 7 4 17 4-9-4-11z" fill="currentColor"/>':''}${d>=16?'<path d="M22 12q12 7 4 15 3-7-4-10z" fill="currentColor"/>':''}${d>=32?'<path d="M22 19q12 6 4 14 3-7-4-9z" fill="currentColor"/>':''}</svg>`;
}
function miniScore(score){if(score)return renderScore({...score,compact:true,measureCount:Math.min(score.measureCount,4),events:score.events.filter(e=>e.measure<4)}).replace(/viewBox="[^"]*"/,'viewBox="100 62 950 87"').replace(/ role="button"/g,'').replace(/ tabindex="0"/g,'').replace('role="img"','aria-hidden="true"');return `<svg viewBox="0 0 380 90" aria-hidden="true"><g stroke="#c0cbb6" stroke-width=".6">${[24,31,38,45,52].map(y=>`<path d="M5 ${y}h370"/>`).join('')}<path d="M108 24v28 M207 24v28 M305 24v28"/></g><g fill="#738765" stroke="#738765" stroke-width="1.4">${[55,85,130,160,182,232,265,330].map((x,i)=>`<ellipse cx="${x}" cy="${45-[0,1,3,2,1,0,-1,0][i]*3.5}" rx="4" ry="2.8" transform="rotate(-20 ${x} ${45-[0,1,3,2,1,0,-1,0][i]*3.5})"/><path d="M${x+3.5} ${45-[0,1,3,2,1,0,-1,0][i]*3.5}v-21"/>`).join('')}</g></svg>`;}
function renderHome(){
  const sorted=[...library].sort((a,b)=>b.updatedAt-a.updatedAt);
  $('#app').innerHTML=`<header class="topbar">${brand()}<div class="top-info"><span>给灵感一个停留的地方</span><span class="version">EARLY NOTES · 04</span>${ib('deviceSettings','显示设置','settings')}</div></header><main class="home-main"><section class="hero"><div><div class="eyebrow">A LITTLE MELODY, A LITTLE MEMORY</div><h1>留住每一个<br><em>一闪而过</em>的旋律。</h1><p class="hero-copy">从脑海中的第一个音符开始，<br>把日常的灵感，写成属于自己的乐谱。</p><div class="hero-actions">${button('new','新建乐谱','primary','plus')}${button('import','打开文件','secondary','folder')}</div></div><div class="sketch" aria-hidden="true"><div class="sketch-paper"><div class="sketch-meta"><span>MELODIARY / SKETCHBOOK</span><span>♩ = 84</span></div><div class="sketch-title">风经过窗台</div><div class="sketch-scribble">一个安静午后的旋律片段</div>${miniScore()}</div><div class="sketch-label">每一段旋律，都值得被记住。</div></div></section><section class="library"><div class="section-title"><h2>我的旋律 <span class="count">${library.length}</span></h2><button class="text-btn" data-action="import">${icon('folder')}导入乐谱</button></div>${!library.length?'<p class="library-empty">你的第一段旋律，从这里开始。也可以打开示例，试试记谱。</p>':''}<div class="project-list">${sorted.map(s=>`<article class="project-card"><button class="project-open" data-action="open" data-id="${escape(s.id)}" aria-label="打开 ${escape(s.title)}"><div class="mini-score">${miniScore(s)}</div><div class="project-body"><h3>${escape(s.title)}</h3><div class="project-meta"><span>${s.staffCount} 行谱表 · ${s.beats}/${s.beatUnit} 拍 · ${s.measureCount} 小节</span><span>${new Date(s.updatedAt).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}</span></div></div></button></article>`).join('')}<article class="project-card sample-card"><button class="project-open" data-action="sample"><div class="mini-score">${miniScore()}</div><div class="project-body"><h3>风经过窗台 <span class="sample-tag">示例</span></h3><div class="project-meta"><span>钢琴 · 4/4 拍</span><span>打开并试写</span></div></div></button></article><button class="new-card" data-action="new">${icon('plus')}<span>记录下一段灵感</span><small class="empty-copy">一张空白乐谱，无限种可能</small></button></div></section><footer class="home-footer"><span class="footer-note">${icon('lock')}灵感保存在这台设备，随时可以继续</span><button data-action="about">关于 MeloDiary · v0.4</button></footer></main>`;
  if(!storageOK)toast('本地记录无法读取，请先导出重要乐谱并检查存储。');
}
function tool(action,label,content,active=false,value=''){return `<button type="button" class="tool ${active?'active':''}" data-action="${action}" data-value="${value}" title="${label}" aria-label="${label}" aria-pressed="${active}">${content}</button>`;}
function group(content,label){return `<div class="tool-group">${content}<span class="group-caption">${label}</span></div>`;}
function playbackTools(){
  const v=velocityInfo();
  return group(`<button class="tool transport ${state.playing||state.audioLoading?'active':''}" data-action="play" title="${transportLabel()}" aria-label="${transportLabel()}">${icon(state.playing||state.audioLoading?'stop':'play')}</button><span class="play-clock" ${state.audioLoading?'data-load-progress':'data-play-time'}>${state.audioLoading?loadLabel():`${clockText(state.playTime)} / ${clockText(timeline().duration)}`}</span>`,'钢琴播放')+
    group(tool('selectRegion','框选 / 多选音符',icon('region'),state.selectionMode),'框选音符')+
    group(`<div class="velocity-editor"><label for="note-velocity">${v.notes.length?`已选 ${v.notes.length} 个音符${v.mixed?' · 混合力度':v.inherited?' · 随谱面力度':''}`:'先点选音符或拖动框选'}</label><div><input id="note-velocity" data-control="velocity" type="range" min="1" max="127" value="${v.value}" aria-label="所选音符力度" ${v.notes.length?'':'disabled'}><input class="velocity-number" data-control="velocity-number" type="number" min="1" max="127" step="1" value="${v.value}" aria-label="力度数值" ${v.notes.length?'':'disabled'}></div></div>`,'逐音力度 · MIDI 1–127')+
    group([['p',50],['mp',64],['mf',80],['f',96],['ff',112]].map(([label,n])=>`<button class="tool" data-action="velocityPreset" data-value="${n}" aria-label="设置力度 ${label}" title="${label} · ${n}" ${v.notes.length?'':'disabled'}><span class="text-symbol">${label}</span></button>`).join('')+`<button class="tool reset-velocity" data-action="resetVelocity" ${v.notes.length?'':'disabled'}>随谱面</button>`,'快速设置')+
    group(`<label class="tone-picker"><span>内置钢琴音色</span><select data-control="tone" aria-label="钢琴音色">${[['studio','原声钢琴'],['soft','柔和钢琴'],['bright','明亮钢琴']].map(([id,label])=>`<option value="${id}" ${(state.score.pianoTone||'studio')===id?'selected':''}>${label}</option>`).join('')}</select></label><button class="tool" data-action="audition" aria-label="试听所选音符" title="试听所选音符或中央 C">${icon('speaker')}</button>`,'音色 / 试听')+
    group(`<label class="volume-picker">总音量 <input type="range" min="0" max="100" value="${Math.round((state.score.masterVolume??.8)*100)}" data-control="volume" aria-label="总音量"></label>`,'总音量');
}
function renderTools(){
  if(state.tab==='playback')return playbackTools();
  if(state.tab==='notes')return group(tool('select','选择元素',icon('select'),state.type==='select'),'选择')+group([1,2,4,8,16,32].map(d=>tool('duration',durationName(d),noteGlyph(d),state.type==='note'&&state.duration===d,d)).join(''),'音符时值')+group([1,2,4,8,16,32].map(d=>tool('rest',durationName(d).replace('音符','休止符'),noteGlyph(d,true),state.type==='rest'&&state.duration===d,d)).join(''),'休止符')+group(tool('dot','附点','<b>·</b>',!!state.dots)+['sharp','flat','natural'].map((a,i)=>tool('accidental',['升号','降号','还原号'][i],['♯','♭','♮'][i],state.accidental===a,a)).join(''),'附点 / 变音')+group([3,5,6].map(n=>tool('tuplet',`${n} 连音`,`<span style="border-top:1px solid">${n}</span>`,state.tuplet===n,n)).join(''),'连音组')+group(tool('grace','倚音（不占拍）','<span style="font-style:italic">♪</span>',state.grace)+tool('small','小音符（保留时值）','<span style="font-size:13px">♩</span>',state.small),'装饰音');
  if(state.tab==='symbols')return group(['treble','bass'].map(s=>tool('symbol',symbolName(s),toolGlyph('symbol',s),state.symbol===s&&state.type==='symbol',s)).join(''),'谱号')+group(['pedal','pedalUp'].map(s=>tool('symbol',symbolName(s),toolGlyph('symbol',s),state.symbol===s&&state.type==='symbol',s)).join(''),'踏板')+group(['ottavaUp','ottavaDown'].map(s=>tool('symbol',symbolName(s),toolGlyph('symbol',s),state.symbol===s&&state.type==='symbol',s)).join(''),'八度记号')+group(['repeatStart','repeatEnd','doubleBar','finalBar'].map(s=>tool('symbol',symbolName(s),toolGlyph('symbol',s),state.symbol===s&&state.type==='symbol',s)).join(''),'小节线')+group(['tie','slur'].map((s,i)=>tool('link',symbolName(s),`<svg width="30" height="24" viewBox="0 0 40 24"><path d="M3 8Q20 ${i?30:22} 37 8" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><span class="small-label">${i?'连音线':'延音线'}</span>`,state.pendingLink?.kind===s,s)).join(''),'连接两个音符');
  return group(['pp','p','mp','mf','f','ff','fff'].map(t=>tool('dynamic',`力度 ${t}`,`<span class="text-symbol">${t}</span>`,state.type==='text'&&state.text===t,t)).join(''),'力度')+group(tool('tempo','节拍器速度',`<span style="font:16px Georgia">♩ = ${state.score.tempo}</span>`),'速度')+group(tool('customText','自定义文字',icon('text')+'<span class="small-label">文字</span>'),'表情 / 自定义文字');
}
function statusText(){if(state.audioLoading)return loadLabel()+' · 音色随应用离线提供';if(state.playing)return '正在播放 · 踏板按谱面标记延音';if(state.pendingLink)return state.pendingLink.start?'再点一个音符，完成连线':'先点起点音符，再点终点音符';if(state.selectionMode)return `拖动框选一片音符，或逐个点选；到「播放」栏调力度`;if(state.type==='select')return '点选已有元素；可在属性中升降音高或删除';if(state.type==='symbol')return `轻点谱表，放置${symbolName(state.symbol)}`;if(state.type==='text')return `轻点谱表，放置「${state.text}」`;return `选好时值，轻点谱线输入${state.type==='rest'?'休止符':'音符'}；点已有元素可选中`;}
function renderEditor(){
  const s=state.score,e=selected();
  const scroll=$('.score-viewport');const position=scroll?{left:scroll.scrollLeft,top:scroll.scrollTop}:null;
  $('#app').innerHTML=`<div class="edit-shell"><header class="editor-header"><button class="icon-btn back-btn" data-action="home" aria-label="返回我的旋律" title="返回我的旋律">${icon('back')}</button><span class="editor-brand">MeloDiary</span><div class="document-heading"><span class="doc-divider"></span><button class="doc-title" data-action="rename" title="修改乐谱名称">${escape(s.title)}</button><span class="save-state ${storageOK?'':'save-error'}">${storageOK?'✓ 已保存到本机':'保存失败，请导出'}</span></div><div class="header-actions">${ib('undo','撤销','undo',!state.history.length)}${ib('redo','重做','redo',!state.future.length)}<button class="btn primary header-play" data-action="play" aria-label="${transportLabel()}">${icon(state.playing||state.audioLoading?'stop':'play')}</button><span class="spacer"></span><button class="btn secondary" data-action="export" title="导出备份文件">${icon('export')}<span class="export-label">导出乐谱</span></button>${ib('settings','乐谱设置','settings')}<button class="icon-btn mobile-inspector" data-action="inspector" title="元素属性" aria-label="元素属性">${icon('info')}</button></div></header><nav class="ribbon" aria-label="记谱工具"><div class="tab-row" role="tablist">${[['notes','音符','note'],['symbols','符号','symbol'],['text','文字','text'],['playback','播放','play']].map(([id,label,i])=>`<button role="tab" class="tab ${state.tab===id?'active':''}" aria-selected="${state.tab===id}" data-action="tab" data-value="${id}">${icon(i)}${label}</button>`).join('')}<button class="icon-btn selection-toggle ${state.selectionMode?'active':''}" data-action="selectRegion" aria-label="框选 / 多选音符" aria-pressed="${state.selectionMode}" title="框选 / 多选音符">${icon('region')}</button><span class="tab-help">${icon('pencil')} 写下此刻的旋律</span></div><div class="tool-row">${renderTools()}</div></nav><div class="work-area"><main class="score-viewport"><div class="score-breadcrumb"><span class="paper-tag">PIANO SKETCH / ${String(s.measureCount).padStart(2,'0')} MEASURES</span><span>${s.staffCount} 行谱表 · ${s.beats}/${s.beatUnit} 拍</span></div><div class="score-page ${state.selectionMode?'selection-mode':''}" style="width:${paperWidth()}px;min-height:${paperMinHeight()}px">${renderScore(viewScore(),{selectedId:state.selectedId,selectedIds:state.selectedIds,activeIds:state.activeIds,zoom:state.zoom})}</div><div class="score-footer"><button data-action="addMeasure">${icon('plus')}添加小节</button></div></main><aside class="inspector" aria-label="元素属性">${inspectorContent()}</aside></div><footer class="statusbar"><div class="status-left"><span>${e?`已选择 ${state.selectedIds.length>1?state.selectedIds.length+' 个音符':'·'} ${e.type==='note'?pitchedName(e.pitch):e.type==='rest'?'休止符':e.type==='text'?escape(e.text):symbolName(e.symbol)}`:`谱表 ${state.cursor.staff+1} · ${barLabel(state.cursor.measure)}`}</span><span>${statusText()}</span></div><div class="status-right"><button data-action="help" title="记谱帮助" aria-label="记谱帮助">?</button><div class="zoom-control"><button data-action="zoomOut" aria-label="缩小">−</button><span data-zoom-label>${Math.round(state.zoom*100)}%</span><button data-action="zoomIn" aria-label="放大">+</button></div></div></footer></div>`;
  if(position){$('.score-viewport').scrollLeft=position.left;$('.score-viewport').scrollTop=position.top;}
  $('.score-page').addEventListener('click',scoreClick);
  installSelectionGestures();
}
function inspectorContent(){if(state.selectedIds.length>1){const v=velocityInfo();return `<div class="inspector-heading">${icon('region')}已选 ${v.notes.length} 个音符</div><p class="inspector-subtitle">可以统一设置力度，或批量删除。</p><div class="preview-note"><strong>${v.mixed?'混合力度':v.value}</strong><small>${v.inherited?'跟随谱面力度标记':'MIDI 力度'}</small></div>${button('tab','打开播放栏','secondary','speaker','data-value="playback"')}<button class="remove-selection" data-action="delete">删除所选音符</button><div class="hint-card">拖动框选可选择一片音符。逐个点按可添加或移出选择；Shift + 框选可叠加区域。</div>`;}const e=selected();return `<div class="inspector-heading">${icon('settings')}${e?'元素属性':'落笔设置'}</div><p class="inspector-subtitle">${e?'当前选中的乐谱元素':'选择工具，然后轻点谱线'}</p><div class="preview-note">${e?.type==='text'?`<span class="text-symbol">${escape(e.text)}</span>`:e?.type==='symbol'?`<span style="font-size:18px">${symbolName(e.symbol)}</span>`:noteGlyph(e?.duration||state.duration,e?.type==='rest'||!e&&state.type==='rest')}<small>${e?.type==='note'?pitchedName(e.pitch):e?.type==='rest'?'休止符':e?'已选择':durationName(state.duration)}</small></div><div class="prop-row"><span>时值</span><strong>${e&&['symbol','text'].includes(e.type)?'—':durationName(e?.duration||state.duration).replace('音符','')}${(e?.dots??state.dots)?' · 附点':''}</strong></div><div class="prop-row"><span>连音</span><strong>${(e?.tuplet??state.tuplet)>1?(e?.tuplet??state.tuplet)+' 连音':'普通时值'}</strong></div><div class="prop-row"><span>输入位置</span><strong>${barLabel(e?.measure??state.cursor.measure)}</strong></div>${e?.type==='note'?`<div class="prop-divider"></div><div class="prop-row"><span>音高</span><strong>${pitchedName(e.pitch)}${e.accidental?{sharp:' ♯',flat:' ♭',natural:' ♮'}[e.accidental]:''}</strong></div><div class="pitch-controls"><button data-action="pitchDown" aria-label="降低一个音级">− 降音</button><button data-action="pitchUp" aria-label="升高一个音级">+ 升音</button></div><button class="remove-selection" data-action="applyNote">应用当前落笔设置</button>`:''}${e?.type==='text'?button('editText','修改文字','secondary','pencil'):''}${e?`<button class="remove-selection" data-action="delete">${icon('trash')}删除所选元素</button>`:''}<div class="hint-card"><div class="hint-label">${icon('info')}记谱小提示</div>${state.pendingLink?'延音线连接相邻的同音高音符。连音线可连接一段乐句。':e?'使用上方撤销按钮，可以恢复刚才的修改。':'音高由点按的线或间决定。已有时值冲突时，会顺延输入；超出当前小节自动换小节。'}</div>`;}
function render(){if(state.screen==='home')renderHome();else renderEditor();}
function setNoteSelection(ids){state.selectedIds=[...new Set(ids)];state.selectedId=state.selectedIds[0]||null;}
function installSelectionGestures(){
  installCanvasGestures({viewport:$('.score-viewport'),page:$('.score-page'),getScore:viewScore,getZoom:()=>state.zoom,setZoom:applyCanvasZoom,isSelectionEnabled:()=>state.selectionMode&&!state.pendingLink,getSelectedIds:()=>state.selectedIds,
    onSelection:ids=>{setNoteSelection(ids);renderEditor();toast(ids.length?'已选择 '+ids.length+' 个音符，可在「播放」栏调力度。':'框内没有音符。');},onTap:scoreClick});
}
function scoreClick(event){
  if(shouldSuppressCanvasClick(event))return;
  const node=event.target.closest('[data-event-id]');
  if(node){
    const id=node.dataset.eventId,e=state.score.events.find(n=>n.id===id);
    if(state.pendingLink){
      if(e.type!=='note'){toast('请选择音符作为连线端点。');return;}
      if(!state.pendingLink.start){state.pendingLink.start=id;state.selectedId=id;renderEditor();return;}
      const first=state.score.events.find(n=>n.id===state.pendingLink.start),kind=state.pendingLink.kind;
      if(first.id===id){toast('请选择另一个音符。');return;}
      const time=n=>measureStart(state.score,n.measure)+n.beat;
      if(e.staff!==first.staff||time(e)<=time(first)){toast('终点需要在同一谱表，并位于起点之后。');return;}
      if(kind==='tie'&&(e.pitch!==first.pitch||e.accidental!==first.accidental||Math.abs(time(e)-time(first)-eventLength(first))>1e-5)){toast('延音线需要连接相邻、同音高的两个音符。');return;}
      mutate(()=>{first.endId=id;first.linkType=kind;state.pendingLink=null;state.selectedId=first.id;});toast('已添加'+symbolName(kind));return;
    }
    if(state.selectionMode&&e.type==='note'){const ids=new Set(state.selectedIds);if(ids.has(id))ids.delete(id);else ids.add(id);setNoteSelection([...ids]);}
    else{state.selectedId=id;state.selectedIds=e.type==='note'?[id]:[];}
    state.cursor={staff:e.staff,measure:e.measure,beat:e.beat+eventLength(e)};renderEditor();return;
  }
  if(state.pendingLink){toast('请点选谱面中的音符。');return;}
  const svg=$('.score-page>svg'),rect=svg.getBoundingClientRect(),vb=svg.viewBox.baseVal;
  const hit=hitTest(viewScore(),(event.clientX-rect.left)*vb.width/rect.width,(event.clientY-rect.top)*vb.height/rect.height);
  if(!hit)return;
  state.selectedId=null;state.selectedIds=[];
  if(state.type==='select'||state.selectionMode){state.cursor=hit;renderEditor();return;}
  let input={...hit,type:state.type,duration:state.duration,dots:state.dots,tuplet:state.tuplet,grace:state.grace,small:state.small,accidental:state.accidental};
  if(state.type==='symbol')input.symbol=state.symbol;
  if(state.type==='text')input.text=state.text;
  // Consecutive entries follow the cursor on the same staff, allowing triplets to retain exact timing.
  if(['note','rest'].includes(state.type)&&state.cursor.staff===hit.staff&&state.cursor.measure===hit.measure&&state.cursor.beat>0&&Math.abs(hit.beat-state.cursor.beat)<.6)input.beat=state.cursor.beat;
  const trial=structuredClone(state.score);const result=insertEvent(trial,input);
  if(result.error){toast(result.error);return;}
  mutate(()=>{state.score=trial;state.cursor=result.cursor;});
}
function showDialog(title,body,formId='',confirm='确定',description=''){
  $('#modal').innerHTML=`${formId?`<form id="${formId}">`:''}<div class="modal-head"><h2>${title}</h2>${ib('closeModal','关闭','close')}</div>${description?`<p class="modal-desc">${description}</p>`:''}${body}${formId?`<div class="modal-actions">${button('closeModal','取消','secondary')}<button type="submit" class="btn primary">${confirm}</button></div></form>`:''}`;
  if(!$('#modal').open)$('#modal').showModal();
}
function formField(label,name,value='',type='text',attrs=''){return `<label class="form-field">${label}<input name="${name}" type="${type}" value="${escape(value)}" ${attrs}></label>`;}
const staffSelect=(value=2)=>`<label class="form-field">谱表数量<select name="staffCount">${[1,2,3,4,5,6].map(n=>`<option value="${n}" ${n===value?'selected':''}>${n} 行${n===2?' · 钢琴大谱表':''}</option>`).join('')}</select></label>`;
const PICKUP_CHOICES=[[.125,'三十二分音符 · 1/8 拍'],[.25,'十六分音符 · 1/4 拍'],[.5,'八分音符 · 半拍'],[.75,'附点八分音符 · 3/4 拍'],[1,'四分音符 · 1 拍'],[1.5,'附点四分音符 · 1.5 拍'],[2,'二分音符 · 2 拍'],[3,'附点二分音符 · 3 拍']];
function pickupOptions(capacity=4,value='.5'){return PICKUP_CHOICES.filter(([v])=>v<capacity).map(([v,label])=>`<option value="${v}" ${v===+value?'selected':''}>${label}</option>`).join('')+'<option value="custom">自定义时值</option>';}
function newDialog(){
  showDialog('新的旋律',formField('乐谱名称','title','','text','maxlength="80" placeholder="给这段旋律起个名字" autofocus')+`<div class="form-grid">${staffSelect()}<label class="form-field">拍号<select name="meter"><option value="4/4">4/4 · 四四拍</option><option value="3/4">3/4 · 四三拍</option><option value="2/4">2/4 · 四二拍</option><option value="6/8">6/8 · 八六拍</option></select></label></div><div class="pickup-section"><label class="check-field"><input type="checkbox" name="pickupEnabled">使用弱起小节</label><label class="form-field">弱起时值（首小节实际长度）<select name="pickupDuration" disabled>${pickupOptions()}</select></label><label class="form-field pickup-custom" hidden>自定义时长 · 四分音符为 1 拍<input type="number" name="pickupCustom" min="0.125" max="3.875" step="0.125" value="0.5" disabled required></label><p class="modal-footnote">弱起小节比一个完整小节短，后续仍按所选拍号继续。</p></div>`,'new-form','开始记谱','为此刻的灵感，留下一张空白乐谱。');
}
function syncPickupFields(){const form=$('#new-form');if(!form)return;const enabled=form.elements.pickupEnabled.checked,[beats,unit]=form.elements.meter.value.split('/').map(Number),capacity=beats*4/unit,select=form.elements.pickupDuration,current=select.value;select.innerHTML=pickupOptions(capacity,current);if(current==='custom')select.value='custom';else if(![...select.options].some(o=>o.value===current))select.value='0.5';select.disabled=!enabled;const custom=form.elements.pickupCustom;custom.max=String(capacity-.125);custom.disabled=!enabled||select.value!=='custom';form.querySelector('.pickup-custom').hidden=!enabled||select.value!=='custom';}
function orientationField(){return `<label class="form-field">屏幕方向<select name="orientation" aria-label="屏幕方向"><option value="auto" ${orientationPreference==='auto'?'selected':''}>自动 · 跟随手机方向</option><option value="portrait" ${orientationPreference==='portrait'?'selected':''}>固定竖屏</option><option value="landscape" ${orientationPreference==='landscape'?'selected':''}>固定横屏</option></select></label>${window.AndroidBridge?'':'<p class="modal-footnote">网页预览会保留选择；屏幕方向锁定在安卓应用中生效。</p>'}`;}
function deviceSettingsDialog(){showDialog('显示设置',orientationField(),'device-form','保存','跟随手机方向，或选择适合自己的编辑方向。');}
function settingsDialog(){const s=state.score;showDialog('乐谱与显示设置',`<div class="form-grid">${staffSelect(s.staffCount)}${formField('速度 · BPM','tempo',s.tempo,'number','min="20" max="300" required')}</div>`+formField('乐谱副标题','subtitle',s.subtitle,'text','maxlength="200" placeholder="写一句关于这段旋律的话"')+orientationField()+`<p class="modal-footnote">当前拍号为 ${s.beats}/${s.beatUnit}${s.pickupBeats?'，含 '+s.pickupBeats+' 拍弱起小节':''}。减少谱表会移除对应内容，可用撤销恢复。</p>`,'settings-form','保存设置','调整谱表、作品信息和屏幕方向。');}
function textDialog(edit=false){const e=selected();showDialog(edit?'修改文字':'自定义文字',formField('文字内容','text',edit?e.text:'','text','maxlength="200" required autofocus placeholder="例如：轻柔地、渐慢、dolce…"'),'text-form',edit?'保存文字':'用于落笔',edit?'修改选中的文字。':'确认后，点按谱表放置这段文字。');$('#text-form').dataset.edit=edit?'true':'false';}
function exportScore(){
  const name=(state.score.title.replace(/[\\/:*?"<>|]/g,'_')||'旋律')+'.melo.json';const data=JSON.stringify(state.score,null,2);
  if(window.AndroidBridge?.saveFile){window.AndroidBridge.saveFile(name,data);return;}
  const blob=new Blob([data],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);toast('已导出乐谱文件。');
}
function changePitch(delta){const e=selected();if(e?.type!=='note')return;mutate(()=>{e.pitch=clamp(e.pitch+delta,7,56);clearInvalidTies();});}
function clearInvalidTies(){for(const e of state.score.events){if(e.endId){const end=state.score.events.find(n=>n.id===e.endId),time=n=>measureStart(state.score,n.measure)+n.beat;if(!end||e.linkType==='tie'&&(e.pitch!==end.pitch||e.accidental!==end.accidental||Math.abs(time(end)-time(e)-eventLength(e))>1e-5)){delete e.endId;delete e.linkType;}}}}
function applyVelocity(value){const notes=selectedNotes();if(!notes.length){toast('先点选音符或拖动框选音符。');return;}if(!Number.isInteger(value)||value<1||value>127){toast('力度需要是 1–127 的整数。');renderEditor();return;}mutate(()=>notes.forEach(e=>e.velocity=value));}
const actions={
  deviceSettings:deviceSettingsDialog,
  play:togglePlayback,
  audition:async()=>{try{const v=velocityInfo(),first=v.notes[0],note=first&&timeline().notes.find(n=>n.eventIds.includes(first.id));await player.audition({midi:note?.midi??60,velocity:v.value,tone:state.score.pianoTone||'studio'});}catch(error){toast('试听未能开始：'+error.message);}},
  selectRegion:()=>{state.selectionMode=!state.selectionMode;state.type=state.selectionMode?'select':'note';state.pendingLink=null;renderEditor();},
  selectAllNotes:()=>{state.selectionMode=true;state.type='select';setNoteSelection(state.score.events.filter(e=>e.type==='note').map(e=>e.id));renderEditor();},
  velocityPreset:el=>applyVelocity(+el.dataset.value),
  resetVelocity:()=>{const notes=selectedNotes();if(!notes.length)return;mutate(()=>notes.forEach(e=>delete e.velocity));toast('所选音符已恢复跟随谱面力度。');},
  new:newDialog,import:()=>{$('#file-input').value='';$('#file-input').click();},open:el=>{const s=library.find(s=>s.id===el.dataset.id);if(s)openScore(s);},sample:()=>openScore(sampleScore()),
  home:()=>{stopPlayback();save();state.screen='home';state.selectedId=null;state.selectedIds=[];state.pendingLink=null;render();},closeModal:()=>$('#modal').close(),
  rename:()=>showDialog('乐谱名称',formField('名称','title',state.score.title,'text','maxlength="80" required autofocus'),'rename-form','保存'),
  settings:settingsDialog,export:exportScore,
  undo:()=>{if(!state.history.length)return;stopPlayback();state.future.push(JSON.stringify(state.score));state.score=JSON.parse(state.history.pop());state.selectedId=null;state.selectedIds=[];state.pendingLink=null;save();renderEditor();},
  redo:()=>{if(!state.future.length)return;stopPlayback();state.history.push(JSON.stringify(state.score));state.score=JSON.parse(state.future.pop());state.selectedId=null;state.selectedIds=[];state.pendingLink=null;save();renderEditor();},
  tab:el=>{state.tab=el.dataset.value;state.pendingLink=null;if(state.tab==='playback'){state.type='select';state.selectionMode=true;}renderEditor();},
  select:()=>{state.type='select';state.selectionMode=true;state.pendingLink=null;renderEditor();},
  duration:el=>{state.type='note';state.selectionMode=false;state.duration=+el.dataset.value;state.pendingLink=null;renderEditor();},
  rest:el=>{state.type='rest';state.selectionMode=false;state.duration=+el.dataset.value;state.grace=false;state.pendingLink=null;renderEditor();},
  dot:()=>{state.dots=state.dots?0:1;renderEditor();},
  accidental:el=>{state.accidental=state.accidental===el.dataset.value?null:el.dataset.value;renderEditor();},
  tuplet:el=>{state.tuplet=state.tuplet===+el.dataset.value?1:+el.dataset.value;renderEditor();},
  grace:()=>{state.grace=!state.grace;state.type='note';state.selectionMode=false;renderEditor();},small:()=>{state.small=!state.small;renderEditor();},
  symbol:el=>{state.type='symbol';state.selectionMode=false;state.symbol=el.dataset.value;state.pendingLink=null;renderEditor();},
  link:el=>{state.type='select';state.selectionMode=false;state.pendingLink={kind:el.dataset.value,start:selected()?.type==='note'?state.selectedId:null};renderEditor();toast(statusText());},
  dynamic:el=>{state.type='text';state.selectionMode=false;state.text=el.dataset.value;state.pendingLink=null;renderEditor();},
  tempo:()=>showDialog('节拍器速度',formField('四分音符每分钟拍数 · BPM','tempo',state.score.tempo,'number','min="20" max="300" required autofocus'),'tempo-form','保存','速度记号显示在谱面上方。'),
  customText:()=>textDialog(),editText:()=>textDialog(true),
  delete:()=>{if(!state.selectedId&&!state.selectedIds.length)return;mutate(()=>{const ids=new Set(state.selectedIds.length?state.selectedIds:[state.selectedId]);state.score.events=state.score.events.filter(e=>!ids.has(e.id)).map(e=>{if(!ids.has(e.endId))return e;const kept={...e};delete kept.endId;delete kept.linkType;return kept;});state.selectedId=null;state.selectedIds=[];state.pendingLink=null;});},
  pitchUp:()=>changePitch(1),pitchDown:()=>changePitch(-1),
  applyNote:()=>{const e=selected();if(!e||!['note','rest'].includes(e.type))return;const updated={...e,duration:state.duration,dots:state.dots,tuplet:state.tuplet,grace:e.type==='note'&&state.grace,small:state.small,accidental:state.accidental};const len=eventLength(updated);if(e.beat+len>measureCapacity(state.score,e.measure)+1e-6||state.score.events.some(n=>n.id!==e.id&&n.staff===e.staff&&n.measure===e.measure&&eventLength(n)>0&&e.beat<n.beat+eventLength(n)-1e-6&&e.beat+len>n.beat+1e-6)){toast('更改后的时值与其他音符冲突，或超出小节。');return;}mutate(()=>{Object.assign(e,updated);delete e.endId;delete e.linkType;clearInvalidTies();});toast('已更新所选音符。');},
  zoomIn:()=>applyCanvasZoom(state.zoom+.1),zoomOut:()=>applyCanvasZoom(state.zoom-.1),
  addMeasure:()=>{if(state.score.measureCount>=256){toast('当前最多支持 256 小节。');return;}mutate(()=>state.score.measureCount++);},
  inspector:()=>showDialog('元素属性',inspectorContent()),
  help:()=>showDialog('开始写下旋律',`<div class="about-body"><p>① 选择音符或休止符时值，再点按五线谱。点按的线与间决定音高，横向位置决定拍位。</p><p>② 冲突的时值会顺延输入，超出小节自动进入下一小节。三连音、五连音、六连音会按比例缩短时值。</p><p>③ 点选已有音符，在属性面板中升降音高、应用落笔设置或删除。延音线连接相邻的同音高音符；连音线连接一段乐句。</p><p>④ 自动保存只保留在当前设备。用「导出乐谱」备份，再从首页「打开文件」恢复。</p></div>${button('closeModal','知道了','primary')}`),
  about:()=>showDialog('MeloDiary · 旋律手记',`<div class="about-body"><p>给每一个一闪而过的旋律，一个可以停留的地方。</p><p>v0.4 · 离线记谱初版<br>当前支持基础五线谱、记谱符号与本地文件。内置 Salamander Grand Piano 真实钢琴采样，并提供柔和与明亮预设；在播放栏中调整所选音符的力度。账号与社区功能将在之后加入。</p><p>钢琴采样：Salamander Grand Piano，Alexander Holm，CC BY 3.0。为手机使用进行了选层、下混与压缩，署名、来源与许可随应用保留。<br>本地自动保存属于这台设备；卸载应用或清除数据前，请先导出乐谱备份。</p></div>${button('closeModal','继续记录','primary')}`)
};
document.addEventListener('click',event=>{const el=event.target.closest('[data-action]');if(el&&!el.disabled){const action=actions[el.dataset.action];if(action){if($('#modal').open&&!['closeModal','new'].includes(el.dataset.action)&&!el.closest('form'))$('#modal').close();action(el);}}});
$('#modal').addEventListener('click',event=>{if(event.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('#modal').close();}});
document.addEventListener('submit',event=>{
  event.preventDefault();const form=event.target,data=new FormData(form);
  if(!form.checkValidity()){form.reportValidity();return;}
  if(form.id==='new-form'){const [beats,beatUnit]=data.get('meter').split('/').map(Number),pickupBeats=data.has('pickupEnabled')?Number(data.get('pickupDuration')==='custom'?data.get('pickupCustom'):data.get('pickupDuration')):0;openScore(createScore(data.get('title'),{staffCount:+data.get('staffCount'),beats,beatUnit,pickupBeats}));}
  if(form.id==='rename-form')mutate(()=>state.score.title=String(data.get('title')).trim()||'未命名的旋律');
  if(form.id==='settings-form')mutate(()=>{const n=+data.get('staffCount');Object.assign(state.score,{staffCount:n,tempo:+data.get('tempo'),subtitle:String(data.get('subtitle')).trim()});const keep=new Set(state.score.events.filter(e=>e.staff<n).map(e=>e.id));state.score.events=state.score.events.filter(e=>keep.has(e.id)).map(e=>e.endId&&!keep.has(e.endId)?{...e,endId:undefined}:e);state.cursor.staff=Math.min(state.cursor.staff,n-1);state.selectedId=null;});
  if(form.id==='settings-form'||form.id==='device-form')applyOrientation(data.get('orientation'));
  if(form.id==='tempo-form')mutate(()=>state.score.tempo=+data.get('tempo'));
  if(form.id==='text-form'){if(form.dataset.edit==='true')mutate(()=>selected().text=String(data.get('text')).trim());else{state.type='text';state.selectionMode=false;state.text=String(data.get('text')).trim();renderEditor();}}
  $('#modal').close();
});
$('#file-input').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;if(file.size>5*1024*1024){toast('乐谱文件需小于 5 MB。');return;}
  try{const score=validateScore(JSON.parse(await file.text()));score.id=uid();openScore(score);toast('已导入为新的本地乐谱。');}catch(error){toast(error instanceof SyntaxError?'文件不是有效的 JSON 乐谱。':error.message);}
});
document.addEventListener('input',event=>{
  const control=event.target.dataset.control;
  if(control==='velocity'){const number=$('[data-control="velocity-number"]');if(number)number.value=event.target.value;}
  if(control==='velocity-number'){
    const value=Number(event.target.value),notes=selectedNotes();
    if(!notes.length||!Number.isInteger(value)||value<1||value>127)return;
    const slider=$('[data-control="velocity"]');if(slider)slider.value=String(value);
    if(notes.some(e=>e.velocity!==value)){
      // A number field may emit only input (for example autofill), and typing
      // 112 emits several valid intermediate values. Commit immediately, but
      // keep one undo snapshot and the same input DOM for the whole edit.
      if(!event.target.dataset.velocityEditStarted){stopPlayback(true);state.history.push(JSON.stringify(state.score));if(state.history.length>80)state.history.shift();state.future=[];event.target.dataset.velocityEditStarted='true';}
      notes.forEach(e=>e.velocity=value);timelineScore=null;save();
      const undo=$('[data-action="undo"]'),redo=$('[data-action="redo"]');if(undo)undo.disabled=false;if(redo)redo.disabled=true;
      const label=$('.velocity-editor>label');if(label)label.textContent=`已选 ${notes.length} 个音符`;
      if(state.selectedIds.length>1){const preview=$('.inspector .preview-note strong'),caption=$('.inspector .preview-note small');if(preview)preview.textContent=String(value);if(caption)caption.textContent='MIDI 力度';}
    }
  }
  if(control==='volume'){state.score.masterVolume=+event.target.value/100;player.setVolume(state.score.masterVolume);}
});
document.addEventListener('change',event=>{
  if(event.target.closest('#new-form')&&['meter','pickupEnabled','pickupDuration'].includes(event.target.name))syncPickupFields();
  const control=event.target.dataset.control;
  if(control==='velocity')applyVelocity(+event.target.value);
  if(control==='velocity-number'){
    const value=Number(event.target.value);
    if(event.target.dataset.velocityEditStarted&&Number.isInteger(value)&&value>=1&&value<=127)delete event.target.dataset.velocityEditStarted;
    else applyVelocity(value);
  }
  if(control==='tone')mutate(()=>state.score.pianoTone=event.target.value);
  if(control==='volume')save();
});
document.addEventListener('keydown',event=>{if($('#modal').open||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)||state.screen!=='editor')return;if((event.key==='Enter'||event.key===' ')&&event.target.closest('[data-event-id]')){event.preventDefault();scoreClick(event);return;}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();actions[event.shiftKey?'redo':'undo']();}if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();actions.delete();}if(event.key==='Escape'){state.pendingLink=null;state.selectedId=null;state.selectedIds=[];renderEditor();}});
window.addEventListener('pagehide',()=>{stopPlayback();save();});
window.addEventListener('melodiary:pause',()=>{stopPlayback();save();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopPlayback();});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(state.screen==='editor')renderEditor();},120);});
window.onAndroidExportComplete=success=>toast(success?'已保存乐谱文件。':'未保存文件，可稍后再次导出。');
window.onAndroidBack=()=>{if($('#modal').open){$('#modal').close();return true;}if(state.screen==='editor'){actions.home();return true;}return false;};
render();
