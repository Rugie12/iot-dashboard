/**
 * clean.js - odstráni vygenerované súbory (dist/).
 */
const fs = require('fs');
fs.rmSync('dist', { recursive: true, force: true });
console.log('Vyčistené: dist/ odstránený.');
