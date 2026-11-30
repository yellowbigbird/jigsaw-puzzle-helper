// Pure, offline algorithms shared by the UI worker and Node tests.
export function isSolvable(board, n) {
  if (board.length !== n * n || new Set(board).size !== n * n || board.some(v => !Number.isInteger(v) || v < 0 || v >= n * n)) return false;
  let inversions = 0;
  for (let i = 0; i < board.length; i++) for (let j = i + 1; j < board.length; j++) if (board[i] && board[j] && board[i] > board[j]) inversions++;
  return n % 2 ? inversions % 2 === 0 : (inversions + n - Math.floor(board.indexOf(0) / n)) % 2 === 1;
}

export function solveSliding(input, n, { maxMs = 12000, maxNodes = 4000000 } = {}) {
  if (!isSolvable(input, n)) return { status: 'unsolvable', moves: [], nodes: 0 };
  const board = [...input], started = performance.now(), path = [];
  const distances = Array.from({ length: n * n }, (_, tile) => Array.from({ length: n * n }, (_, pos) => tile ? Math.abs(Math.floor((tile - 1) / n) - Math.floor(pos / n)) + Math.abs((tile - 1) % n - pos % n) : 0));
  const neighbors = board.map((_, i) => [i - n, i + n, i % n ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1].filter(j => j >= 0 && j < n * n));
  let nodes = 0, exhausted = false;
  const heuristic = () => board.reduce((sum, v, i) => sum + distances[v][i], 0);
  function visit(zero, previous, depth, h, bound) {
    if (++nodes > maxNodes || ((nodes & 1023) === 0 && performance.now() - started > maxMs)) { exhausted = true; return Infinity; }
    if (!h) return -1;
    if (depth + h > bound) return depth + h;
    let next = Infinity;
    const ordered = neighbors[zero].filter(p => p !== previous).sort((a, b) => (distances[board[a]][zero] - distances[board[a]][a]) - (distances[board[b]][zero] - distances[board[b]][b]));
    for (const p of ordered) {
      const tile = board[p], nh = h - distances[tile][p] + distances[tile][zero];
      board[zero] = tile; board[p] = 0; path.push(tile);
      const result = visit(p, zero, depth + 1, nh, bound);
      if (result === -1) return -1;
      path.pop(); board[p] = tile; board[zero] = 0;
      next = Math.min(next, result);
      if (exhausted) return Infinity;
    }
    return next;
  }
  let bound = heuristic();
  while (!exhausted) {
    const result = visit(board.indexOf(0), -1, 0, heuristic(), bound);
    if (result === -1) return { status: 'solved', moves: [...path], nodes, elapsed: performance.now() - started };
    if (result === Infinity) break;
    bound = result;
  }
  return { status: 'limit', moves: [], nodes, elapsed: performance.now() - started };
}

export function scramble(n, count = 24, random = Math.random) {
  const board = Array.from({ length: n * n }, (_, i) => (i + 1) % (n * n));
  let zero = board.length - 1, previous = -1;
  for (let step = 0; step < count; step++) {
    const options = [zero - n, zero + n, zero % n ? zero - 1 : -1, zero % n < n - 1 ? zero + 1 : -1].filter(i => i >= 0 && i < board.length && i !== previous);
    const p = options[Math.floor(random() * options.length)];
    [board[zero], board[p]] = [board[p], board[zero]]; previous = zero; zero = p;
  }
  return board;
}

