/** Offline multi-velocity recorded piano. Missing assets never fall back to synthesis. */
export const PIANO_TONES=Object.freeze({
  studio:{name:'原声钢琴',velocityScale:1,velocityOffset:0,filter:null},
  soft:{name:'柔和钢琴',velocityScale:.88,velocityOffset:0,filter:'lowpass',frequency:6200,gain:0},
  bright:{name:'明亮钢琴',velocityScale:1.04,velocityOffset:2,filter:'highshelf',frequency:2600,gain:2},
});
export const DEFAULT_PIANO_MANIFEST_URL=new URL('./assets/piano/manifest.json',import.meta.url).href;
export const PIANO_CACHE_BYTES=64*1024*1024;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const number=(n,fallback)=>Number.isFinite(Number(n))?Number(n):fallback;
const preset=name=>PIANO_TONES[name]||PIANO_TONES.studio;
const call=(callback,payload)=>{if(typeof callback==='function')try{callback(payload);}catch(error){console.error('Piano callback:',error);}};
const aborted=signal=>{if(signal?.aborted){const error=new Error('音色加载已取消。');error.name='AbortError';throw error;}};
export const midiFrequency=midi=>440*2**((midi-69)/12);
export const pianoReleaseDuration=midi=>clamp(.25-(midi-36)*.0018,.09,.28);

function normalizedNote(entry={}){
  if(!Number.isFinite(entry.midi))throw new TypeError('钢琴音高必须是有效的 MIDI 音符。');
  const midi=clamp(Math.round(entry.midi),0,127),start=Math.max(0,number(entry.start,0));
  const duration=Math.max(.01,number(entry.duration,.5));
  return {...entry,midi,start,duration,velocity:clamp(number(entry.velocity,80),0,127),releaseTime:Math.max(start+duration,number(entry.releaseTime,start+duration))};
}
export function playbackDuration(timeline={}){
  return (timeline.notes||[]).reduce((end,entry)=>{const n=normalizedNote(entry);return Math.max(end,n.releaseTime+pianoReleaseDuration(n.midi));},Math.max(0,number(timeline.duration,0)));
}

export function validatePianoManifest(raw){
  if(!raw||raw.version!==1||!Array.isArray(raw.velocityLayers)||!raw.velocityLayers.length)throw new Error('钢琴采样清单无效，请重新安装完整版本。');
  const seen=new Set();
  const velocityLayers=raw.velocityLayers.map(layer=>{
    if(!Number.isInteger(layer.velocity)||layer.velocity<1||layer.velocity>127||seen.has(layer.velocity)||!Array.isArray(layer.samples)||!layer.samples.length)throw new Error('钢琴力度层清单无效。');
    seen.add(layer.velocity);const roots=new Set();
    const samples=layer.samples.map(sample=>{
      if(!sample||!Number.isInteger(sample.midi)||sample.midi<0||sample.midi>127||roots.has(sample.midi)||typeof sample.file!=='string'||!sample.file||/^(?:[a-z]+:|\/)|\\|(?:^|\/)\.\.(?:\/|$)/i.test(sample.file)||!Number.isFinite(sample.duration)||sample.duration<=0)throw new Error('钢琴采样文件清单无效。');
      roots.add(sample.midi);return {...sample};
    }).sort((a,b)=>a.midi-b.midi);
    return {...layer,samples};
  }).sort((a,b)=>a.velocity-b.velocity);
  return {...raw,velocityLayers};
}

/** Equal-power interpolation of actual recordings; exact layer values use one file. */
export function sampleLayersForVelocity(manifest,velocity){
  const layers=manifest.velocityLayers,v=clamp(number(velocity,80),1,127);
  if(v<=layers[0].velocity)return [{layer:layers[0],weight:1}];
  if(v>=layers.at(-1).velocity)return [{layer:layers.at(-1),weight:1}];
  const high=layers.findIndex(layer=>layer.velocity>=v),upper=layers[high],lower=layers[high-1];
  if(v===upper.velocity)return [{layer:upper,weight:1}];
  const ratio=(v-lower.velocity)/(upper.velocity-lower.velocity);
  return [{layer:lower,weight:Math.cos(ratio*Math.PI/2)},{layer:upper,weight:Math.sin(ratio*Math.PI/2)}];
}
export function planSampleVoices(manifest,entry,{tone='studio'}={}){
  const note=normalizedNote(entry);if(note.velocity<=0)return [];
  const setting=preset(tone),velocity=clamp(note.velocity*setting.velocityScale+setting.velocityOffset,1,127);
  const min=manifest.velocityLayers[0].velocity,max=manifest.velocityLayers.at(-1).velocity;
  const edgeGain=velocity<min?(velocity/min)**.8:velocity>max?Math.min(1.12,(velocity/max)**.6):1;
  return sampleLayersForVelocity(manifest,velocity).map(({layer,weight})=>{
    const sample=layer.samples.reduce((best,s)=>Math.abs(s.midi-note.midi)<Math.abs(best.midi-note.midi)?s:best);
    return {sample,layerVelocity:layer.velocity,weight,gain:weight*edgeGain,playbackRate:2**((note.midi-sample.midi)/12)};
  });
}

