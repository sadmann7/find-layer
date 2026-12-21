import fs from 'node:fs'
import path from 'node:path'
import {build} from 'esbuild'
const root=path.resolve(import.meta.dirname,'../..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r','')
const example=read('../../apps/docs/content/docs/react-window.mdx').split('```tsx\n')[1].split('```')[0]
const css=read('../../apps/docs/content/docs/react.mdx').split('```css\n')[1].split('```')[0]
const grid=read('test/types/quickstart.tsx')
for(const kind of ['list','button','grid']){
const list=kind==='list'?example:example.replace('style={style} />','style={style}>{index === 3 && <button aria-label={"Edit "+rows[index]} style={{position:"absolute",left:250,top:0}}>Edit</button>}</div>')
const src=(kind==='grid'?grid:list)+`
import { createRoot } from "react-dom/client"
const rows = Array.from({length:2000},(_,i)=>i===1500?"Name mangotrio":"Name "+i)
const load=async()=>rows.map((_,i)=>({id:"ID-"+i,customer:"Customer "+i,note:i===1500?"mangotrio":"note "+i}))
createRoot(document.getElementById("app")).render(${kind==='grid'?'<Orders load={load}/>':'<Names rows={rows}/>'})
function ready(){
 const el=document.querySelector('[role=list],[role=grid]')
 if(!el?.querySelector('.fl-layer') || !el.querySelector('[aria-label]'))return requestAnimationFrame(ready)
 el.id="scroller"
 document.documentElement.dataset.ready="1"
}
ready()
`
const result=await build({stdin:{contents:src,loader:'tsx',resolveDir:root},bundle:true,minify:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
const html='<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>'+kind+' example</title><style>body{font:16px/32px sans-serif;margin:0}#app{max-width:680px}'+(kind==='grid'?read('test/types/quickstart.css'):css)+'</style><button>Before</button><div id="app"></div><button>After</button><script>'+result.outputFiles[0].text+'</script></html>'
fs.writeFileSync(path.join(import.meta.dirname,kind+'.html'),html)
}
