import {eventLength,measureCapacity,validateScore} from './model.mjs';

const EPSILON=1e-6;
const MAX_PERFORMED_MEASURES=4096;
const MAX_PERFORMED_EVENTS=200000;
const DYNAMIC_VELOCITIES=Object.freeze({pp:40,p:50,mp:64,mf:80,f:96,ff:112,fff:124});
const SEMITONES=[0,2,4,5,7,9,11];
const validVelocity=value=>Number.isInteger(value)&&value>=1&&value<=127;

/**
 * Repeat signs belong to the printed barlines, regardless of where the user
 * clicked inside the measure. Identical signs on several staves are one sign.
 * Pair signs before expanding, so nested repeats have a finite syntax tree;
 * an unmatched end sign repeats from the beginning. Each region plays twice.
 */
function expandMeasures(score){
  const starts=new Set(),ends=new Set();
  for(const e of score.events){
    if(e.type!=='symbol')continue;
    if(e.symbol==='repeatStart')starts.add(e.measure);
    if(e.symbol==='repeatEnd')ends.add(e.measure);
  }
  const pending=[],regions=[];
  for(let measure=0;measure<score.measureCount;measure++){
    if(starts.has(measure))pending.push(measure);
    if(ends.has(measure))regions.push({start:pending.pop()??0,end:measure,children:[]});
  }
  regions.sort((a,b)=>a.start-b.start||b.end-a.end);
  const root={start:0,end:score.measureCount-1,children:[]},parents=[root];
  for(const region of regions){
    while(parents.length>1&&(region.start<parents.at(-1).start||region.end>parents.at(-1).end))parents.pop();
    parents.at(-1).children.push(region);parents.push(region);
  }
  const order=[];
  const append=measure=>{
    if(order.length>=MAX_PERFORMED_MEASURES)throw Error('反复结构过于复杂，展开后超过 4096 小节。');
    order.push(measure);
  };
  function emit(region){
    let measure=region.start;
    for(const child of region.children){
      while(measure<child.start)append(measure++);
      emit(child);emit(child);
      measure=child.end+1;
    }
    while(measure<=region.end)append(measure++);
  }
  emit(root);
  return order;
}

const naturalMidi=pitch=>12*(Math.floor(pitch/7)+1)+SEMITONES[((pitch%7)+7)%7];
const priority=e=>e.type==='text'||e.type==='symbol'?0:e.grace?1:2;

/** Place ornaments before the following principal note on the same staff. */
function arrangeGraceNotes(notes,secondsPerBeat,scoreDuration){
  const graceUnit=Math.min(.08,secondsPerBeat/4);
  const byStaff=new Map();
  for(const note of notes){
    if(!byStaff.has(note.staff))byStaff.set(note.staff,[]);
    byStaff.get(note.staff).push(note);
  }
  for(const staffNotes of byStaff.values()){
    staffNotes.sort((a,b)=>a.performanceBeat-b.performanceBeat||Number(b.grace)-Number(a.grace)||a.order-b.order);
    const principals=staffNotes.filter(n=>!n.grace),groups=new Map();
    let principalIndex=0;
    for(const ornament of staffNotes.filter(n=>n.grace)){
      while(principalIndex<principals.length&&principals[principalIndex].performanceBeat<ornament.performanceBeat-EPSILON)principalIndex++;
      const anchor=principals[principalIndex];
      if(!anchor){
        // An isolated ornament is still audible at its written position.
        ornament.duration=Math.min(graceUnit,Math.max(0,scoreDuration-ornament.start));
        continue;
      }
      if(!groups.has(anchor))groups.set(anchor,[]);
      groups.get(anchor).push(ornament);
    }
    for(const [anchor,ornaments] of groups){
      let budget=Math.min(graceUnit*ornaments.length,anchor.start),end=anchor.start;
      if(end<=EPSILON){
        // At time zero, borrow from the principal note instead of creating
        // negative audio times or shifting the complete score to the right.
        budget=Math.min(graceUnit*ornaments.length,anchor.duration/2);
        end=budget;anchor.start=budget;anchor.duration-=budget;
      }
      const step=budget/ornaments.length;
      ornaments.forEach((ornament,index)=>{ornament.start=end-budget+index*step;ornament.duration=step;});
    }
  }
}

function pedalIntervals(markers,scoreDuration){
  // Re-pedalling at the same instant releases the previous pedal first.
  markers.sort((a,b)=>a.time-b.time||(a.down?1:0)-(b.down?1:0)||a.order-b.order);
  const intervals=[];let downAt=null;
  for(const marker of markers){
    if(marker.down){if(downAt===null)downAt=marker.time;}
    else if(downAt!==null){intervals.push({start:downAt,end:marker.time});downAt=null;}
  }
  if(downAt!==null)intervals.push({start:downAt,end:scoreDuration});
  return intervals;
}

/**
 * Compile a score into independent piano attacks, with times in seconds.
 * This function never mutates the score or reads browser/audio state.
 * secondsPerBeat uses the quarter-note beat used by the notation data model.
 */
