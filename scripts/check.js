/**
 * check.js - kontrola syntaxe zdrojového kódu.
 *  1. JavaScript súbory sa skompilujú (syntaktická chyba = chyba kontroly).
 *  2. HTML musí odkazovať na existujúce súbory .css a .js.
 *  3. Základná kontrola párovania HTML značiek.
 * Skončí s kódom 1 pri akejkoľvek chybe.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let errors = 0;
function fail(message) {
  console.error('CHYBA: ' + message);
  errors++;
}

// 1. Syntax JavaScriptu
const jsFiles = ['data/logic.js', 'data/app.js']
  .concat(fs.readdirSync('scripts').map((f) => 'scripts/' + f))
  .concat(fs.readdirSync('tests').map((f) => 'tests/' + f))
  .filter((f) => f.endsWith('.js'));

jsFiles.forEach((file) => {
  try {
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
    console.log('OK   ' + file);
  } catch (e) {
    fail(file + ': ' + e.message);
  }
});

// 2. Odkazy v HTML
const html = fs.readFileSync('data/index.html', 'utf8');
const refs = [];
html.replace(/(?:src|href)="([^"]+)"/g, (m, ref) => {
  if (!/^(https?:|#|mailto:)/.test(ref)) refs.push(ref);
});
refs.forEach((ref) => {
  if (fs.existsSync(path.join('data', ref))) {
    console.log('OK   data/index.html -> ' + ref);
  } else {
    fail('index.html odkazuje na neexistujúci súbor: ' + ref);
  }
});

// 3. Párovanie značiek (bez prázdnych/void elementov)
const VOID = ['meta', 'link', 'input', 'br', 'hr', 'img', 'line', '!doctype'];
const stack = [];
const tagRe = /<\/?([a-zA-Z!][a-zA-Z0-9-]*)[^>]*?(\/?)>/g;
let m;
const cleaned = html
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<script[\s\S]*?<\/script>/g, '<script></script>');
while ((m = tagRe.exec(cleaned)) !== null) {
  const name = m[1].toLowerCase();
  const closing = m[0].startsWith('</');
  if (VOID.indexOf(name) !== -1 || m[2] === '/') continue;
  if (closing) {
    const open = stack.pop();
    if (open !== name) {
      fail('HTML: očakávaná značka </' + open + '>, nájdená </' + name + '>');
      break;
    }
  } else {
    stack.push(name);
  }
}
if (stack.length > 0) fail('HTML: neuzavreté značky: ' + stack.join(', '));
else if (errors === 0) console.log('OK   HTML značky sú správne spárované');

if (errors > 0) {
  console.error('Kontrola zlyhala (' + errors + ' chýb).');
  process.exit(1);
}
console.log('Kontrola syntaxe prebehla úspešne.');
