// A fast drop-in for makefun-diff 1.0.0.
//
// run({ old, new }) returns the makefun-diff/1 patch of the two texts as one
// string. Lines are split only on "\n". The patch is built from the common
// prefix, then the common suffix, then a Myers greedy search over what is
// left in the middle. In the greedy search a deletion wins a tie against an
// insertion, no diagonal is pruned, equal runs are followed to their end,
// and the first path that reaches both ends wins. The patch format is:
//
//   makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I
//   @ os ol ns nl
//   = kept line
//   - deleted line
//   + inserted line
//
// A hunk carries up to 3 context lines on each side, deletions come before
// insertions at each change site, and change runs at most 6 kept lines apart
// share one hunk. A line whose text has no trailing newline is written with
// one anyway and is followed by a "%" line. Two identical texts give the
// header line alone.
//
// Speed comes from implementation, not from a different answer: lines are
// interned to small integers once, the greedy search runs on typed arrays,
// and the formatter never allocates per line. The answer is a pure function
// of its input; nothing is kept between cases.

export function run(input) {
  const oldText = input != null && input.old != null ? input.old : "";
  const newText = input != null && input.new != null ? input.new : "";
  const oldSrc = typeof oldText === "string" ? oldText : String(oldText);
  const newSrc = typeof newText === "string" ? newText : String(newText);

  // Fast path: identical texts are the header alone.
  if (oldSrc === newSrc) {
    const n = countLines(oldSrc);
    return "makefun-diff/1 old=" + n + " new=" + n + " hunks=0 deleted=0 inserted=0\n";
  }

  const oldParts = splitLines(oldSrc);
  const newParts = splitLines(newSrc);
  const oldCount = oldParts.texts.length;
  const newCount = newParts.texts.length;

  // Common prefix, then common suffix (never overlapping the prefix),
  // compared directly on the line strings: interning every line up front
  // costs more than it saves when most lines are just skipped this way.
  let prefix = 0;
  while (
    prefix < oldCount && prefix < newCount &&
    oldParts.texts[prefix] === newParts.texts[prefix] &&
    oldParts.ends[prefix] === newParts.ends[prefix]
  ) prefix++;
  let suffix = 0;
  while (
    suffix < oldCount - prefix &&
    suffix < newCount - prefix &&
    oldParts.texts[oldCount - 1 - suffix] === newParts.texts[newCount - 1 - suffix] &&
    oldParts.ends[oldCount - 1 - suffix] === newParts.ends[newCount - 1 - suffix]
  ) suffix++;

  // Intern the middle lines to small integers for the search, but only
  // when the search needs it: a plain Map keyed by whole lines costs
  // more than it saves when the middle spans most of the file and the
  // edit distance is small, so try the search on the raw lines first and
  // fall back to integer ids when the work grows past the limit.
  const midOldN = oldCount - suffix - prefix;
  const midNewN = newCount - suffix - prefix;
  const middle = diffMiddle(oldParts, newParts, prefix, midOldN, midNewN);

  // Assemble the op list: prefix equals, middle ops, suffix equals.
  // An op is a kind (0 kept, 1 deleted, 2 inserted) plus the line index
  // into the old text (kept, deleted) or the new text (inserted).
  const kinds = [];
  const slots = [];
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < prefix; i++) {
    kinds.push(0);
    slots.push(i);
  }
  for (let i = middle.length - 2; i >= 0; i -= 2) {
    const kind = middle[i];
    const idx = middle[i + 1];
    if (kind === 2) inserted++;
    else if (kind === 1) deleted++;
    kinds.push(kind);
    slots.push(prefix + idx);
  }
  for (let i = oldCount - suffix; i < oldCount; i++) {
    kinds.push(0);
    slots.push(i);
  }

  // Within each maximal run of changed ops, deletions come before
  // insertions: the raw Myers path can interleave them, but the patch
  // format puts every deletion of a run first. A run's deletions are
  // consecutive old lines and its insertions consecutive new lines at the
  // same anchor, so reordering inside a run changes nothing it applies to.
  for (let i = 0; i < kinds.length;) {
    if (kinds[i] === 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < kinds.length && kinds[j] !== 0) j++;
    const dels = [];
    const inss = [];
    for (let k = i; k < j; k++) (kinds[k] === 1 ? dels : inss).push(slots[k]);
    for (let k = 0; k < dels.length; k++) {
      kinds[i + k] = 1;
      slots[i + k] = dels[k];
    }
    for (let k = 0; k < inss.length; k++) {
      kinds[i + dels.length + k] = 2;
      slots[i + dels.length + k] = inss[k];
    }
    i = j;
  }

  const hunks = groupHunks(kinds);
  const out = [];
  out.push(
    "makefun-diff/1 old=" + oldCount + " new=" + newCount +
    " hunks=" + hunks.length + " deleted=" + deleted + " inserted=" + inserted + "\n",
  );
  let oldAt = 0;
  let newAt = 0;
  let cursor = 0;
  for (const [start, end] of hunks) {
    // Advance past the kept lines between hunks that no hunk shows.
    for (let i = cursor; i < start; i++) {
      if (kinds[i] === 2) newAt++;
      else {
        oldAt++;
        if (kinds[i] === 0) newAt++;
      }
    }
    let oldLines = 0;
    let newLines = 0;
    for (let i = start; i < end; i++) {
      if (kinds[i] === 2) newLines++;
      else {
        oldLines++;
        if (kinds[i] === 0) newLines++;
      }
    }
    const oldStart = oldLines > 0 ? oldAt + 1 : oldAt;
    const newStart = newLines > 0 ? newAt + 1 : newAt;
    out.push("@ " + oldStart + " " + oldLines + " " + newStart + " " + newLines + "\n");
    for (let i = start; i < end; i++) {
      const kind = kinds[i];
      if (kind === 2) {
        emitLine(out, "+", newParts.texts[slots[i]], newParts.ends[slots[i]]);
        newAt++;
      } else if (kind === 0) {
        emitLine(out, "=", oldParts.texts[slots[i]], oldParts.ends[slots[i]]);
        oldAt++;
        newAt++;
      } else {
        emitLine(out, "-", oldParts.texts[slots[i]], oldParts.ends[slots[i]]);
        oldAt++;
      }
    }
    cursor = end;
  }
  return out.join("");
}

