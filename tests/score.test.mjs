import test from 'node:test';
import assert from 'node:assert/strict';
import {renderScore,hitTest,eventPosition,toolGlyph,SCORE_LAYOUT} from '../web/score.mjs';
const blank=(overrides={})=>({title:'Test',subtitle:'',tempo:96,beats:4,beatUnit:4,staffCount:2,measureCount:4,events:[],...overrides});
const note=(overrides={})=>({id:'n1',type:'note',staff:0,measure:0,beat:0,pitch:28,duration:4,dots:0,tuplet:1,grace:false,small:false,...overrides});

test('grand staff renders ten staff lines, no external glyph dependency, and escaped text',()=>{
  const svg=renderScore(blank({title:'<script>&"',subtitle:'hello'}));
  assert.equal((svg.match(/stroke="#89948f"/g)||[]).length,10);
  assert.match(svg,/&lt;script&gt;&amp;&quot;/);
  assert.doesNotMatch(svg,/<script|(?:href|src)="https?:|@font-face|<image/);
  assert.match(svg,/viewBox="0 0 1100 /);
});

test('staff and pitch mapping uses middle C ledger line in treble',()=>{
  const score=blank(), event=note();
  const p=eventPosition(score,event);
  assert.equal(p.y,SCORE_LAYOUT.top+60);
  assert.deepEqual(hitTest(score,p.x,p.y),{staff:0,measure:0,beat:0,pitch:28});
  const bass=note({staff:1,pitch:21,measure:2,beat:1});
  const b=eventPosition(score,bass);
  assert.deepEqual(hitTest(score,b.x,b.y),{staff:1,measure:2,beat:1,pitch:21});
});

test('hitTest respects compound meter, system wrapping, and paper margins',()=>{
  const score=blank({measureCount:8,beats:6,beatUnit:8});
  const n=note({measure:6,staff:1,beat:1.5,pitch:24}), p=eventPosition(score,n);
  assert.deepEqual(hitTest(score,p.x,p.y),{staff:1,measure:6,beat:1.5,pitch:24});
  assert.equal(hitTest(score,550,55),null);
  assert.equal(hitTest(score,-1,180),null);
  assert.equal(hitTest(score,200,99999),null);
});

test('clef changes alter the pitch placement and hit mapping',()=>{
  const clef={id:'c1',type:'symbol',symbol:'bass',staff:0,measure:1,beat:0};
  const score=blank({events:[clef]}),n=note({measure:1,pitch:26}),p=eventPosition(score,n);
  assert.equal(p.y,SCORE_LAYOUT.top);
  assert.equal(hitTest(score,p.x,p.y).pitch,26);
});

test('notes, rests, tuplets, selected events and connections render',()=>{
  const events=[note({pitch:28,duration:8,tuplet:3}),note({id:'n2',beat:1/3,pitch:29,duration:8,tuplet:3}),note({id:'n3',beat:2/3,pitch:30,duration:8,tuplet:3}),note({id:'r1',type:'rest',measure:1,accidental:'flat'}),{id:'t1',type:'symbol',symbol:'tie',staff:0,measure:0,beat:0,endId:'n2'}];
  const svg=renderScore(blank({events}),{selectedId:'n1'});
  assert.match(svg,/data-event-id="n1"/);
  assert.match(svg,/class="score-event is-selected"/);
  assert.match(svg,/>3<\/text>/);
  assert.match(svg,/C[0-9.]+ [0-9.]+ [0-9.]+ [0-9.]+ [0-9.]+ [0-9.]+/);
  assert.doesNotMatch(svg,/NaN|undefined/);
});

test('all symbol tools and all note/rest durations produce valid coordinates',()=>{
  const symbols=['treble','bass','pedal','pedalUp','ottavaUp','ottavaDown','repeatStart','repeatEnd','doubleBar','finalBar','tie','slur'];
  const events=symbols.map((symbol,i)=>({id:`s${i}`,type:'symbol',symbol,staff:i%2,measure:Math.floor(i/3),beat:i%3}));
  [1,2,4,8,16,32].forEach((duration,i)=>{events.push(note({id:`n${i}`,duration,measure:i%4,staff:i%2,beat:1,dots:1,accidental:['sharp','flat','natural'][i%3],grace:i===3,small:i===4}));events.push(note({id:`r${i}`,type:'rest',duration,measure:i%4,staff:i%2,beat:2}));});
  const svg=renderScore(blank({events}));
  assert.doesNotMatch(svg,/NaN|undefined/);
  assert.equal((svg.match(/data-event-id=/g)||[]).length,events.length);
});

test('toolbar glyphs are vector SVG icons without missing font glyphs',()=>{
  for(const kind of ['note','rest'])for(const duration of [1,2,4,8,16,32]){
    const svg=toolGlyph(kind,duration);
    assert.match(svg,/viewBox="0 0 40 40"/);
    assert.doesNotMatch(svg,/NaN|undefined/);
  }
  for(const symbol of ['treble','bass','pedal','pedalUp','ottavaUp','ottavaDown','repeatStart','repeatEnd','doubleBar','finalBar','tie','slur'])assert.ok(toolGlyph('symbol',symbol).length>200);
});

test('compact grand staff fits a 274-unit page and retains consistent pitch hit mapping',()=>{
  const s=blank({compact:true});
  assert.match(renderScore(s),/viewBox="0 0 1100 274"/);
  assert.equal(eventPosition(s,note({pitch:38})).y,84);
  assert.equal(eventPosition(s,note({staff:1,pitch:26})).y,184);
  for(const staff of [0,1])for(const measure of [0,3]){
    const n=note({staff,measure,beat:2,pitch:staff?21:32}),p=eventPosition(s,n);
    assert.deepEqual(hitTest(s,p.x,p.y),{staff,measure,beat:2,pitch:n.pitch});
  }
  assert.equal(hitTest(s,550,30),null);
});

test('compact layout also maps additional staves and later systems without mutating the score',()=>{
  const s=blank({compact:true,staffCount:6,measureCount:8});
  for(const staff of [0,3,5])for(const measure of [0,5]){
    const n=note({staff,measure,beat:1,pitch:staff?21:32}),p=eventPosition(s,n);
    assert.deepEqual(hitTest(s,p.x,p.y),{staff,measure,beat:1,pitch:n.pitch});
  }
  assert.equal(Object.getOwnPropertySymbols(s).length,0);
  assert.doesNotMatch(renderScore(s),/NaN|undefined/);
});

test('annotation hit regions stay below same-beat notes and selection paint never captures taps',()=>{
  const s=blank({compact:true,events:[note({pitch:32}),{id:'d1',type:'text',staff:0,measure:0,beat:0,text:'mp'},{id:'p1',type:'symbol',symbol:'pedal',staff:0,measure:0,beat:0}]});
  const svg=renderScore(s,{selectedId:'n1'});
  const groups=[...svg.matchAll(/<g class="score-event[^>]+data-event-id="([^"]+)"[\s\S]*?<rect class="event-hit" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)];
  const boxes=Object.fromEntries(groups.map(m=>[m[1],{x:+m[2],y:+m[3],width:+m[4],height:+m[5]}]));
  assert.equal(boxes.n1.height,20);
  assert.ok(boxes.d1.y>120,'dynamic region begins below the F4 notehead');
  assert.ok(boxes.p1.y>120,'pedal region begins below the F4 notehead');
  assert.equal((svg.match(/tabindex="0"/g)||[]).length,3);
  assert.match(svg,/opacity="\.10" pointer-events="none"/);
});
