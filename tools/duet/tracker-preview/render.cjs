// Offline. Accept plain JSON from v2 inspect (full mode), never raw editor JSON.
const {generateTrackerHtml}=require('./editor.cjs'), fs=require('node:fs');
const css=fs.readFileSync(__dirname+'/editor.css','utf8');
const allowed=new Set('paragraph heading bulletList orderedList taskList listItem taskItem table tableHeader tableRow tableCell blockquote horizontalRule codeBlock text hardBreak'.split(' '));
function check(v){if(!v) throw Error('Unsupported or incomplete inspect data. Check the schema and request full blocks.')}
function color(v){check(typeof v==='string' && /^(#[a-f0-9]{3,8}|rgba?\([0-9., %]+\)|[a-z]+)$/i.test(v));return v}
function convert(n){
  check(n && !Object.hasOwn(n,'label') && !['runs','items','rows','blocks','attrs','marks'].some(k=>Object.hasOwn(n,k)));
  if(n.type==='attachment')return {type:'paragraph',content:[{type:'text',text:'[Attachment hidden]'}]};
  check(allowed.has(n.type));
  if(n.type==='text'){
    check(typeof n.text==='string' && n.text.length);
    const marks=['bold','italic','underline','strike','code'].filter(k=>n[k]===true).map(type=>({type}));
    if(n.highlight)marks.push({type:'highlight',attrs:{color:n.highlight===true?null:color(n.highlight)}});
    if(n.color)marks.push({type:'textStyle',attrs:{color:color(n.color)}});
    if(n.link)marks.push({type:'link',attrs:{href:'#',target:null}});
    return {type:'text',text:n.text,marks};
  }
  const attrs={};
  if(n.id){check(typeof n.id==='string' && /^[a-f0-9-]{36}$/i.test(n.id));attrs.id=n.id}
  if(n.backgroundColor)attrs.backgroundColor=color(n.backgroundColor);
  if(n.textAlign){check(['left','right','center','justify'].includes(n.textAlign));attrs.textAlign=n.textAlign}
  if(n.checked!=null){check(typeof n.checked==='boolean');attrs.checked=n.checked}
  for(const k of ['level','start','rowspan','colspan'])if(n[k]!=null){check(Number.isSafeInteger(n[k]) && n[k]>=0 && n[k]<=(k==='level'?6:100000));attrs[k]=n[k]}
  if(n.colwidth){check(Array.isArray(n.colwidth)&&n.colwidth.every(x=>Number.isInteger(x)&&x>=0&&x<=10000));attrs.colwidth=n.colwidth}
  return {type:n.type,attrs,content:(n.content??[]).map(convert)};
}
function render(data,width=768){
  check(Array.isArray(data.blocks)&&data.next_offset===null && Number.isInteger(width)&&width>=360&&width<=1440);
  const html=generateTrackerHtml({type:'doc',content:data.blocks.map(convert)});
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><style>${css}
html,body{margin:0;padding:0;background:var(--bg)}
.render-root{box-sizing:border-box;width:${width}px;padding:24px;background:var(--bg)}
.render-root .editor-shell .ProseMirror{padding:0;overflow:visible}
/* Stable first-level markers even with different fallback fonts. */
.render-root .ProseMirror ul:not([data-type="taskList"]) > li {position:relative;list-style:none}
.render-root .ProseMirror ul:not([data-type="taskList"]) > li::before {content:"";position:absolute;width:.36em;height:.36em;border-radius:50%;background:currentColor;left:-1.02em;top:.54em}
.render-root .ProseMirror li ul:not([data-type="taskList"]) > li {list-style:circle}
.render-root .ProseMirror li ul:not([data-type="taskList"]) > li::before {content:none}
.render-root .ProseMirror li li ul:not([data-type="taskList"]) > li {list-style:square}
</style></head><body><div class="render-root"><div class="editor-shell"><div class="ProseMirror">${html}</div></div></div></body></html>`;
}
module.exports={render,convert};
if(require.main===module)process.stdout.write(render(JSON.parse(fs.readFileSync(0,'utf8')),Number(process.argv[2]||768)));