export function compilePlayback(rawScore,{defaultVelocity=80}={}){
  if(!validVelocity(defaultVelocity))throw Error('默认力度必须是 1 到 127 的整数。');
  const score=validateScore({...rawScore,tempo:rawScore?.tempo??96});
  const secondsPerBeat=60/score.tempo,order=expandMeasures(score);
  let performedBeats=0;
  const measureStarts=order.map(measure=>{
    const start=performedBeats;performedBeats+=measureCapacity(score,measure);return start;
  });
  const scoreDuration=performedBeats*secondsPerBeat;
  const eventsByMeasure=Array.from({length:score.measureCount},()=>[]);
  score.events.forEach((e,index)=>{
    if(e.type==='note'&&e.velocity!==undefined&&!validVelocity(e.velocity))throw Error('音符力度必须是 1 到 127 的整数。');
    eventsByMeasure[e.measure].push({event:e,order:index});
  });
  for(const events of eventsByMeasure)events.sort((a,b)=>a.event.beat-b.event.beat||priority(a.event)-priority(b.event)||a.order-b.order);
  const dynamics=Array(score.staffCount).fill(defaultVelocity),rawNotes=[],pedals=[];
  let performedEvents=0;
  for(let occurrence=0;occurrence<order.length;occurrence++){
    const measure=order[occurrence],accidentals=new Map(),octaves=new Map();
    for(const item of eventsByMeasure[measure]){
      if(++performedEvents>MAX_PERFORMED_EVENTS)throw Error('反复结构过于复杂，展开后的乐谱元素过多。');
      const e=item.event,performanceBeat=measureStarts[occurrence]+e.beat,start=performanceBeat*secondsPerBeat;
      if(e.type==='text'){
        const mark=e.text.trim().toLowerCase();
        if(Object.hasOwn(DYNAMIC_VELOCITIES,mark))dynamics[e.staff]=DYNAMIC_VELOCITIES[mark];
      }else if(e.type==='symbol'){
        if(e.symbol==='ottavaUp')octaves.set(e.staff,12);
        else if(e.symbol==='ottavaDown')octaves.set(e.staff,-12);
        else if(e.symbol==='pedal'||e.symbol==='pedalUp')pedals.push({time:start,down:e.symbol==='pedal',order:item.order});
      }else if(e.type==='note'){
        const accidentalKey=`${e.staff}:${e.pitch}`;
        if(e.accidental!==null)accidentals.set(accidentalKey,e.accidental==='sharp'?1:e.accidental==='flat'?-1:0);
        const midi=naturalMidi(e.pitch)+(accidentals.get(accidentalKey)??0)+(octaves.get(e.staff)??0);
        if(!Number.isInteger(midi)||midi<0||midi>127)throw Error('音符音高超出 MIDI 可播放范围。');
        rawNotes.push({event:e,id:`${e.id}@${occurrence}`,midi,velocity:e.velocity??dynamics[e.staff],start,duration:eventLength(e)*secondsPerBeat,staff:e.staff,measure,performanceBeat,grace:e.grace,order:item.order});
      }
    }
  }
  arrangeGraceNotes(rawNotes,secondsPerBeat,scoreDuration);
  rawNotes.sort((a,b)=>a.start-b.start||a.staff-b.staff||a.order-b.order);
  const byEvent=new Map();
  for(const note of rawNotes){if(!byEvent.has(note.event.id))byEvent.set(note.event.id,[]);byEvent.get(note.event.id).push(note);}
  const consumed=new Set(),notes=[];
  for(const first of rawNotes){
    if(consumed.has(first))continue;
    const chain=[first];let last=first;
    while(last.event.linkType==='tie'&&last.event.endId){
      const targetBeat=last.performanceBeat+eventLength(last.event);
      const next=byEvent.get(last.event.endId)?.find(n=>!consumed.has(n)&&Math.abs(n.performanceBeat-targetBeat)<=EPSILON);
      if(!next)break; // A repeat jump can interrupt a printed cross-bar tie.
      consumed.add(next);chain.push(next);last=next;
    }
    const duration=Math.max(0,last.start+last.duration-first.start);
    notes.push({id:first.id,eventIds:chain.map(n=>n.event.id),midi:first.midi,velocity:first.velocity,start:first.start,duration,releaseTime:first.start+duration,staff:first.staff,measure:first.measure,performanceBeat:first.performanceBeat,grace:first.grace});
  }
  const intervals=pedalIntervals(pedals,scoreDuration);
  for(const note of notes){
    const held=intervals.find(p=>p.start<=note.releaseTime+EPSILON&&p.end>note.releaseTime+EPSILON);
    if(held)note.releaseTime=held.end;
  }
  notes.sort((a,b)=>a.start-b.start||a.staff-b.staff||a.id.localeCompare(b.id));
  const lastRelease=notes.reduce((latest,n)=>Math.max(latest,n.releaseTime),scoreDuration);
  return {notes,duration:lastRelease+.5,scoreDuration,secondsPerBeat};
}
