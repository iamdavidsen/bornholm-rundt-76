/**
 * Offline speed contrast. Run with node tests/speed-audio.mjs [--keep tag]
 * Compare the same rear-drive car at fixed rpm, gear and throttle. Separating
 * the stems prevents a louder engine from being counted as road speed.
 */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const keep = process.argv.indexOf('--keep')
const tag = keep < 0 ? '' : process.argv[keep + 1]
if (keep >= 0 && (!tag || !/^[\w-]+$/.test(tag))) throw Error('Expected --keep followed by a sample name')
const cache = join(root, 'artifacts/speed-audio')
const out = join(cache, tag)
if (tag) await mkdir(out, { recursive: true })
const server = await createServer({
  root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error',
  server: { host: '127.0.0.1', port: 5482, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true,
    args: ['--disable-gpu', '--mute-audio', '--disable-background-networking'] })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  const url = server.resolvedUrls.local[0] + 'test-listening'
  await page.route(url, route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><link rel="icon" href="data:,"><base href="/">' }))
  await page.goto(url)
  await page.evaluate(async () => {
    const { Stage, decode, loadFiles } = await import('/src/audio/voices.ts')
    const { DrivingMix, Road } = await import('/src/audio/driving.ts')
    const { Motor } = await import('/src/audio/motor.ts')
    const { Car } = await import('/src/drive/physics.ts')
    const rate = 48000
    const bank = await decode(new OfflineAudioContext(2, 128, rate), await loadFiles())
    function measure(buffer) {
      // Skip view and engine smoothing at startup. Split continuous noise
      // from centred engine energy with stereo side and mid measurements.
      const l = buffer.getChannelData(0), r = buffer.getChannelData(1)
      let total = 0, mid = 0, side = 0, presence = 0, top = 0, peak = 0
      let loL = 0, loR = 0, hiL = 0, hiR = 0
      const k1 = 1 - Math.exp(-2 * Math.PI * 570 / rate)
      const k2 = 1 - Math.exp(-2 * Math.PI * 3200 / rate)
      const start = rate / 2
      for (let n = 0; n < l.length; n++) {
        const a = l[n], b = r[n]
        peak = Math.max(peak, Math.abs(a), Math.abs(b))
        loL += (a - loL) * k1; loR += (b - loR) * k1
        hiL += (a - hiL) * k2; hiR += (b - hiR) * k2
        if (n < start) continue
        total += (a * a + b * b) * .5
        mid += (a + b) ** 2 * .25
        side += (a - b) ** 2 * .25
        presence += ((hiL - loL) ** 2 + (hiR - loR) ** 2) * .5
        top += ((a - hiL) ** 2 + (b - hiR) ** 2) * .5
      }
      const db = sum => +(10 * Math.log10(1e-14 + sum / (l.length - start))).toFixed(2)
      return { db: db(total), mid: db(mid), side: db(side), body: db(presence), treble: db(top), peak: +peak.toFixed(5) }
    }
    function pcm(buffer) {
      const data = new Uint8Array(buffer.length * 4)
      const view = new DataView(data.buffer)
      for (let ch = 0; ch < 2; ch++) {
        const channel = buffer.getChannelData(ch)
        for (let i = 0; i < channel.length; i++) view.setInt16(4 * i + 2 * ch, Math.round(32767 * channel[i]), true)
      }
      let encoded = ''
      for (let i = 0; i < data.length; i += 0x6000) encoded += btoa(String.fromCharCode(...data.subarray(i, i + 0x6000)))
      return encoded
    }
    window.capture = async ({ view, kmh, track, save, fps }) => {
      const stress = track === 'storm', ramp = track === 'pull'
      const seconds = ramp ? 11 : stress ? 5 : track === 'steady' ? 16 : 4
      const ctx = new OfflineAudioContext(2, seconds * rate, rate)
      const stage = new Stage(ctx, 1, false)
      const speed = kmh / 3.6
      const ground = () => ({ height: 0, surface: 'asphalt', wet: stress, damp: +stress, rain: +stress })
      const car = new Car(ramp ? 'arrow' : 'gt').reset(0, 0, 0, ground, speed)
      if (!ramp && speed) { car.rpm = 5200; car.gear = 4; car.throttle = stress ? 1 : .68 }
      const pack = stress ? ['estate','rs','arrow','wedge','muscle'].map((body,i) => {
        const v = new Car(body).reset((i % 2 ? -1 : 1) * 2.4, i * 4 - 10, 0, ground, speed)
        v.rpm = 4330 + 300 * i
        v.throttle = 1
        return v
      }) : []
      const mix = new DrivingMix(stage, bank)
      const road = track === 'road' || track === 'steady' ? new Road(stage, bank, 0) : null
      const motor = track === 'motor' ? new Motor(car, stage.motor, bank, 0, 0, true) : null
      const weather = stress ? { view, wet: 1, wind: 1, rain: 1, town: 1 } : { view, wind: .22 }
      if (ramp || track === 'posts') mix.roadside.set({ boards: [{ x: 4, z: -97 }, { x: -6, z: -453 }],
        posts: Array.from({length: 48}, (_,i) => ({x: i%2 ? 4.65 : -6.77, z: -20 - 26*Math.floor(i/2)})) })
      for (let n = 0; n < seconds * fps; n++) {
        const at = n / fps
        if (ramp) {
          const down = at < 8 || at > 9.4
          for (let j = 0; j < 2; j++) car.step({ throttle: +down, brake: 0, handbrake: 0, steer: 0 }, ground, .5 / fps)
        } else {
          car.z = -speed * at
          for (const other of pack) other.z -= speed / fps
          if (stress) car.skid = .7 * Math.max(0, 1 - Math.abs(at - 2))
        }
        if (road || motor) stage.view(at, view, 0)
        if (road) road.update(at, car, view, 0, 0, 0, 0, 0, weather.wind)
        else if (motor) motor.update(at, car, 0, view === 'cockpit')
        else mix.frame(at, car, pack, weather)
      }
      const audio = await ctx.startRendering()
      return { metrics: measure(audio), pcm: save ? pcm(audio) : undefined }
    }
  })
  const results = {}
  async function capture(view, kmh, track, fps = 60) {
    const key = [view,track,kmh,fps].join('-')
    const save = !!tag && fps === 60 && (track !== 'motor' && (kmh === 100 || kmh === 200 || !kmh || track === 'pull'))
    const reply = await page.evaluate(input => window.capture(input), { view, kmh, track, save, fps })
    results[key] = reply.metrics
    assert.ok(reply.metrics.peak < .9 && reply.metrics.peak > 0, 'Invalid output ' + key)
    if (reply.pcm) {
      const samples = Buffer.from(reply.pcm, 'base64')
      const header = Buffer.alloc(44)
      header.write('RIFF', 0); header.writeUInt32LE(36 + samples.length, 4)
      header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16)
      header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22)
      header.writeUInt32LE(48000, 24); header.writeUInt32LE(192000, 28)
      header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34)
      header.write('data', 36); header.writeUInt32LE(samples.length, 40)
      await writeFile(join(out, key + '.wav'), Buffer.concat([header,samples]))
    }
    return reply.metrics
  }
  for (const view of ['chase', 'cockpit']) {
    await capture(view, 0, 'mix')
    await capture(view, 200, 'motor')
    for (const track of ['road', 'mix']) for (const kmh of [60, 100, 150, 200, 240, 280]) await capture(view, kmh, track)
    await capture(view, 200, 'road', 30)
    await capture(view, 200, 'storm')
    await capture(view, 100, 'pull')
    await capture(view, 200, 'posts')
    if (tag) await capture(view, 200, 'steady')
  }
  console.table(results)
  if (tag) await writeFile(join(out, 'metrics.json'), JSON.stringify(results, null, 2))
  for (const view of ['chase', 'cockpit']) {
    const read = (part, speed, fps = 60) => results[[view, part, speed, fps].join('-')]
    const a = read('road',100), b = read('road',200)
    const close = view === 'cockpit'
    assert.ok(b.db - a.db > (close ? 6 : 8), 'Insufficient road contrast in ' + view)
    assert.ok(b.body - a.body > 8, 'Speed cue lost its upper band in ' + view)
    assert.ok(read('mix',200).side - read('mix',100).side > (close ? 3 : 5),
      'Stereo movement is masked by the engine in ' + view)
    assert.ok(Math.abs(read('road',200,30).db - b.db) < .25, 'Frame-dependent road level')
    for (const speed of [100,150,200,240,280]) {
      const previous = speed === 100 ? 60 : speed === 150 ? 100 : speed === 200 ? 150 : speed - 40
      assert.ok(read('road',speed).db > read('road',previous).db + .25, 'Plateau at ' + speed + ' km/h')
      assert.ok(read('road',speed).db < read('motor',200).db - 1, 'Engine buried at ' + speed + ' km/h')
    }
    assert.ok(read('posts',200).db < read('mix',200).db + .65, 'Roadside cues too loud')
  }
  assert.ok(results['chase-road-200-60'].treble > results['cockpit-road-200-60'].treble + 1,
    'Lost closed-window filtering')
  assert.deepEqual(errors, [])
} finally {
  if (browser) await browser.close()
  await server.close()
}
