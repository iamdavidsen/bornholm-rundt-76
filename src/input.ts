import type {DriveInput} from './drive/spec'
import {clamp,sat} from './math'
export type Action='notes'|'rightBumper'|'eclipse'|'radio'|'rewind'|'space'|'challenges'|'trials'|'season'|'tryCar'|'statistics'|'gearDown'|'gearUp'|'practice'|'forecast'|'sun'|'explore'|'telemetry'|'confirm'|'cancel'|'map'|'garage'|'pause'|'reset'|'camera'|'drive'|'mute'|'lights'|'settings'|'photo'|'fullscreen'|'next'|'previous'|'up'|'down'
const bindings:Record<string,Action>={
  Backspace:'rewind',Space:'space',Enter:'confirm',KeyE:'gearUp',KeyQ:'gearDown',Escape:'cancel',KeyM:'map',KeyG:'garage',KeyP:'pause',KeyR:'reset',KeyC:'camera',
  KeyB:'eclipse',KeyZ:'challenges',KeyU:'trials',KeyY:'season',KeyX:'tryCar',F2:'radio',F3:'statistics',F4:'notes',KeyK:'practice',KeyL:'explore',KeyI:'sun',KeyJ:'forecast',KeyT:'telemetry',KeyW:'drive',ArrowUp:'up',ArrowDown:'down',KeyH:'lights',KeyN:'mute',KeyF:'fullscreen',KeyO:'settings',KeyV:'photo',
  ArrowLeft:'previous',ArrowRight:'next'
}
const activeCodes=new Set([...Object.keys(bindings),'KeyS','KeyA','KeyD','Space','ShiftLeft','ShiftRight'])
const driveKeys=new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyQ','KeyE','Space'])
const deadzone=(v:number,threshold:number)=>Math.sign(v)*sat((Math.abs(v)-threshold)/(1-threshold))
type TouchControl='throttle'|'brake'|'handbrake'|'back'

