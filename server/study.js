// Körs på analysdatorn: node/deno study.js <inspelningens mapp> <låtens mapp>. Skriver det som gick att lära på sista raden.
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { study } from './replay.js';
const [take, songs] = process.argv.slice(2), t = JSON.parse(fs.readFileSync(path.join(take, 'take.json'), 'utf8')), mics = new Map(); t.players.forEach((p) => { const f = path.join(take, `${p.id}.mic`); if (fs.existsSync(f)) mics.set(p.id, Buffer.from(fs.readFileSync(f))); });
const pcm = (f) => { const b = fs.readFileSync(path.join(songs, f)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1))); };
console.log(JSON.stringify({ song: t.song.id, sig: t.sig, singers: study(t, mics, pcm('ref_b.pcm'), t.guide ? pcm('ref_v.pcm') : null) }));
