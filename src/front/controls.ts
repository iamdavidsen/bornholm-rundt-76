import {clamp,sat} from '../math'
import {Rumble} from '../rumble'
import type {Ride} from './battleTypes'
import {still,type Orders} from './sides'

export type Phase='brief'|'deploy'|'play'|'pause'|'supply'|'map'|'down'|'results'|'help'|'settings'|'history'|'loading'|'closed'
export type FrontAction='menu'|'map'|'stats'|'mute'|'fullscreen'|'back'|'brief'|'up'|'down'|'left'|'right'|
  'accept'|'team'|'mode'|'loadout'|'respawn'|'weather'|'sun'|'tips'|'settings'|'cancel'|'next'|'previous'|'atlas'|'history'|'duration'|'supply'
const dead=(x:number)=>Math.sign(x)*sat((Math.abs(x)-.15)/.85)
const curve=(x:number)=>dead(x)*(.37+.63*Math.abs(dead(x)))
const shortcuts:Record<string,FrontAction>={
  Escape:'back',KeyM:'map',KeyP:'menu',KeyB:'supply',F3:'stats',KeyN:'mute',KeyF:'fullscreen',
  KeyI:'sun',KeyJ:'weather',KeyO:'settings',F1:'tips',Tab:'map'
}
const menu:Record<string,FrontAction>={
  ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',
  KeyA:'left',KeyD:'right',KeyW:'up',KeyS:'down',
  KeyT:'team',KeyV:'mode',KeyK:'loadout',KeyR:'respawn',Backspace:'cancel',
  Enter:'accept',Space:'accept',KeyZ:'atlas',KeyH:'history',KeyL:'duration',BracketLeft:'previous',BracketRight:'next'
}
const actions:Record<string,keyof Orders>={
  KeyR:'reload',KeyG:'grenade',KeyE:'use',KeyQ:'ping',KeyC:'camera',KeyH:'light',
  KeyX:'counter',Space:'jump',KeyZ:'use'
}
type PadButton='fire'|'aim'|'crouch'|'sprint'|'use'|'jump'|'reload'|'grenade'|'ping'|'swap'|'camera'
type Finger={action:PadButton|'move'|'look',x:number,y:number,tapBy?:number,distance?:number}
const sensitivity=.00206
const touchStride=54

/** Edge actions are retained until a fixed update actually consumes them.
 * A fast click or a swipe is never lost between two display frames. */
