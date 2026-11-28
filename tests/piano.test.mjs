import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePianoManifest,sampleLayersForVelocity,planSampleVoices,PianoSampleLibrary,
  PianoPlayer,createPianoVoice,renderTimelineOffline,pianoReleaseDuration,playbackDuration,midiFrequency} from '../web/piano.mjs';

const manifest=()=>({version:1,name:'Test recording fixture',velocityLayers:[32,96].map(velocity=>({velocity,samples:[57,60,63].map(midi=>({midi,file:`${midi}-${velocity}.mp3`,duration:12}))}))});
const sample=(midi=60,velocity=32)=>manifest().velocityLayers.find(l=>l.velocity===velocity).samples.find(s=>s.midi===midi);
class Param{
  constructor(value=1){this.value=value;this.events=[];}
  setValueAtTime(...args){this.events.push(['set',...args]);}
  linearRampToValueAtTime(...args){this.events.push(['linear',...args]);}
  exponentialRampToValueAtTime(...args){this.events.push(['exponential',...args]);}
  setTargetAtTime(...args){this.events.push(['target',...args]);}
  cancelAndHoldAtTime(...args){this.events.push(['hold',...args]);}
  cancelScheduledValues(...args){this.events.push(['cancel',...args]);}
}
const node=()=>({connect(){},disconnect(){this.disconnected=true;}});
class Context{
  constructor(){this.currentTime=0;this.sampleRate=48000;this.length=48000*3;this.numberOfChannels=2;this.destination=node();this.sources=[];this.decodes=0;this.state='running';this.frames=48000*12;}
  createGain(){return {...node(),gain:new Param()};}
  createDynamicsCompressor(){return {...node(),...Object.fromEntries(['threshold','knee','ratio','attack','release'].map(k=>[k,new Param()]))};}
  createBiquadFilter(){return {...node(),frequency:new Param(),Q:new Param(),gain:new Param()};}
  createBufferSource(){const source={...node(),playbackRate:new Param(),starts:[],stops:[],start(...args){this.starts.push(args);},stop(...args){this.stops.push(args);}};this.sources.push(source);return source;}
  async decodeAudioData(){this.decodes++;return {length:this.frames,numberOfChannels:1,duration:this.frames/this.sampleRate,sampleRate:this.sampleRate};}
  async resume(){this.state='running';this.onstatechange?.();}
  async suspend(){this.state='suspended';this.onstatechange?.();}
  async startRendering(){this.rendered=true;return {rendered:true};}
}
const response=()=>({ok:true,status:200,arrayBuffer:async()=>new ArrayBuffer(8)});

test('recorded layers validate, sort, and reject missing files or unsafe paths',()=>{
  const raw=manifest();raw.velocityLayers.reverse();raw.velocityLayers[0].samples.reverse();
  const valid=validatePianoManifest(raw);
  assert.deepEqual(valid.velocityLayers.map(l=>l.velocity),[32,96]);
  assert.deepEqual(valid.velocityLayers[0].samples.map(s=>s.midi),[57,60,63]);
  for(const file of ['', '../outside.mp3','https://example.com/a.mp3','C:\\a.mp3','/absolute.mp3']){
    const bad=manifest();bad.velocityLayers[0].samples[0].file=file;assert.throws(()=>validatePianoManifest(bad),/清单/);
  }
  const bad=manifest();bad.velocityLayers[1].velocity=32;assert.throws(()=>validatePianoManifest(bad),/力度层/);
});

test('velocity interpolation is continuous equal-power and exact layers need one recording',()=>{
  const m=validatePianoManifest(manifest());
  assert.equal(sampleLayersForVelocity(m,32).length,1);
  assert.equal(sampleLayersForVelocity(m,96).length,1);
  const middle=sampleLayersForVelocity(m,64);
  assert.equal(middle.length,2);
  assert.ok(Math.abs(middle[0].weight-Math.SQRT1_2)<1e-12);
  assert.ok(Math.abs(middle.reduce((sum,l)=>sum+l.weight*l.weight,0)-1)<1e-12);
  assert.equal(sampleLayersForVelocity(m,1)[0].layer.velocity,32);
  assert.equal(sampleLayersForVelocity(m,127)[0].layer.velocity,96);
});

test('plans select the nearest recorded root and use exact semitone playback ratios',()=>{
  const m=validatePianoManifest(manifest()),parts=planSampleVoices(m,{midi:61,velocity:64});
  assert.deepEqual(parts.map(p=>p.sample.midi),[60,60]);
  assert.ok(parts.every(p=>Math.abs(p.playbackRate-2**(1/12))<1e-12));
  assert.equal(planSampleVoices(m,{midi:62,velocity:32})[0].sample.midi,63);
  assert.deepEqual(planSampleVoices(m,{midi:60,velocity:0}),[]);
  assert.ok(planSampleVoices(m,{midi:60,velocity:64},{tone:'soft'})[0].weight>parts[0].weight);
  assert.equal(midiFrequency(69),440);
});

