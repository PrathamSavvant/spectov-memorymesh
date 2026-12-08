import { createCanvas } from '@napi-rs/canvas';

// Measure rules on a smaller copy, then map their intersections back to the displayed scan.
function sample(canvas, maxWidth = 920, maxHeight = 1300, threshold = 207) {
  const scale = Math.min(1, maxWidth / canvas.width, maxHeight / canvas.height);
  const small = createCanvas(Math.round(canvas.width * scale), Math.round(canvas.height * scale));
  const ctx = small.getContext('2d');
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  const ink = new Uint8Array(small.width * small.height);
  for (let i = 0; i < ink.length; i++) ink[i] = data[4*i + 1] < threshold ? 1 : 0;
  return { ink, width: small.width, height: small.height };
}

function ruleSlope({ ink, width, height }) {
  let best = 0, bestScore = 0;
  // Horizontal rules concentrate into a few projection bins at the scan's actual tilt.
  for (let step = -10; step <= 10; step++) {
    const slope = step / 400;
    const bins = new Uint16Array(height + 2 * Math.ceil(width * .025) + 2);
    const pad = Math.ceil(width * .025);
    for (let x = 0; x < width; x += 2) {
      const offset = pad - Math.round(x * slope);
      for (let y = 0, i = x; y < height; y++, i += width) bins[y + offset] += ink[i];
    }
    let score = 0;
    for (const n of bins) if (n > width * .16) score += n * n;
    if (score > bestScore) { best = slope; bestScore = score; }
  }
  return best;
}

function horizontalRules({ ink, width, height }) {
  const rules = [];
  for (let y = 0; y < height; y++) {
    let start = -1, last = -1, longest = 0, line;
    for (let x = 0; x <= width; x++) {
      const i = y * width + x;
      if (x < width && (ink[i] || ink[i-width] || ink[i+width])) {
        if (start < 0) start = x;
        last = x;
      } else if (start >= 0 && (x - last > 4 || x === width)) {
        if (last - start > longest) { longest = last - start; line = { left: start, right: last, y }; }
        start = -1;
      }
    }
    if (longest < width * .32) continue;
    const previous = rules.at(-1);
    if (previous && y - previous.end <= 2) {
      previous.end = y;
      if (longest > previous.right - previous.left) Object.assign(previous, line);
    } else rules.push({ ...line, start: y, end: y });
  }
  return rules.map(rule => ({ ...rule, y: Math.round((rule.start + rule.end) / 2) }));
}

function verticalRules({ ink, width }, lines, dense = false) {
  const top = lines[0].y, bottom = lines.at(-1).y;
  const columns = [];
  let band;
  const left = Math.min(...lines.map(l => l.left)), right = Math.max(...lines.map(l => l.right));
  for (let x = Math.max(1, left - 5); x <= Math.min(width - 2, right + 5); x++) {
    let hits = 0;
    for (let y = top; y <= bottom; y++) {
      const i = y * width + x;
      hits += Number(Boolean(ink[i-1] || ink[i] || ink[i+1] || (dense && (ink[i-2] || ink[i+2]))));
    }
    if (hits >= (bottom - top + 1) * (dense ? .78 : .86)) {
      if (!band) { band = { left: x, right: x, best: hits, x }; columns.push(band); }
      band.right = x;
      if (hits > band.best) { band.best = hits; band.x = x; }
    } else band = null;
  }
  return columns.map(b => Math.round((b.left + b.right) / 2));
}

function ruleCoverage({ ink, width }, y, left, right) {
  let hits = 0;
  for (let x = left + 4; x < right - 4; x++) {
    for (let dy = -3; dy <= 3; dy++) {
      if (ink[(y + dy) * width + x]) { hits++; break; }
    }
  }
  return hits / (right - left - 8);
}

// Two-tier shift headers sit above repeated CLASS/SEM/SUBJECT/CODE/TITLE
// groups. Measure where the date cells actually end, independently of their text.
export function* shiftGrids(canvas) {
  const raster = sample(canvas, 2000, 2400, 220);
  const rules = horizontalRules(raster);
  for (let i = 0; i + 3 < rules.length; i++) {
    const [top, sub, first] = rules.slice(i, i + 3);
    if (sub.y - top.y > raster.height * .07 || first.y - sub.y > raster.height * .07) continue;
    const body = [first];
    for (const rule of rules.slice(i + 3)) {
      if (rule.y - body.at(-1).y > raster.height * .35 || rule.right < first.left || rule.left > first.right) break;
      body.push(rule);
    }
    if (body.length < 2 || body.length > 65) continue;
    const xs = verticalRules(raster, body, true);
    if (xs.length !== 13) continue;
    const coverage = rule => xs.slice(1).map((x, j) => ruleCoverage(raster, rule.y, xs[j], x));
    const split = coverage(sub);
    if (split[0] > .4 || split[1] > .4 || !split.slice(2).every(n => n > .75) ||
        !coverage(top).every(n => n > .75) || !coverage(first).every(n => n > .75)) continue;
    const spans = [];
    let start = 0;
    for (let j = 1; j < body.length; j++) {
      const cover = coverage(body[j]);
      if (!cover.slice(2).every(n => n > .75)) break;
      const joined = cover[0] < .15 && cover[1] < .15;
      const divided = cover[0] > .75 && cover[1] > .75;
      if (!joined && !divided) break;
      // Some scans end the dates at the foot of the last shift without a
      // horizontal stroke. Require the enclosing date dividers to end there.
      const foot = body[j].y;
      const below = Math.min(30, raster.height - foot - 4);
      const openFoot = joined && j === body.length - 1 && below >= 12 && xs.slice(0, 3).every(x => {
        let hits = 0;
        for (let dy = 4; dy < 4 + below; dy++) {
          const k = (foot + dy) * raster.width + x;
          if (raster.ink.subarray(k - 2, k + 3).includes(1)) hits++;
        }
        return hits < below * .3;
      });
      if (divided || openFoot) {
        while (spans.length < j) spans.push([start, j]);
        start = j;
      }
    }
    if (spans.length !== body.length - 1) continue;
    yield { xs: xs.map(x => Math.round(x * canvas.width / raster.width)),
      ys: [top, sub, ...body].map(r => Math.round(r.y * canvas.height / raster.height)), spans };
  }
}

export function locateTables(original) {
  const slope = ruleSlope(sample(original));
  const canvas = createCanvas(original.width, original.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-Math.atan(slope));
  ctx.drawImage(original, -canvas.width / 2, -canvas.height / 2);
  const raster = sample(canvas), groups = [];
  for (const line of horizontalRules(raster)) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    // Faded rules can end midway across the grid. Continuous vertical lines below
    // provide the independent check that the clustered rules belong to one table.
    const overlap = previous && Math.min(line.right, previous.right) - Math.max(line.left, previous.left);
    const shorter = previous && Math.min(line.right - line.left, previous.right - previous.left);
    if (previous && line.y - previous.y < raster.height * .10 && overlap > shorter * .15) group.push(line);
    else groups.push([line]);
  }
  const tables = [];
  for (const group of groups) {
    if (group.length < 3) continue;
    const xs = verticalRules(raster, group);
    if (xs.length < 4 || xs.length > 14) continue;
    tables.push({
      xs: xs.map(x => Math.round(x * canvas.width / raster.width)),
      ys: group.map(l => Math.round(l.y * canvas.height / raster.height)),
    });
  }
  return { canvas, tables };
}
