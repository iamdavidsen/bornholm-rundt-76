/** Pose a real 120 Hz car just short of an actual island obstacle. The
 * browser renders each impact, its debris and the settled pose at both LODs. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dir='artifacts/loose/'
mkdirSync(dir,{recursive:true})
const label=process.env.OUT||'hit'
const {page,browser,errors}=await openBrowser({width:+process.env.WIDTH||1680,height:+process.env.HEIGHT||945})
const rows=[]
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/?test&'+(process.env.FILM||''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.keyboard.press('Enter')
  await page.keyboard.press('v')
  await page.waitForFunction(()=>window.game?.screen==='photo')
  await page.addStyleTag({content:'body > :not(#world){visibility:hidden!important}'})
  for(const kind of ['tree','rock']){
    const setup=await page.evaluate(async([kind,id,index])=>{
      const g=window.game,d=g.drive
      const {VEHICLES}=await import('/src/render/vehicles.ts')
      const {airfield}=await import('/src/world/airfield.ts')
      const {breakSpeed}=await import('/src/world/breakaway.ts')
      const land=d.island,world=d.obstacles
      world.breakables.restore()
      d.career.data.owned.push(VEHICLES[id].body)
      d.switchVehicle(id)
      await g.fleet.use(id)
      let count=0,loose=0,sensors=0
      const options=[]
      for(const [key,items] of world.bins)for(const obj of items){
        if(obj.kind!==kind||key!==(obj.x>>5)+(obj.z>>5)*1024)continue
        count++
        if(obj.asset)loose++
        if(obj.light)sensors++
        if(obj.light||!obj.asset)continue
        const {x,z,asset:p}=obj
        const y=land.height(x,z)
        if(y<.65||y>30)continue
        const {u,v}=airfield.uv(x,z)
        if(kind==='tree'&&!(u>=-430&&u<=-270&&v>-85&&v<-63))continue
        if(kind==='rock'&&(obj.hx<.58||obj.hx>1.02))continue
        for(let i=0;i<16;i++){
          const h=kind==='tree'?airfield.angle+Math.PI/2:i*Math.PI/8
          const a=Math.sin(h),b=-Math.cos(h)
          const px=x-a*8+.28*b,pz=z-b*8-.28*a
          let bad=false
          for(let j=-13;j<14;j+=1){
            const s=x+j*a,w=z+j*b
            const o=world.at(s,w,1.52)
            if(o&&o!==obj||Math.abs(land.height(s,w)-y)>.6){bad=true;break}
          }
          if(!bad)options.push({x,z,px,pz,h,id:obj.id,s:breakSpeed(obj,d.car.spec.mass),y})
          if(kind==='tree'||!bad)break
        }
      }
      const choice=options[index%options.length]
      if(!choice)throw Error('No clear line towards a '+kind+' ('+count+' objects)')
      const c=d.car
      c.reset(choice.px,choice.pz,choice.h,land.ground,23)
      d.playerChanged++
      g.poses.present(1,d.playerChanged)
      window.hitData={choice,shots:world.breakables.active,cmd:{throttle:1,brake:0,steer:0,handbrake:0,stability:.44,cornerHelp:0}}
      return {choice,count,loose,sensors,available:options.length}
    },[kind,kind==='tree'?+process.env.TREECAR||20:+process.env.ROCKCAR||22,+process.env.INDEX||0])
    console.log(kind,setup)
    for(const [frame,age] of [-1,.07,.22,.46,.91,1.64,4.91].entries()){
      const row=await page.evaluate(async([age,kind,frame])=>{
        const g=window.game,d=g.drive,c=d.car
        const {choice:k,shots,cmd}=window.hitData
        const sim=d.obstacles.breakables
        if(frame===1){
          for(let i=0;i<120&&!shots.length;i++)d.tick(cmd)
          if(!shots[0])throw Error('Missed prop at '+k.id+' speed '+c.speed+' '+c.x+' '+c.z)
          window.hitData.strike=shots[0]
          g.effects.cloud(shots[0],false,g.stage.camera)
        }
        const m=window.hitData.strike
        if(m){
          while(m.age<age&&sim.active.includes(m)){
            if(m.age<.5)d.tick(cmd)
            else sim.tick(1/120)
          }
          if(m.landed)g.effects.cloud(m,true,g.stage.camera)
        }
        g.poses.present(1,++d.playerChanged)
        const orbit=frame>3?(kind==='tree'?-1.35:1.04):-.71
        Object.assign(g.camera,{orbit,elevation:frame>3?.3:.18,radius:frame>3?12.5:8.2,photoFov:48})
        const at=g.frameCounter
        do{await new Promise(requestAnimationFrame)}while(g.frameCounter<at+9)
        return {age,kind,n:shots.length,hit:m?.source?.motion?.number,speed:c.speed*3.6,
          pose:m?[m.x,m.y,m.z,m.turn,m.landed,m.resting]:null,clear:!d.obstacles.at(k.x,k.z)}
      },[age,kind,frame])
      rows.push(row)
      if(frame>0)assert.ok(row.clear,'collider survived impact')
      if(frame===6)assert.equal(row.pose?.at(-1),true)
      await page.screenshot({path:dir+label+'-'+kind+'-'+frame+'.png'})
    }
  }
  writeFileSync(dir+label+'.json',JSON.stringify(rows,null,2))
  assert.equal(errors.length,0)
}finally{await browser.close()}