/** Decoded AudioBuffer LRU. Failed and cancelled fetch/decode operations can be retried. */
export class PianoSampleLibrary {
  constructor({manifestUrl=DEFAULT_PIANO_MANIFEST_URL,manifest,fetcher=(...args)=>fetch(...args),maxCacheBytes=PIANO_CACHE_BYTES}={}){
    this.manifestUrl=String(manifestUrl);this.fetcher=fetcher;this.manifest=manifest?validatePianoManifest(manifest):null;
    this.maxCacheBytes=Math.max(0,number(maxCacheBytes,PIANO_CACHE_BYTES));this.cache=new Map();this.pending=new Map();this.cacheBytes=0;
  }
  sampleUrl(sample){return new URL(sample.file,this.manifestUrl).href;}
  key(context,sample){return `${context.sampleRate}:${this.sampleUrl(sample)}`;}
  async loadManifest({signal}={}){
    aborted(signal);if(this.manifest)return this.manifest;
    const response=await this.fetcher(this.manifestUrl,{signal});aborted(signal);
    if(!response.ok)throw new Error(`钢琴音色清单读取失败（${response.status}），请重试或重新安装完整版本。`);
    const manifest=validatePianoManifest(await response.json());aborted(signal);this.manifest=manifest;return manifest;
  }
  get(context,sample){
    const key=this.key(context,sample),entry=this.cache.get(key);if(!entry)return null;
    this.cache.delete(key);this.cache.set(key,entry);return entry.buffer;
  }
  _remember(key,buffer){
    const bytes=buffer.length*buffer.numberOfChannels*4;
    if(this.cache.has(key)){this.cacheBytes-=this.cache.get(key).bytes;this.cache.delete(key);}
    while(this.cacheBytes+bytes>this.maxCacheBytes&&this.cache.size){const oldest=this.cache.keys().next().value;this.cacheBytes-=this.cache.get(oldest).bytes;this.cache.delete(oldest);}
    if(bytes<=this.maxCacheBytes){this.cache.set(key,{buffer,bytes});this.cacheBytes+=bytes;}
    return buffer;
  }
  async load(context,sample,{signal}={}){
    aborted(signal);const cached=this.get(context,sample);if(cached)return cached;
    const key=this.key(context,sample),existing=this.pending.get(key);
    if(existing&&!existing.signal?.aborted&&existing.signal===signal)return existing.promise;
    const record={signal,promise:null};
    record.promise=(async()=>{
      try{
        const response=await this.fetcher(this.sampleUrl(sample),{signal});aborted(signal);
        if(!response.ok)throw new Error(`钢琴采样读取失败（${response.status}）：${sample.file}。请重试或重新安装完整版本。`);
        const data=await response.arrayBuffer();aborted(signal);
        let buffer;try{buffer=await context.decodeAudioData(data);}catch(error){aborted(signal);throw new Error(`钢琴采样解码失败：${sample.file}。请更新 Android System WebView 或重新安装。`);}
        aborted(signal);if(!buffer?.length||!buffer.numberOfChannels)throw new Error(`钢琴采样没有可播放的音频：${sample.file}`);
        return this._remember(key,buffer);
      }finally{if(this.pending.get(key)===record)this.pending.delete(key);}
    })();this.pending.set(key,record);return record.promise;
  }
  async prepare(context,parts,{signal,onLoading}={}){
    const unique=[...new Map(parts.map(part=>[this.sampleUrl(part.sample),part.sample])).values()],buffers=new Map();
    let loaded=0,cursor=0;call(onLoading,{loading:true,loaded,total:unique.length,progress:unique.length?0:1});
    const worker=async()=>{while(cursor<unique.length){aborted(signal);const sample=unique[cursor++],buffer=await this.load(context,sample,{signal});buffers.set(this.sampleUrl(sample),buffer);loaded++;call(onLoading,{loading:true,loaded,total:unique.length,progress:loaded/unique.length});}};
    try{await Promise.all(Array.from({length:Math.min(2,unique.length)},worker));aborted(signal);return buffers;}
    finally{call(onLoading,{loading:false,loaded,total:unique.length,progress:unique.length?loaded/unique.length:1});}
  }
}

