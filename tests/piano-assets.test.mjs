import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const base = new URL('../web/assets/piano/', import.meta.url);

test('mobile bank contains four complete velocity layers and 30 minor-third roots per layer', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', base), 'utf8'));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.author, 'Alexander Holm');
  assert.equal(manifest.license, 'CC BY 3.0');
  assert.deepEqual(manifest.velocityLayers.map(layer => layer.velocity), [30, 49, 77, 124]);
  for (const layer of manifest.velocityLayers) {
    assert.deepEqual(layer.samples.map(sample => sample.midi), Array.from({length: 30}, (_, i) => 21 + i * 3));
    for (const sample of layer.samples) {
      assert.ok(sample.duration > 0 && sample.duration <= 12);
      assert.match(sample.file, /^v(?:2|6|10|16)\/\d{3}\.mp3$/);
    }
  }
});

test('every bundled recording matches the audited output SHA-256 and pinned source commit', async () => {
  const provenance = JSON.parse(await readFile(new URL('provenance.json', base), 'utf8'));
  assert.equal(provenance.commit, '3382bf9496bba2486f5ab0de55a264d1dfc38404');
  assert.equal(provenance.samples.length, 120);
  await Promise.all(provenance.samples.map(async sample => {
    assert.match(sample.sourceGitBlobSha, /^[a-f\d]{40}$/);
    assert.match(sample.sourceSha256, /^[a-f\d]{64}$/);
    const data = await readFile(new URL(sample.file, base));
    assert.equal(data.length, sample.outputBytes);
    assert.equal(createHash('sha256').update(data).digest('hex'), sample.outputSha256);
    assert.ok(data.length > 4096, 'recording must contain compressed audio data');
  }));
});

test('sample package retains attribution, changes notice and the complete CC BY 3.0 legal text', async () => {
  const notice = await readFile(new URL('NOTICE.txt', base), 'utf8');
  const license = await readFile(new URL('LICENSE', base), 'utf8');
  assert.match(notice, /Alexander Holm/);
  assert.match(notice, /Modifications for MeloDiary/);
  assert.match(notice, /creativecommons\.org\/licenses\/by\/3\.0/);
  assert.match(license, /Attribution 3\.0 Unported/);
  assert.ok(license.length > 15000);
});