export class BattleControls {
  phase:Phase='closed'
  mouse=1
  inverted=false
  pad=false
  touch=matchMedia('(pointer:coarse)').matches
  locked=false
  fallback=false
  private keys=new Set<string>()
  private fingers=new Map<number,Finger>()
  private left=false
  private right=false
  aimLatched=false
  private fireClick=false
  private padFire=false
  private padAim=false
  private padHold=false
  private padSprint=false
  private padCrouch=false
  private padFwd=0
  private padSide=0
  private padX=0
  private padY=0
  private base:number[]=[]
  private padIndex=-1
  private device?:Gamepad
  private rumble=new Rumble()
  private padBlocked=false
  private heldInMenu=0
  private moveFwd=0
  private moveSide=0
  private dx=0
  private dy=0
  private edges=still()
  private pending=false
  private unlockWanted=false
  private blockUntil=0
  private focusTouch=false
  private abort=new AbortController()
  private output=still()
  constructor(private canvas:HTMLCanvasElement,private trigger:(action:FrontAction)=>void,
      private wake:()=>void,private num:(index:number)=>void){
    const options={capture:true,signal:this.abort.signal}
    window.addEventListener('keydown',this.keyDown,options)
    window.addEventListener('keyup',this.keyUp,options)
    // A button losing focus during its click is not the window losing
    // focus. Capture would turn every touch menu action into Pause.
    window.addEventListener('blur',this.blur,{signal:this.abort.signal})
    document.addEventListener('visibilitychange',this.hide,options)
    document.addEventListener('pointerlockchange',this.lockChange,options)
    document.addEventListener('pointerlockerror',this.lockFail,options)
    window.addEventListener('contextmenu',e=>{if(this.live)e.preventDefault()},options)
    window.addEventListener('pointerdown',this.pointerDown,options)
    window.addEventListener('pointerup',this.pointerUp,options)
    window.addEventListener('pointercancel',this.pointerUp,options)
    window.addEventListener('pointermove',this.fingerMove,options)
    // Pointer events only report the first mouse button down and the
    // last one up. Aiming and firing use two buttons at the same time.
    window.addEventListener('mousedown',this.mouseButtons,options)
    window.addEventListener('mouseup',this.mouseButtons,options)
    window.addEventListener('mousemove',this.mouseMove,options)
    window.addEventListener('wheel',e=>{
      if(!this.live||e.ctrlKey||Math.abs(e.deltaY)<.1)return
      e.stopPropagation();e.preventDefault()
      this.edges.swap=Math.sign(e.deltaY)
    },{...options,passive:false})
  }
  get live(){return this.phase==='play'}
  get enabled(){return this.phase!=='closed'}
  private blur=()=>{
    if(!this.enabled)return
    this.clear()
    if(this.live)this.trigger('menu')
  }
  private hide=()=>{if(document.hidden)this.blur()}
  set(phase:Phase){
    this.phase=phase
    this.clear()
    if(phase==='closed'){this.padIndex=-1;this.base=[];this.heldInMenu=0}
    if(!this.live)this.release()
  }
  dispose(){
    this.set('closed')
    this.abort.abort()
  }
  /** Called directly from a click, key or button gesture. A denied
   * pointer lock leaves a fully playable drag and arrow-key path. */
  capture(){
    if(!this.live||this.touch||this.pad||this.pending||this.locked)return
    if(!this.canvas.requestPointerLock||performance.now()<this.blockUntil){this.fallback=true;return}
    this.unlockWanted=false
    this.pending=true
    try{
      const task=this.canvas.requestPointerLock()
      if(task?.catch)task.catch(this.lockFail)
    }catch{this.lockFail()}
  }
  private lockChange=()=>{
    const now=document.pointerLockElement===this.canvas,was=this.locked
    // A grant and our release can both complete before the first
    // change event runs. Both callbacks then observe an unlocked canvas.
    // The second stale event must not cancel a newer pending request.
    if(!now&&!was&&!this.unlockWanted)return
    this.pending=false;this.locked=now
    if(now){
      this.fallback=false
      if(!this.live){this.release();return}
    }else if(was&&!this.unlockWanted&&this.live){
      this.blockUntil=performance.now()+1210
      this.trigger('menu')
    }else if(this.unlockWanted&&this.live){
      // A shortcut can finish redeployment before the browser has sent
      // the previous unlock acknowledgement. Complete the queued return.
      this.unlockWanted=false
      this.capture()
    }
    this.unlockWanted=false
  }
  private lockFail=()=>{
    this.pending=false
    if(this.live&&!this.locked)this.fallback=true
  }
  private release(){
    if(document.pointerLockElement!==this.canvas)return
    this.unlockWanted=true
    document.exitPointerLock()
  }
  private keyDown=(e:KeyboardEvent)=>{
    if(!this.enabled||e.altKey||e.metaKey||e.ctrlKey&&e.code!=='ControlLeft'&&e.code!=='ControlRight')return
    const code=e.code
    if(e.target instanceof HTMLInputElement&&e.target.type==='range'&&code.startsWith('Arrow'))return
    const number=/^(Digit|Numpad)[1-6]$/.test(code)
    const hot=shortcuts[code]??(!this.live?menu[code]:undefined)
    if(!hot&&!number&&!actions[code]&&!/^(Shift|Control|Arrow|Key[WASDVBL]|Enter)/.test(code))return
    if(!this.live&&e.target instanceof HTMLButtonElement&&e.target.matches(':focus-visible')&&(code==='Enter'||code==='Space')){
      e.stopPropagation()
      return
    }
    if(!this.live&&code==='Tab')return
    e.stopPropagation();e.preventDefault()
    if(e.repeat)return
    this.wake()
    this.pad=false
    if(hot){this.trigger(hot);return}
    if(this.live&&this.fallback&&performance.now()>=this.blockUntil)this.capture()
    if(number){
      const index=Number(code.slice(-1))-1
      if(this.live)this.edges.slot=index
      else this.num(index)
      return
    }
    if(!this.live)return
    this.keys.add(code)
    if(code==='Enter')this.fireClick=true
    if(actions[code])Object.assign(this.edges,{[actions[code]]:true})
  }
  private keyUp=(e:KeyboardEvent)=>{
    this.keys.delete(e.code)
  }
  private pointerDown=(e:PointerEvent)=>{
    if(!this.enabled)return
    this.pad=false
    const device=e.pointerType==='touch'||e.pointerType==='pen'
    if(!this.live){this.focusTouch=device;if(device)this.touch=true;return}
    const node=e.target instanceof Element?e.target.closest<HTMLElement>('[data-combat]'):null
    if(e.target!==this.canvas&&!node&&!this.locked)return
    e.stopPropagation()
    this.wake()
    if(device){
      e.preventDefault()
      this.touch=true
      const action=(node?.dataset.combat??(e.clientX<innerWidth*.42?'move':'look')) as Finger['action']
      if(action==='move'||action==='look'){
        for(const v of this.fingers.values())if(v.action===action)return
      }
      if(action==='swap'||action==='use')this.aimLatched=false
      this.fingers.set(e.pointerId,{x:e.clientX,y:e.clientY,action,
        tapBy:action==='aim'?performance.now()+259:undefined,distance:0})
      if(action==='fire')this.fireClick=true
      if(action==='swap')this.edges.swap=1
      else if(action!=='move'&&action!=='look')Object.assign(this.edges,{[action]:true})
      return
    }
    this.touch=false;this.aimLatched=false
    if(!this.locked)this.capture()
    if(e.button===0)this.left=this.fireClick=true
    if(e.button===2)this.right=true
    if(e.button===1)this.edges.ping=true
  }
  private pointerUp=(e:PointerEvent)=>{
    const finger=this.fingers.get(e.pointerId)
    if(finger){
      if(finger.action==='move')this.moveSide=this.moveFwd=0
      if(finger.action==='aim')this.aimLatched=e.type==='pointerup'&&performance.now()<finger.tapBy!&&finger.distance!<12&&!this.aimLatched
      this.fingers.delete(e.pointerId)
    }else if(e.pointerType!=='touch'){
      if(e.button===0)this.left=false
      if(e.button===2)this.right=false
    }
  }
  private fingerMove=(e:PointerEvent)=>{
    const f=this.fingers.get(e.pointerId)
    if(!f||!this.live)return
    const dx=e.clientX-f.x,dy=e.clientY-f.y
    if(f.action==='move'){
      this.moveSide=clamp(dx/touchStride,-1,1);this.moveFwd=clamp(-dy/touchStride,-1,1)
    }else if(f.action==='look'||f.action==='fire'||f.action==='aim'){
      if(f.action==='aim')f.distance!+=Math.hypot(dx,dy)
      this.dx+=dx*2.9;this.dy+=dy*2.9
      f.x=e.clientX;f.y=e.clientY
    }
  }
  private mouseButtons=(e:MouseEvent)=>{
    if(!this.live||this.touch)return
    if(e.type==='mousedown'){
      if(!this.locked&&e.target!==this.canvas)return
      if(e.button===0)this.fireClick=true
      if(e.button===1)this.edges.ping=true
    }
    this.left=!!(e.buttons&1)
    this.right=!!(e.buttons&2)
  }
  private mouseMove=(e:MouseEvent)=>{
    if(!this.live||this.touch||!(this.locked||this.left||this.right))return
    if(!Number.isFinite(e.movementX+e.movementY))return
    this.dx+=e.movementX;this.dy+=e.movementY
  }
  clear(){
    this.rumble.stop()
    this.device=undefined
    this.keys.clear();this.fingers.clear();this.aimLatched=false
    this.dx=this.dy=this.padFwd=this.padSide=this.padX=this.padY=this.moveFwd=this.moveSide=0
    this.edges=still()
    this.left=this.right=this.padFire=this.padAim=this.padSprint=this.padCrouch=this.padHold=this.fireClick=false
  }
  recoil(force:number,gain:number){
    if(this.live&&this.pad&&this.device&&gain>0&&!document.hidden)
      this.rumble.flush(this.device,gain,performance.now(),true,force*17)
  }
  /** Poll at display rate, then integrate right-stick velocity at 120 Hz.
   * Controller menus never require a mouse click to get back into play. */
  poll(ride:Ride){
    if(!this.enabled)return
    if(this.padBlocked)return
    let pads:(Gamepad|null)[]|undefined
    try{pads=navigator.getGamepads?.()}catch(e){
      this.padBlocked=e instanceof DOMException&&e.name==='SecurityError'
      return
    }
    const active=pads&&Array.from(pads).find(v=>v?.connected&&v.buttons.length>=12)
    this.device=active??undefined
    if(!active){
      if(this.padIndex!==-1){
        this.padIndex=-1;this.base=[];this.heldInMenu=0
        if(this.pad)this.blur()
        this.pad=false
      }
      return
    }
    const a=active.axes,b=active.buttons.map(c=>c.value)
    // A held confirm is also jump, handbrake and missile launch. The
    // same physical press must only be consumed by one of the screens.
    for(const i of [0,1,6,7,10]){
      if(!(b[i]>.21))this.heldInMenu&=~(1<<i)
      else if(!this.live)this.heldInMenu|=1<<i
      else if(this.heldInMenu&(1<<i))b[i]=0
    }
    const edge=(i:number)=>b[i]>.47&&!(this.base[i]>.47)
    if(this.padIndex!==active.index){this.padIndex=active.index;this.base=b;return}
    const drive=ride==='car'
    const event=b.some((_,i)=>edge(i))||!drive&&!this.padFire&&b[7]>.31
    this.padSide=dead(a[0]??0)
    this.padFwd=drive?(b[7]??0)-(b[6]??0):-dead(a[1]??0)
    this.padX=curve(a[2]??0)
    this.padY=curve(a[3]??0)
    if(event||Math.max(Math.abs(this.padSide),Math.abs(this.padFwd),Math.abs(this.padX),Math.abs(this.padY))>.095){
      if(!this.pad)this.wake()
      this.pad=true;this.touch=this.aimLatched=false
    }
    if(this.live){
      const fire=!drive&&b[7]>(this.padFire?.21:.31)
      if(fire&&!this.padFire)this.fireClick=true
      this.padFire=fire;this.padAim=!drive&&b[6]>.31
      this.padHold=b[0]>.46;this.padSprint=b[10]>.46;this.padCrouch=b[1]>.46
      if(edge(3))this.edges.use=true
      if(edge(0))this.edges.jump=true
      if(edge(2))this.edges.reload=true
      if(edge(4))this.edges.grenade=true
      if(edge(5))this.edges.ping=true
      if(edge(11))this.edges.camera=true
      if(edge(12))this.edges.swap=1
      if(edge(13))this.edges.swap=-1
      if(edge(15)&&ride==='foot')this.trigger('supply')
      else if(edge(8))this.trigger('map')
      else if(edge(9))this.trigger('menu')
    }else{
      const nav:Record<number,FrontAction>={0:'accept',1:'back',2:'loadout',3:'mode',4:'team',5:'team',
        8:'map',9:'menu',11:'atlas',12:'up',13:'down',14:'left',15:'right'}
      for(const [i,action]of Object.entries(nav))if(edge(+i)){this.trigger(action);break}
    }
    this.base=b
  }
  sample(dt:number){
    const a=this.output,b=this.edges,k=this.keys
    let fire=false,aim=false,jump=false,sprint=false,crouch=false
    for(const f of this.fingers.values()){
      if(f.action==='fire')fire=true
      if(f.action==='aim')aim=true
      if(f.action==='jump')jump=true
      if(f.action==='sprint')sprint=true
      if(f.action==='crouch')crouch=true
    }
    const key=(name:string)=>k.has(name)?1:0
    const held=(stem:string)=>k.has(stem+'Left')||k.has(stem+'Right')
    a.forward=clamp(key('KeyW')-key('KeyS')+this.padFwd+this.moveFwd,-1,1)
    a.side=clamp(key('KeyD')-key('KeyA')+this.padSide+this.moveSide,-1,1)
    a.fire=this.left||this.fireClick||k.has('Enter')||fire||this.padFire
    a.firePressed=this.fireClick
    a.aim=this.right||k.has('KeyV')||aim||this.aimLatched||this.padAim
    a.sprint=held('Shift')||sprint||this.padSprint||this.moveFwd>.95
    a.crouch=held('Control')||k.has('KeyC')||crouch||this.padCrouch
    a.jump=b.jump||jump||this.padHold||k.has('Space')
    a.brake=a.jump
    a.yaw=this.mouse*(this.dx*sensitivity+dt*(this.padX*3.93+2.32*(key('ArrowRight')-key('ArrowLeft'))))
    a.pitch=(this.inverted?1:-1)*this.mouse*(this.dy*sensitivity+dt*(this.padY*2.91+1.79*(key('ArrowDown')-key('ArrowUp'))))
    a.reload=b.reload;a.slot=b.slot;a.swap=b.swap;a.use=b.use;a.grenade=b.grenade
    a.counter=b.counter;a.ping=b.ping;a.camera=b.camera;a.light=b.light
    this.fireClick=false
    b.jump=b.reload=b.use=b.grenade=b.counter=b.ping=b.camera=b.light=false
    b.slot=-1;b.swap=0
    this.dx=this.dy=0
    return a
  }
}
