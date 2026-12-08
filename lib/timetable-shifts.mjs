// Each shift has its own identity columns. Only the two date cells may span
// shifts and data rows. Keep their source rectangles intact for verification.
const columns = { program: /^class$/i, semester: /^sem(?:ester)?$/i, discipline: /^subject$/i,
  paperCode: /^paper code$/i, paper: /^paper title$/i };

export async function readShiftRows(grid, read, readDate) {
  const cache = new Map();
  async function cell(left, top, right, bottom, compact = false) {
    const key = [left, top, right, bottom].join(',');
    if (!cache.has(key)) cache.set(key, await read({ x: grid.xs[left], y: grid.ys[top],
      width: grid.xs[right] - grid.xs[left], height: grid.ys[bottom] - grid.ys[top] }, compact));
    return cache.get(key);
  }
  const headers = {}, dateColumns = {};
  for (let i = 0; i < 2; i++) {
    const header = await cell(i, 0, i + 1, 2);
    const match = /^(old|new|revised) date (?:&|and) day$/i.exec(header.text);
    if (!match || header.confidence < 50) return;
    const role = /^old$/i.test(match[1]) ? 'old' : 'revised';
    headers[role] = header;
    dateColumns[role] = i;
  }
  if (!headers.old || !headers.revised) return;
  const groups = [];
  for (const start of [2, 7]) {
    const shift = await cell(start, 0, start + 5, 1);
    if (!/^shift\b/i.test(shift.text) || shift.confidence < 50) return;
    const group = { shift, headers: { ...headers }, positions: {} };
    for (let i = start; i < start + 5; i++) {
      const header = await cell(i, 1, i + 1, 2);
      const role = Object.keys(columns).find(key => columns[key].test(header.text));
      if (!role || group.headers[role] || header.confidence < 50) return;
      group.headers[role] = header;
      group.positions[role] = i;
    }
    groups.push(group);
  }
  const rows = [];
  for (const [r, [start, end]] of grid.spans.entries()) {
    const dates = {};
    for (const [role, col] of Object.entries(dateColumns)) dates[role] = await cell(col, start + 2, col + 1, end + 2);
    const oldDate = readDate(dates.old.text, true), newDate = readDate(dates.revised.text, true);
    const shifts = [];
    for (const group of groups) {
      const cells = { ...dates, shift: group.shift };
      for (const [role, col] of Object.entries(group.positions)) {
        cells[role] = await cell(col, r + 2, col + 1, r + 3, role === 'program' || role === 'semester');
      }
      const readable = Object.entries(cells).every(([role, c]) => role === 'paperCode' || c.confidence >= 50);
      shifts.push({ cells, headers: group.headers, oldDate, newDate,
        status: !readable || !oldDate || !newDate ? 'review' : oldDate === newDate ? 'unchanged' : 'moved' });
    }
    rows.push({ shifts, oldDate, newDate });
  }
  return { rows, headers, unclassifiedColumn: false };
}
