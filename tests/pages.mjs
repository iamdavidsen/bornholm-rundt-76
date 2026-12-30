/** Validate the production bundle at a subdirectory like a project Pages site.
 * This intentionally runs without a browser or a GPU in CI. */
import {strict as assert} from 'node:assert'
import {readFileSync,readdirSync,lstatSync} from 'node:fs'
import {resolve,relative} from 'node:path'
import {gunzipSync} from 'node:zlib'

const root=resolve('dist')
const url=new URL('https://example.org/bornholm-rundt-76/')
const assets=new Set()
let total=0
for(const path of readdirSync(root,{recursive:true})){
  const disk=resolve(root,path)
  const info=lstatSync(disk)
  assert.ok(!info.isSymbolicLink()&&!relative(root,disk).startsWith('..'),path)
  if(info.isDirectory())continue
  const name=path.replaceAll('\\','/')
  assert.ok(!name.split('/').some(s=>s.startsWith('.')),name)
  assert.ok(!/\.(?:map|ts|blend|zip|log|env|pem|py)$/i.test(name),name)
  assert.ok(info.size>0&&info.size<100*1024**2,name)
  total+=info.size
  assets.add(name)
}
const html=path=>readFileSync(resolve(root,path),'utf8')
function verify(link,from){
  const u=new URL(link,new URL(from,url))
  if(u.origin!==url.origin){
    assert.ok(from==='credits.html'&&u.protocol==='https:',link)
    return
  }
  assert.ok(u.pathname.startsWith(url.pathname),'Escapes the project prefix '+link)
  const name=decodeURIComponent(u.pathname.slice(url.pathname.length))||'index.html'
  assert.ok(assets.has(name),from+' refers to missing '+name)
}
for(const name of ['index.html','credits.html']){
  for(const [,link] of html(name).matchAll(/(?:src|href)="([^"]+)"/g))verify(link,name)
}
for(const name of assets){
  if(name.endsWith('.css'))for(const [,link] of html(name).matchAll(/url\(["']?([^)"']+)/g)){
    if(!link.startsWith('data:'))verify(link,name)
  }
}
for(const [data,source] of [['relief','terrain'],['stone','stone'],['copse','trees']]){
  const name='world/'+data+'.bin.gz',original='world/'+source+'.bin.gz'
  const archive=readFileSync(resolve(root,name)),raw=readFileSync(resolve('public',original))
  assert.equal(gunzipSync(archive).length,gunzipSync(raw).length,name)
  if(data!==source){
    assert.ok(archive.length<raw.length,name)
    assert.ok(!assets.has(original),'Duplicate of '+name)
    assert.ok(html('index.html').includes('./'+name),'Preload '+name)
  }
}
for(const name of ['world/routes.json','sound/island.wav','sound/paddock.wav','sound/rain.ogg','sound/venues.ogg','world/baltic.hdr'])assert.ok(assets.has(name),name)
for(const track of ['sprint','signal','vortex','still']){
  const name='radio/'+track+'.ogg'
  assert.ok(assets.has(name),name)
  const data=readFileSync(resolve(root,name))
  assert.equal(data.toString('ascii',0,4),'OggS',name)
  const head=data.indexOf('OpusHead')
  assert.ok(head>0&&head<80&&data[head+9]===2,name+' stereo Opus')
  assert.equal(data.readUInt32LE(head+12),48000,name)
}
for(const bank of ['island','paddock','navigator','front','dispatch']){
  const path='sound/'+bank+'.flac'
  const stream=readFileSync(resolve(root,path))
  assert.equal(stream.toString('ascii',0,4),'fLaC',path)
  assert.ok(stream.length<readFileSync(resolve(root,'sound/'+bank+'.wav')).length)
}
const cars=[...assets].filter(x=>/^cars\/.*\.glb\.gz$/.test(x))
assert.equal(cars.length,10)
assert.ok(![...assets].some(x=>x.endsWith('.glb')),'uncompressed models in deployed site')
for(const name of [...cars,'flotilla/hulls.bin.gz']){
  assert.ok(gunzipSync(readFileSync(resolve(root,name))).equals(readFileSync(resolve('public',name.slice(0,-3)))),name)
}
const blocks=gunzipSync(readFileSync(resolve(root,'architecture/blocks.bin.gz')))
assert.equal(blocks.toString('ascii',0,4),'B76A')
let cursor=blocks.readUInt32LE(4)
const ids=new Set(readdirSync('public/architecture').filter(n=>n.endsWith('.glb')))
for(const [id,size] of JSON.parse(blocks.toString('utf8',8,cursor))){
  assert.ok(ids.delete(id+'.glb'),id)
  const original=readFileSync(resolve('public/architecture',id+'.glb'))
  assert.ok(blocks.subarray(cursor,cursor+size).equals(original),id)
  cursor+=size
}
assert.equal(ids.size,0)
assert.equal(cursor,blocks.length)
for(const name of ['cars/rolling.webp','cars/soiling.webp','world/hedgerow.webp','world/swell.webp',
    'front/overlook.webp','front/gear.webp','front/ash.webp','front/scorch.webp','flight/liveries.webp','flight/plumes.webp','defence/felt.webp','flotilla/deck.webp','flotilla/grit.webp',
    'season/island-war.webp','season/svaneke.webp','season/runway.webp','season/eclipse.webp','season/crossring.webp','season/split.webp',
    'season/coast.webp','season/wild.webp','season/stone.webp','season/gp.webp']){
  const bytes=readFileSync(resolve(root,name))
  assert.equal(bytes.toString('ascii',8,12),'WEBP',name)
}
assert.equal([...assets].filter(x=>/^sights\/.*\.webp$/.test(x)).length,23)
const watch=gunzipSync(readFileSync(resolve(root,'flotilla/watch.bin.gz')))
assert.equal(watch.toString('ascii',0,4),'B76F')
const infantry=gunzipSync(readFileSync(resolve(root,'front/infantry.bin.gz')))
assert.equal(infantry.toString('ascii',0,4),'B76F')
const units=JSON.parse(infantry.toString('utf8',8,8+infantry.readUInt32LE(4)))
assert.deepEqual(units.map(([body])=>body.name).sort(),['brute','drone','heavy','hunter','rifle'])
assert.ok(!html('index.html').includes('front/'),'The battle must load on demand')
const squad=gunzipSync(readFileSync(resolve(root,'flight/squadron.bin.gz')))
assert.equal(squad.toString('ascii',0,4),'BSA1')
const names=JSON.parse(squad.toString('utf8',8,8+squad.readUInt32LE(4))).map(row=>row[0])
for(const part of ['mako1','lark1','anvil','needle','talon'])assert.ok(names.includes(part),part)
assert.ok(names.some(name=>name.startsWith('eclipse')))
assert.equal(gunzipSync(readFileSync(resolve(root,'flotilla/hulls.bin.gz'))).toString('ascii',0,4),'B76N')
assert.ok(gunzipSync(readFileSync(resolve(root,'defence/patrol.bin.gz'))).length>100000)
assert.equal(readFileSync(resolve(root,'audio/flight/intercept.wav')).toString('ascii',8,12),'WAVE')
assert.ok([...assets].some(x=>/^assets\/printstock-.*\.bin$/.test(x)))
assert.ok(total<1e9,'Page bundle is too large')
console.log(assets.size+' production files, '+(total/1e6).toFixed(1)+' MB. Relative links work under '+url.pathname)
