import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {renderTimelinePCM} from '../web/piano.mjs';

// An original short phrase, synthesized by the exact PCM engine used in the app.
const notes = [];
const melody = [72, 76, 79, 76, 74, 77, 81, 79, 76, 74, 72, 67, 72, 76, 74, 72];
melody.forEach((midi, i) => notes.push({id: `melody-${i}`, midi,
  velocity: i < 8 ? 72 : 96, start: i * .55, duration: .46, releaseTime: i * .55 + .7}));
[[48, 55, 60], [45, 52, 57], [53, 60, 65], [43, 50, 55]].forEach((chord, bar) => {
  chord.forEach((midi, index) => notes.push({midi, velocity: 57 + index * 4,
    start: bar * 2.2 + index * .09, duration: 1.4, releaseTime: bar * 2.2 + 2.05}));
});
const audio = renderTimelinePCM({notes, duration: 10}, {tone: 'studio', sampleRate: 44100, volume: .8});
const channelCount = audio.channels.length;
const wav = Buffer.alloc(44 + audio.length * channelCount * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(channelCount, 22);
wav.writeUInt32LE(audio.sampleRate, 24);
wav.writeUInt32LE(audio.sampleRate * channelCount * 2, 28);
wav.writeUInt16LE(channelCount * 2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(wav.length - 44, 40);
for (let frame = 0; frame < audio.length; frame++) {
  for (let channel = 0; channel < channelCount; channel++) {
    const value = Math.max(-1, Math.min(1, audio.channels[channel][frame]));
    wav.writeInt16LE(Math.round(value * 32767), 44 + (frame * channelCount + channel) * 2);
  }
}
const output = resolve(process.argv[2] || 'MeloDiary-piano-demo.wav');
await writeFile(output, wav);
console.log(`Wrote ${audio.duration.toFixed(1)}s stereo PCM WAV (${wav.length} bytes): ${output}`);
