import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createScore,insertEvent,eventLength,validateScore,removeEvent,sampleScore,nextPosition,measureLength,measureCapacity,measureStart} from '../web/model.mjs';

const note=(id,overrides={})=>({id,type:'note',staff:0,measure:0,beat:0,duration:4,dots:0,pitch:32,accidental:null,tuplet:1,grace:false,small:false,...overrides});
const linkedScore=(kind='tie')=>createScore('连线',{events:[note('a',{endId:'b',linkType:kind}),note('b',{beat:1})]});
test('default piano score and sample roundtrip',()=>{const s=createScore();assert.equal(s.staffCount,2);assert.equal(validateScore(JSON.parse(JSON.stringify(sampleScore()))).events.length,14);});
test('rhythmic entries advance without overwriting and cross a bar',()=>{const s=createScore();for(let i=0;i<5;i++)insertEvent(s,{staff:0,measure:0,beat:0});assert.equal(s.events.length,5);assert.deepEqual(s.events.map(e=>[e.measure,e.beat]),[[0,0],[0,1],[0,2],[0,3],[1,0]]);});
test('tuplets, dots, and grace durations',()=>{assert.equal(eventLength({type:'note',duration:8,dots:1,tuplet:1}),.75);assert.equal(eventLength({type:'note',duration:8,tuplet:3}),1/3);assert.equal(eventLength({type:'note',duration:4,grace:true}),0);});
test('reject invalid and future imported files',()=>{for(const bad of [{}, {...createScore(),version:2},{...createScore(),staffCount:99},{...sampleScore(),events:[{id:'x',type:'note',staff:10,measure:0,beat:0}]}])assert.throws(()=>validateScore(bad));});
test('remove endpoint also removes both dangling link fields',()=>{const s=linkedScore();removeEvent(s,'b');assert.equal(s.events.length,1);assert.equal(Object.hasOwn(s.events[0],'endId'),false);assert.equal(Object.hasOwn(s.events[0],'linkType'),false);assert.doesNotThrow(()=>validateScore(JSON.parse(JSON.stringify(s))));});
test('dotted note moves to next measure if it cannot fit',()=>{const s=createScore();insertEvent(s,{staff:0,measure:0,beat:3,duration:4,dots:1});assert.equal(s.events[0].measure,1);assert.equal(s.events[0].beat,0);});

test('inserting after more than 1000 collisions remains inside a measure and round trips',()=>{
  const s=createScore('密集旋律',{measureCount:256,events:Array.from({length:1004},(_,i)=>note(`n${i}`,{measure:Math.floor(i/4),beat:i%4}))});
  assert.doesNotThrow(()=>validateScore(s));
  const result=insertEvent(s,{staff:0,measure:0,beat:0});
  assert.equal(result.error,undefined);
  assert.deepEqual([result.event.measure,result.event.beat],[251,0]);
  assert.equal(validateScore(JSON.parse(JSON.stringify(s))).events.length,1005);
});

test('full score reports the measure limit without mutating existing work',()=>{
  const s=createScore('满谱',{measureCount:256,events:Array.from({length:1024},(_,i)=>note(`n${i}`,{measure:Math.floor(i/4),beat:i%4}))});
  const before=JSON.stringify(s),result=insertEvent(s,{staff:0,measure:0,beat:0});
  assert.match(result.error,/256/);
  assert.equal(JSON.stringify(s),before);
});

test('grace notes can be placed over a sustained note without moving rhythmic input',()=>{
  const s=createScore();
  insertEvent(s,{staff:0,measure:0,beat:0,duration:2});
  const result=insertEvent(s,{staff:0,measure:0,beat:.5,grace:true,duration:8});
  assert.deepEqual([result.event.measure,result.event.beat],[0,.5]);
  assert.doesNotThrow(()=>validateScore(s));
  const graceOnly=createScore('倚音',{events:[note('g',{beat:3,grace:true})]});
  assert.equal(nextPosition(graceOnly,0,0).beat,0);
  const main=insertEvent(graceOnly,{staff:0,measure:0,beat:3});
  assert.equal(main.event.beat,3);
});

