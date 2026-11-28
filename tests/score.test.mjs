import test from 'node:test';
import assert from 'node:assert/strict';
import {renderScore,hitTest,eventPosition,measureGeometry,notesInRect,toolGlyph,SCORE_LAYOUT} from '../web/score.mjs';
import {ENGRAVING_CLEFS,BRAVURA_STAFF_SPACE} from '../web/assets/engraving/clefs.mjs';
import {readFile} from 'node:fs/promises';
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

test('multiple selected notes are green while actively playing notes take orange precedence',()=>{
  const s=blank({events:[note({id:'first'}),note({id:'second',beat:1}),note({id:'third',beat:2})]});
  for(const selectedIds of [['first','second'],new Set(['first','second'])]){
    const svg=renderScore(s,{selectedIds,activeIds:new Set(['second'])});
    assert.match(svg,/<g class="score-event is-selected" data-event-id="first"[^>]*color="#168477"/);
    assert.match(svg,/<g class="score-event is-selected is-active" data-event-id="second"[^>]*color="#d77925"/);
    assert.match(svg,/<g class="score-event" data-event-id="third"[^>]*color="#243332"/);
  }
  const svg=renderScore(s,{selectedId:'third',selectedIds:['first'],activeIds:['second']});
  assert.match(svg,/<g class="score-event is-selected" data-event-id="third"/);
  assert.match(svg,/<g class="score-event is-active" data-event-id="second"/);
});

test('box selection spans staves and systems in either drag direction and excludes annotations',()=>{
  const events=[note({id:'top',pitch:32}),note({id:'bass',staff:1,pitch:21}),note({id:'later',staff:1,measure:4,pitch:21}),{id:'text',type:'text',staff:0,measure:0,beat:0,text:'mf'},note({id:'rest',type:'rest',beat:1})];
  for(const compact of [false,true]){
    const s=blank({compact,events,measureCount:8}),a=eventPosition(s,events[0]),b=eventPosition(s,events[2]);
    const rect={x1:a.x-10,y1:a.y-10,x2:b.x+10,y2:b.y+10};
    assert.deepEqual(notesInRect(s,rect),['top','bass','later']);
    assert.deepEqual(notesInRect(s,{x1:rect.x2,y1:rect.y2,x2:rect.x1,y2:rect.y1}),['top','bass','later']);
    assert.deepEqual(notesInRect(s,{x1:800,y1:0,x2:900,y2:500}),[]);
  }
});

test('box selection uses actual noteheads rather than stems or a broad event region',()=>{
  const e=note({id:'head',pitch:32}),s=blank({events:[e]}),p=eventPosition(s,e);
  assert.deepEqual(notesInRect(s,{x1:p.x+5,y1:p.y-2,x2:p.x+8,y2:p.y+2}),['head'],'partial head intersects even if its center is outside');
  assert.deepEqual(notesInRect(s,{x1:p.x+4,y1:p.y-30,x2:p.x+8,y2:p.y-20}),[],'stem alone is not box selected');
  assert.deepEqual(notesInRect(s,{x1:p.x+6.1,y1:p.y+4.3,x2:p.x+7,y2:p.y+5}),[],'box outside the rotated ellipse is not selected');
  assert.deepEqual(notesInRect(s,{x1:NaN,y1:0,x2:100,y2:200}),[]);
});

test('professional clefs use the pinned Bravura outline at G4 and F3 staff-line anchors',async()=>{
  const s=blank(),svg=renderScore(s);
  assert.equal(BRAVURA_STAFF_SPACE,250);
  assert.match(svg,/data-engraving-clef="treble" transform="translate\([^)]* 184\) scale\(0\.048 -0\.048\)"/);
  assert.match(svg,/data-engraving-clef="bass" transform="translate\([^)]* 286\) scale\(0\.048 -0\.048\)"/);
  assert.ok(svg.includes(ENGRAVING_CLEFS.gClef.path));
  assert.ok(svg.includes(ENGRAVING_CLEFS.fClef.path));
  assert.ok(toolGlyph('symbol','treble').includes(ENGRAVING_CLEFS.gClef.path));
  assert.ok(toolGlyph('symbol','bass').includes(ENGRAVING_CLEFS.fClef.path));
  const source=JSON.parse(await readFile(new URL('../web/assets/engraving/provenance.json',import.meta.url),'utf8'));
  assert.equal(source.repository,'steinbergmedia/bravura');
  assert.equal(source.fontSha256,'cdf0f893ee1fdb64b7f6713d71ee0dcfc349c0ac01429a8e451b01a9e79f5f3b');
  const license=await readFile(new URL('../web/assets/engraving/OFL.txt',import.meta.url),'utf8');
  assert.match(license,/SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(license,/Steinberg Media Technologies GmbH/);
});

test('pickup uses a narrow first bar and full-capacity following bars without changing later systems',()=>{
  const s=blank({pickupBeats:1,measureCount:8}),normal=blank({measureCount:8});
  const first=measureGeometry(s,0),next=measureGeometry(s,1),fourth=measureGeometry(s,3);
  assert.equal(first.capacity,1);assert.equal(next.capacity,4);
  assert.ok(first.width<next.width);
  assert.equal(first.right,next.left);
  assert.ok(Math.abs(fourth.right-1062)<1e-9);
  assert.deepEqual(measureGeometry(s,4),measureGeometry(normal,4));
  const svg=renderScore(s);
  assert.match(svg,/>弱起<\/text>/);
  assert.match(svg,/data-measure="0" data-measure-number="0"/);
  assert.match(svg,/data-measure="1" data-measure-number="1"/);
  assert.match(svg,/>4<\/text>/);
});

test('pickup insertion coordinates and box selection agree at eighth-beat resolution in both layouts',()=>{
  for(const compact of [false,true])for(const pickupBeats of [.125,.375,1,1.5,3.875]){
    const beat=Math.max(0,pickupBeats-.125),e=note({id:'pickup',beat,pitch:32});
    const s=blank({pickupBeats,compact,measureCount:8,events:[e,note({id:'complete',measure:1,beat:3.5,pitch:34}),note({id:'later',staff:1,measure:4,beat:2,pitch:21})]});
    for(const event of s.events){
      const p=eventPosition(s,event);
      assert.deepEqual(hitTest(s,p.x,p.y),{staff:event.staff,measure:event.measure,beat:event.beat,pitch:event.pitch});
      assert.deepEqual(notesInRect(s,{x1:p.x-2,y1:p.y-2,x2:p.x+2,y2:p.y+2}),[event.id]);
    }
  }
});

test('pickup eighth-note beams respect the incomplete beat at the beginning of 4/4',()=>{
  const events=[0,.5,1].map((beat,i)=>note({id:`pickup-${i}`,beat,pitch:32,duration:8}));
  const s=blank({pickupBeats:1.5,events});
  const a=eventPosition(s,events[1]),b=eventPosition(s,events[2]);
  const primary=[...renderScore(s).matchAll(/<g fill="#243332"><path d="M([\d.]+) [\d.]+H([\d.]+)v4\.3H/g)];
  assert.equal(primary.length,1);
  assert.ok(Math.abs(+primary[0][1]-(a.x+6))<.02);
  assert.ok(Math.abs(+primary[0][2]-(b.x+6))<.02);
});