/** Preserve recorded stereo; the compressor only catches excessive voice sums. */
export function createPianoOutput(context,{volume=.8,destination=context.destination}={}){
  const input=context.createGain(),limiter=context.createDynamicsCompressor();
  input.gain.value=clamp(number(volume,.8),0,1)*.72;
  limiter.threshold.value=-5;limiter.knee.value=9;limiter.ratio.value=8;limiter.attack.value=.003;limiter.release.value=.2;
  input.connect(limiter);limiter.connect(destination);
  return {input,limiter,disconnect(){input.disconnect();limiter.disconnect();}};
}

/** Damping starts at key/pedal release, never at the undampered note duration. */
export function createPianoVoice(context,{midi,prepared=[],tone='studio',startTime=context.currentTime,heldDuration=.5,destination=context.destination}={}){
  if(!Number.isFinite(midi))throw new TypeError('钢琴音高必须是有效的 MIDI 音符。');
  const releaseAt=startTime+Math.max(.01,heldDuration),releaseDuration=pianoReleaseDuration(midi),endTime=releaseAt+releaseDuration;
  const setting=preset(tone),nodes=[],sources=[];let remaining=0,ended=false;
  const voice={sources,nodes,endTime,onended:null,stop(at=context.currentTime){
    if(ended)return;for(const {source,gain} of nodes){if(gain.gain.cancelAndHoldAtTime)gain.gain.cancelAndHoldAtTime(at);else gain.gain.cancelScheduledValues(at);gain.gain.setTargetAtTime(0,at,.006);try{source.stop(at+.035);}catch{}}
  }};
  for(const part of prepared){
    if(!part.buffer)throw new Error('钢琴采样尚未加载。');
    const now=Math.max(startTime,context.currentTime),elapsed=Math.max(0,now-startTime),offset=elapsed*part.playbackRate;
    if(now>=endTime||offset>=part.buffer.duration)continue;
    const source=context.createBufferSource(),gain=context.createGain(),filter=setting.filter?context.createBiquadFilter():null;
    source.buffer=part.buffer;source.playbackRate.value=part.playbackRate;source.loop=false;
    // The files have natural decay; no guessed/artificial sustain loop is enabled.
    if(filter){filter.type=setting.filter;filter.frequency.value=setting.frequency;filter.Q.value=.5;filter.gain.value=setting.gain;source.connect(filter);filter.connect(gain);}else source.connect(gain);
    gain.connect(destination);const base=part.gain;
    if(now<releaseAt){gain.gain.setValueAtTime(offset?base:0,now);if(!offset)gain.gain.linearRampToValueAtTime(base,Math.min(now+.002,releaseAt));gain.gain.setValueAtTime(base,releaseAt);}
    else gain.gain.setValueAtTime(base*Math.exp(-6*(now-releaseAt)/releaseDuration),now);
    gain.gain.exponentialRampToValueAtTime(Math.max(.000001,base*.0025),Math.max(now,endTime-.008));gain.gain.linearRampToValueAtTime(0,endTime);
    source.onended=()=>{source.disconnect();gain.disconnect();filter?.disconnect();if(--remaining===0){ended=true;call(voice.onended);}};
    nodes.push({source,gain,filter});sources.push(source);remaining++;source.start(now,offset);source.stop(endTime+.005);
  }
  if(!remaining)ended=true;return voice;
}

function prepareNotes(manifest,timeline,tone){return (timeline.notes||[]).map(normalizedNote).filter(n=>n.velocity>0).sort((a,b)=>a.start-b.start).map(note=>({...note,parts:planSampleVoices(manifest,note,{tone})}));}
const preparedParts=(library,context,note,buffers)=>note.parts.map(part=>({...part,buffer:buffers?.get(library.sampleUrl(part.sample))||library.get(context,part.sample)}));