export function segmentPieces(image, threshold = 45) {
  const { width: w, height: h, data } = image;
  const border = [[], [], []];
  for (let x = 0; x < w; x += 3) for (const y of [0, h - 1]) for (let c = 0; c < 3; c++) border[c].push(data[(y * w + x) * 4 + c]);
  for (let y = 0; y < h; y += 3) for (const x of [0, w - 1]) for (let c = 0; c < 3; c++) border[c].push(data[(y * w + x) * 4 + c]);
  const bg = border.map(a => a.sort((a, b) => a - b)[a.length >> 1]);
  const foreground = new Uint8Array(w * h), visited = new Uint8Array(w * h), queue = new Int32Array(w * h), components = [];
  for (let i = 0; i < foreground.length; i++) foreground[i] = data[i * 4 + 3] > 128 && Math.hypot(data[i * 4] - bg[0], data[i * 4 + 1] - bg[1], data[i * 4 + 2] - bg[2]) > threshold ? 1 : 0;
  for (let seed = 0; seed < foreground.length; seed++) {
    if (!foreground[seed] || visited[seed]) continue;
    let head = 0, tail = 1, minX = w, minY = h, maxX = 0, maxY = 0;
    queue[0] = seed; visited[seed] = 1;
    while (head < tail) {
      const p = queue[head++], x = p % w, y = Math.floor(p / w);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && foreground[q] && !visited[q]) { visited[q] = 1; queue[tail++] = q; }
    }
    if (tail < Math.max(40, w * h * 0.0008) || maxX - minX < 5 || maxY - minY < 5) continue;
    const pw = maxX - minX + 1, ph = maxY - minY + 1, pixels = new Uint8ClampedArray(pw * ph * 4);
    for (let i = 0; i < tail; i++) {
      const p = queue[i], to = ((Math.floor(p / w) - minY) * pw + p % w - minX) * 4;
      pixels.set(data.subarray(p * 4, p * 4 + 4), to);
    }
    components.push({ x: minX, y: minY, width: pw, height: ph, area: tail, data: pixels });
  }
  return components.sort((a, b) => b.area - a.area).slice(0, 60);
}

// Scans the piece's alpha silhouette for sides that run flat against its bounding
// box (a jigsaw border piece) rather than bulging into a tab or cutting into a notch.
export function detectFlatEdges(piece, { marginRatio = 0.18, flatness = 0.045 } = {}) {
  const { width: w, height: h, data } = piece;
  const opaque = (x, y) => data[(y * w + x) * 4 + 3] > 128;
  const scale = Math.max(w, h);
  function spread(count, margin, at) {
    if (count - 2 * margin < 3) return Infinity;
    const values = [];
    for (let i = margin; i < count - margin; i++) { const v = at(i); if (v !== null) values.push(v); }
    if (values.length < (count - 2 * margin) * 0.6) return Infinity;
    return (Math.max(...values) - Math.min(...values)) / scale;
  }
  const marginX = Math.round(w * marginRatio), marginY = Math.round(h * marginRatio);
  const sides = {
    top: spread(w, marginX, x => { for (let y = 0; y < h; y++) if (opaque(x, y)) return y; return null; }),
    bottom: spread(w, marginX, x => { for (let y = h - 1; y >= 0; y--) if (opaque(x, y)) return h - 1 - y; return null; }),
    left: spread(h, marginY, y => { for (let x = 0; x < w; x++) if (opaque(x, y)) return x; return null; }),
    right: spread(h, marginY, y => { for (let x = w - 1; x >= 0; x--) if (opaque(x, y)) return w - 1 - x; return null; }),
  };
  return Object.entries(sides).filter(([, s]) => s < flatness).map(([side]) => side);
}

