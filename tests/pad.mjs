/** Isolated browser. Only the Gamepad API is simulated. No hardware commands. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'

const env=process.env
const url=new URL(env.GAME_URL||'http://127.0.0.1:'+(env.TESTPORT||5173)+'/')
if(env.FILM)url.searchParams.set(env.FILM,'')
const {browser,page,errors}=await openBrowser({width:1366,height:768})
const press=key=>page.keyboard.press(key)
const wait=name=>page.waitForFunction(n=>document.body.dataset.screen===n,name,{timeout:35000})
const speed=kmh=>page.waitForFunction(k=>Number(document.getElementById('speed').innerText)>=k,kmh,{timeout:20000})
const choice=page.locator('.setting:has([data-action="rumbleNext"])')
const value=()=>choice.locator('strong').innerText().then(s=>s.toLowerCase())
const calls=()=>page.evaluate(()=>window.padTest.calls)
const power=v=>page.evaluate(v=>window.padTest.power(v),v)
const start=async()=>{
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:85000})
  await page.locator('#loading').waitFor({state:'hidden',timeout:180000})
  await press('o')
  await wait('options')
}
const reset=async()=>{
  await power(0)
  await press('r')
  await page.waitForFunction(()=>Number(document.getElementById('speed').innerText)<4)
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.addInitScript(()=>{
    const state=window.padTest={calls:[],mode:'',resets:0,done:false,
      power(v){Object.assign(pad.buttons[7],{value:v,pressed:!!v})}}
    const pad=state.pad={connected:true,mapping:'standard',id:'Test controller',index:2,
      buttons:Array.from({length:17},()=>({pressed:false,value:0})),axes:[0,0,0,0],
      vibrationActuator:{
        effects:['dual-rumble'],
        reset(){state.resets++;return Promise.resolve('complete')},
        playEffect(type,params){
          state.calls.push({type,...params,screen:document.body.dataset.screen})
          const mode=state.mode
          if(mode==='reject')return Promise.reject(new Error('No motors'))
          if(!state.done&&mode)queueMicrotask(()=>{
            const before=state.resets
            if(mode==='keyboard')window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space'}))
            else if(mode==='blur')window.dispatchEvent(new Event('blur'))
            else if(mode==='unplug'){
              pad.connected=false
              window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'),{gamepad:pad}))
            }
            state.done=state.resets>before?'stopped':'missed'
          })
          return Promise.resolve('complete')
        }
      }}
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      if(state.mode==='blocked')throw new DOMException('Unavailable','SecurityError')
      return [null,null,pad.connected?pad:null]
    }})
  })
  await start()
  assert.equal(await value(),'off')
  const change=async expected=>{
    await page.locator('[data-action=rumbleNext]').click()
    assert.equal(await value(),expected)
  }
  for(const name of ['light','normal','strong','off','light','normal'])await change(name)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('bornholm.rundt.76.v1')).options.rumble),2)
  await start()
  assert.equal(await value(),'normal')
  await press('o');await wait('home')
  await press('k');await wait('map')
  await page.locator('[data-action=jumps]').click()
  await wait('play')
  await page.evaluate(()=>{window.padTest.pad.axes[2]=.44})
  await page.keyboard.down('w')
  await speed(50)
  await page.keyboard.up('w')
  assert.deepEqual(await calls(),[],'keyboard plus camera stick')
  await reset()
  await page.evaluate(()=>{
    window.padTest.pad.axes[2]=0
    window.dispatchEvent(new PointerEvent('pointerdown',{pointerType:'touch'}))
  })
  const gas=page.locator('[data-pedal=throttle]')
  await gas.hover()
  await page.mouse.down()
  await speed(40)
  await page.mouse.up()
  assert.deepEqual(await calls(),[],'touch takeover')
  await reset()
  await power(1)
  await speed(60)
  await page.waitForFunction(()=>window.padTest.calls.length>=2)
  console.log('RT on gravel',await page.locator('#speed').innerText(),'km/h,',(await calls()).length,'motor commands')
  for(const mode of ['keyboard','unplug','blur']){
    await reset()
    await page.evaluate(mode=>{
      const test=window.padTest
      test.mode=mode;test.done=false;test.pad.connected=true
      test.power(1)
    },mode)
    await page.waitForFunction(()=>window.padTest.done)
    assert.equal(await page.evaluate(()=>window.padTest.done),'stopped',mode)
    const n=(await calls()).length
    await page.waitForTimeout(495)
    assert.equal((await calls()).length,n,mode+' stays silent')
    await power(0)
    if(mode==='keyboard')await page.keyboard.up('Space')
    if(mode==='blur'){await wait('pause');await press('Escape');await wait('play')}
  }
  const list=await calls()
  assert.ok(list.every(c=>c.type==='dual-rumble'&&c.duration>0&&c.duration<=112&&c.startDelay===0
    &&c.strongMagnitude>=0&&c.strongMagnitude<=.561&&c.weakMagnitude>=0&&c.weakMagnitude<=.365&&c.screen==='play'))
  await reset()
  await page.evaluate(()=>{window.padTest.mode='reject'})
  await power(1);await speed(60)
  assert.equal((await calls()).length,list.length+1,'failed motor is retired')
  await reset()
  await page.evaluate(()=>{window.padTest.mode='blocked'})
  await page.keyboard.down('w');await speed(40);await page.keyboard.up('w')
  assert.equal((await calls()).length,list.length+1,'keyboard with API blocked')
  assert.deepEqual(errors,[])
  console.log('Opt in, reload, keyboard, touch, throttle, disconnect, blur and API failure passed.')
}finally{await browser.close()}
