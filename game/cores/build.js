// Builds the three-game prototype into single self-contained pages.
// Usage: node game/cores/build.js
// Output: dist/index.html (page content for publishing as an Artifact) and dist/standalone.html (any browser).
const fs = require('fs');
const path = require('path');
const here = __dirname;
const read = (f) => fs.readFileSync(path.join(here, 'src', f), 'utf8');

const moves = read('moves.json');
const scripts = ['window.CORE_MOVES = ' + moves.trim() + ';', read('levels.js'), read('charge-core.js'), read('lasso-core.js'), read('gust-core.js'), read('kit.js'), read('screens.js'), read('app.js')]
  .map((s) => '<script>\n' + s.replace(/<\/script/g, '<\\/script') + '\n</script>')
  .join('\n');
const page = read('page.html').replace('<!--SCRIPTS-->', () => scripts);

fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
fs.writeFileSync(path.join(here, 'dist', 'index.html'), page);
fs.writeFileSync(path.join(here, 'dist', 'standalone.html'),
  '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n' +
  '<meta name="apple-mobile-web-app-capable" content="yes">\n' +
  '<style>:root{padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}</style>\n' +
  '</head>\n<body>\n' + page + '\n</body>\n</html>\n');
console.log('dist/index.html and dist/standalone.html written (' + Math.round(page.length / 1024) + ' KB)');
