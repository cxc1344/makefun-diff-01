// High-performance text diff engine (makefun-diff/1)
// Dependency-free ES module exporting run({ old, new }) -> string

function countLines(str) {
  const len = str.length;
  if (len === 0) return 0;
  let count = 0;
  let pos = 0;
  while (pos < len) {
    const nl = str.indexOf('\n', pos);
    if (nl === -1) {
      count++;
      break;
    }
    count++;
    pos = nl + 1;
  }
  return count;
}

function splitLines(str) {
  const len = str.length;
  if (len === 0) return [];
  const lines = [];
  let pos = 0;
  while (pos < len) {
    const nl = str.indexOf('\n', pos);
    if (nl === -1) {
      lines.push(str.slice(pos));
      break;
    }
    lines.push(str.slice(pos, nl + 1));
    pos = nl + 1;
  }
  return lines;
}

function emitLine(out, prefix, line) {
  if (line.charCodeAt(line.length - 1) === 10) {
    out.push(prefix + line);
  } else {
    out.push(prefix + line + '\n%\n');
  }
}

function internMiddle(oldLines, newLines, prefix, nMid, mMid) {
  const oldIds = new Int32Array(nMid);
  const newIds = new Int32Array(mMid);
  const map = new Map();
  let nextId = 1;

  if (nMid <= mMid) {
    for (let i = 0; i < nMid; i++) {
      const line = oldLines[prefix + i];
      let id = map.get(line);
      if (id === undefined) {
        id = nextId++;
        map.set(line, id);
      }
      oldIds[i] = id;
    }
    for (let j = 0; j < mMid; j++) {
      const id = map.get(newLines[prefix + j]);
      newIds[j] = id === undefined ? 0 : id;
    }
  } else {
    for (let j = 0; j < mMid; j++) {
      const line = newLines[prefix + j];
      let id = map.get(line);
      if (id === undefined) {
        id = nextId++;
        map.set(line, id);
      }
      newIds[j] = id;
    }
    for (let i = 0; i < nMid; i++) {
      const id = map.get(oldLines[prefix + i]);
      oldIds[i] = id === undefined ? 0 : id;
    }
  }

  return { oldIds, newIds };
}

