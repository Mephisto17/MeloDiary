import test from 'node:test';
import assert from 'node:assert/strict';
import {synthesizePianoNote, renderTimelinePCM, midiFrequency, playbackDuration} from '../web/piano.mjs';

const rms = data => Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);

test('piano strike has audible harmonics and a quiet continuous start/end', () => {
  const sampleRate = 22050;
  const note = synthesizePianoNote({midi: 69, velocity: 96, sampleRate, heldDuration: .8});
  assert.ok(note[0] === 0);
  assert.ok(Math.abs(note.at(-1)) < 1e-5);
  assert.ok(note.every(Number.isFinite));
  function amplitude(hz) {
    let sine = 0, cosine = 0;
    const first = Math.floor(sampleRate * .04), last = Math.floor(sampleRate * .35);
    for (let i = first; i < last; i++) {
      sine += note[i] * Math.sin(2 * Math.PI * hz * i / sampleRate);
      cosine += note[i] * Math.cos(2 * Math.PI * hz * i / sampleRate);
    }
    return Math.hypot(sine, cosine) / (last - first);
  }
  const fundamental = amplitude(midiFrequency(69));
  assert.ok(fundamental > .01);
  assert.ok(amplitude(midiFrequency(69) * 2) > fundamental * .12, 'strike must contain a second partial');
});

test('forte has substantially greater RMS than piano for the same key', () => {
  const quiet = synthesizePianoNote({midi: 60, velocity: 42, sampleRate: 22050, heldDuration: .5});
  const loud = synthesizePianoNote({midi: 60, velocity: 112, sampleRate: 22050, heldDuration: .5});
  assert.ok(rms(loud) > rms(quiet) * 3);
  const silence = synthesizePianoNote({midi: 60, velocity: 0, sampleRate: 22050});
  assert.equal(rms(silence), 0);
});

test('pedal extends the string tail beyond a released key', () => {
  const start = {midi: 57, velocity: 90, start: 0, duration: .2};
  const dry = renderTimelinePCM({notes: [{...start, releaseTime: .2}], duration: 1.6}, {sampleRate: 22050});
  const pedal = renderTimelinePCM({notes: [{...start, releaseTime: 1.2}], duration: 1.6}, {sampleRate: 22050});
  const first = Math.floor(22050 * .7), last = Math.floor(22050 * .9);
  assert.equal(rms(dry.channels[0].slice(first, last)), 0);
  assert.ok(rms(pedal.channels[0].slice(first, last)) > .01);
});

test('dense 64-note chords stay finite and below the master limit', () => {
  const notes = Array.from({length: 64}, (_, i) => ({midi: 48 + i % 24, velocity: 127,
    start: 0, duration: .12, releaseTime: .12}));
  const audio = renderTimelinePCM({notes, duration: .5}, {sampleRate: 8000, volume: 1});
  let peak = 0;
  for (const channel of audio.channels) {
    for (const value of channel) {
      assert.ok(Number.isFinite(value));
      peak = Math.max(peak, Math.abs(value));
    }
  }
  assert.ok(peak > .1 && peak < .98);
});

test('all presets are deterministic and the complete release fits the render duration', () => {
  for (const tone of ['studio', 'soft', 'bright']) {
    const options = {midi: 76, velocity: 80, sampleRate: 16000, tone, heldDuration: .3};
    assert.deepEqual(synthesizePianoNote(options), synthesizePianoNote(options));
  }
  const duration = playbackDuration({notes: [{midi: 60, start: 1, duration: .5, releaseTime: 2}]});
  assert.ok(duration > 2 && duration < 2.4);
  assert.equal(playbackDuration({notes: [], duration: 0}), 0);
  assert.throws(() => synthesizePianoNote({midi: NaN}), /MIDI/);
});