test('an entry at the end-of-measure cursor starts the next measure',()=>{
  for(const input of [{type:'note'},{type:'note',grace:true},{type:'text',text:'dolce'}]){
    const s=createScore(),result=insertEvent(s,{staff:0,measure:0,beat:4,...input});
    assert.deepEqual([result.event.measure,result.event.beat],[1,0]);
    assert.doesNotThrow(()=>validateScore(JSON.parse(JSON.stringify(s))));
  }
});

test('imports reject overlapping single-voice notes and rests regardless of event order',()=>{
  for(const type of ['note','rest']){
    const s=createScore('重叠',{events:[note('later',{type,beat:.5}),note('first')]});
    assert.throws(()=>validateScore(s),/重叠/);
  }
  const independent=createScore('独立谱表',{events:[note('a'),note('b',{staff:1}),note('grace',{beat:.5,grace:true})]});
  assert.doesNotThrow(()=>validateScore(independent));
});

test('triplet floating-point boundaries and adjacent notes remain valid on import',()=>{
  const s=createScore('三连音',{events:[note('c',{beat:2/3,duration:8,tuplet:3}),note('a',{duration:8,tuplet:3}),note('b',{beat:1/3,duration:8,tuplet:3}),note('after',{beat:1})]});
  assert.doesNotThrow(()=>validateScore(JSON.parse(JSON.stringify(s))));
});

test('imports reject an exact bar-end position and malformed event entries',()=>{
  for(const event of [null,[],note('outside',{beat:4}),{id:'t',type:'text',staff:0,measure:0,beat:4,text:'mf'}]){
    assert.throws(()=>validateScore(createScore('无效',{events:[event]})));
  }
});

test('valid ties, cross-bar ties, and longer slurs survive serialization',()=>{
  const tied=linkedScore();
  const crossBar=createScore('跨小节延音',{events:[note('a',{beat:3,endId:'b',linkType:'tie'}),note('b',{measure:1})]});
  const slurred=linkedScore('slur');slurred.events[1].beat=3;slurred.events[1].pitch=36;
  for(const s of [tied,crossBar,slurred]){
    const reopened=validateScore(JSON.parse(JSON.stringify(s)));
    assert.equal(reopened.events[0].endId,'b');
    assert.equal(reopened.events[0].linkType,s.events[0].linkType);
  }
});

test('imports reject missing, unknown, self, reversed, cross-staff, or non-note links',()=>{
  const invalid=[];
  let s=linkedScore();delete s.events[0].linkType;invalid.push(s);
  s=linkedScore();delete s.events[0].endId;invalid.push(s);
  s=linkedScore();s.events[0].linkType='glissando';invalid.push(s);
  s=linkedScore();s.events[0].endId='missing';invalid.push(s);
  s=linkedScore();s.events[0].endId='a';invalid.push(s);
  s=linkedScore('slur');delete s.events[0].endId;delete s.events[0].linkType;s.events[1].endId='a';s.events[1].linkType='slur';invalid.push(s);
  s=linkedScore('slur');s.events[1].staff=1;invalid.push(s);
  s=linkedScore('slur');s.events[0].type='rest';invalid.push(s);
  s=linkedScore('slur');s.events[1].type='text';s.events[1].text='dolce';invalid.push(s);
  for(const score of invalid)assert.throws(()=>validateScore(score),/连线/);
});

test('ties require adjacent notes with the same pitch and accidental',()=>{
  for(const change of [{pitch:33},{accidental:'sharp'},{beat:2}]){
    const s=linkedScore();Object.assign(s.events[1],change);
    assert.throws(()=>validateScore(s),/延音线/);
  }
  const s=linkedScore();s.events[0].accidental='flat';s.events[1].accidental='flat';
  assert.doesNotThrow(()=>validateScore(s));
});

test('loading the library preserves valid timestamps and recent-work ordering',()=>{
  const older=createScore('旧作品',{createdAt:0,updatedAt:1000});
  const newer=createScore('新作品',{createdAt:500,updatedAt:3000});
  const loaded=[newer,older].map(s=>validateScore(JSON.parse(JSON.stringify(s))));
  assert.deepEqual(loaded.map(s=>s.updatedAt),[3000,1000]);
  assert.equal(loaded[1].createdAt,0);
  assert.deepEqual(loaded.sort((a,b)=>b.updatedAt-a.updatedAt).map(s=>s.title),['新作品','旧作品']);
  const before=Date.now(),repaired=validateScore(createScore('损坏时间',{createdAt:-1,updatedAt:Infinity}));
  assert.ok(repaired.createdAt>=before);
  assert.ok(repaired.updatedAt>=before);
});

