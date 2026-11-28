import test from 'node:test';
import assert from 'node:assert/strict';
import {createScore} from '../web/model.mjs';
import {compilePlayback} from '../web/playback.mjs';

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} should equal ${expected}`);
const score=(events=[],settings={})=>createScore('Playback',{tempo:60,measureCount:2,...settings,events});
const note=(id,measure=0,beat=0,pitch=28,options={})=>({id,type:'note',staff:0,measure,beat,pitch,duration:4,dots:0,tuplet:1,grace:false,small:false,accidental:null,...options});
const symbol=(id,symbol,measure=0,beat=0,staff=0)=>({id,type:'symbol',symbol,staff,measure,beat});
const text=(id,text,measure=0,beat=0,staff=0)=>({id,type:'text',text,staff,measure,beat});

test('diatonic pitch converts C4 to MIDI 60 and preserves natural intervals',()=>{
  const events=Array.from({length:8},(_,i)=>note(`n${i}`,Math.floor(i/4),i%4,28+i));
  const result=compilePlayback(score(events));
  assert.deepEqual(result.notes.map(n=>n.midi),[60,62,64,65,67,69,71,72]);
  assert.deepEqual(result.notes.map(n=>n.start),[0,1,2,3,4,5,6,7]);
  assert.equal(new Set(result.notes.map(n=>n.id)).size,8);
});

test('blank measures and rests count toward the full score duration without attacks',()=>{
  const result=compilePlayback(score([note('r',0,0,28,{type:'rest',duration:2}),note('n',0,2)]));
  assert.equal(result.notes.length,1);assert.equal(result.notes[0].start,2);
  assert.equal(result.notes[0].duration,1);assert.equal(result.scoreDuration,8);assert.equal(result.duration,8.5);
  const empty=compilePlayback(score([],{measureCount:4}));
  assert.deepEqual(empty.notes,[]);assert.equal(empty.scoreDuration,16);assert.equal(empty.duration,16.5);
});

test('missing tempo defaults to 96 and beat units use quarter-note time',()=>{
  const s=score([note('a')],{measureCount:1});delete s.tempo;
  const result=compilePlayback(s);
  close(result.secondsPerBeat,.625);close(result.notes[0].duration,.625);close(result.scoreDuration,2.5);
  const compound=compilePlayback(score([note('a',0,0,28,{duration:8}),note('b',0,.5)],{beats:6,beatUnit:8}));
  assert.equal(compound.scoreDuration,6);assert.equal(compound.notes[0].duration,.5);assert.equal(compound.notes[1].start,.5);
});

test('dotted rhythms, tuplets, and small-note durations compile precisely',()=>{
  const events=[note('dot',0,0,28,{duration:8,dots:1}),note('t1',0,1,29,{duration:8,tuplet:3}),note('t2',0,4/3,30,{duration:8,tuplet:3}),note('t3',0,5/3,31,{duration:8,tuplet:3}),note('small',0,2,32,{duration:2,small:true})];
  const notes=compilePlayback(score(events)).notes;
  close(notes[0].duration,.75);
  for(const n of notes.slice(1,4))close(n.duration,1/3);
  close(notes[3].start+notes[3].duration,2);assert.equal(notes[4].duration,2);
});

test('accidentals carry by pitch and staff within one measure, and natural clears them',()=>{
  const events=[note('sharp',0,0,28,{accidental:'sharp'}),note('carry',0,1),note('octave',0,2,35),note('natural',0,3,28,{accidental:'natural'}),note('reset',1,0),note('otherStaff',0,1,28,{staff:1})];
  const byId=new Map(compilePlayback(score(events)).notes.map(n=>[n.eventIds[0],n.midi]));
  assert.deepEqual(Object.fromEntries(byId),{sharp:61,carry:61,otherStaff:60,octave:72,natural:60,reset:60});
  const flat=compilePlayback(score([note('a',0,0,30,{accidental:'flat'}),note('b',0,1,30),note('c',1,0,30)])).notes;
  assert.deepEqual(flat.map(n=>n.midi),[63,63,64]);
});

test('dynamics persist per staff while explicit velocity affects only its note',()=>{
  const events=[text('p','p'),note('quiet'),note('independent',0,0,21,{staff:1}),text('mf','mf',0,2),note('medium',0,2),note('override',1,0,28,{velocity:7}),note('after',1,1)];
  const notes=compilePlayback(score(events),{defaultVelocity:88}).notes;
  assert.deepEqual(notes.map(n=>n.velocity),[50,88,80,7,80]);
});

test('all supported dynamic markings map to piano MIDI velocities',()=>{
  const marks=['pp','p','mp','mf','f','ff','fff'],events=[];
  marks.forEach((mark,i)=>{const m=Math.floor(i/4),b=i%4;events.push(note(`n${i}`,m,b),text(`d${i}`,mark,m,b));});
  assert.deepEqual(compilePlayback(score(events)).notes.map(n=>n.velocity),[40,50,64,80,96,112,124]);
  assert.throws(()=>compilePlayback(score([note('bad',0,0,28,{velocity:0})])),/力度/);
  assert.throws(()=>compilePlayback(score(),{defaultVelocity:128}),/力度/);
});

test('ottava affects its staff until the bar ends and never stacks',()=>{
  const events=[note('plain'),symbol('up','ottavaUp',0,1),note('up1',0,1),symbol('again','ottavaUp',0,2),note('up2',0,2),symbol('down','ottavaDown',0,3),note('down1',0,3),note('reset',1,0),note('bass',0,1,28,{staff:1})];
  const byId=new Map(compilePlayback(score(events)).notes.map(n=>[n.eventIds[0],n.midi]));
  assert.deepEqual(Object.fromEntries(byId),{plain:60,up1:72,bass:60,up2:72,down1:48,reset:60});
});

test('tie chains merge to one attack across a bar while slurs retain separate attacks',()=>{
  const tied=[note('a',0,2,28,{endId:'b',linkType:'tie'}),note('b',0,3,28,{endId:'c',linkType:'tie'}),note('c',1,0,28,{duration:2})];
  const merged=compilePlayback(score(tied)).notes;
  assert.equal(merged.length,1);assert.deepEqual(merged[0].eventIds,['a','b','c']);
  assert.equal(merged[0].start,2);assert.equal(merged[0].duration,4);assert.equal(merged[0].releaseTime,6);
  const slurred=[note('a',0,0,28,{endId:'b',linkType:'slur'}),note('b',0,1,32)];
  assert.deepEqual(compilePlayback(score(slurred)).notes.map(n=>n.eventIds),[['a'],['b']]);
});

test('a cross-bar tie carries the original sounding pitch without leaking its accidental',()=>{
  const events=[note('sharp',0,0,28,{accidental:'sharp'}),note('a',0,3,28,{endId:'b',linkType:'tie'}),note('b',1,0),note('later',1,1)];
  const notes=compilePlayback(score(events)).notes;
  assert.deepEqual(notes.map(n=>n.midi),[61,61,60]);
  assert.deepEqual(notes[1].eventIds,['a','b']);assert.equal(notes[1].duration,2);
});

test('pedal from either staff globally extends notes whose keys are released under it',()=>{
  const events=[note('right'),note('left',0,.5,21,{staff:1}),symbol('down','pedal',0,.5,1),symbol('up','pedalUp',0,3,0),note('after',0,3)];
  const notes=compilePlayback(score(events)).notes;
  assert.deepEqual(notes.map(n=>n.duration),[1,1,1]);
  assert.deepEqual(notes.map(n=>n.releaseTime),[3,3,4]);
});

test('unreleased pedal lasts to score end, while pedal pressed after key-off cannot revive a note',()=>{
  const held=compilePlayback(score([note('a'),symbol('down','pedal',0,0,1),symbol('duplicate','pedal',0,2)])).notes[0];
  assert.equal(held.releaseTime,8);
  const past=compilePlayback(score([note('a'),symbol('late','pedal',0,2)])).notes[0];
  assert.equal(past.releaseTime,1);
});

test('same-time pedal release and repress do not bridge the old sustained sound',()=>{
  const events=[note('a'),symbol('down','pedal'),symbol('again','pedal',0,2),symbol('up','pedalUp',0,2,1),note('b',0,2),symbol('finalUp','pedalUp',1,0)];
  const notes=compilePlayback(score(events)).notes;
  assert.deepEqual(notes.map(n=>n.releaseTime),[2,4]);
});

test('repeat start/end play the inclusive measure range twice, deduplicating staff signs',()=>{
  const events=[note('a'),note('b',1),note('c',2),note('d',3),symbol('start','repeatStart',1,2),symbol('startBass','repeatStart',1,0,1),symbol('end','repeatEnd',2,1),symbol('endBass','repeatEnd',2,0,1)];
  const result=compilePlayback(score(events,{measureCount:4}));
  assert.deepEqual(result.notes.map(n=>n.eventIds[0]),['a','b','c','b','c','d']);
  assert.deepEqual(result.notes.map(n=>n.start),[0,4,8,12,16,20]);
  assert.deepEqual(result.notes.map(n=>n.measure),[0,1,2,1,2,3]);
  assert.deepEqual(result.notes.map(n=>n.performanceBeat),[0,4,8,12,16,20]);
  assert.equal(new Set(result.notes.map(n=>n.id)).size,6);assert.equal(result.scoreDuration,24);
});

test('end-only repeat starts at the beginning; an unmatched start and double bars do not repeat',()=>{
  const events=[note('a'),note('b',1),note('c',2),symbol('end','repeatEnd',1)];
  assert.deepEqual(compilePlayback(score(events,{measureCount:3})).notes.map(n=>n.eventIds[0]),['a','b','a','b','c']);
  const plain=[note('a'),note('b',1),symbol('start','repeatStart'),symbol('double','doubleBar'),symbol('final','finalBar',1)];
  assert.deepEqual(compilePlayback(score(plain)).notes.map(n=>n.eventIds[0]),['a','b']);
});

test('nested repeats expand each segment twice and a single-bar repeat is finite',()=>{
  const events=[note('a'),note('b',1),note('c',2),note('d',3),symbol('outer','repeatStart'),symbol('inner','repeatStart',1),symbol('innerEnd','repeatEnd',2),symbol('outerEnd','repeatEnd',3)];
  const result=compilePlayback(score(events,{measureCount:4}));
  assert.deepEqual(result.notes.map(n=>n.eventIds[0]),['a','b','c','b','c','d','a','b','c','b','c','d']);
  assert.equal(result.scoreDuration,48);
  const single=[note('a'),note('b',1),symbol('start','repeatStart'),symbol('end','repeatEnd')];
  assert.deepEqual(compilePlayback(score(single)).notes.map(n=>n.eventIds[0]),['a','a','b']);
});

test('repeat jumps interrupt ties until the continuation is actually adjacent in performance',()=>{
  const events=[note('a',0,3,28,{endId:'b',linkType:'tie'}),note('b',1),symbol('repeat','repeatEnd')];
  const notes=compilePlayback(score(events)).notes;
  assert.deepEqual(notes.map(n=>n.eventIds),[['a'],['a','b']]);
  assert.deepEqual(notes.map(n=>[n.start,n.duration]),[[3,1],[7,2]]);
});

test('pathological repeated ends fail explicitly instead of looping or truncating silently',()=>{
  const events=Array.from({length:13},(_,m)=>symbol(`repeat${m}`,'repeatEnd',m));
  assert.throws(()=>compilePlayback(score(events,{measureCount:13})),/反复结构过于复杂/);
});

test('grace notes lead into the next principal note and stay within nonnegative time',()=>{
  const notes=compilePlayback(score([note('g',0,1,29,{grace:true,duration:8}),note('main',0,1)])).notes;
  close(notes[0].start,.92);close(notes[0].duration,.08);assert.equal(notes[1].start,1);
  const opening=compilePlayback(score([note('g1',0,0,27,{grace:true,duration:8}),note('g2',0,0,29,{grace:true,duration:8}),note('main')],{measureCount:1}));
  assert.deepEqual(opening.notes.map(n=>n.eventIds[0]),['g1','g2','main']);
  close(opening.notes[0].start,0);close(opening.notes[1].start,.08);close(opening.notes[2].start,.16);close(opening.notes[2].duration,.84);
  assert.ok(opening.notes.every(n=>n.start>=0&&n.duration>0));assert.equal(opening.scoreDuration,4);
  const isolated=compilePlayback(score([note('orphan',0,2,29,{grace:true})])).notes[0];
  assert.equal(isolated.start,2);close(isolated.duration,.08);
});

test('compilation is deterministic and does not mutate frozen input objects',()=>{
  const s=score([note('a'),symbol('repeat','repeatEnd')]);
  s.events.forEach(Object.freeze);Object.freeze(s.events);Object.freeze(s);
  const before=JSON.stringify(s),first=compilePlayback(s),second=compilePlayback(s);
  assert.equal(JSON.stringify(s),before);assert.deepEqual(first,second);
});

test('pickup shortens the first bar on every staff while leaving the final bar complete',()=>{
  const events=[note('right',0,0,28,{duration:8}),note('left',0,0,21,{duration:8,staff:1}),note('regularRight',1),note('regularLeft',1,0,21,{staff:1}),note('last',2,3)];
  const result=compilePlayback(score(events,{pickupBeats:.5,measureCount:3}));
  assert.deepEqual(result.notes.map(n=>n.start),[0,0,.5,.5,7.5]);
  assert.deepEqual(result.notes.map(n=>n.performanceBeat),[0,0,.5,.5,7.5]);
  assert.equal(result.scoreDuration,8.5);assert.equal(result.duration,9);
});

test('an empty pickup is short silence and complete blank later measures still count',()=>{
  const result=compilePlayback(score([note('firstWritten',1)],{pickupBeats:.5,measureCount:3}));
  assert.equal(result.notes[0].start,.5);assert.equal(result.scoreDuration,8.5);
  const empty=compilePlayback(score([],{pickupBeats:.5,measureCount:3}));
  assert.deepEqual(empty.notes,[]);assert.equal(empty.scoreDuration,8.5);assert.equal(empty.duration,9);
});

test('dotted and compound-meter pickups use quarter-beat units at the chosen tempo',()=>{
  const dotted=compilePlayback(score([note('pickup',0,0,28,{dots:1}),note('first',1),note('last',2,2)],{beats:3,pickupBeats:1.5,tempo:120,measureCount:3}));
  assert.deepEqual(dotted.notes.map(n=>n.start),[0,.75,3.25]);
  close(dotted.notes[0].duration,.75);close(dotted.scoreDuration,3.75);
  const compound=compilePlayback(score([note('pickup',0,0,28,{duration:16}),note('a',1,0,28,{dots:1}),note('b',1,1.5,30,{dots:1})],{beats:6,beatUnit:8,pickupBeats:.25}));
  assert.deepEqual(compound.notes.map(n=>n.start),[0,.25,1.75]);assert.equal(compound.scoreDuration,3.25);
});

test('ties merge across a pickup boundary without inserting a full-bar gap',()=>{
  const events=[note('a',0,0,28,{duration:8,endId:'b',linkType:'tie'}),note('b',1),note('c',1,1,30)];
  const result=compilePlayback(score(events,{pickupBeats:.5}));
  assert.deepEqual(result.notes.map(n=>n.eventIds),[['a','b'],['c']]);
  assert.deepEqual(result.notes.map(n=>[n.start,n.duration]),[[0,1.5],[1.5,1]]);
  assert.equal(result.scoreDuration,4.5);
});

test('cross-staff pedal markers use the shortened pickup timeline',()=>{
  const events=[note('right',0,0,28,{duration:8}),symbol('down','pedal',0,.125,1),note('left',1,0,21,{staff:1}),symbol('up','pedalUp',1,2)];
  const result=compilePlayback(score(events,{pickupBeats:.5}));
  assert.deepEqual(result.notes.map(n=>n.start),[0,.5]);
  assert.deepEqual(result.notes.map(n=>n.releaseTime),[2.5,2.5]);
  assert.equal(result.scoreDuration,4.5);
});

test('a normal repeat after a pickup does not replay or shorten the pickup again',()=>{
  const events=[note('pickup',0,0,28,{duration:8}),note('a',1),note('b',2),symbol('start','repeatStart',1),symbol('end','repeatEnd',2)];
  const result=compilePlayback(score(events,{pickupBeats:.5,measureCount:3}));
  assert.deepEqual(result.notes.map(n=>n.eventIds[0]),['pickup','a','b','a','b']);
  assert.deepEqual(result.notes.map(n=>n.performanceBeat),[0,.5,4.5,8.5,12.5]);
  assert.equal(result.scoreDuration,16.5);
});

test('end-only repeats replay measure zero with its short pickup capacity each time',()=>{
  const events=[note('pickup',0,0,28,{duration:8}),note('a',1),note('b',2),symbol('end','repeatEnd',1)];
  const result=compilePlayback(score(events,{pickupBeats:.5,measureCount:3}));
  assert.deepEqual(result.notes.map(n=>n.eventIds[0]),['pickup','a','pickup','a','b']);
  assert.deepEqual(result.notes.map(n=>n.start),[0,.5,4.5,5,9]);
  assert.equal(result.scoreDuration,13);
});

test('a repeated pickup interrupts its first tie but joins the actual final continuation',()=>{
  const events=[note('a',0,0,28,{duration:8,endId:'b',linkType:'tie'}),note('b',1),symbol('repeat','repeatEnd')];
  const result=compilePlayback(score(events,{pickupBeats:.5}));
  assert.deepEqual(result.notes.map(n=>n.eventIds),[['a'],['a','b']]);
  assert.deepEqual(result.notes.map(n=>[n.start,n.duration]),[[0,.5],[.5,1.5]]);
  assert.equal(result.scoreDuration,5);
});

test('the shortest pickup accommodates opening grace notes without negative time or moving the next bar',()=>{
  const events=[note('grace',0,0,29,{grace:true}),note('pickup',0,0,28,{duration:32}),note('main',1)];
  const result=compilePlayback(score(events,{pickupBeats:.125}));
  assert.deepEqual(result.notes.map(n=>n.start),[0,.0625,.125]);
  assert.deepEqual(result.notes.map(n=>n.duration),[.0625,.0625,1]);
  assert.equal(result.scoreDuration,4.125);
});