/** OfflineAudioContext renders exactly the same recordings/envelopes as live playback. */
export async function renderTimelineOffline(context,timeline,{tone='studio',volume=.8,manifestUrl=DEFAULT_PIANO_MANIFEST_URL,manifest,fetcher,signal,onLoading,library}={}){
  if((context.length||0)*(context.numberOfChannels||2)*4>256*1024*1024)throw new RangeError('离线音频过长，请分段渲染。');
  library=library||new PianoSampleLibrary({manifestUrl,manifest,fetcher});
  const validated=await library.loadManifest({signal}),notes=prepareNotes(validated,timeline,tone);
  const used=new Map(notes.flatMap(note=>note.parts).map(part=>[library.sampleUrl(part.sample),part.sample]));
  if([...used.values()].reduce((sum,sample)=>sum+sample.duration*context.sampleRate*2*4,0)>library.maxCacheBytes)throw new RangeError('离线渲染需要的钢琴采样超过内存预算，请按较短乐句分段渲染。实时播放支持分窗加载。');
  const buffers=await library.prepare(context,notes.flatMap(n=>n.parts),{signal,onLoading});aborted(signal);
  const output=createPianoOutput(context,{volume});
  for(const note of notes)createPianoVoice(context,{...note,tone,startTime:note.start,heldDuration:note.releaseTime-note.start,prepared:preparedParts(library,context,note,buffers),destination:output.input});
  const result=await context.startRendering();output.disconnect();aborted(signal);return result;
}