test('decoded buffers are de-duplicated and evicted by actual PCM bytes, not MP3 size',async()=>{
  const context=new Context();context.frames=10;const counts=new Map();
  const library=new PianoSampleLibrary({manifest:manifest(),manifestUrl:'https://local.test/assets/manifest.json',maxCacheBytes:80,fetcher:async url=>{counts.set(url,(counts.get(url)||0)+1);return response();}});
  const a=sample(57),b=sample(60),c=sample(63);
  await Promise.all([library.load(context,a),library.load(context,a)]);assert.equal(context.decodes,1);
  await library.load(context,b);library.get(context,a);await library.load(context,c);
  assert.equal(library.cacheBytes,80);assert.equal(library.get(context,b),null);
  await library.load(context,b);assert.equal(counts.get(library.sampleUrl(b)),2);
  assert.ok(library.cacheBytes<=80);
});

test('cancelled or failed sample loads do not poison a later retry',async()=>{
  const context=new Context(),controller=new AbortController();let block=true;
  const library=new PianoSampleLibrary({manifest:manifest(),manifestUrl:'https://local.test/manifest.json',fetcher:async(url,{signal})=>{
    if(block)return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{const e=new Error('cancelled');e.name='AbortError';reject(e);},{once:true}));return response();
  }});
  const loading=library.load(context,sample(),{signal:controller.signal});controller.abort();await assert.rejects(loading,{name:'AbortError'});
  assert.equal(library.pending.size,0);assert.equal(library.cacheBytes,0);block=false;
  assert.ok(await library.load(context,sample()));
  const broken=new PianoSampleLibrary({manifest:manifest(),manifestUrl:'https://local.test/manifest.json',fetcher:async()=>({ok:false,status:404})});
  await assert.rejects(broken.load(context,sample()),/404/);assert.equal(broken.pending.size,0);
  broken.fetcher=async()=>response();assert.ok(await broken.load(context,sample()));
});

test('key/pedal release schedules the damper and never stops a held recording at key-up',()=>{
  const context=new Context(),buffer={duration:12,length:576000,numberOfChannels:1};
  const voice=createPianoVoice(context,{midi:60,startTime:1,heldDuration:1.2,prepared:[{buffer,gain:1,playbackRate:1}]});
  assert.equal(voice.sources.length,1);assert.equal(voice.sources[0].loop,false);
  assert.deepEqual(voice.sources[0].starts[0],[1,0]);
  assert.ok(voice.sources[0].stops[0][0]>2.2);
  assert.ok(voice.nodes[0].gain.gain.events.some(e=>e[0]==='set'&&e[1]===1&&e[2]===2.2));
  const ramp=voice.nodes[0].gain.gain.events.find(e=>e[0]==='exponential');assert.ok(ramp[2]>2.2);
  assert.equal(voice.endTime,2.2+pianoReleaseDuration(60));
  assert.ok(playbackDuration({notes:[{midi:60,start:1,duration:.2,releaseTime:2.2}]})>2.2);
});

test('offline rendering prepares only used keys/layers before scheduling recorded sources',async()=>{
  const context=new Context(),requested=[];
  const audio=await renderTimelineOffline(context,{notes:[{id:'a',midi:61,velocity:64,start:0,duration:.2,releaseTime:1.2},{id:'b',midi:60,velocity:64,start:.5,duration:.2,releaseTime:.7}]},{manifest:manifest(),manifestUrl:'https://local.test/piano/manifest.json',fetcher:async url=>{requested.push(url);return response();}});
  assert.equal(audio.rendered,true);assert.equal(context.sources.length,4);
  assert.deepEqual(requested.sort(),['https://local.test/piano/60-32.mp3','https://local.test/piano/60-96.mp3']);
  assert.equal(context.decodes,2);
  assert.ok(context.sources[0].stops[0][0]>1.2);
});

test('offline missing assets fail explicitly instead of silently synthesizing a substitute',async()=>{
  const context=new Context();
  await assert.rejects(renderTimelineOffline(context,{notes:[{midi:60,velocity:64,start:0,duration:.2}]},{manifest:manifest(),manifestUrl:'https://local.test/manifest.json',fetcher:async()=>({ok:false,status:404})}),/采样读取失败/);
  assert.equal(context.sources.length,0);assert.equal(context.rendered,undefined);
});

test('Stop cancels initial preparation and a later play can retry successfully',async()=>{
  const old=globalThis.AudioContext;globalThis.AudioContext=Context;
  let block=true,sawSignal,entered;const started=new Promise(resolve=>entered=resolve),states=[];
  const player=new PianoPlayer({manifest:manifest(),manifestUrl:'https://local.test/manifest.json',onState:s=>states.push(s),fetcher:async(url,{signal})=>{
    sawSignal=signal;entered();if(block)return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{const e=new Error('cancelled');e.name='AbortError';reject(e);},{once:true}));return response();
  }});
  const timeline={notes:[{id:'n',midi:60,velocity:32,start:0,duration:.2}],duration:.5};
  try{
    const run=player.play(timeline);await started;player.stop();await run;assert.equal(sawSignal.aborted,true);assert.equal(player.isPlaying,false);
    block=false;await player.play(timeline);assert.equal(player.isPlaying,true);assert.ok(states.includes('playing'));
  }finally{player.stop();globalThis.AudioContext=old;}
});
