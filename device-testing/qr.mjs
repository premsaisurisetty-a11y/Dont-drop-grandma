// A small QR code maker (byte mode, error correction M, versions 1 to 6), so the kit needs nothing installed.
const EC = [null, [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]]]; // [check bytes per block, data bytes of each block]
const ALIGN = [null, null, 18, 22, 26, 30, 34];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function check(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const next = Array(g.length + 1).fill(0); g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); }); g = next; }
  const r = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => (r[i + j] ^= mul(c, f))); }
  return r.slice(data.length);
}
/** @returns {boolean[][]} rows of dark modules */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = EC.findIndex((e, i) => i && e[1].reduce((a, b) => a + b, 0) >= bytes.length + 2);
  if (v < 1) throw new Error('address too long for this QR code');
  const [n, sizes] = EC[v], total = sizes.reduce((a, b) => a + b, 0), size = 17 + 4 * v;
  const bits = []; const put = (x, len) => { for (let i = len - 1; i >= 0; i--) bits.push((x >> i) & 1); };
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); for (let i = 0; i < 4 && bits.length < total * 8; i++) bits.push(0); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 17 : 236);
  let at = 0; const blocks = sizes.map((s) => data.slice(at, (at += s))), checks = blocks.map((b) => check(b, n)), out = [];
  for (let i = 0; i < Math.max(...sizes); i++) blocks.forEach((b) => i < b.length && out.push(b[i]));
  for (let i = 0; i < n; i++) checks.forEach((c) => out.push(c[i]));
  const m = Array.from({ length: size }, () => Array(size).fill(null)); // null = free for data
  const finder = (r, c) => { for (let y = -1; y < 8; y++) for (let x = -1; x < 8; x++) if (m[r + y]?.[c + x] !== undefined) { const d = Math.max(Math.abs(y - 3), Math.abs(x - 3)); m[r + y][c + x] = d < 2 || d === 3; } };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  if (ALIGN[v]) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) m[ALIGN[v] + y][ALIGN[v] + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1;
  for (let i = 8; i < size - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  m[size - 8][8] = true;
  const spots = (k) => [k < 6 ? [8, k] : k < 8 ? [8, k + 1] : k === 8 ? [7, 8] : [14 - k, 8], k < 7 ? [size - 1 - k, 8] : [8, size - 15 + k]];
  for (let k = 0; k < 15; k++) for (const [r, c] of spots(k)) m[r][c] ??= false;
  const free = []; for (let c = size - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < size; i++) for (const x of [c, c - 1]) { const r = up ? size - 1 - i : i; if (m[r][x] === null) free.push([r, x]); } }
  const MASK = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];
  let best = null, least = Infinity;
  MASK.forEach((mask, k) => {
    const q = m.map((row) => [...row]);
    free.forEach(([r, c], i) => (q[r][c] = !!(((out[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) !== (mask(r, c) === 0)));
    let f = k << 10; for (let i = 14; i >= 10; i--) if ((f >> i) & 1) f ^= 0x537 << (i - 10); // level M = 00
    f = ((k << 10) | f) ^ 0x5412;
    for (let i = 0; i < 15; i++) for (const [r, c] of spots(i)) q[r][c] = !!((f >> (14 - i)) & 1);
    q[size - 8][8] = true;
    let bad = 0; const lines = [...q, ...q.map((_, c) => q.map((r) => r[c]))];
    for (const l of lines) { let run = 1; for (let i = 1; i <= size; i++) { if (l[i] === l[i - 1]) run++; else { if (run > 4) bad += run - 2; run = 1; } } const s = l.map(Number).join(''); bad += 40 * ((s.match(/(?=10111010000)|(?=00001011101)/g) ?? []).length); }
    for (let r = 1; r < size; r++) for (let c = 1; c < size; c++) if (q[r][c] === q[r - 1][c] && q[r][c] === q[r][c - 1] && q[r][c] === q[r - 1][c - 1]) bad += 3;
    bad += 10 * Math.floor(Math.abs((q.flat().filter(Boolean).length * 100) / size ** 2 - 50) / 5);
    if (bad < least) { least = bad; best = q; }
  });
  return best;
}
const framed = (text, edge) => { const q = qr(text), n = q.length + 2 * edge; return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => !!q[r - edge]?.[c - edge])); };
/** For the terminal: light on dark or dark on light, it always has its own white border. */
export const qrText = (text) => { const q = framed(text, 2); let s = ''; for (let r = 0; r < q.length; r += 2) s += '\x1b[30;107m' + q[r].map((d, c) => { const e = q[r + 1]?.[c]; return d ? (e ? '█' : '▀') : e ? '▄' : ' '; }).join('') + '\x1b[0m\n'; return s; };
export const qrSvg = (text) => { const q = framed(text, 4); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${q.length} ${q.length}" shape-rendering="crispEdges" role="img" aria-label="QR code for ${text}"><path fill="#fff" d="M0 0h${q.length}v${q.length}H0z"/><path d="${q.flatMap((row, r) => row.map((d, c) => (d ? `M${c} ${r}h1v1h-1z` : ''))).join('')}"/></svg>`; };
