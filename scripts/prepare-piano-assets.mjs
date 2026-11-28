/**
 * Rebuild the redistributable Salamander mobile sample bank.
 * Requires Node 22+, curl, FFmpeg + ffprobe with libmp3lame.
 * Example:
 * node scripts/prepare-piano-assets.mjs --ffmpeg /path/ffmpeg --ffprobe /path/ffprobe
 * Optional: --cache-dir /path/outside/git --proxy http://127.0.0.1:7890 --jobs 6
 * Raw files are authenticated against their pinned Git blob SHA-1; source and output
 * SHA-256 digests are written to provenance.json. This does not download the whole repo.
 */
import {readFile, writeFile, mkdir, copyFile, rename, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname, resolve, join} from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flags = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  if (!process.argv[i].startsWith('--') || !process.argv[i + 1]) throw new Error('Expected --flag value');
  flags.set(process.argv[i].slice(2), process.argv[i + 1]);
}
const ffmpeg = flags.get('ffmpeg') || process.env.FFMPEG || 'ffmpeg';
const ffprobe = flags.get('ffprobe') || process.env.FFPROBE || 'ffprobe';
const cache = resolve(flags.get('cache-dir') || join(repo, '..', 'piano-source', 'cache'));
const proxy = flags.get('proxy') || process.env.HTTPS_PROXY || '';
const jobs = Math.max(1, Math.min(12, Number(flags.get('jobs') || 6)));
const output = join(repo, 'web', 'assets', 'piano');
const source = JSON.parse((await readFile(join(repo, 'scripts', 'piano-sources.json'), 'utf8')).replace(/^\uFEFF/, ''));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const gitBlob = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
const rawUrl = path => `https://raw.githubusercontent.com/${source.repository}/${source.commit}/${path.split('/').map(encodeURIComponent).join('/')}`;
const sourceUrl = `https://github.com/${source.repository}/tree/${source.commit}`;
const audioFiles = source.files.filter(file => file.kind === 'audio');
const metadata = source.files.filter(file => file.kind !== 'audio');
await mkdir(cache, {recursive: true});
await mkdir(output, {recursive: true});

function command(executable, args) {
  return new Promise((resolveCommand, reject) => {
    const child = spawn(executable, args, {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '', stderr = '';
    child.stdout.on('data', data => stdout += data);
    child.stderr.on('data', data => stderr += data);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolveCommand(stdout) :
      reject(new Error(`${executable} failed (${code}): ${stderr.slice(-3000)}`)));
  });
}

async function parallel(items, callback) {
  let cursor = 0;
  return Promise.all(Array.from({length: Math.min(jobs, items.length)}, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await callback(items[index], index);
    }
  }));
}

async function downloaded(file) {
  const target = join(cache, ...file.path.split('/'));
  let data;
  try {data = await readFile(target);} catch { /* First preparation has no raw cache. */ }
  if (!data || gitBlob(data) !== file.gitBlobSha) {
    await mkdir(dirname(target), {recursive: true});
    const temporary = target + '.download';
    const args = ['--fail', '--silent', '--show-error', '--location', '--retry', '6',
      '--retry-all-errors', '--retry-delay', '1', '--max-time', '180', '--output', temporary];
    if (proxy) args.push('--proxy', proxy);
    args.push(rawUrl(file.path));
    await command(process.platform === 'win32' ? 'curl.exe' : 'curl', args);
    data = await readFile(temporary);
    if (gitBlob(data) !== file.gitBlobSha || data.length !== file.bytes) {
      await rm(temporary, {force: true});
      throw new Error(`Source integrity mismatch: ${file.path}`);
    }
    await rename(temporary, target);
  }
  file.sourceSha256 = sha256(data);
  file.sourceUrl = rawUrl(file.path);
  return target;
}

console.log(`Downloading ${source.files.length} pinned files (${source.commit})...`);
let downloadedCount = 0;
await parallel(source.files, async file => {
  await downloaded(file);
  downloadedCount++;
  if (downloadedCount % 15 === 0 || downloadedCount === source.files.length) {
    console.log(`Verified sources ${downloadedCount}/${source.files.length}`);
  }
});

