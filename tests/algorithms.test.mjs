import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSolvable, solveSliding, scramble, segmentPieces, matchPiece, detectFlatEdges } from '../web/algorithms.js';

function replay(board, moves, n) {
  board = [...board];
  for (const tile of moves) {
    const z = board.indexOf(0), p = board.indexOf(tile);
    assert.equal(Math.abs(z % n - p % n) + Math.abs(Math.floor(z / n) - Math.floor(p / n)), 1, `illegal move ${tile}`);
    [board[z], board[p]] = [board[p], board[z]];
  }
  return board;
}
function goal(n) { return Array.from({ length: n * n }, (_, i) => (i + 1) % (n * n)); }
test('parity checks for 3×3 and 4×4, including invalid boards', () => {
  assert.ok(isSolvable(goal(3), 3)); assert.ok(isSolvable(goal(4), 4));
  assert.equal(isSolvable([2, 1, 3, 4, 5, 6, 7, 8, 0], 3), false);
  const bad = goal(4); [bad[13], bad[14]] = [bad[14], bad[13]]; assert.equal(isSolvable(bad, 4), false);
  assert.equal(isSolvable([1, 2, 3], 3), false); assert.equal(isSolvable(Array(9).fill(0), 3), false);
  assert.equal(solveSliding(bad, 4).status, 'unsolvable');
});
test('known optimal paths and a hardest 31-move 8-puzzle', () => {
  for (const [board, length] of [[goal(3), 0], [[1, 2, 3, 4, 5, 6, 0, 7, 8], 2], [[8, 6, 7, 2, 5, 4, 3, 0, 1], 31]]) {
    const solution = solveSliding(board, 3);
    assert.equal(solution.status, 'solved'); assert.equal(solution.moves.length, length); assert.deepEqual(replay(board, solution.moves, 3), goal(3));
  }
});
test('scrambles are legal and returned solutions actually restore both sizes', () => {
  let seed = 17;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (const n of [3, 4]) for (let attempt = 0; attempt < 12; attempt++) {
    const board = scramble(n, 24, random); assert.ok(isSolvable(board, n));
    const solution = solveSliding(board, n); assert.equal(solution.status, 'solved'); assert.deepEqual(replay(board, solution.moves, n), goal(n));
  }
});
test('bounded search returns no fabricated partial solution', () => {
  const result = solveSliding([8, 6, 7, 2, 5, 4, 3, 0, 1], 3, { maxNodes: 5 });
  assert.equal(result.status, 'limit'); assert.deepEqual(result.moves, []);
});
function image(width, height, color) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...color(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
}
test('background segmentation separates real components, ignoring small noise', () => {
  const fixture = image(120, 100, (x, y) => x >= 10 && x < 40 && y >= 15 && y < 45 ? [140, 60, 35] : x >= 70 && x < 100 && y >= 55 && y < 85 ? [30, 110, 80] : [245, 245, 240]);
  fixture.data.set([0, 0, 0, 255], (6 * 120 + 6) * 4);
  const pieces = segmentPieces(fixture); assert.equal(pieces.length, 2); assert.equal(pieces[0].area, 900); assert.equal(pieces[0].width, 30);
  assert.equal(segmentPieces(image(40, 40, () => [255, 255, 255])).length, 0);
});
test('template matcher locates a known crop and a rotated crop', () => {
  const reference = image(100, 100, (x, y) => [Math.round(120 + 75 * Math.sin(x / 7) * Math.cos(y / 13)), Math.round(120 + 70 * Math.cos(x / 11 + y / 8)), Math.round(110 + 65 * Math.sin(y / 9 + x / 5))]);
  for (const rotate of [false, true]) {
    const piece = image(20, 20, (x, y) => {
      const sx = 40 + (rotate ? 19 - y : x), sy = 60 + (rotate ? x : y), i = (sy * 100 + sx) * 4;
      return Array.from(reference.data.subarray(i, i + 3));
    });
    const matches = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 4 });
    assert.ok(matches.length > 0); assert.ok(Math.abs(matches[0].x - .5) < .04, JSON.stringify(matches[0])); assert.ok(Math.abs(matches[0].y - .7) < .04, JSON.stringify(matches[0])); assert.ok(matches[0].similarity > 80);
  }
});
test('empty or transparent crop has no made-up match', () => {
  const reference = image(40, 40, () => [120, 80, 30]);
  assert.deepEqual(matchPiece(reference, { width: 20, height: 20, data: new Uint8ClampedArray(1600) }), []);
});
function pieceShape(width, height, inside) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (inside(x, y)) data.set([180, 140, 90, 255], (y * width + x) * 4);
  return { width, height, data };
}
test('flat edge detection distinguishes a straight side from a tab', () => {
  assert.deepEqual(detectFlatEdges(pieceShape(60, 40, () => true)).sort(), ['bottom', 'left', 'right', 'top']);
  const tabOnRight = pieceShape(60, 40, (x, y) => x < 50 || (x < 60 && Math.abs(y - 20) < 10));
  assert.deepEqual(detectFlatEdges(tabOnRight).sort(), ['bottom', 'left', 'top']);
});
test('a detected straight edge nudges the top match toward the reference border', () => {
  const pw = 30, ph = 24; // a flat top, a bottom tab, and notches on the left/right — one real border edge
  const inside = (x, y) => y < 20 ? !(y >= 8 && y < 12 && x < 4) && !(y >= 14 && y < 18 && x >= 26) : x > 10 && x < 20;
  function pieceImage(color) {
    const data = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (inside(x, y)) data.set([...color(x, y), 255], (y * pw + x) * 4);
    return { width: pw, height: ph, data };
  }
  const patch = variant => (x, y) => [120 + Math.round(55 * Math.sin(x / 3)) + variant, 90 + Math.round(45 * Math.cos(y / 4)) + variant, 70 + Math.round(40 * Math.sin((x + y) / 5)) + variant];
  const reference = image(150, 150, (x, y) => [(x * 7 + y * 3) % 60 + 40, (x * 5 + y * 9) % 50 + 30, (x * 11 + y * 2) % 55 + 20]);
  const stamp = (left, top, color) => { for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) reference.data.set([...color(x, y), 255], ((top + y) * 150 + left + x) * 4); };
  stamp(60, 60, patch(0)); // exact duplicate, dead center, far from any border
  stamp(60, 2, patch(4)); // near-identical copy pulled up against the top border
  const piece = pieceImage(patch(0));
  assert.deepEqual(detectFlatEdges(piece), ['top']);

  const withoutEdgeBias = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 1, edgeWeight: 0 });
  const withEdgeBias = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 1 });

  assert.ok(Math.abs(withoutEdgeBias[0].y - .5) < .05, JSON.stringify(withoutEdgeBias[0]));
  assert.ok(withEdgeBias[0].y < .25, JSON.stringify(withEdgeBias[0]));
  assert.equal(withEdgeBias[0].flatEdges, 1);
  assert.ok(withEdgeBias[0].edgeAligned);
});
test('a user-confirmed edge finds the true border match even when many better-colored interior decoys flood the pool', () => {
  const pw = 30, ph = 24;
  const inside = (x, y) => y < 20 ? !(y >= 8 && y < 12 && x < 4) && !(y >= 14 && y < 18 && x >= 26) : x > 10 && x < 20;
  function pieceImage(color) {
    const data = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (inside(x, y)) data.set([...color(x, y), 255], (y * pw + x) * 4);
    return { width: pw, height: ph, data };
  }
  const patch = variant => (x, y) => [120 + Math.round(55 * Math.sin(x / 3)) + variant, 90 + Math.round(45 * Math.cos(y / 4)) + variant, 70 + Math.round(40 * Math.sin((x + y) / 5)) + variant];
  const reference = image(140, 140, (x, y) => [(x * 7 + y * 3) % 60 + 40, (x * 5 + y * 9) % 50 + 30, (x * 11 + y * 2) % 55 + 20]);
  const stamp = (left, top, color) => { for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) reference.data.set([...color(x, y), 255], ((top + y) * 140 + left + x) * 4); };
  stamp(55, 58, patch(0)); // a perfect but wrong match, dead center
  stamp(55, 3, patch(14)); // the real match: mediocre color, hard against the top border
  const variants = [6, -6, 9, -9, 12, -12, 15, -15, 18, -18, 21, -21, 24, -24, 27, -27, 5, -5, 10, -10];
  let i = 0;
  for (let gy = 25; gy <= 95; gy += 20) for (let gx = 25; gx <= 95; gx += 15) { if (gx !== 55 || gy !== 55) stamp(gx, gy, patch(variants[i++ % variants.length])); } // flood the interior with ~20 decent decoys, none near a border
  const piece = pieceImage(patch(0));

  const auto = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 1 });
  const forced = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 1, forcedEdges: ['top'] });

  assert.ok(auto[0].y > .2, `auto search should get swamped by interior decoys and miss the border: ${JSON.stringify(auto[0])}`);
  assert.ok(Math.abs(forced[0].x - .5) < .05 && Math.abs(forced[0].y - .107) < .05, `forced search should recover the true border match: ${JSON.stringify(forced[0])}`);
  assert.equal(forced[0].edgeSource, 'manual');
});
test('a forced edge rejects a candidate that only pokes one corner near the border at a steep angle', () => {
  const pw = 20, ph = 20; // a plain rectangle, so every side is "flat" — only position+angle should gate it
  function pieceImage(color) {
    const data = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) data.set([...color(x, y), 255], (y * pw + x) * 4);
    return { width: pw, height: ph, data };
  }
  const patch = variant => (x, y) => [120 + Math.round(55 * Math.sin(x / 3)) + variant, 90 + Math.round(45 * Math.cos(y / 4)) + variant, 70 + Math.round(40 * Math.sin((x + y) / 5)) + variant];
  const reference = image(100, 100, (x, y) => [(x * 7 + y * 3) % 60 + 40, (x * 5 + y * 9) % 50 + 30, (x * 11 + y * 2) % 55 + 20]);
  const stamp = (left, top, color) => { for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) reference.data.set([...color(x, y), 255], ((top + y) * 100 + left + x) * 4); };
  stamp(40, 40, patch(0)); // the only exact-color match, dead center — a skewed rotation could poke a corner near a border without ever being flush against it
  const piece = pieceImage(patch(0));

  const forced = matchPiece(reference, piece, { minScale: .15, maxScale: .25, rotations: 24, forcedEdges: ['top'] });

  assert.ok(forced.length, 'should still fall back to some border-consistent candidate rather than returning nothing');
  for (const match of forced) {
    assert.ok(Math.abs(match.x - .5) > .1 || Math.abs(match.y - .5) > .1, `the perfect-but-interior match must not leak through: ${JSON.stringify(match)}`);
    const distToAxis = Math.min(match.rotation % 90, 90 - match.rotation % 90);
    assert.ok(distToAxis < 20, `an accepted edge-aligned match should run roughly parallel to the border it claims, not sit at a steep angle: ${JSON.stringify(match)}`);
  }
});
