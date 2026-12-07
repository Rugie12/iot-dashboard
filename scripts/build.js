/**
 * build.js - pripraví súbory na nasadenie: skopíruje data/ do dist/.
 */
const fs = require('fs');
const path = require('path');

const src = path.resolve('data');
const dest = path.resolve('dist');

if (!fs.existsSync(src)) {
  console.error('Chyba: priečinok data/ neexistuje.');
  process.exit(1);
}
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });

let total = 0;
fs.readdirSync(dest).forEach((name) => {
  const size = fs.statSync(path.join(dest, name)).size;
  total += size;
  console.log('  ' + name + ' (' + size + ' B)');
});
console.log('Build hotový: dist/ (' + total + ' B spolu)');
