export interface XZ {x:number;z:number}
export interface XYZ extends XZ {y:number}
export const TAU=Math.PI*2
export const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(n,hi))
export const mix=(a:number,b:number,t:number)=>a+(b-a)*t
export const damp=(a:number,b:number,speed:number,dt:number)=>mix(a,b,1-Math.exp(-dt*speed))
export const sat=(n:number)=>clamp(n,0,1)
export const ease=(n:number)=>{const a=sat(n);return a*a*(3-2*a)}
export const angle=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a))
export const distance=(a:XZ,b:XZ)=>Math.hypot(a.x-b.x,a.z-b.z)
export const distSq=(a:XZ,b:XZ)=>(a.x-b.x)**2+(a.z-b.z)**2
export const formatDistance=(m:number)=>m<999?Math.max(0,Math.round(m))+' m':(m/1000).toFixed(1)+' km'
/** Round the full race clock before splitting out minutes. */
export function formatTime(s:number,prec=2){
  const unit=10**prec,ticks=Math.round(Math.abs(s)*unit)
  const fraction=prec?'.'+String(ticks%unit).padStart(prec,'0'):''
  return (s<0&&ticks?'-':'')+Math.floor(ticks/(60*unit))+':'+String(Math.floor(ticks/unit)%60).padStart(2,'0')+fraction
}
export const credits=(v:number)=>Math.round(v).toLocaleString('en-GB')
/** Stable per-cell RNG, independent of streamed loading order and graphics settings.
 * A caller with a rewindable simulation can also retain the sequence cursor. */
export function nextRandom(cursor:{seed:number}){
  const state=cursor.seed=cursor.seed+0x6D2B79F5|0
  let t=Math.imul(state^state>>>15,1|state)
  t=t+Math.imul(t^t>>>7,61|t)^t
  return ((t^t>>>14)>>>0)/4294967296
}
export function random(seed:number) {
  const cursor={seed:seed|0}
  return ()=>nextRandom(cursor)
}
export function shuffled<T>(arr:readonly T[],rng:()=>number) {
  const values=arr.slice()
  for(let i=values.length-1;i>0;i--) {
    const j=Math.floor(rng()*(i+1)), tmp=values[i]
    values[i]=values[j]; values[j]=tmp
  }
  return values
}
export const mod=(value:number,n:number)=>(value%n+n)%n
