import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url'
const repo=process.argv[2] || path.resolve(fileURLToPath(new URL('../../',import.meta.url)))
const out=fileURLToPath(new URL('./tracker-preview/',import.meta.url))
const entryPath=path.join(out,'entry.generated.js')
const req=createRequire(repo+'/package.json');
const {rolldown}=await import('node:url').then(u=>import(u.pathToFileURL(req.resolve('rolldown'))));
const read=p=>fs.readFileSync(path.join(repo,p),'utf8');

fs.mkdirSync(out,{recursive:true});
const src=read('api/_lib/renderTracker.js');
const entry=src.split('\n').filter(l=>/^import .*from '(linkedom|@tiptap|\.\/renderExtensions)/.test(l)).join('\n').replace('./renderExtensions.js',repo.replaceAll('\\','/')+'/api/_lib/renderExtensions.js')+'\n'+src.slice(src.indexOf('let cachedSchema'),src.indexOf('// Read the app'))+'\nexport {generateTrackerHtml}';
fs.writeFileSync(entryPath,entry);
const b=await rolldown({input:entryPath,platform:'node',resolve:{modules:['node_modules',repo+'/node_modules']},external:/^node:/});
const res=await b.write({file:out+'editor.cjs',format:'cjs',minify:true});
fs.writeFileSync(out+'editor.css',['api/_lib/fonts/fonts.css','src/styles/base.css','src/styles/editor.css'].map(read).join('\n'));


fs.unlinkSync(entryPath);
const dirs=new Set();
for(const mod of res.output[0].moduleIds){
 if(!mod.includes('node_modules'))continue;
 let dir=path.dirname(mod);
 while(dir!==path.dirname(dir)&&!fs.existsSync(path.join(dir,'package.json')))dir=path.dirname(dir);
 while(dir!==path.dirname(dir)&&!fs.readdirSync(dir).some(f=>/^licen[cs]e(\.md|\.txt)?$/i.test(f))&&dir.includes('node_modules'))dir=path.dirname(dir);
 if(dir.includes('node_modules'))dirs.add(dir);
}
let notes=[];
for(const dir of dirs){
 const f=fs.readdirSync(dir).find(f=>/^licen[cs]e(\.md|\.txt)?$/i.test(f));
 if(f)notes.push(dir.split('node_modules').pop().replaceAll('\\','/')+'\n'+fs.readFileSync(path.join(dir,f),'utf8'));
}
console.log(notes.length);
fs.writeFileSync(out+'NOTICE.txt',notes.join('\n\n'));