export class Controls {
  readonly held=new Set<string>()
  private fingers=new Map<number,TouchControl>()
  private padButtons:boolean[]=[]
  private padBlocked=false
  drivingPad?:Gamepad
  onPadStop:()=>void=()=>{}
  private steeringFinger=-1
  private steeringOrigin=0
  private steeringRange=1
  private touchTurn=0
  private lookFinger=-1
  private lastX=0
  private lastY=0
  private allowPointer=false
  lookX=0
  lookY=0
  gamepad=false
  rear=false
  stickX=0
  stickY=0
  touch=matchMedia('(pointer:coarse)').matches
  onAction:(key:Action,gamepad:boolean)=>void=()=>{}
  onWake:()=>void=()=>{}
  onBlur:()=>void=()=>{}
  onTouch:()=>void=()=>{}
  constructor(private canvas:HTMLCanvasElement){
    window.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||!activeCodes.has(e.code))return
      if(e.target instanceof HTMLInputElement&&e.target.type==='range'&&e.code.startsWith('Arrow'))return
      if(e.target instanceof HTMLButtonElement && (e.code==='Enter'||e.code==='Space')&&e.target.matches(':focus-visible'))return
      e.preventDefault()
      this.held.add(e.code)
      if(driveKeys.has(e.code))this.takeOver()
      if(!e.repeat){
        this.onWake()
        const action=bindings[e.code]
        if(action)this.onAction(action,false)
      }
    })
    window.addEventListener('keyup',e=>this.held.delete(e.code))
    window.addEventListener('gamepaddisconnected',e=>{
      if(this.drivingPad?.index===e.gamepad.index)this.takeOver()
    })
    window.addEventListener('blur',()=>{this.clear();this.onBlur()})
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){this.clear();this.onBlur()}
    })
    window.addEventListener('pointerdown',e=>{
      this.onWake()
      if(e.pointerType==='touch'&&!this.touch){
        this.touch=true;this.onTouch()
      }
    },true)
    canvas.addEventListener('contextmenu',e=>e.preventDefault())
    canvas.addEventListener('pointerdown',e=>{
      if(!this.allowPointer||this.lookFinger!==-1)return
      this.lookFinger=e.pointerId
      this.lastX=e.clientX
      this.lastY=e.clientY
      canvas.setPointerCapture(e.pointerId)
    })
    canvas.addEventListener('pointermove',e=>{
      if(this.lookFinger!==e.pointerId)return
      this.lookX+=e.clientX-this.lastX;this.lookY+=e.clientY-this.lastY
      this.lastX=e.clientX;this.lastY=e.clientY
    })
    const reset=(e:PointerEvent)=>{
      this.fingers.delete(e.pointerId)
      if(this.steeringFinger===e.pointerId){
        this.steeringFinger=-1;this.touchTurn=0
        document.documentElement.style.setProperty('--turn','0')
      }
      if(this.lookFinger===e.pointerId)this.lookFinger=-1
    }
    for(const ev of ['pointerup','pointercancel','lostpointercapture'] as const)window.addEventListener(ev,reset)
  }
  private takeOver(){
    this.gamepad=false
    if(!this.drivingPad)return
    this.drivingPad=undefined
    this.onPadStop()
  }
  get looking(){return this.lookFinger!==-1}
  setPointer(allow:boolean){this.allowPointer=allow}
  /** Suppress only buttons held at handoff. A fresh press before the
   * first racing frame (e.g. while the garage shaders warm) still counts. */
  fromBattle(){
    this.clear()
    this.padButtons=this.connectedPad()?.buttons.map(b=>b.pressed)??[]
  }
  clear(){
    this.takeOver()
    this.held.clear();this.fingers.clear()
    this.steeringFinger=this.lookFinger=-1
    this.touchTurn=this.lookX=this.lookY=this.stickX=this.stickY=0
    this.rear=false
    document.documentElement.style.setProperty('--turn','0')
  }
  bindTouch(root:HTMLElement){
    for(const b of root.querySelectorAll<HTMLElement>('[data-pedal]')){
      b.onpointerdown=e=>{
        e.preventDefault()
        this.takeOver()
        this.fingers.set(e.pointerId,b.dataset.pedal as TouchControl)
        b.setPointerCapture(e.pointerId)
        b.classList.add('engaged')
      }
      b.onlostpointercapture=()=>b.classList.remove('engaged')
    }
    const turn=root.querySelector<HTMLElement>('[data-wheel]')!
    const slide=(e:PointerEvent)=>{
      if(e.pointerId!==this.steeringFinger)return
      this.touchTurn=clamp((e.clientX-this.steeringOrigin)/this.steeringRange,-1,1)
      document.documentElement.style.setProperty('--turn',this.touchTurn.toFixed(3))
    }
    turn.onpointerdown=e=>{
      e.preventDefault()
      const rect=turn.getBoundingClientRect()
      this.takeOver()
      this.steeringOrigin=rect.x+rect.width*.5
      this.steeringRange=rect.width*.33
      this.steeringFinger=e.pointerId
      turn.setPointerCapture(e.pointerId)
      slide(e)
    }
    turn.onpointermove=slide
  }
  private finger(key:TouchControl){
    for(const k of this.fingers.values())if(key===k)return true
    return false
  }
  private connectedPad(){
    let pad:Gamepad|undefined
    if(!this.padBlocked)try{
      pad=navigator.getGamepads?.().find((p):p is Gamepad=>!!p?.connected&&p.mapping==='standard')
    }catch(e){
      // Embeds can disallow gamepads while leaving keyboard and touch intact.
      this.padBlocked=e instanceof DOMException&&e.name==='SecurityError'
    }
    return pad
  }
  sample():DriveInput{
    const pad=this.connectedPad()
    if(pad){
      const events:Record<number,Action>={0:'confirm',1:'cancel',2:'reset',3:'camera',4:'garage',5:'rightBumper',8:'map',9:'pause',12:'up',13:'down',14:'previous',15:'next'}
      for(let j=0;j<pad.buttons.length;j++){
        const held=pad.buttons[j]?.pressed
        if(held&&!this.padButtons[j]){
          this.gamepad=true
          this.onWake()
          if(events[j])this.onAction(events[j],true)
        }
        this.padButtons[j]=held
      }
      this.stickX=deadzone(pad.axes[2]||0,.18)
      this.stickY=deadzone(pad.axes[3]||0,.18)
    }else{
      this.gamepad=false
      this.stickX=this.stickY=0
      this.padButtons=[]
    }
    const key=(a:string,b:string)=>this.held.has(a)||this.held.has(b)
    this.rear=key('ShiftLeft','ShiftRight')||this.held.has('KeyB')||this.finger('back')||!!pad?.buttons[11]?.pressed
    const ix=Number(key('KeyD','ArrowRight'))-Number(key('KeyA','ArrowLeft'))
    const steer=ix||this.touchTurn||deadzone(pad?.axes[0]??0,.1)
    const throttle=key('KeyW','ArrowUp')||this.finger('throttle')?1:deadzone(pad?.buttons[7]?.value||0,.04)
    const brake=key('KeyS','ArrowDown')||this.finger('brake')?1:deadzone(pad?.buttons[6]?.value||0,.04)
    const handbrake=this.held.has('Space')||this.finger('handbrake')||!!pad?.buttons[5]?.pressed
    // The camera stick, gamepad button hints and a connected controller
    // are not evidence of who is steering. Keep keyboard play silent.
    this.drivingPad=pad&&!this.fingers.size&&this.steeringFinger===-1?pad:undefined
    if(this.drivingPad&&this.held.size)for(const k of this.held)if(driveKeys.has(k)){
      this.drivingPad=undefined
      break
    }
    if(this.drivingPad&&(steer||throttle||brake||handbrake))this.gamepad=true
    return {steer,throttle,brake,handbrake}
  }
}
