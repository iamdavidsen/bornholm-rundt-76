import type {Plugin} from 'vite'
import {readdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {gzipSync,gunzipSync} from 'node:zlib'
import {packFields} from './fieldPack.ts'
import {treeStreams} from '../src/fieldData.ts'
import {STRIDE} from '../src/world/terrain.ts'

/** Static hosts can't be relied upon to negotiate gzip on binary models.
 * Leave original GLBs intact for artists and dev builds. Compress the exact
 * bytes for distribution, packing the always-required town set together.
 * The look-up table is followed by aligned, independent glTF containers. */
export function gameSite():Plugin{
  let dir:string
  return {
    name:'bornholm-site',
    apply:'build',
    configResolved(config){dir=config.publicDir},
    buildStart(){
      const compress=(fileName:string,data:Uint8Array)=>{
        this.emitFile({type:'asset',fileName:fileName+'.gz',source:gzipSync(data,{level:9})})
      }
      const models:Buffer[]=[],table:[string,number][]=[]
      const scan=(base:string)=>{
        for(const entry of readdirSync(resolve(dir,base),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
          const fileName=base+entry.name
          if(entry.name.startsWith('.')||entry.isSymbolicLink())continue
          if(entry.isDirectory()){scan(fileName+'/');continue}
          if(!entry.isFile())continue
          const file=resolve(dir,fileName)
          const data=readFileSync(file)
          this.addWatchFile(file)
          if(base==='architecture/'&&fileName.endsWith('.glb')){
            models.push(data)
            table.push([entry.name.slice(0,-4),data.byteLength])
          }else if(fileName==='world/terrain.bin.gz')compress('world/relief.bin',packFields(gunzipSync(data),STRIDE))
          else if(fileName==='world/trees.bin.gz'){
            const block=Uint8Array.from(gunzipSync(data))
            compress('world/copse.bin',treeStreams(block.buffer,true))
          }else if(fileName==='flotilla/hulls.bin'||base==='cars/'&&fileName.endsWith('.glb'))compress(fileName,data)
          else this.emitFile({type:'asset',fileName,source:data})
        }
      }
      scan('')
      const index=Buffer.from(JSON.stringify(table))
      const head=Buffer.alloc(8+Math.ceil(index.length/4)*4,32)
      head.write('B76A')
      head.writeUInt32LE(head.length,4)
      head.set(index,8)
      compress('architecture/blocks.bin',Buffer.concat([head,...models]))
    },
    transformIndexHtml(html){
      const tags=['architecture/blocks.bin.gz','world/stone.bin.gz','world/copse.bin.gz'].map(file=>({
        tag:'link',attrs:{rel:'preload',href:'./'+file,as:'fetch',crossorigin:'anonymous',fetchpriority:'low'},
        injectTo:'head' as const
      }))
      return {html:html.replace('./world/terrain.bin.gz','./world/relief.bin.gz'),tags}
    }
  }
}