// Masked RGB template search. A coarse multi-scale / rotation search is refined
// around the best candidates. This is a similarity suggestion, not an AI probability.
export function matchPiece(reference, piece, { minScale = 0.07, maxScale = 0.4, rotations = 12, edgeWeight = 160, edgeTolerance = 0.07, angleTolerance = 0.18, forcedEdges = null, onProgress = () => {} } = {}) {
  const rw = reference.width, rh = reference.height, rd = reference.data, pw = piece.width, ph = piece.height;
  const points = [];
  for (let y = 1; y < 10; y++) for (let x = 1; x < 10; x++) {
    const px = Math.min(pw - 1, Math.floor(x * pw / 10)), py = Math.min(ph - 1, Math.floor(y * ph / 10)), i = (py * pw + px) * 4;
    if (piece.data[i + 3] > 220) points.push({ x: (px / pw - .5), y: (py / pw - ph / pw / 2), color: [piece.data[i], piece.data[i + 1], piece.data[i + 2]] });
  }
  if (points.length < 5) return [];
  const means = [0, 1, 2].map(c => points.reduce((s, p) => s + p.color[c], 0) / points.length);
  const variance = points.reduce((s, p) => s + p.color.reduce((v, c, i) => v + (c - means[i]) ** 2, 0), 0) / (points.length * 3);

  // A straight silhouette edge means the true spot must sit against the reference's
  // border AND run parallel to it — checking only the edge midpoint's distance let a
  // candidate "pass" by poking one corner near a border at a steep angle, even though
  // the piece plainly sat askew in open space. A user-confirmed edge is trusted enough
  // to steer the search itself (and the early-exit cutoff, which otherwise can prune a
  // border candidate before its edge bonus ever gets weighed); a merely auto-detected
  // one only nudges the final ranking, since it could be a false read of a noisy silhouette.
  const edgeLocal = { top: { x: 0, y: -(ph / pw) / 2 }, bottom: { x: 0, y: (ph / pw) / 2 }, left: { x: -0.5, y: 0 }, right: { x: 0.5, y: 0 } };
  const edgeAxis = { top: { x: 1, y: 0 }, bottom: { x: 1, y: 0 }, left: { x: 0, y: 1 }, right: { x: 0, y: 1 } };
  const forced = (forcedEdges || []).filter(side => edgeLocal[side]);
  const flatEdgesAuto = forced.length ? [] : detectFlatEdges(piece);
  const flatEdges = forced.length ? forced : flatEdgesAuto;
  const biasDuringSearch = forced.length > 0;
  function edgeFit(cx, cy, width, angle, side) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const p = edgeLocal[side], x = cx + width * (p.x * cos - p.y * sin), y = cy + width * (p.x * sin + p.y * cos);
    const toTop = y, toBottom = rh - y, toLeft = x, toRight = rw - x;
    const posDistance = Math.min(toTop, toBottom, toLeft, toRight) / Math.max(rw, rh);
    const horizontalBorder = Math.min(toTop, toBottom) <= Math.min(toLeft, toRight);
    const axis = edgeAxis[side], dx = axis.x * cos - axis.y * sin, dy = axis.x * sin + axis.y * cos;
    return { posDistance, misalign: horizontalBorder ? Math.abs(dy) : Math.abs(dx) };
  }
  function edgeDistance(cx, cy, width, angle) {
    if (!flatEdges.length) return 0;
    return flatEdges.reduce((sum, side) => { const f = edgeFit(cx, cy, width, angle, side); return sum + f.posDistance + f.misalign * 0.3; }, 0) / flatEdges.length;
  }
  function edgeFits(cx, cy, width, angle) {
    return flatEdges.length > 0 && flatEdges.every(side => { const f = edgeFit(cx, cy, width, angle, side); return f.posDistance < edgeTolerance && f.misalign < angleTolerance; });
  }
  function rankOf(cx, cy, width, angle, error) {
    return biasDuringSearch ? (edgeFits(cx, cy, width, angle) ? 0 : 1e9) + error : error;
  }
  // A confirmed border edge is searched for everywhere along the reference's perimeter, not
  // just near wherever a few coincidentally bright/dark spots are; keeping a much bigger pool
  // stops those decoys from crowding out the true (often only mediocre-colored) match.
  const keep = biasDuringSearch ? 40 : 18;

  const candidates = [];
  function score(cx, cy, width, angle, cutoff = Infinity) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let sum = 0;
    for (const p of points) {
      const x = Math.round(cx + width * (p.x * cos - p.y * sin)), y = Math.round(cy + width * (p.x * sin + p.y * cos));
      if (x < 0 || x >= rw || y < 0 || y >= rh) return Infinity;
      const i = (y * rw + x) * 4;
      for (let c = 0; c < 3; c++) sum += (rd[i + c] - p.color[c]) ** 2;
      if (sum > cutoff * points.length * 3) return Infinity;
    }
    return sum / (points.length * 3);
  }
  function retain(candidate) {
    if (!Number.isFinite(candidate.error)) return;
    candidate.rank = rankOf(candidate.cx, candidate.cy, candidate.width, candidate.angle, candidate.error);
    candidates.push(candidate); candidates.sort((a, b) => a.rank - b.rank);
    if (candidates.length > keep) candidates.pop();
  }
  const steps = 18, stride = Math.max(3, Math.round(rw / 45));
  for (let scale = 0; scale <= steps; scale++) {
    const width = rw * minScale * Math.pow(maxScale / minScale, scale / steps);
    for (let r = 0; r < rotations; r++) {
      const angle = r * Math.PI * 2 / rotations;
      for (let cy = 0; cy < rh; cy += stride) for (let cx = 0; cx < rw; cx += stride) {
        const cutoff = biasDuringSearch ? Infinity : (candidates.length === keep ? candidates[keep - 1].error : Infinity);
        const error = score(cx, cy, width, angle, cutoff);
        if (biasDuringSearch || candidates.length < keep || error < candidates[keep - 1].error) retain({ cx, cy, width, angle, error });
      }
    }
    onProgress(Math.round((scale + 1) / (steps + 1) * 85));
  }
  const coarse = [...candidates];
  for (const p of coarse) for (let da = -1; da <= 1; da++) for (let ds = -1; ds <= 1; ds++) {
    const width = p.width * Math.pow(maxScale / minScale, ds / steps / 3), angle = p.angle + da * Math.PI * 2 / rotations / 3;
    for (let dy = -stride; dy <= stride; dy += 1) for (let dx = -stride; dx <= stride; dx += 1) {
      const cx = p.cx + dx, cy = p.cy + dy, cutoff = biasDuringSearch ? Infinity : (candidates[keep - 1]?.error ?? Infinity);
      const error = score(cx, cy, width, angle, cutoff);
      if (biasDuringSearch || error < (candidates[keep - 1]?.error ?? Infinity)) retain({ cx, cy, width, angle, error });
    }
  }
  // An auto-detected (not user-confirmed) edge only gets a soft, late re-ranking —
  // it must not be able to override a clearly better color match on its own.
  if (!forced.length && flatEdgesAuto.length) candidates.sort((a, b) => (Math.sqrt(a.error) + edgeDistance(a.cx, a.cy, a.width, a.angle) * edgeWeight) - (Math.sqrt(b.error) + edgeDistance(b.cx, b.cy, b.width, b.angle) * edgeWeight));
  // A confirmed edge is a hard constraint: only fall back to the unfiltered pool if
  // literally nothing in the searched space landed near any border.
  let pool = candidates;
  if (forced.length) { const strict = candidates.filter(c => c.rank < 1e9); if (strict.length) pool = strict; }

  const distinct = [];
  for (const c of pool) if (distinct.every(p => Math.hypot(p.cx - c.cx, p.cy - c.cy) > Math.max(c.width * .5, 12))) distinct.push(c);
  // Color alone is clearly not decisive once an edge is forced (that's the whole reason the
  // constraint exists), so hand back more options for a human to eyeball against the artwork.
  return distinct.slice(0, forced.length ? 5 : 3).map(p => ({ x: p.cx / rw, y: p.cy / rh, width: p.width / rw, height: p.width * ph / pw / rh, rotation: Math.round(p.angle * 180 / Math.PI + 360) % 360, similarity: Math.max(0, Math.round(100 * (1 - Math.sqrt(p.error) / 128))), lowTexture: variance < 120, error: p.error, flatEdges: flatEdges.length, edgeSource: forced.length ? 'manual' : (flatEdgesAuto.length ? 'auto' : null), edgeAligned: flatEdges.length ? edgeFits(p.cx, p.cy, p.width, p.angle) : null }));
}