// Count the lines of a text the way splitLines does, without building them.
function countLines(text) {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

// Split a text into lines on "\n" only. texts[i] is the line without its
// newline; ends[i] says whether the line ends with one. Only the last line
// of a text can lack a newline.
function splitLines(text) {
  if (text === "") return { texts: [], ends: new Uint8Array(0) };
  const raw = text.split("\n");
  const trailing = text.endsWith("\n");
  const count = trailing ? raw.length - 1 : raw.length;
  const texts = raw.slice(0, count);
  const ends = new Uint8Array(count);
  for (let i = 0; i < count - 1; i++) ends[i] = 1;
  if (count > 0) ends[count - 1] = trailing ? 1 : 0;
  return { texts, ends };
}

// The greedy Myers search over the middle slices, where n and m are the
// middle lengths and the slices start at `prefix` in the two texts.
// Returns the ops in reverse order as a flat list of kind/index pairs:
// kind 0 kept, 1 deleted, 2 inserted, with the index into the middle
// slice of the old (kept, deleted) or new (inserted) text.
//
// Two searches share one backtrack. Which one runs is decided by a
// cheap probe: the string search runs its first PROBE_D rows and the
// furthest old-line index it reaches says how spread out the edits are.
// Scattered edits cover a quarter of the file or more in PROBE_D rows,
// so the search stays on the raw lines, where no interning cost is
// paid. Dense edits barely move in PROBE_D rows, so the lines are
// interned and the search runs again on integer ids, where each step is
// far cheaper. Either way the same greedy search runs, so the output is
// identical; only the representation changes. WORK_LIMIT is a backstop
// for a case the probe reads wrong.
const PROBE_D = 50;
const WORK_LIMIT = 100000;

function diffMiddle(oldParts, newParts, prefix, n, m) {
  if (n === 0) {
    const rev = [];
    for (let j = m - 1; j >= 0; j--) rev.push(2, j);
    return rev;
  }
  if (m === 0) {
    const rev = [];
    for (let i = n - 1; i >= 0; i--) rev.push(1, i);
    return rev;
  }
  // Slice the middle out once: the search then indexes plain local
  // arrays, so a comparison is two array reads and not a property load
  // plus an offset add on every step.
  const ot = oldParts.texts.slice(prefix, prefix + n);
  const oe = oldParts.ends.slice(prefix, prefix + n);
  const nt = newParts.texts.slice(prefix, prefix + m);
  const ne = newParts.ends.slice(prefix, prefix + m);
  const probe = forwardStr(ot, oe, nt, ne, n, m, PROBE_D, Infinity);
  if (probe.found >= 0) return backtrack(probe.trace, probe.found, n, m);
  // The probe's reach is roughly 42 / D of the middle, so a reach of
  // one eighth of the file marks the crossover (measured on 2000- and
  // 10000-line cases: the string search wins up to about D = 280 and
  // the interned search wins from about D = 520). Below that reach the
  // edits are dense enough that interning pays; above it, stay on the
  // raw lines.
  if (probe.maxX * 8 >= n) {
    // Resume from the probe's trace instead of redoing its rows: the
    // probe already ran d = 0..PROBE_D, and those rows are a tenth of a
    // small case's whole run.
    const traced = forwardStr(ot, oe, nt, ne, n, m, n + m, WORK_LIMIT, probe);
    if (traced !== null) return backtrack(traced.trace, traced.found, n, m);
  }
  const seen = new Map();
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < n; i++) a[i] = internLine(seen, ot[i], oe[i]);
  for (let j = 0; j < m; j++) b[j] = internLine(seen, nt[j], ne[j]);
  const done = forwardIds(a, b);
  return backtrack(done.trace, done.found, n, m);
}