test('schema-1 files without sound settings retain implicit dynamics and use the studio tone',()=>{
  const legacy=createScore('旧乐谱',{events:[note('legacy'),{id:'dynamic',type:'text',staff:0,measure:0,beat:0,text:'pp'}]});
  delete legacy.pianoTone;
  const reopened=validateScore(JSON.parse(JSON.stringify(legacy)));
  assert.equal(reopened.version,1);
  assert.equal(reopened.pianoTone,'studio');
  assert.equal(reopened.masterVolume,undefined);
  assert.equal(Object.hasOwn(reopened.events[0],'velocity'),false);
  const inserted=insertEvent(reopened,{staff:0,measure:0,beat:1});
  assert.equal(Object.hasOwn(inserted.event,'velocity'),false);
});

test('explicit note velocities survive insertion and JSON round trips at both MIDI limits',()=>{
  const s=createScore('力度');
  for(const [beat,velocity] of [[0,1],[1,127],[2,64]]){
    const result=insertEvent(s,{staff:0,measure:0,beat,velocity});
    assert.equal(result.error,undefined);
    assert.equal(result.event.velocity,velocity);
  }
  assert.deepEqual(validateScore(JSON.parse(JSON.stringify(s))).events.map(e=>e.velocity),[1,127,64]);
});

test('invalid velocities fail insertion without mutation and fail file validation',()=>{
  for(const velocity of [0,128,-1,1.5,NaN,Infinity,null,'80',true]){
    const s=createScore('非法力度'),before=JSON.stringify(s);
    assert.match(insertEvent(s,{staff:0,measure:0,beat:0,velocity}).error,/力度/);
    assert.equal(JSON.stringify(s),before);
    assert.throws(()=>validateScore(createScore('导入',{events:[note('bad',{velocity})]})),/力度/);
  }
});

test('tone and master-volume settings validate and round trip without coercing strings',()=>{
  for(const pianoTone of ['studio','soft','bright'])for(const masterVolume of [0,.35,1]){
    const reopened=validateScore(JSON.parse(JSON.stringify(createScore('音色',{pianoTone,masterVolume}))));
    assert.equal(reopened.pianoTone,pianoTone);
    assert.equal(reopened.masterVolume,masterVolume);
  }
  for(const pianoTone of ['',null,'grand',3])assert.throws(()=>validateScore(createScore('音色',{pianoTone})),/音色/);
  for(const masterVolume of [-.01,1.01,NaN,Infinity,null,'0.5'])assert.throws(()=>validateScore(createScore('音量',{masterVolume})),/音量/);
});

test('optional pickup defaults to zero and legacy schema-1 bars keep their original starts',()=>{
  assert.equal(createScore().pickupBeats,0);
  const legacy=sampleScore();delete legacy.pickupBeats;
  const reopened=validateScore(JSON.parse(JSON.stringify(legacy)));
  assert.equal(reopened.version,1);assert.equal(reopened.pickupBeats,0);
  assert.equal(measureLength(reopened),4);
  assert.deepEqual([0,1,2,3].map(m=>measureCapacity(reopened,m)),[4,4,4,4]);
  assert.deepEqual([0,1,2,3].map(m=>measureStart(reopened,m)),[0,4,8,12]);
});

test('pickup accepts 32nd-note increments and changes only the shared first-bar capacity',()=>{
  for(let steps=1;steps<32;steps++){
    const pickupBeats=steps/8,s=validateScore(createScore('弱起',{pickupBeats}));
    assert.equal(s.pickupBeats,pickupBeats);assert.equal(measureLength(s),4);
    assert.deepEqual([0,1,2].map(m=>measureCapacity(s,m)),[pickupBeats,4,4]);
    assert.deepEqual([0,1,2,3].map(m=>measureStart(s,m)),[0,pickupBeats,pickupBeats+4,pickupBeats+8]);
  }
  assert.doesNotThrow(()=>validateScore(createScore('短拍号',{beats:1,beatUnit:8,pickupBeats:.375})));
  assert.doesNotThrow(()=>validateScore(createScore('长拍号',{beats:12,beatUnit:2,pickupBeats:23.875})));
});

