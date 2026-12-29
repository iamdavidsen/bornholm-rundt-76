import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {formatTime} from '../src/math'

test('race clocks carry rounded seconds over the minute on both HUD and results',()=>{
  assert.equal(formatTime(.006),'0:00.01')
  assert.equal(formatTime(59.999),'1:00.00')
  assert.equal(formatTime(59.999,3),'0:59.999')
  assert.equal(formatTime(119.9999,3),'2:00.000')
  assert.equal(formatTime(660.0012,3),'11:00.001')
  assert.equal(formatTime(179.6,0),'3:00')
  assert.equal(formatTime(-.002),'0:00.00')
  assert.equal(formatTime(-.002,3),'-0:00.002')
})
