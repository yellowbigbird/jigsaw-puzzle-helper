import { isSolvable, scramble, segmentPieces } from './algorithms.js';
const $ = id => document.getElementById(id);
const state = { n: 3, board: scramble(3, 22), manualMoves: 0, reference: null, source: null, pieces: [], selected: 0, matches: [], candidate: 0, history: [], slidingPhoto: null };
const jobs = {}, cancelled = new Error('cancelled');
let fileTarget = '', cropTarget = '', cropRect = null, cropStart = null, plan = null, timer = null, toastTimer, saving, restoring = false, physicalBusy = false, physicalGeneration = 0;
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4000); }
function stopJob(kind) { if (jobs[kind]) { jobs[kind].worker.terminate(); jobs[kind].reject(cancelled); delete jobs[kind]; } }
function runJob(kind, type, payload, progress) {
  stopJob(kind);
  return new Promise((resolve, reject) => {
    const worker = new Worker('./worker.js', { type: 'module' });
    jobs[kind] = { worker, reject };
    worker.onmessage = ({ data }) => {
      if ('progress' in data) { progress?.(data.progress); return; }
      worker.terminate(); if (jobs[kind]?.worker === worker) delete jobs[kind];
      if (data.error) reject(new Error(data.error)); else resolve(data.result);
    };
    worker.onerror = () => { worker.terminate(); delete jobs[kind]; reject(new Error('计算模块未能启动，请重新打开 App 后重试')); };
    worker.postMessage({ id: 1, type, payload });
  });
}
const dbReady = new Promise(resolve => {
  try {
    const request = indexedDB.open('piecewise-local', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onsuccess = () => resolve(request.result); request.onerror = () => resolve(null);
  } catch { resolve(null); }
});
async function persist() {
  if (restoring) return;
  clearTimeout(saving); saving = setTimeout(async () => {
    const db = await dbReady;
    if (!db) return;
    try { const tx = db.transaction('state', 'readwrite'); tx.objectStore('state').put({ ...state, threshold: $('threshold').value }, 'current'); tx.onerror = () => toast('本机存储空间不足，本次进度暂未保存'); } catch { toast('进度未能保存到本机'); }
  }, 180);
}
function addHistory(type, detail, extra = {}) { state.history.unshift({ id: Date.now(), type, detail, date: new Date().toISOString(), ...extra }); state.history = state.history.slice(0, 50); renderHistory(); persist(); }
function switchPage(page) {
  if (!['physical', 'sliding', 'history'].includes(page)) page = 'physical';
  document.querySelectorAll('.page').forEach(el => el.hidden = el.id !== page);
  document.querySelectorAll('[data-page]').forEach(el => { el.classList.toggle('active', el.dataset.page === page); if (el.dataset.page === page) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
  if (page !== 'sliding') stopPlayback();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('[data-page]').forEach(button => button.onclick = () => { location.hash = button.dataset.page; switchPage(button.dataset.page); });
window.addEventListener('hashchange', () => switchPage(location.hash.slice(1)));
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlayback(); });

function canvas(width, height) { const c = document.createElement('canvas'); c.width = width; c.height = height; return c; }
async function imageElement(url) { const image = new Image(); image.src = url; await image.decode(); return image; }
async function raster(url, maxSize = 640) {
  const img = await imageElement(url), ratio = Math.min(1, maxSize / Math.max(img.naturalWidth, img.naturalHeight));
  const c = canvas(Math.max(1, Math.round(img.naturalWidth * ratio)), Math.max(1, Math.round(img.naturalHeight * ratio))), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height); return ctx.getImageData(0, 0, c.width, c.height);
}
function pieceUrl(piece) { const c = canvas(piece.width, piece.height); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(piece.data), piece.width, piece.height), 0, 0); return c.toDataURL('image/png'); }
function importFile(target) { fileTarget = target; $('file-input').value = ''; $('file-input').click(); }
['reference', 'pieces'].forEach(target => { $(target + '-upload').onclick = () => importFile(target); $('change-' + target).onclick = () => importFile(target); });
$('sliding-photo').onclick = () => importFile('sliding');
$('remove-sliding-photo').onclick = () => { state.slidingPhoto = null; renderBoard(); persist(); };
$('file-input').onchange = async event => {
  const file = event.target.files?.[0], target = fileTarget;
  if (!file) return;
  if (file.size > 35 * 1024 * 1024) return toast('请选择小于 35 MB 的图片');
  if (file.type && !file.type.startsWith('image/')) return toast('请选择图片文件');
  let url;
  try {
    url = URL.createObjectURL(file); const pixels = await raster(url, 1600), c = canvas(pixels.width, pixels.height);
    c.getContext('2d').putImageData(pixels, 0, 0); const photo = c.toDataURL('image/jpeg', .9);
    if (target === 'sliding') { state.slidingPhoto = photo; renderBoard(); }
    else {
      cancelPhysical(); state.matches = [];
      if (target === 'reference') state.reference = photo;
      else { state.source = photo; state.pieces = []; state.selected = 0; }
      renderPhysical();
      if (target === 'pieces') await detectPieces();
    }
    persist();
  } catch (error) { if (error !== cancelled) toast('无法读取图片，请使用 JPG、PNG 或 WebP 图片重试'); }
  finally { if (url) URL.revokeObjectURL(url); }
};
function renderPhysical() {
  for (const target of ['reference', 'pieces']) {
    const photo = target === 'reference' ? state.reference : state.source;
    $(target + '-upload').hidden = !!photo; $(target + '-preview').hidden = !photo; $('crop-' + target).hidden = !photo;
    if (photo) $(target + '-image').src = photo;
  }
  $('pieces-panel').hidden = !state.source;
  $('piece-count').textContent = `${state.pieces.length} 块`;
  $('piece-list').replaceChildren();
  state.pieces.forEach((piece, index) => {
    const button = document.createElement('button'); button.className = 'piece-item' + (index === state.selected ? ' selected' : ''); button.setAttribute('aria-pressed', String(index === state.selected));
    const img = document.createElement('img'); img.src = pieceUrl(piece); img.alt = `第 ${index + 1} 块拼图`;
    const label = document.createElement('small'); label.textContent = `第 ${index + 1} 块`;
    button.append(img, label); button.onclick = () => { cancelPhysical(); state.selected = index; state.matches = []; renderPhysical(); persist(); }; $('piece-list').append(button);
  });
  if (state.source && !state.pieces.length) $('piece-list').textContent = '暂未分离出散片，请使用「手动选块」，或调整分离强度后重新识别。';
  const selectedPiece = state.pieces[state.selected];
  $('edge-picker').hidden = !selectedPiece;
  if (selectedPiece) {
    const edges = new Set(selectedPiece.manualEdges || []);
    document.querySelectorAll('.edge-toggle').forEach(button => {
      const on = edges.has(button.dataset.edge);
      button.classList.toggle('selected', on); button.setAttribute('aria-pressed', String(on));
    });
  }
  $('match-button').disabled = !state.reference || !state.pieces.length || physicalBusy;
  $('step2').classList.toggle('current', !!state.pieces.length); $('step3').classList.toggle('current', !!state.matches.length);
  const hint = !state.reference ? '先导入完整拼图参考图' : !state.source ? '再拍一张待拼散片的照片' : !state.pieces.length ? '请手动框选一块拼图' : `已选第 ${state.selected + 1} 块，试着找找它的位置`;
  $('physical-hint').replaceChildren(document.createTextNode(hint)); const small = document.createElement('small'); small.textContent = '照片仅保存在本机，无需联网'; $('physical-hint').append(small);
  renderMatches();
}
function cancelPhysical() { physicalGeneration++; stopJob('physical'); physicalBusy = false; $('match-progress').hidden = true; $('match-button').disabled = !state.reference || !state.pieces.length; }
async function detectPieces() {
  if (!state.source) return;
  cancelPhysical(); physicalBusy = true; $('match-button').disabled = true; $('match-progress').hidden = false; $('progress-title').textContent = '正在分离拼图散片…'; $('progress-text').textContent = '根据照片边缘的背景颜色分离独立区域';
  const source = state.source, generation = physicalGeneration;
  try {
    const image = await raster(source, 640);
    if (generation !== physicalGeneration || !physicalBusy) return;
    state.pieces = await runJob('physical', 'segment', { image, threshold: Number($('threshold').value) }); state.selected = 0; state.matches = []; persist();
  } catch (error) { if (error !== cancelled) toast(error.message); }
  finally { if (generation === physicalGeneration) { physicalBusy = false; $('match-progress').hidden = true; renderPhysical(); } }
}
document.querySelectorAll('.edge-toggle').forEach(button => button.onclick = () => {
  const piece = state.pieces[state.selected];
  if (!piece) return;
  const edges = new Set(piece.manualEdges || []), side = button.dataset.edge;
  edges.has(side) ? edges.delete(side) : edges.add(side);
  piece.manualEdges = [...edges]; state.matches = [];
  renderPhysical(); persist();
});
$('threshold').oninput = () => $('threshold-value').value = $('threshold').value;
$('resegment').onclick = detectPieces;
$('cancel-match').onclick = () => { cancelPhysical(); renderPhysical(); toast('已取消计算'); };
$('match-button').onclick = async () => {
  if (!state.reference || !state.pieces[state.selected]) return;
  physicalBusy = true; $('match-button').disabled = true; $('match-progress').hidden = false; $('progress-title').textContent = '正在寻找相似位置…'; $('progress-text').textContent = '正在准备参考图';
  const referenceUrl = state.reference, selected = state.selected, generation = ++physicalGeneration;
  try {
    const reference = await raster(referenceUrl, 320);
    if (!physicalBusy || generation !== physicalGeneration) return;
    const matches = await runJob('physical', 'match', { reference, piece: state.pieces[selected], options: { minScale: .025, maxScale: .48, forcedEdges: state.pieces[selected].manualEdges || [] } }, progress => $('progress-text').textContent = `正在比对颜色与旋转方向 · ${progress}%`);
    state.matches = matches; state.candidate = 0;
    if (!matches.length) toast('有效纹理不足，请重新框选更完整的拼图块');
    else addHistory('physical', `第 ${selected + 1} 块 · 相似度 ${matches[0].similarity}% · 旋转 ${matches[0].rotation}°`);
    persist(); renderMatches(); $('match-results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) { if (error !== cancelled) toast(error.message); }
  finally { if (generation === physicalGeneration) { physicalBusy = false; $('match-progress').hidden = true; renderPhysical(); } }
};
function renderMatches() {
  $('match-results').hidden = !state.matches.length;
  if (!state.matches.length || !state.reference) return;
  $('result-image').src = state.reference; $('candidate-list').replaceChildren();
  state.matches.forEach((match, index) => {
    const button = document.createElement('button'); button.className = 'candidate' + (index === state.candidate ? ' selected' : '');
    const title = document.createElement('strong'); title.textContent = `候选 ${index + 1} · 相似度 ${match.similarity}%`;
    const meta = document.createElement('span'); meta.textContent = `横向 ${Math.round(match.x * 100)}% / 纵向 ${Math.round(match.y * 100)}% · 旋转 ${match.rotation}°${match.edgeAligned ? ' · 贴合边框' : ''}`;
    button.append(title, meta); button.onclick = () => { state.candidate = index; renderMatches(); }; $('candidate-list').append(button);
  });
  const match = state.matches[state.candidate] || state.matches[0], marker = $('result-marker');
  Object.assign(marker.style, { left: `${(match.x - match.width / 2) * 100}%`, top: `${(match.y - match.height / 2) * 100}%`, width: `${match.width * 100}%`, height: `${match.height * 100}%`, transform: `rotate(${match.rotation}deg)` });
  marker.firstElementChild.textContent = state.candidate + 1;
  const edgeHint = match.flatEdges ? (match.edgeSource === 'manual' ? (match.edgeAligned ? `你标记了 ${match.flatEdges} 条直边，候选位置已限定在贴近参考图边框的范围内。` : `你标记了直边，但在搜索范围内没找到贴边的候选，以下仍是颜色上最接近的结果，请谨慎核对。`) : `检测到这块可能有 ${match.flatEdges} 条直边，已据此优先排序贴近边框的候选；如果不准，可在上方手动标记直边。`) : '';
  $('match-caveat').textContent = `${edgeHint}${match.lowTexture ? '这块拼图纹理较少，结果存在较大歧义。' : ''}${match.similarity < 60 ? '当前相似度偏低，建议重新拍照或框选。' : ''}相似度仅表示颜色匹配程度，不是准确率。请结合实物核对；重复图案、透视和光照会影响结果。`;
}

async function openCrop(target) {
  cancelPhysical(); cropTarget = target; cropRect = null; cropStart = null;
  $('crop-title').textContent = target === 'reference' ? '裁剪完整参考图' : '框选一块拼图'; $('confirm-crop').disabled = true; $('crop-selection').hidden = true;
  $('crop-image').src = target === 'reference' ? state.reference : state.source;
  try { await $('crop-image').decode(); $('crop-dialog').showModal(); } catch { toast('图片加载失败，请重新导入'); }
}
$('crop-reference').onclick = () => openCrop('reference'); $('crop-pieces').onclick = () => openCrop('pieces'); $('close-crop').onclick = () => $('crop-dialog').close();
function cropPoint(event) { const rect = $('crop-image').getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) }; }
$('crop-area').onpointerdown = event => { event.preventDefault(); cropStart = cropPoint(event); cropRect = null; $('crop-area').setPointerCapture(event.pointerId); $('confirm-crop').disabled = true; };
$('crop-area').onpointermove = event => {
  if (!cropStart) return;
  const p = cropPoint(event); cropRect = { x: Math.min(cropStart.x, p.x), y: Math.min(cropStart.y, p.y), w: Math.abs(p.x - cropStart.x), h: Math.abs(p.y - cropStart.y) };
  $('crop-selection').hidden = false; Object.assign($('crop-selection').style, { left: cropRect.x * 100 + '%', top: cropRect.y * 100 + '%', width: cropRect.w * 100 + '%', height: cropRect.h * 100 + '%' });
  $('confirm-crop').disabled = cropRect.w < .025 || cropRect.h < .025;
};
$('crop-area').onpointerup = () => { cropStart = null; }; $('crop-area').onpointercancel = () => { cropStart = null; };
$('confirm-crop').onclick = async () => {
  if (!cropRect || cropRect.w < .025 || cropRect.h < .025) return;
  const img = $('crop-image'), r = cropRect, c = canvas(Math.max(1, Math.round(r.w * img.naturalWidth)), Math.max(1, Math.round(r.h * img.naturalHeight)));
  c.getContext('2d').drawImage(img, r.x * img.naturalWidth, r.y * img.naturalHeight, r.w * img.naturalWidth, r.h * img.naturalHeight, 0, 0, c.width, c.height);
  if (cropTarget === 'reference') state.reference = c.toDataURL('image/jpeg', .92);
  else {
    const pixels = await raster(c.toDataURL(), 300);
    // Without this, the rough drag-selection keeps whatever table background sits inside the
    // box, which both pollutes the color match and throws off where a straight edge really is.
    const [separated] = segmentPieces(pixels, Number($('threshold').value));
    if (!separated) toast('未能从选框中分离出背景，匹配时会包含周围背景颜色，建议裁得更贴合拼图块边缘');
    state.pieces.push(separated || { width: pixels.width, height: pixels.height, data: pixels.data, area: pixels.width * pixels.height });
    state.selected = state.pieces.length - 1;
  }
  state.matches = []; $('crop-dialog').close(); renderPhysical(); persist();
};

