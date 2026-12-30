// Prövar artisternas ordning och bokstäver: node tools/test-artists.mjs
import assert from 'assert/strict';
import { NONE, artist, byArtist, letter, letters, spelling } from '../public/js/artists.js';
for (const a of [undefined, null, '', ' ', '-', '???', 'unknown', 'Unknown Artist', '<unknown>', '[Unknown]', 'Okänd', 'okänd artist', 'N/A', 'Various Artists', 'none']) assert.equal(artist({ artist: a }), NONE, `${a} är okänd`);
for (const a of ['Nobody', 'Unknown Mortal Orchestra', 'No Doubt', 'Artist vs Poet', 'U2', '宇多田ヒカル', 'Ømega']) assert.equal(artist({ artist: ` ${a} ` }), a);
assert.deepEqual(['The Beatles', '*NSYNC', '@coldplay', 'Céline Dion', '3 Doors Down', 'Östen', 'Ärla', 'Åsa', 'The The', 'a-ha', '宇多田', 'Øystein', 'Theo', NONE].map(letter), ['B', 'N', 'C', 'C', '#', 'Ö', 'Ä', 'Å', 'T', 'A', '#', 'Ö', 'T', NONE]);
assert.deepEqual(['Östen', NONE, 'Åsa', 'Ärla', 'Zara', 'The Beatles', 'beastie boys', 'Bee Gees', 'ABBA', '10cc', '4 Non Blondes', 'Wham!', 'Volbeat'].sort(byArtist), ['4 Non Blondes', '10cc', 'ABBA', 'beastie boys', 'The Beatles', 'Bee Gees', 'Volbeat', 'Wham!', 'Zara', 'Åsa', 'Ärla', 'Östen', NONE]);
assert.deepEqual(letters(['Orup', NONE, 'ABBA', '3 Doors Down', 'Accept']), ['#', 'A', 'O', NONE], 'bara bokstäver som finns'); const L = ['Abba', 'ABBA', 'ABBA', 'LALEH', 'Laleh', 'owl city', 'Owl City', 'Unknown', ''].map((a) => ({ artist: a })), w = spelling(L); assert.deepEqual(L.map(w), ['ABBA', 'ABBA', 'ABBA', 'Laleh', 'Laleh', 'Owl City', 'Owl City', NONE, NONE], 'stora och små bokstäver skiljer inte artister'); console.log('Allt stämmer');