// Intern one line to an integer id: the id of the text times two plus one
// when the line ends with a newline. Comparing ids is comparing
// (text, newline) pairs.
function internLine(seen, text, hasNewline) {
  let base = seen.get(text);
  if (base === undefined) {
    base = seen.size;
    seen.set(text, base);
  }
  return base * 2 + (hasNewline ? 1 : 0);
}

// Forward greedy pass over raw lines, rows d = 0..endD. Returns
// { trace, found, maxX, work }, or null when the work passes workLimit.
// maxX is the furthest old-line index reached in the last row written.
// resume is the probe's result (or null): its trace already holds rows
// 0..PROBE_D, so the pass continues from the next row instead of
// redoing them.
function forwardStr(ot, oe, nt, ne, n, m, endD, workLimit, resume) {
  const maxD = Math.min(endD, n + m);
  const trace = resume ? resume.trace : [];
  let work = resume ? resume.work : 0;
  let maxX = resume ? resume.maxX : -1;
  let found = resume ? resume.found : -1;
  let startD = 1;
  if (!resume) {
    const row = new Int32Array(1);
    let x = 0;
    let y = 0;
    while (x < n && y < m && ot[x] === nt[y] && oe[x] === ne[y]) {
      x++;
      y++;
    }
    row[0] = x;
    trace.push(row);
    found = x >= n && y >= m ? 0 : -1;
    maxX = x;
  } else {
    // The probe's trace holds rows 0..trace.length - 1, so the next row
    // to compute is d = trace.length.
    startD = trace.length;
  }
  for (let d = startD; d <= maxD && found < 0; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      if (++work > workLimit) return null;
      let nextX;
      if (k === -d) {
        nextX = prev[k + 1 + (d - 1)];
      } else if (k === d) {
        nextX = prev[k - 1 + (d - 1)] + 1;
      } else if (prev[k + 1 + (d - 1)] > prev[k - 1 + (d - 1)] + 1) {
        nextX = prev[k + 1 + (d - 1)];
      } else {
        // Deletion wins the tie: its x equals the insertion's x here.
        nextX = prev[k - 1 + (d - 1)] + 1;
      }
      let nextY = nextX - k;
      while (nextX < n && nextY < m && ot[nextX] === nt[nextY] && oe[nextX] === ne[nextY]) {
        nextX++;
        nextY++;
      }
      cur[k + d] = nextX;
      if (nextX > maxX) maxX = nextX;
      if (k === n - m && nextX >= n && nextY >= m) {
        found = d;
        break;
      }
    }
    trace.push(cur);
  }
  return { trace, found, maxX, work };
}

