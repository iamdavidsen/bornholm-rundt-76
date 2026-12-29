import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Obstacles} from '../src/world/obstacles'
import {Roadside} from '../src/audio/roadside'
import {Street} from '../src/audio/street'

const ear={x:32,y:0,z:32}

test('the same wall reflects on the other side in rear view, quietly above its roof',()=>{
  const walls=new Obstacles(),street=new Street(walls)
  const open=street.read(ear,0)
  walls.add('building',39,0,32,4,30,0,5)
  const near=street.read(ear,0),side=street.side
  assert.ok(near>open+.6&&side>.6)
  assert.equal(street.read(ear,Math.PI),near)
  assert.ok(Math.abs(street.side+side)<1e-8)
  assert.equal(street.read(ear,Math.PI/2),near)
  assert.ok(Math.abs(street.side)<1e-8)
  const high=street.read({...ear,y:4.7},0)
  assert.ok(open<high&&high<near)
  assert.equal(street.read({...ear,y:9},0),open)
  assert.equal(street.side,0)
  walls.add('building',25,0,32,4,30,0,5)
  assert.ok(street.read(ear,0)>near+.2)
  assert.equal(street.side,0)
})

test('reflections follow wall height and face width while ignoring rails, poles and moving stones',()=>{
  const walls=new Obstacles(),street=new Street(walls)
  const open=street.read(ear,0)
  walls.add('rail',37,0,32,.3,60,0,1.3)
  walls.add('tree',35,0,32,1,0,0,8)
  walls.add('wall',35,0,32,.4,0,0,8)
  walls.add('rock',35,0,33,1.4,0,0,.5).light=true
  const rock=walls.add('rock',35,0,31,2,0,0,3)
  assert.ok(street.read(ear,0)>open)
  rock.asset={index:2,x:35,y:0,z:31,yaw:0,w:2,h:3,d:2,tint:0,
    motion:{x:36,y:1,z:31,qx:0,qy:0,qz:0,qw:1,hidden:false,age:.1}}
  assert.equal(street.read(ear,0),open)
  walls.add('wall',38,0,32,2,16,0,.75)
  const low=street.read(ear,0)
  walls.add('building',38,0,32,2,16,0,5)
  const broad=street.read(ear,0)
  const narrow=new Obstacles()
  narrow.add('building',45,0,32,2,16,Math.PI/2,5)
  const end=new Street(narrow).read(ear,0)
  assert.ok(open<low&&low<broad)
  assert.ok(open<end&&end<broad-.2)
})

test('a long frontage and gaps remain continuous across grid cells and repeated colliders',()=>{
  const field=new Obstacles(),street=new Street(field)
  field.add('building',39,0,32,4,64,0,6)
  const expected=street.read(ear,0)
  field.add('building',39,0,32,4,64,0,6)
  assert.equal(street.read(ear,0),expected)
  let previous=expected
  for(let z=32;z<90;z+=.125){
    const value=street.read({...ear,z},0)
    if(z<=64)assert.equal(value,expected)
    assert.ok(Math.abs(value-previous)<.025)
    previous=value
  }
  assert.equal(previous,.05)
})

test('isolated survey playback can still use the original town mix',()=>{
  const survey={boards:[],posts:[]},roadside=new Roadside()
  const solids=new Obstacles()
  roadside.set(survey,solids)
  assert.ok(roadside.street)
  solids.add('building',38,0,32,2,16,0,5)
  assert.ok(roadside.street.read(ear,0)>.7)
  roadside.set(survey)
  assert.equal(roadside.street,undefined)
})