export class PianoPlayer {
  constructor({onProgress,onState,onLoading,onError,manifestUrl,manifest,fetcher,maxCacheBytes}={}){
    Object.assign(this,{onProgress,onState,onLoading,onError});this._library=new PianoSampleLibrary({manifestUrl,manifest,fetcher,maxCacheBytes});
    this._volume=.8;this._playing=false;this._loading=false;this._buffering=false;this._generation=0;this._voices=new Set();this._context=null;this._timer=null;this._controller=null;this._deadlines=new Set();
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)this.stop();});if(typeof window!=='undefined')window.addEventListener('pagehide',()=>this.stop());
  }
  get isPlaying(){return this._playing;}
  async _ready(){
    if(!this._context||this._context.state==='closed'){
      const AudioContextClass=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AudioContextClass)throw new Error('当前系统不支持音频播放，请更新 Android System WebView。');
      this._context=new AudioContextClass({latencyHint:'interactive'});this._output=createPianoOutput(this._context,{volume:this._volume});
      this._context.onstatechange=()=>{if(this._context.state!=='running'&&!this._buffering&&(this._playing||this._voices.size))this.stop();};
    }
    // Called before sample-fetch awaits, while the original user gesture is active.
    await this._context.resume();if(this._context.state!=='running')throw new Error('音频未能启动，请再次点击播放。');return this._context;
  }
  setVolume(value){this._volume=clamp(number(value,.8),0,1);if(this._context&&this._output)this._output.input.gain.setTargetAtTime(this._volume*.72,this._context.currentTime,.012);}
  _addVoice(note,startTime,tone,prepared){
    const voice=createPianoVoice(this._context,{...note,tone,startTime,heldDuration:note.releaseTime-note.start,prepared,destination:this._output.input});
    if(voice.sources.length){this._voices.add(voice);voice.onended=()=>this._voices.delete(voice);}return voice;
  }
  async play(timeline,{tone='studio',volume=.8}={}){
    this.stop();const generation=++this._generation,controller=new AbortController();this._controller=controller;const signal=controller.signal;this.setVolume(volume);
    const report=payload=>{if(generation===this._generation)call(this.onLoading,payload);};
    const preliminary=(timeline.notes||[]).map(normalizedNote).filter(n=>n.velocity>0),duration=playbackDuration({...timeline,notes:preliminary});
    if(!preliminary.length){call(this.onProgress,{time:0,duration,activeIds:[]});call(this.onState,'ended');return;}
    this._loading=true;
    try{
      const context=await this._ready();aborted(signal);report({loading:true,loaded:0,total:0,progress:0});
      const manifest=await this._library.loadManifest({signal}),notes=prepareNotes(manifest,{notes:preliminary},tone);
      const unique=new Map(notes.flatMap(n=>n.parts).map(p=>[this._library.sampleUrl(p.sample),p]));
      const estimate=[...unique.values()].reduce((sum,p)=>sum+p.sample.duration*context.sampleRate*2*4,0);
      let initial=notes;
      if(estimate>this._library.maxCacheBytes*.85){
        const budget=this._library.maxCacheBytes*.65,seen=new Set();let size=0;
        initial=notes.filter(n=>n.start<=notes[0].start+2).filter(n=>{const fresh=n.parts.filter(p=>!seen.has(this._library.sampleUrl(p.sample))),bytes=fresh.reduce((sum,p)=>sum+p.sample.duration*context.sampleRate*2*4,0);if(size&&size+bytes>budget)return false;fresh.forEach(p=>seen.add(this._library.sampleUrl(p.sample)));size+=bytes;return true;});
      }
      // Do not retain this returned buffer map for the lifetime of the piece.
      await this._library.prepare(context,initial.flatMap(n=>n.parts),{signal,onLoading:report});aborted(signal);if(generation!==this._generation)return;
      this._loading=false;this._playing=true;const origin=context.currentTime+.12;let cursor=0,prefetching=false;const waiting=new Map();call(this.onState,'playing');
      const fail=error=>{if(error.name!=='AbortError'&&generation===this._generation){this.stop();call(this.onState,'error');call(this.onError,error);call(this.onLoading,{loading:false,error:error.message,loaded:0,total:0,progress:0});}};
      const pauseForBuffers=async()=>{
        if(this._buffering||generation!==this._generation||!waiting.size)return;
        this._buffering=true;call(this.onLoading,{loading:true,buffering:true,loaded:0,total:waiting.size,progress:0});
        try{await context.suspend();await Promise.all([...waiting.values()]);aborted(signal);if(generation===this._generation&&this._playing)await context.resume();}
        catch(error){fail(error);}finally{if(generation===this._generation){this._buffering=false;call(this.onLoading,{loading:false,buffering:true,loaded:0,total:0,progress:1});}}
      };
      const background=async time=>{
        if(prefetching)return;prefetching=true;
        try{for(const n of notes){if(n.start<time+.2||n.start>time+3)continue;for(const part of n.parts){await this._library.load(context,part.sample,{signal});aborted(signal);}}}catch(error){fail(error);}finally{prefetching=false;}
      };
      const schedule=async note=>{
        let prepared=preparedParts(this._library,context,note);
        if(prepared.some(part=>!part.buffer)){
          const loading=this._library.prepare(context,note.parts,{signal});waiting.set(note,loading);
          const deadline=setTimeout(()=>{this._deadlines.delete(deadline);if(waiting.has(note))pauseForBuffers();},Math.max(0,(origin+note.start-context.currentTime-.08)*1000));this._deadlines.add(deadline);
          try{const buffers=await loading;aborted(signal);prepared=preparedParts(this._library,context,note,buffers);}finally{waiting.delete(note);clearTimeout(deadline);this._deadlines.delete(deadline);}
        }
        if(generation===this._generation&&this._playing){
          if(context.currentTime>origin+note.start+.035)throw new Error('钢琴采样准备未能及时完成，请停止后重试；已准备的音色会保留在缓存中。');
          this._addVoice(note,origin+note.start,tone,prepared);
        }
      };
      const tick=()=>{
        if(!this._playing||generation!==this._generation)return;const time=Math.max(0,context.currentTime-origin);
        while(cursor<notes.length&&notes[cursor].start<=time+.45)schedule(notes[cursor++]).catch(fail);background(time);
        const activeIds=[];for(const note of notes)if(note.start<=time&&time<note.start+note.duration)for(const id of note.eventIds||[note.id])if(id!=null&&!activeIds.includes(id))activeIds.push(id);
        call(this.onProgress,{time:Math.min(time,duration),duration,activeIds});
        if(time>=duration){clearInterval(this._timer);this._timer=null;this._playing=false;call(this.onProgress,{time:duration,duration,activeIds:[]});call(this.onState,'ended');}
      };tick();this._timer=setInterval(tick,35);
    }catch(error){if(error.name==='AbortError'||generation!==this._generation)return;this.stop();throw error;}
    finally{if(generation===this._generation)this._loading=false;}
  }
  stop(){
    ++this._generation;this._controller?.abort();this._controller=null;const wasActive=this._playing||this._loading||this._voices.size>0;
    this._playing=false;this._loading=false;this._buffering=false;clearInterval(this._timer);this._timer=null;for(const timer of this._deadlines)clearTimeout(timer);this._deadlines.clear();for(const voice of this._voices)voice.stop();this._voices.clear();
    if(wasActive){call(this.onLoading,{loading:false,loaded:0,total:0,progress:0,cancelled:true});call(this.onState,'stopped');}
  }
  async audition({midi,velocity=80,tone='studio'}={}){
    if(this._playing)return;this.stop();const generation=++this._generation,controller=new AbortController();this._controller=controller;this._loading=true;
    const report=payload=>{if(generation===this._generation)call(this.onLoading,payload);};
    try{const context=await this._ready(),signal=controller.signal;aborted(signal);report({loading:true,loaded:0,total:0,progress:0});const manifest=await this._library.loadManifest({signal}),note=normalizedNote({midi,velocity,duration:.4});note.parts=planSampleVoices(manifest,note,{tone});const buffers=await this._library.prepare(context,note.parts,{signal,onLoading:report});aborted(signal);if(generation===this._generation)this._addVoice(note,context.currentTime+.02,tone,preparedParts(this._library,context,note,buffers));}
    catch(error){if(error.name!=='AbortError'&&generation===this._generation)throw error;}finally{if(generation===this._generation)this._loading=false;}
  }
}
