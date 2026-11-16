// Builds the playable prototype into single self-contained pages.
// Usage: node game/koi/build.js
// Output: dist/index.html      page content for publishing as an Artifact (the host adds the document shell)
//         dist/standalone.html the same game as a complete HTML document, for any browser or web host
const fs = require('fs');
const path = require('path');
const here = __dirname;
const read = (f) => fs.readFileSync(path.join(here, 'src', f), 'utf8');

const scripts = ['sim.js', 'render.js', 'audio.js', 'main.js']
  .map((f) => '<script>\n' + read(f).replace(/<\/script/g, '<\\/script') + '\n</script>')
  .join('\n');
const page = read('page.html').replace('<!--SCRIPTS-->', () => scripts);

fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
fs.writeFileSync(path.join(here, 'dist', 'index.html'), page);
fs.writeFileSync(path.join(here, 'dist', 'standalone.html'),
  '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n' +
  '<meta name="apple-mobile-web-app-capable" content="yes">\n' +
  '<style>:root{padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);box-sizing:border-box}html{box-sizing:border-box}body{margin:0}[hidden]{display:none!important}</style>\n' +
  '</head>\n<body>\n' + page + '\n</body>\n</html>\n');
console.log('dist/index.html and dist/standalone.html written (' + Math.round(page.length / 1024) + ' KB)');