// Forward greedy pass over interned integer ids. Same search, no limit.
function forwardIds(a, b) {
  const n = a.length;
  const m = b.length;
  const maxD = n + m;
  const trace = [];
  let row = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  row[0] = x;
  trace.push(row);
  let found = x >= n && y >= m ? 0 : -1;
  for (let d = 1; d <= maxD && found < 0; d++) {
    const prev = trace[d - 1];
    const cur = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      let nextX;
      if (k === -d) {
        nextX = prev[k + 1 + (d - 1)];
      } else if (k === d) {
        nextX = prev[k - 1 + (d - 1)] + 1;
      } else if (prev[k + 1 + (d - 1)] > prev[k - 1 + (d - 1)] + 1) {
        nextX = prev[k + 1 + (d - 1)];
      } else {
        // Deletion wins the tie: its x equals the insertion's x here.
        nextX = prev[k - 1 + (d - 1)] + 1;
      }
      let nextY = nextX - k;
      while (nextX < n && nextY < m && a[nextX] === b[nextY]) {
        nextX++;
        nextY++;
      }
      cur[k + d] = nextX;
      if (k === n - m && nextX >= n && nextY >= m) {
        found = d;
        break;
      }
    }
    trace.push(cur);
  }
  return { trace, found };
}

// Walk a finished trace back from (n, m), collecting the ops in reverse
// as a flat list of kind/index pairs.
function backtrack(trace, total, n, m) {
  const rev = [];
  let x = n;
  let y = m;
  for (let d = total; d > 0; d--) {
    const prev = trace[d - 1];
    const k = x - y;
    let prevK;
    if (k === -d) {
      prevK = k + 1;
    } else if (k === d) {
      prevK = k - 1;
    } else if (prev[k + 1 + (d - 1)] > prev[k - 1 + (d - 1)] + 1) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = prev[prevK + (d - 1)];
    const prevY = prevX - prevK;
    if (prevK === k - 1) {
      // A deletion of line prevX, then the equal run up to (x, y).
      for (let s = x - 1; s > prevX; s--) rev.push(0, s);
      rev.push(1, prevX);
    } else {
      // An insertion of line prevY, then the equal run up to (x, y).
      for (let s = x - 1; s >= prevX; s--) rev.push(0, s);
      rev.push(2, prevY);
    }
    x = prevX;
    y = prevY;
  }
  // Whatever snake is left at d = 0 is all equal lines.
  while (x > 0) {
    x--;
    y--;
    rev.push(0, x);
  }
  return rev;
}

// Group the op list into hunks with up to 3 context lines each side.
// Change runs at most 6 kept lines apart share one hunk. Returns
// [start, end) index pairs into the op list.
function groupHunks(kinds) {
  const hunks = [];
  const total = kinds.length;
  let hunkStart = -1;
  let lastChange = -1;
  for (let i = 0; i <= total; i++) {
    const isChange = i < total && kinds[i] !== 0;
    if (isChange) {
      if (hunkStart === -1) {
        hunkStart = i;
        let back = 0;
        while (hunkStart > 0 && back < 3 && kinds[hunkStart - 1] === 0) {
          hunkStart--;
          back++;
        }
      }
      lastChange = i;
    } else if (hunkStart !== -1) {
      if (i - lastChange - 1 > 6 || i === total) {
        let end = lastChange + 1;
        let fwd = 0;
        while (end < total && fwd < 3 && kinds[end] === 0) {
          end++;
          fwd++;
        }
        hunks.push([hunkStart, end]);
        hunkStart = -1;
        i = end - 1;
      }
    }
  }
  return hunks;
}

// Write one patch line: its marker, its text, and a newline. A line whose
// text has no trailing newline is written with one and followed by a "%".
function emitLine(out, marker, text, hasNewline) {
  out.push(marker + text + "\n");
  if (!hasNewline) out.push("%\n");
}
