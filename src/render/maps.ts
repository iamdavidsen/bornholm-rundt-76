import {RepeatWrapping, TextureLoader, type Texture} from 'three/webgpu'
const loader=new TextureLoader()
const cache=new Map<string,Promise<Texture>>()
export function map(name:string,aniso=4):Promise<Texture>{
  let p=cache.get(name)
  if(!p){
    p=loader.loadAsync('./world/'+name+'.webp').then(tex=>{
      tex.name=name
      tex.wrapT=tex.wrapS=RepeatWrapping
      tex.anisotropy=aniso
      return tex
    })
    cache.set(name,p)
  }
  return p
}
