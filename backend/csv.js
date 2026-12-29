// One incremental parser for browser samples and both passes on the host.
function decoder(accept) {
  let row = [], value = '', quoted = false, closed = false, cr = false, number = 1, width, length = 0;
  return (input, end = false) => {
    for (let i = 0; i < input.length + Number(end); i++) {
      const c = input[i];
      if (cr) { cr = false; if (c === '\n') continue; }
      if (c === '\0' || ++length > 1048576) throw new Error('Use CSV rows under 1 MiB with no null bytes.');
      if (quoted) {
        if (c === undefined) throw new Error('Unclosed quote in CSV row ' + number + '.');
        if (c === '"') { quoted = false; closed = true; }
        else value += c;
      } else if (c === ',' || c === '\n' || c === '\r' || c === undefined) {
        cr = c === '\r';
        if (c !== ',' && !row.length && !value && !closed) { length = 0; continue; }
        row.push(value);
        if (row.length > 512) throw new Error('Use up to 512 CSV columns.');
        value = '';
        closed = false;
        if (c === ',') continue;
        width ??= row.length;
        if (row.length !== width) throw new Error('CSV row ' + number + ' needs ' + width + ' fields.');
        accept(row, number++);
        row = [];
        length = 0;
      } else if (c === '"' && (closed || !value)) {
        if (closed) value += '"';
        quoted = true;
        closed = false;
      } else if (c === '"' || closed) throw new Error('Unexpected character in CSV row ' + number + '.');
      else value += c;
    }
  };
}

function analyze(read, allText, sample = 0) {
  let columns, types, count = 0;
  const rows = [];
  read((row, no) => {
    if (no === 1) {
      columns = row.map(name => name.trim());
      if (columns.some(name => !name || name.length > 80) || new Set(columns.map(name => name.toLowerCase())).size !== columns.length)
        throw new Error('Use unique, nonempty column names up to 80 characters.');
      types = columns.map(() => allText ? 'TEXT' : null);
      return;
    }
    count++;
    if (rows.length < sample) rows.push(row);
    for (let i = 0; i < row.length; i++) {
      const v = row[i];
      if (types[i] === 'TEXT' || !v) continue;
      if (v.length > 17 || !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) || v.replace(/[-.]/g, '').length > 15) types[i] = 'TEXT';
      else if (v.includes('.')) types[i] = 'REAL';
      else types[i] ??= 'INTEGER';
    }
  });
  if (!count) throw new Error('Include a header and at least one data row.');
  return { columns, types: types.map(t => t || 'TEXT'), count, rows };
}

function parseCsv(text, allText = false, partial = false) {
  if (typeof text !== 'string' || !text.isWellFormed()) throw new Error('Choose a UTF-8 CSV.');
  return analyze(accept => decoder(accept)(text.replace(/^\uFEFF/, ''), !partial), allText, partial ? 5 : Infinity);
}

module.exports = { decoder, analyze, parseCsv };