const ffmpegVersion = (await command(ffmpeg, ['-version'])).split(/\r?\n/)[0];
const ffprobeVersion = (await command(ffprobe, ['-version'])).split(/\r?\n/)[0];
const converted = [];
let convertedCount = 0;
await parallel(audioFiles, async file => {
  const input = join(cache, ...file.path.split('/'));
  const info = JSON.parse(await command(ffprobe, ['-v', 'error', '-show_entries',
    'format=duration:stream=sample_rate,channels,bits_per_raw_sample', '-of', 'json', input]));
  const originalDuration = Number(info.format.duration);
  const duration = Math.min(originalDuration, 12);
  const fadeStart = Math.max(0, duration - .25);
  const filename = `v${file.sourceLayer}/${String(file.midi).padStart(3, '0')}.mp3`;
  const target = join(output, ...filename.split('/'));
  await mkdir(dirname(target), {recursive: true});
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '1',
    '-i', input, '-map', '0:a:0', '-map_metadata', '-1', '-t', duration.toFixed(6),
    '-af', `aresample=32000:filter_size=64:phase_shift=10:cutoff=0.97,afade=t=out:st=${fadeStart.toFixed(6)}:d=0.25`,
    '-ac', '1', '-ar', '32000', '-c:a', 'libmp3lame', '-b:a', '96k',
    '-write_xing', '1', '-id3v2_version', '3', '-metadata', 'artist=Alexander Holm',
    '-metadata', `title=Salamander Grand Piano v3 / MIDI ${file.midi} / v${file.sourceLayer}`,
    '-metadata', 'copyright=CC BY 3.0 https://creativecommons.org/licenses/by/3.0/', target];
  await command(ffmpeg, args);
  const data = await readFile(target);
  const entry = {midi: file.midi, file: filename, duration: Number(duration.toFixed(6)),
    sourceLayer: file.sourceLayer, velocity: file.velocity, originalDuration,
    sourcePath: file.path, sourceUrl: file.sourceUrl, sourceGitBlobSha: file.gitBlobSha,
    sourceSha256: file.sourceSha256, sourceBytes: file.bytes,
    outputSha256: sha256(data), outputBytes: data.length};
  converted.push(entry);
  convertedCount++;
  if (convertedCount % 15 === 0 || convertedCount === audioFiles.length) {
    console.log(`Converted ${convertedCount}/${audioFiles.length}`);
  }
});
converted.sort((a, b) => a.sourceLayer - b.sourceLayer || a.midi - b.midi);

const manifest = {
  version: 1,
  name: 'Salamander Grand Piano v3 · Mobile',
  author: 'Alexander Holm',
  license: 'CC BY 3.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
  source: sourceUrl,
  sampleRate: 32000,
  channels: 1,
  encoding: 'MP3 CBR 96 kbps',
  velocityLayers: [2, 6, 10, 16].map(layer => ({
    velocity: converted.find(file => file.sourceLayer === layer).velocity,
    sourceLayer: layer,
    samples: converted.filter(file => file.sourceLayer === layer).map(file => ({
      midi: file.midi, file: file.file, duration: file.duration,
    })),
  })),
};
const provenance = {
  repository: `https://github.com/${source.repository}`,
  commit: source.commit,
  author: 'Alexander Holm',
  originalInstrument: 'Yamaha C5; Salamander Grand Piano v3; 48 kHz 24-bit stereo, 16 velocity layers',
  license: 'Creative Commons Attribution 3.0 Unported',
  licenseUrl: manifest.licenseUrl,
  buildTools: {ffmpeg: ffmpegVersion, ffprobe: ffprobeVersion},
  conversion: {
    selectedVelocityLayers: [2, 6, 10, 16], selectedRootMidi: converted.filter(file => file.sourceLayer === 2).map(file => file.midi),
    sampleRate: 32000, channels: 1, encoding: 'libmp3lame CBR 96 kbps',
    resampler: 'libswresample (SWR), filter_size=64, phase_shift=10, cutoff=0.97', maxDurationSeconds: 12, finalFadeSeconds: .25,
    leadingTrimSeconds: 0, loudnessNormalization: false,
    notes: 'Stereo averaged to mono; original relative dynamics preserved. No loops or synthesized sustain added.',
  },
  metadata: metadata.map(file => ({path: file.path, url: file.sourceUrl, gitBlobSha: file.gitBlobSha,
    bytes: file.bytes, sha256: file.sourceSha256})),
  samples: converted,
};
await copyFile(join(cache, 'LICENSE'), join(output, 'LICENSE'));
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(join(output, 'provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
await writeFile(join(output, 'NOTICE.txt'), `Salamander Grand Piano v3 - MeloDiary mobile edition\n\n`
  + `Original piano recordings by Alexander Holm.\nInstrument: Yamaha C5.\n`
  + `Licensed under Creative Commons Attribution 3.0 Unported (CC BY 3.0).\n`
  + `https://creativecommons.org/licenses/by/3.0/\nFull legal text is included in LICENSE.\n\n`
  + `Source: ${sourceUrl}\nOriginal collection: https://archive.org/details/SalamanderGrandPianoV3\n`
  + `SFZ remapping by kinwie (used to identify the original sample and velocity mapping).\n\n`
  + `Modifications for MeloDiary: selected 4 of 16 velocity layers (v2/v6/v10/v16) and 30 minor-third root keys per layer; `
  + `downmixed stereo to mono; resampled 48 kHz to 32 kHz with libswresample (64-tap filter); encoded MP3 CBR 96 kbps; `
  + `kept up to 12 seconds of each original note with a final 250 ms fade. `
  + `Original relative sample dynamics were preserved; no per-note loudness normalization. `
  + `No attack-only cuts, loops, or generated tail extensions.\n\n`
  + `provenance.json records exact source/download and converted SHA-256 hashes. `
  + `scripts/prepare-piano-assets.mjs reproduces this subset using scripts/piano-sources.json.\n`
  + `This adaptation is not endorsed by the original creators or Yamaha.\n`);
const bytes = converted.reduce((sum, file) => sum + file.outputBytes, 0);
console.log(`Prepared ${converted.length} MP3 samples, ${(bytes / 1024 / 1024).toFixed(2)} MiB in ${output}`);
