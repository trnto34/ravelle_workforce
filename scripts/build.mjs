import {build} from 'esbuild';import fs from 'node:fs/promises';
await fs.mkdir('dist/server',{recursive:true});
const main=await build({entryPoints:['ui/main.jsx'],bundle:true,minify:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'}});
const sheets=await build({entryPoints:['ui/sheets.js'],bundle:true,minify:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'}});
const assets={'/index.html':{type:'text/html;charset=utf-8',body:await fs.readFile('ui/index.html','utf8')},'/app.js':{type:'text/javascript',body:main.outputFiles[0].text},'/sheets.js':{type:'text/javascript',body:sheets.outputFiles[0].text},'/style.css':{type:'text/css',body:await fs.readFile('ui/style.css','utf8')}};
assets['/shift-glass.webp']={type:'image/webp',binary:true,body:(await fs.readFile('ui/shift-glass.webp')).toString('base64')};
assets['/ravelle-mark.svg']={type:'image/svg+xml',body:await fs.readFile('ui/ravelle-mark.svg','utf8')};
for(const name of ['dm-sans','barlow-condensed','plex-mono']){
 const path='/fonts/'+name+'.woff2';assets[path]={type:'font/woff2',binary:true,body:(await fs.readFile('ui'+path)).toString('base64')};
}
assets['/workforce-light.webp']={type:'image/webp',binary:true,body:(await fs.readFile('ui/workforce-light.webp')).toString('base64')};
assets['/style.css'].body+='\n'+await fs.readFile('ui/design.css','utf8');
await fs.writeFile('src/generated-assets.js','export default '+JSON.stringify(assets));
await build({entryPoints:['src/worker.js'],outfile:'dist/server/index.js',bundle:true,minify:true,format:'esm',platform:'browser',target:'es2022'});
await fs.mkdir('dist/.openai',{recursive:true});await fs.copyFile('.openai/hosting.json','dist/.openai/hosting.json');

