import { solveSliding, segmentPieces, matchPiece } from './algorithms.js';
self.onmessage = ({ data: { id, type, payload } }) => {
  try {
    let result;
    if (type === 'solve') result = solveSliding(payload.board, payload.n);
    else if (type === 'segment') result = segmentPieces(payload.image, payload.threshold);
    else if (type === 'match') result = matchPiece(payload.reference, payload.piece, { ...payload.options, onProgress: progress => self.postMessage({ id, progress }) });
    else throw new Error('未知任务');
    self.postMessage({ id, result });
  } catch (error) { self.postMessage({ id, error: error.message }); }
};