function stopPlayback() { clearInterval(timer); timer = null; $('autoplay').textContent = '▶ 自动演示'; }
function invalidatePlan() { stopPlayback(); stopJob('sliding'); plan = null; $('solution').hidden = true; $('solve-status').textContent = ''; $('cancel-solve').hidden = true; $('solve').disabled = false; }
function renderBoard() {
  $('board').style.setProperty('--n', state.n); $('board').replaceChildren();
  state.board.forEach((tile, index) => {
    const button = document.createElement('button'); button.className = 'tile' + (!tile ? ' blank' : ''); button.setAttribute('aria-label', tile ? `方块 ${tile}` : '空位'); button.disabled = !tile;
    if (tile) {
      const label = document.createElement('span'); label.textContent = tile; button.append(label);
      if (state.slidingPhoto) {
        button.classList.add('image-tile'); button.style.backgroundImage = `url("${state.slidingPhoto}")`; button.style.backgroundSize = `${state.n * 100}% ${state.n * 100}%`;
        button.style.backgroundPosition = `${((tile - 1) % state.n) / (state.n - 1) * 100}% ${Math.floor((tile - 1) / state.n) / (state.n - 1) * 100}%`;
      }
      if (plan && plan.moves[plan.cursor] === tile) button.classList.add('next');
      button.onclick = () => {
        const z = state.board.indexOf(0);
        if (Math.abs(Math.floor(z / state.n) - Math.floor(index / state.n)) + Math.abs(z % state.n - index % state.n) !== 1) return toast('点击空位旁边的方块，才能移动');
        invalidatePlan(); [state.board[z], state.board[index]] = [state.board[index], state.board[z]]; state.manualMoves++; renderBoard(); persist();
        if (isComplete()) toast('拼好啦！每一步都算数。');
      };
    }
    $('board').append(button);
  });
  $('board-status').textContent = isComplete() ? '✓ 已还原' : isSolvable(state.board, state.n) ? '可解局面' : '当前排列无解';
  $('move-counter').textContent = `已移动 ${state.manualMoves} 步`;
  document.querySelectorAll('[data-size]').forEach(el => el.classList.toggle('selected', Number(el.dataset.size) === state.n));
  $('remove-sliding-photo').hidden = !state.slidingPhoto;
}
function isComplete() { return state.board.every((v, i) => v === (i + 1) % state.board.length); }
document.querySelectorAll('[data-size]').forEach(el => el.onclick = () => { invalidatePlan(); state.n = Number(el.dataset.size); state.board = scramble(state.n, state.n === 3 ? 24 : 20); state.manualMoves = 0; renderBoard(); persist(); });
$('shuffle').onclick = () => { invalidatePlan(); state.board = scramble(state.n, state.n === 3 ? 24 : 20); state.manualMoves = 0; renderBoard(); persist(); };
$('edit-board').onclick = () => { $('board-input').value = Array.from({ length: state.n }, (_, row) => state.board.slice(row * state.n, (row + 1) * state.n).join(' ')).join('\n'); $('edit-error').textContent = ''; $('edit-dialog').showModal(); };
$('close-edit').onclick = () => $('edit-dialog').close();
$('apply-board').onclick = () => {
  const input = $('board-input').value.trim(), tokens = input ? input.split(/[\s,，;；]+/) : [], values = tokens.map(Number);
  if (values.length !== state.n * state.n || tokens.some(t => !/^\d+$/.test(t)) || values.some(v => v < 0 || v >= state.n * state.n) || new Set(values).size !== state.n * state.n) { $('edit-error').textContent = `请输入 0 到 ${state.n * state.n - 1} 的全部整数，每个数字恰好一次。`; return; }
  invalidatePlan(); state.board = values; state.manualMoves = 0; $('edit-dialog').close(); renderBoard(); persist();
};
$('solve').onclick = async () => {
  invalidatePlan();
  if (!isSolvable(state.board, state.n)) { $('solve-status').textContent = '这个排列无解。请检查数字是否与实际拼图一致，尤其是空位的位置。'; return; }
  if (isComplete()) { $('solve-status').textContent = '已经是完成状态啦，试试随机打乱吧。'; return; }
  $('solve').disabled = true; $('cancel-solve').hidden = false; $('solve-status').textContent = '正在本机搜索还原步骤，最长约 12 秒…';
  try {
    const result = await runJob('sliding', 'solve', { board: state.board, n: state.n });
    if (result.status === 'limit') { $('solve-status').textContent = '已达到本机计算限额。4×4 的深度乱序可能需要更长搜索；可调整局面后重试。'; return; }
    plan = { moves: result.moves, cursor: 0, initial: [...state.board], initialManualMoves: state.manualMoves };
    $('solve-status').textContent = `找到 ${result.moves.length} 步还原路线，用时 ${(result.elapsed / 1000).toFixed(2)} 秒。点击下一步，移动标记的方块。`;
    addHistory('sliding', `${state.n}×${state.n} 拼图 · ${result.moves.length} 步还原路线`, { board: [...state.board], n: state.n }); renderSolution(); renderBoard();
  } catch (error) { if (error !== cancelled) $('solve-status').textContent = error.message; }
  finally { $('solve').disabled = false; $('cancel-solve').hidden = true; }
};
$('cancel-solve').onclick = () => { invalidatePlan(); $('solve-status').textContent = '已取消计算'; };
function renderSolution() {
  $('solution').hidden = !plan; if (!plan) return;
  $('solution-count').textContent = `${plan.cursor} / ${plan.moves.length} 步`; $('solution-steps').replaceChildren();
  plan.moves.forEach((tile, index) => { const step = document.createElement('span'); step.className = 'solution-step' + (index < plan.cursor ? ' done' : index === plan.cursor ? ' now' : ''); step.textContent = `${index + 1}. 移动 ${tile}`; $('solution-steps').append(step); });
  $('previous-step').disabled = plan.cursor === 0; $('next-step').disabled = plan.cursor === plan.moves.length; $('autoplay').disabled = plan.cursor === plan.moves.length;
  $('solution-steps').querySelector('.now')?.scrollIntoView({ block: 'nearest' });
}
function nextStep() {
  if (!plan || plan.cursor >= plan.moves.length) return stopPlayback();
  const tile = plan.moves[plan.cursor++], z = state.board.indexOf(0), p = state.board.indexOf(tile); [state.board[z], state.board[p]] = [state.board[p], state.board[z]];
  state.manualMoves++; renderBoard(); renderSolution(); persist();
  if (plan.cursor === plan.moves.length) { stopPlayback(); toast('已还原！可以回看每一步。'); }
}
$('next-step').onclick = () => { stopPlayback(); nextStep(); };
$('previous-step').onclick = () => {
  stopPlayback(); if (!plan || !plan.cursor) return;
  const tile = plan.moves[--plan.cursor], z = state.board.indexOf(0), p = state.board.indexOf(tile); [state.board[z], state.board[p]] = [state.board[p], state.board[z]];
  state.manualMoves--; renderBoard(); renderSolution(); persist();
};
$('autoplay').onclick = () => { if (timer) return stopPlayback(); if (!plan || plan.cursor === plan.moves.length) return; $('autoplay').textContent = 'Ⅱ 暂停演示'; timer = setInterval(nextStep, 650); };
function renderHistory() {
  $('history-count').textContent = state.history.length; $('history-list').replaceChildren(); $('clear-history').hidden = !state.history.length;
  if (!state.history.length) { const empty = document.createElement('div'); empty.className = 'empty-history'; empty.innerHTML = '<span>◷</span><h3>还没有拼图记录</h3><p>完成一次位置匹配或滑块求解后，线索会留在这里。</p>'; $('history-list').append(empty); return; }
  state.history.forEach(item => {
    const article = document.createElement('article'); article.className = 'card history-item';
    const icon = document.createElement('span'); icon.className = 'history-icon'; icon.textContent = item.type === 'physical' ? '◈' : '▦';
    const body = document.createElement('div'), title = document.createElement('h3'), detail = document.createElement('p'); title.textContent = item.type === 'physical' ? '找到一条拼图线索' : '找到一条还原路线'; detail.textContent = item.detail; body.append(title, detail);
    if (item.type === 'sliding' && item.board) { const restore = document.createElement('button'); restore.className = 'text-button'; restore.textContent = '重新打开这个局面 →'; restore.onclick = () => { invalidatePlan(); state.n = item.n; state.board = [...item.board]; state.manualMoves = 0; renderBoard(); location.hash = 'sliding'; switchPage('sliding'); persist(); }; body.append(restore); }
    const date = document.createElement('time'); date.dateTime = item.date; date.textContent = new Date(item.date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }); article.append(icon, body, date); $('history-list').append(article);
  });
}
$('clear-history').onclick = () => { if (!confirm('清空全部求解记录？此操作无法撤销。')) return; state.history = []; renderHistory(); persist(); toast('记录已清空'); };

