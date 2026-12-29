// Prövar de ungefärliga tiderna i kön: node tools/test-eta.mjs
import assert from 'assert/strict';
import { waits, soon } from '../public/js/eta.js';
const songs = [{ id: 'a', duration: 200 }, { id: 'b', duration: 100 }], q = (...l) => l.map((id) => ({ id, singers: [1] }));
assert.deepEqual(waits({ phase: 'lobby', queue: q('a', 'b', 'x', 'a') }, songs), [0, 220, 340, 600], 'står det stilla räknas det från nu');
const r = { phase: 'play', left: 60, queue: q('a', 'b', 'a') }; assert.deepEqual(waits(r, songs, 1e6), [null, 80, 200]); assert.deepEqual(waits(r, songs, 1e6 + 30000), [null, 50, 170], 'tiden räknas ner medan låten spelas');
assert.deepEqual(waits(r, songs, 1e6 + 9e5), [null, 20, 140], 'aldrig mindre än pausen mellan låtarna'); assert.deepEqual(waits({ phase: 'load', left: null, queue: q('a', 'b') }, songs), [null, 225]);
assert.deepEqual([10, 60, 500, 1390, 3600, 5100].map(soon), ['strax', 'om ca 1 min', 'om ca 8 min', 'om ca 25 min', 'om ca 1 tim', 'om ca 1 tim 25 min']); console.log('Allt stämmer');