test('pickup rejects non-grid, full-bar, negative, nonnumeric and nonfinite values',()=>{
  for(const pickupBeats of [-1,-.125,.0625,.2,4,4.125,NaN,Infinity,null,'1',true,{},[]]){
    assert.throws(()=>validateScore(createScore('非法弱起',{pickupBeats})),/弱起/);
  }
  assert.doesNotThrow(()=>validateScore(createScore('完整小节',{pickupBeats:0})));
  assert.throws(()=>validateScore(createScore('短拍号',{beats:1,beatUnit:8,pickupBeats:.5})),/弱起/);
});

test('pickup entries fill each staff independently and collisions spill into a full regular bar',()=>{
  const s=createScore('双谱表弱起',{pickupBeats:.5,measureCount:1});
  const right=insertEvent(s,{staff:0,measure:0,beat:0,duration:8}).event;
  const left=insertEvent(s,{staff:1,measure:0,beat:0,duration:8}).event;
  const next=insertEvent(s,{staff:0,measure:0,beat:0,duration:8}).event;
  assert.deepEqual([right.measure,right.beat,left.measure,left.beat,next.measure,next.beat],[0,0,0,0,1,0]);
  assert.equal(s.measureCount,2);assert.equal(s.events.length,3);
  assert.equal(nextPosition(s,0,0).beat,.5);
  assert.doesNotThrow(()=>validateScore(JSON.parse(JSON.stringify(s))));
});

test('notes longer than the pickup move intact to a regular bar, but nominal oversize fails without mutation',()=>{
  const s=createScore('长音符',{pickupBeats:.5});
  const result=insertEvent(s,{staff:0,measure:0,beat:0,duration:1});
  assert.equal(result.error,undefined);
  assert.deepEqual([result.event.measure,result.event.beat,eventLength(result.event)],[1,0,4]);
  assert.doesNotThrow(()=>validateScore(s));
  const shortMeter=createScore('三拍',{beats:3,pickupBeats:.5}),before=JSON.stringify(shortMeter);
  assert.match(insertEvent(shortMeter,{staff:0,measure:0,beat:0,duration:1}).error,/超过一小节/);
  assert.equal(JSON.stringify(shortMeter),before);
});

test('dotted overflow and zero-length annotations use the actual pickup boundary',()=>{
  const s=createScore('附点弱起',{pickupBeats:1.5,events:[note('held')]});
  const dotted=insertEvent(s,{staff:0,measure:0,beat:1,duration:8,dots:1});
  assert.deepEqual([dotted.event.measure,dotted.event.beat],[1,0]);
  assert.deepEqual([s.events[0].measure,s.events[0].beat],[0,0]);
  for(const input of [{type:'note',grace:true},{type:'text',text:'dolce'},{type:'symbol',symbol:'pedal'}]){
    const bar=createScore('弱起边界',{pickupBeats:.5});
    const result=insertEvent(bar,{staff:0,measure:0,beat:.5,...input});
    assert.deepEqual([result.event.measure,result.event.beat],[1,0]);
    assert.doesNotThrow(()=>validateScore(bar));
  }
});

test('imports enforce pickup event ranges and note lengths on every staff',()=>{
  for(const staff of [0,1])for(const event of [note('long',{staff}),note('edge',{staff,beat:.5,duration:8}),{id:'text',type:'text',staff,measure:0,beat:.5,text:'p'}]){
    assert.throws(()=>validateScore(createScore('越界',{pickupBeats:.5,events:[event]})));
  }
  const s=createScore('有效弱起',{pickupBeats:.125,events:[note('short',{duration:32}),note('regular',{staff:1,measure:1,duration:1})]});
  assert.equal(validateScore(JSON.parse(JSON.stringify(s))).pickupBeats,.125);
});

test('tie validation measures adjacency across the short pickup rather than the nominal meter',()=>{
  const s=createScore('弱起延音',{pickupBeats:.5,events:[note('a',{duration:8,endId:'b',linkType:'tie'}),note('b',{measure:1})]});
  assert.doesNotThrow(()=>validateScore(JSON.parse(JSON.stringify(s))));
  s.events[1].beat=.5;assert.throws(()=>validateScore(s),/延音线/);
});
