import {build} from './document.mjs'
import assert from 'node:assert/strict'
import {proposal,preview} from '../tracker-preview/workflow.mjs'
import {createRequire} from 'node:module'
import {handle} from './index.js'
const require=createRequire(import.meta.url)
const {convert}=require('../tracker-preview/render.cjs')
const page=require('../tracker-preview/daily.json')
const raw={...page,content:{type:'doc',content:page.blocks.map(convert)}}
const id=page.blocks[0].id,source=async key=>key===page.id?raw:null
const at={position:'start'},reference={page_id:page.id,block_id:id}
const insert={op:'insert',at,blocks:[{type:'paragraph',runs:[{text:'[1]',reference}]}]}
const base={page_id:page.id,updated_at:page.updated_at}
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='
const image={op:'image',at,png}
const web={op:'webLink',id,quote:'Tuesday',url:'https://example.org/'}
const change={...base,title:'New title',section_id:crypto.randomUUID(),operations:[insert,web,image]}
const read=await build(change,source,'example')
assert.equal(read.content.content[1].content[0].marks[0].attrs.href,'#nb='+page.notebook_id+'&sec='+page.section_id+'&pg='+page.id+'&block='+id)
assert.equal(read.urls[0],web.url)
assert.equal(Object.keys(read.assets).length,1)
const create={create:true,title:'Created',section_id:page.section_id,operations:[insert]}
assert.equal((await build(create,source,'example')).base,null)
assert.equal((await preview(change,[page])).after.blocks[0].type,'attachment')
for(const bad of [{...web,url:'javascript:foo'},{...image,png:'xx'},{...insert,blocks:[{type:'paragraph',runs:[{text:'bad',reference:{...reference,block_id:crypto.randomUUID()}}]}]}])await assert.rejects(build({...base,operations:[bad]},source,'example'))
const batch=[create,change].map(proposal)
const req=new Request('https://example.invalid/tracker-duet-read/edit',{method:'POST',headers:{'content-type':'application/json','x-api-key':'dte_'+'0'.repeat(64)},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'save_changes',arguments:{approved:true,preview_shown:true,proposals:JSON.stringify([proposal(change)])}}})})
let staged
const res=await handle(req,async(action,h,a)=>{
 if(action==='editor_auth')return {status:200,owner:'example'}
 if(action==='editor_read')return {status:200,pages:[raw]}
 if(action==='editor_assets')return {status:200,ready:true,owner:'example',payload:a.payload}
 if(action==='editor_save'){staged=a.payload;return {status:200}}
 throw Error()
},async()=>{})
assert(staged?.web&&staged?.media&&staged.pages[0].title==='New title')
console.log('PASS internal links and targets, metadata, HTTPS, PNG, create, invalid inputs')