export function run(input) {
  const oldStr = input.old;
  const newStr = input.new;

  // Fast path: identical texts
  if (oldStr === newStr) {
    const n = countLines(oldStr);
    return `makefun-diff/1 old=${n} new=${n} hunks=0 deleted=0 inserted=0\n`;
  }

  const oldLines = splitLines(oldStr);
  const newLines = splitLines(newStr);
  const N = oldLines.length;
  const M = newLines.length;

  // 1. Longest common prefix
  const minLen = N < M ? N : M;
  let prefix = 0;
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  // 2. Longest common suffix of remaining
  const maxSuffix = minLen - prefix;
  let suffix = 0;
  while (
    suffix < maxSuffix &&
    oldLines[N - 1 - suffix] === newLines[M - 1 - suffix]
  ) {
    suffix++;
  }

  const nMid = N - prefix - suffix;
  const mMid = M - prefix - suffix;

  if (nMid === 0 && mMid === 0) {
    return `makefun-diff/1 old=${N} new=${M} hunks=0 deleted=0 inserted=0\n`;
  }

  // Fast path: pure insertion or pure deletion in the middle
  if (nMid === 0 || mMid === 0) {
    const leadCtx = prefix < 3 ? prefix : 3;
    const trailCtx = suffix < 3 ? suffix : 3;
    const hunkOldStart = prefix - leadCtx;
    const hunkNewStart = prefix - leadCtx;
    const hunkOldLen = leadCtx + nMid + trailCtx;
    const hunkNewLen = leadCtx + mMid + trailCtx;

    const out = [
      `makefun-diff/1 old=${N} new=${M} hunks=1 deleted=${nMid} inserted=${mMid}\n`,
      `@ ${hunkOldStart + 1} ${hunkOldLen} ${hunkNewStart + 1} ${hunkNewLen}\n`,
    ];

    for (let i = 0; i < leadCtx; i++) {
      emitLine(out, '=', oldLines[hunkOldStart + i]);
    }
    for (let i = 0; i < nMid; i++) {
      emitLine(out, '-', oldLines[prefix + i]);
    }
    for (let i = 0; i < mMid; i++) {
      emitLine(out, '+', newLines[prefix + i]);
    }
    for (let i = 0; i < trailCtx; i++) {
      emitLine(out, '=', oldLines[prefix + nMid + i]);
    }
    return out.join('');
  }

  // 3. Forward Myers greedy search with adaptive line interning:
  //    - For small edit distance d <= switchD, compare strings directly to avoid O(nMid + mMid) Map overhead.
  //    - Once d > switchD, intern middle lines to Int32Array IDs for fast integer snake comparisons.
  const offset = mMid + 1;
  const v = new Int32Array(nMid + mMid + 3);
  v.fill(-2);
  // d = 0: LCP was already stripped, so oldLines[prefix] !== newLines[prefix], snake length is 0.
  v[offset] = 0;

  let traceCap = 4096;
  let traceData = new Int32Array(traceCap);
  let metaCap = 256;
  let tStart = new Int32Array(metaCap);
  let tKMin = new Int32Array(metaCap);
  let tKMax = new Int32Array(metaCap);

  // Record d = 0
  traceData[0] = 0;
  tStart[0] = 0;
  tKMin[0] = 0;
  tKMax[0] = 0;
  let tp = 1;

  // Threshold to switch from direct string comparison to Int32 interning
  const scaled = (nMid + mMid) >> 7;
  const switchD = scaled < 24 ? 24 : scaled > 160 ? 160 : scaled;

  let oldIds = null;
  let newIds = null;
  let foundD = -1;

  for (let d = 1; ; d++) {
    if (d === switchD + 1) {
      const interned = internMiddle(oldLines, newLines, prefix, nMid, mMid);
      oldIds = interned.oldIds;
      newIds = interned.newIds;
    }

    // Active diagonals within [-mMid, nMid] with same parity as d.
    // Diagonals outside [-mMid, nMid] are mathematically unreachable without exceeding bounds.
    let kMin = -d;
    if (kMin < -mMid) {
      kMin = ((-mMid - d) & 1) !== 0 ? -mMid + 1 : -mMid;
    }
    let kMax = d;
    if (kMax > nMid) {
      kMax = ((nMid - d) & 1) !== 0 ? nMid - 1 : nMid;
    }

    const rowLen = ((kMax - kMin) >> 1) + 1;

    if (d >= metaCap) {
      const newMetaCap = metaCap * 2;
      const nStart = new Int32Array(newMetaCap);
      const nKMin = new Int32Array(newMetaCap);
      const nKMax = new Int32Array(newMetaCap);
      nStart.set(tStart);
      nKMin.set(tKMin);
      nKMax.set(tKMax);
      tStart = nStart;
      tKMin = nKMin;
      tKMax = nKMax;
      metaCap = newMetaCap;
    }

    if (tp + rowLen > traceCap) {
      let newTraceCap = traceCap * 2;
      while (newTraceCap < tp + rowLen) newTraceCap *= 2;
      const nTrace = new Int32Array(newTraceCap);
      nTrace.set(traceData.subarray(0, tp));
      traceData = nTrace;
      traceCap = newTraceCap;
    }

    tStart[d] = tp;
    tKMin[d] = kMin;
    tKMax[d] = kMax;

    if (oldIds === null) {
      for (let k = kMin; k <= kMax; k += 2) {
        const idx = offset + k;
        const xDelPrev = v[idx - 1];
        const xInsPrev = v[idx + 1];

        const delValid = xDelPrev >= 0 && xDelPrev < nMid;
        const insValid = xInsPrev >= 0 && xInsPrev - k <= mMid;

        let x;
        if (delValid) {
          if (!insValid || xDelPrev + 1 >= xInsPrev) {
            x = xDelPrev + 1;
          } else {
            x = xInsPrev;
          }
        } else if (insValid) {
          x = xInsPrev;
        } else {
          v[idx] = -2;
          traceData[tp++] = -2;
          continue;
        }

        let y = x - k;
        while (
          x < nMid &&
          y < mMid &&
          oldLines[prefix + x] === newLines[prefix + y]
        ) {
          x++;
          y++;
        }

        v[idx] = x;
        traceData[tp++] = x;

        if (x === nMid && y === mMid) {
          foundD = d;
          break;
        }
      }
    } else {
      for (let k = kMin; k <= kMax; k += 2) {
        const idx = offset + k;
        const xDelPrev = v[idx - 1];
        const xInsPrev = v[idx + 1];

        const delValid = xDelPrev >= 0 && xDelPrev < nMid;
        const insValid = xInsPrev >= 0 && xInsPrev - k <= mMid;

        let x;
        if (delValid) {
          if (!insValid || xDelPrev + 1 >= xInsPrev) {
            x = xDelPrev + 1;
          } else {
            x = xInsPrev;
          }
        } else if (insValid) {
          x = xInsPrev;
        } else {
          v[idx] = -2;
          traceData[tp++] = -2;
          continue;
        }

        let y = x - k;
        while (x < nMid && y < mMid && oldIds[x] === newIds[y]) {
          x++;
          y++;
        }

        v[idx] = x;
        traceData[tp++] = x;

        if (x === nMid && y === mMid) {
          foundD = d;
          break;
        }
      }
    }

    if (foundD !== -1) break;
  }

  // 4. Backtrack to collect change blocks (in reverse order, then flip)
  const revOldStart = [];
  const revOldEnd = [];
  const revNewStart = [];
  const revNewEnd = [];

  let curOldEnd = -1;
  let curNewEnd = -1;
  let curOldStart = -1;
  let curNewStart = -1;

  let totalDel = 0;
  let totalIns = 0;

  let x = nMid;
  let k = nMid - mMid;

  for (let d = foundD; d > 0; d--) {
    const prevD = d - 1;
    const pStart = tStart[prevD];
    const pKMin = tKMin[prevD];
    const pKMax = tKMax[prevD];

    const kDel = k - 1;
    const kIns = k + 1;
    const xDelPrev =
      kDel >= pKMin && kDel <= pKMax
        ? traceData[pStart + ((kDel - pKMin) >> 1)]
        : -2;
    const xInsPrev =
      kIns >= pKMin && kIns <= pKMax
        ? traceData[pStart + ((kIns - pKMin) >> 1)]
        : -2;

    const delValid = xDelPrev >= 0 && xDelPrev < nMid;
    const insValid = xInsPrev >= 0 && xInsPrev - k <= mMid;

    let isDel;
    let prevX;
    let startX;
    let prevK;
    if (delValid && (!insValid || xDelPrev + 1 >= xInsPrev)) {
      isDel = true;
      prevX = xDelPrev;
      startX = prevX + 1;
      prevK = kDel;
    } else {
      isDel = false;
      prevX = xInsPrev;
      startX = prevX;
      prevK = kIns;
    }

    const startY = startX - k;
    const snakeLen = x - startX;

    if (snakeLen > 0 && curOldEnd !== -1) {
      revOldStart.push(curOldStart);
      revOldEnd.push(curOldEnd);
      revNewStart.push(curNewStart);
      revNewEnd.push(curNewEnd);
      curOldEnd = -1;
    }

    if (curOldEnd === -1) {
      curOldEnd = startX;
      curNewEnd = startY;
      curOldStart = startX;
      curNewStart = startY;
    }

    if (isDel) {
      curOldStart = prevX;
      totalDel++;
    } else {
      curNewStart = prevX - prevK;
      totalIns++;
    }

    x = prevX;
    k = prevK;
  }

  if (curOldEnd !== -1) {
    revOldStart.push(curOldStart);
    revOldEnd.push(curOldEnd);
    revNewStart.push(curNewStart);
    revNewEnd.push(curNewEnd);
  }

  const numChanges = revOldStart.length;
  const cOldStart = new Int32Array(numChanges);
  const cOldEnd = new Int32Array(numChanges);
  const cNewStart = new Int32Array(numChanges);
  const cNewEnd = new Int32Array(numChanges);

  for (let i = 0; i < numChanges; i++) {
    const ri = numChanges - 1 - i;
    cOldStart[i] = revOldStart[ri] + prefix;
    cOldEnd[i] = revOldEnd[ri] + prefix;
    cNewStart[i] = revNewStart[ri] + prefix;
    cNewEnd[i] = revNewEnd[ri] + prefix;
  }

  // 5. Group change blocks into hunks (merge when gap <= 6 retained lines)
  const hunkFirst = [];
  const hunkLast = [];
  let gStart = 0;
  while (gStart < numChanges) {
    let gEnd = gStart;
    while (gEnd + 1 < numChanges && cOldStart[gEnd + 1] - cOldEnd[gEnd] <= 6) {
      gEnd++;
    }
    hunkFirst.push(gStart);
    hunkLast.push(gEnd);
    gStart = gEnd + 1;
  }

  const numHunks = hunkFirst.length;
  const out = [
    `makefun-diff/1 old=${N} new=${M} hunks=${numHunks} deleted=${totalDel} inserted=${totalIns}\n`,
  ];

  // 6. Format each hunk
  for (let h = 0; h < numHunks; h++) {
    const first = hunkFirst[h];
    const last = hunkLast[h];

    const firstOldStart = cOldStart[first];
    const firstNewStart = cNewStart[first];
    const lastOldEnd = cOldEnd[last];
    const lastNewEnd = cNewEnd[last];

    const leadCtx = firstOldStart < 3 ? firstOldStart : 3;
    const remAfter = N - lastOldEnd;
    const trailCtx = remAfter < 3 ? remAfter : 3;

    const hunkOldStart = firstOldStart - leadCtx;
    const hunkOldEnd = lastOldEnd + trailCtx;
    const hunkNewStart = firstNewStart - leadCtx;
    const hunkNewEnd = lastNewEnd + trailCtx;

    out.push(
      `@ ${hunkOldStart + 1} ${hunkOldEnd - hunkOldStart} ${hunkNewStart + 1} ${hunkNewEnd - hunkNewStart}\n`
    );

    // Leading context
    for (let i = hunkOldStart; i < firstOldStart; i++) {
      emitLine(out, '=', oldLines[i]);
    }

    // Change blocks and inter-block retained lines
    for (let c = first; c <= last; c++) {
      if (c > first) {
        const gapStart = cOldEnd[c - 1];
        const gapEnd = cOldStart[c];
        for (let i = gapStart; i < gapEnd; i++) {
          emitLine(out, '=', oldLines[i]);
        }
      }
      const os = cOldStart[c];
      const oe = cOldEnd[c];
      for (let i = os; i < oe; i++) {
        emitLine(out, '-', oldLines[i]);
      }
      const ns = cNewStart[c];
      const ne = cNewEnd[c];
      for (let i = ns; i < ne; i++) {
        emitLine(out, '+', newLines[i]);
      }
    }

    // Trailing context
    for (let i = lastOldEnd; i < hunkOldEnd; i++) {
      emitLine(out, '=', oldLines[i]);
    }
  }

  return out.join('');
}
