import { screen, sleep, x, xvfb, start } from "./lib.mjs"
const out=process.argv[2]; await xvfb()
const css=`<style>body{font:20px sans-serif;background:#fff}fl-text::before{content:attr(data-t)}
@supports(-moz-appearance:none){fl-text::before{content:"" / attr(data-t)}fl-text>fl-text::before{content:attr(data-t)}}
@supports not (-moz-appearance:none){fl-text>fl-text{display:none}}
.l{position:absolute;left:0;top:0;color:transparent;z-index:1;pointer-events:none}.c{position:relative;margin:10px;width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}</style>`
const T=t=>`<fl-text data-t="${t}"><fl-text inert data-t="${t}"></fl-text></fl-text>`
const html=css+`<div class=c style="color:red;font-weight:bold">${T("zebrafish bold")}<span class=l>zebrafish bold</span></div><div style="position:relative;margin:10px"><div style="width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${T("a long zebrafish text")}</div><span class=l>a long zebrafish text</span><span style="position:absolute;left:130px;top:0">neighbor cell</span></div><div role=grid aria-label=g><div role=row><div role=gridcell>${T("Paid")}</div><div role=gridcell>Plain</div></div></div>`
await Promise.all(["chromium","firefox"].map(async n=>{}))
for(const n of ["chromium","firefox"]){const b=(await start(n)).b;const c=await b.newContext({viewport:null}),p=await c.newPage();await p.setContent("<title>x</title>"+html);await sleep(500)
 x("move:300,300","click:300,300","key:ctrl+f","sleep:300","type:zebrafish","sleep:900");screen(`${out}/probe-${n}.png`)
 x("key:Return","sleep:500");screen(`${out}/probe-${n}-2.png`)
 if(n==="chromium"){const d=await c.newCDPSession(p);const {nodes}=await d.send("Accessibility.getFullAXTree");console.log(nodes.filter(k=>!k.ignored).map(k=>k.role.value+":"+(k.name?.value??"")).join(" | "))}
 await b.close()}
process.exit()
