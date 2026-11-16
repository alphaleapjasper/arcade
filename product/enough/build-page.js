// Builds page/enough.html (the shareable preview page) from content.json.
const fs = require('fs');
const path = require('path');
const here = __dirname;
const content = JSON.parse(fs.readFileSync(path.join(here, 'content.json'), 'utf8'));
const tpl = fs.readFileSync(path.join(here, 'page', 'template.html'), 'utf8');
fs.writeFileSync(path.join(here, 'page', 'enough.html'), tpl.replace('/*CONTENT*/null', JSON.stringify(content)));
console.log('page/enough.html written');