// An entirely local generated example so both photo inputs can be tried immediately.
$('demo').onclick = async () => {
  cancelPhysical();
  const c = canvas(600, 420), ctx = c.getContext('2d');
  ctx.fillStyle = '#d9e9df'; ctx.fillRect(0, 0, 600, 420);
  ctx.fillStyle = '#f3c778'; ctx.beginPath(); ctx.arc(455, 90, 45, 0, Math.PI * 2); ctx.fill();
  for (const [color, y, height, phase] of [['#91b4a0', 190, 70, 0], ['#5f937e', 240, 65, 1], ['#326f60', 310, 55, 2]]) {
    ctx.beginPath(); ctx.moveTo(0, 420); for (let x = 0; x <= 600; x += 4) ctx.lineTo(x, y + Math.sin(x / 110 + phase) * height); ctx.lineTo(600, 420); ctx.fillStyle = color; ctx.fill();
  }
  ctx.fillStyle = '#b0cdb8'; ctx.beginPath(); ctx.moveTo(240, 270); ctx.bezierCurveTo(460, 320, 130, 330, 330, 420); ctx.lineTo(420, 420); ctx.bezierCurveTo(160, 320, 470, 340, 260, 270); ctx.fill();
  for (let i = 0; i < 24; i++) { const x = (i * 137 + 30) % 600, y = 200 + (i * 73 % 200); ctx.fillStyle = i % 2 ? '#b6c882' : '#e2b577'; ctx.beginPath(); ctx.arc(x, y, 3 + i % 4, 0, 7); ctx.fill(); }
  for (const [x, y, color] of [[115, 205, '#f2d8af'], [365, 260, '#d99f79'], [480, 310, '#e7d8b3']]) { ctx.fillStyle = color; ctx.fillRect(x, y, 50, 50); ctx.fillStyle = '#426752'; ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 25, y - 34); ctx.lineTo(x + 57, y); ctx.fill(); ctx.fillStyle = '#6d8876'; ctx.fillRect(x + 10, y + 16, 12, 18); }
  state.reference = c.toDataURL();
  const p = canvas(600, 330), pc = p.getContext('2d'); pc.fillStyle = '#f7f4e9'; pc.fillRect(0, 0, 600, 330);
  for (const [x, y, sx, sy] of [[45, 45, 110, 175], [240, 90, 345, 235], [440, 35, 425, 55]]) {
    pc.save(); pc.beginPath(); pc.roundRect(x, y, 94, 94, 12); pc.clip(); pc.drawImage(c, sx, sy, 94, 94, x, y, 94, 94); pc.restore();
  }
  state.source = p.toDataURL(); state.matches = []; state.pieces = []; renderPhysical(); await detectPieces(); persist(); toast('已载入本地示例，选一块试试位置匹配');
};

async function restore() {
  restoring = true;
  const db = await dbReady;
  if (db) await new Promise(resolve => {
    try { const request = db.transaction('state').objectStore('state').get('current'); request.onsuccess = () => {
      const saved = request.result;
      if (saved && [3, 4].includes(saved.n) && saved.board?.length === saved.n ** 2 && new Set(saved.board).size === saved.board.length && saved.board.every(v => Number.isInteger(v) && v >= 0 && v < saved.n ** 2)) {
        Object.assign(state, saved); $('threshold').value = saved.threshold || 45; $('threshold-value').value = $('threshold').value;
        state.selected = Math.min(state.selected, Math.max(0, state.pieces.length - 1));
      }
      resolve();
    }; request.onerror = resolve; } catch { resolve(); }
  });
  restoring = false; renderPhysical(); renderBoard(); renderHistory(); switchPage(location.hash.slice(1));
}
restore();
