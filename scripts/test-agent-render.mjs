import chromium from '@sparticuz/chromium'
import {renderTrackerPng} from '../api/_lib/renderTracker.js'
import {writeFileSync} from 'node:fs'
import {edit} from '../supabase/functions/agent-preview/v2/edit.js'
import {screenshot,review} from '../supabase/functions/agent-preview/v2/review.js'
import assert from 'node:assert/strict'

if(process.env.TEST_CHROME){
  Object.defineProperty(chromium,'args',{value:[]})
  chromium.executablePath=async()=>process.env.TEST_CHROME
}
const doc=edit({type:'doc',content:[]},[
  {op:'insert',at:{position:'end'},blocks:[
    {type:'heading',level:2,runs:[{text:'December 21, 2026'}]},
    {type:'table',local_id:'day',rows:[
    [{blocks:[{type:'paragraph',runs:[{text:'ASAP',bold:true}]},
      {type:'bulletList',items:[{runs:[{text:'Review flight details '},{text:'[1]',underline:true,color:'#0d9488'}]},
        {runs:[{text:'Check in with the team',strike:true}]}]}]},
      {blocks:[{type:'paragraph',runs:[{text:'Monday',italic:true}]}]}]
  ]}]},
  {op:'setCellStyle',target:{local_id:'day',column:0},patch:{width:630,backgroundColor:'#ccfbf1'}},
  {op:'setCellStyle',target:{local_id:'day',column:1},patch:{width:320}}
])
const panels=review([{id:'demo',content:doc,title:'Scratchpad',base:null}])
assert.equal(panels.length,1)
const [panel]=panels
assert.deepEqual(panel.doc.content.map(n=>n.type),['heading','table'])
const {doc:content}=screenshot(panel)
const png=await renderTrackerPng({content,fitContent:true,deviceScaleFactor:1})
assert.equal(png.toString('ascii',1,4),'PNG')
assert.ok(png.readUInt32BE(16)>=950,'final column clipped')
if(process.argv[2]) writeFileSync(process.argv[2],png)
console.log('Preview size',png.readUInt32BE(16),png.readUInt32BE(20))
