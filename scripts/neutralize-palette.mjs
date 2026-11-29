import fs from 'node:fs';
// Mechanical migration of legacy warm grays to the prototype's neutral grays.
for (const file of ['apps/desktop/src/renderer/styles.css', 'apps/desktop/src/renderer/calendar-theme.css']) {
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(/#([0-9a-f]{6})([0-9a-f]{2})?\b/gi, (match, hex, alpha = '') => {
    const rgb = [0, 2, 4].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
    if (Math.max(...rgb) - Math.min(...rgb) > 40) return match;
    const neutral = Math.round(rgb.reduce((a, b) => a + b, 0) / 3).toString(16).padStart(2, '0');
    return '#' + neutral.repeat(3) + alpha;
  });
  fs.writeFileSync(file, after);
  console.log(file + ': neutral palette applied');
}
