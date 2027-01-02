import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { openProject } from '../agent/projects.js'
import { importProject, xcodeArchive } from '../web/files.js'
import { browserInputs, validate } from '../web/project.js'
import { readModel, modelOutline } from '../web/usd.js'
import { animator } from '../web/scene-animation.js'
import { playground } from './playground.js'

const shapes = await readFile('tests/fixtures/Shapes.usdz')
const bend = await readFile('tests/fixtures/Bend.usdz')
const source = shapes.toString('base64')
const app = { name: 'App.swift', source: 'import SwiftUI' }

test('A USDZ outline matches the nodes and materials that SceneKit loads', () => {
  const model = readModel(new Uint8Array(shapes))
  const rows = modelOutline(model).split('\n').map((line) => line.split('\t'))
  const nodes = Object.fromEntries(rows.filter((row) => row[0] === 'node').map(([, name, , hidden, ...rest]) =>
    [name, [Number(hidden), ...rest.slice(0, 9).map((v) => Number(Number(v).toFixed(4)) + 0)]]))
  // Printed by SCNScene(url:) on macOS for the same file.
  const quarter = 1.5708
  assert.deepEqual(nodes.Pair, [0, 2, 0.5, 0, 0, 0, quarter, 1, 1, 2])
  assert.deepEqual(nodes.Turned, [0, 0, 3, 0, quarter, 0, quarter, 1, 1, 1])
  assert.deepEqual(nodes.Placed, [0, 1, 2, 3, 0, 0, quarter, 2, 2, 2])
  assert.equal(nodes.Hidden[0], 1)
  assert.deepEqual(rows.filter((row) => row[0] === 'material').map((row) => row[1]), ['Picture', 'Magenta', 'Cyan'])
  assert.deepEqual(model.meshes.map(({ name, twoSided, parts }) => [name, twoSided, parts.map((part) => [part.index.length / 3, part.material])]),
    [['Panel', 0, [[2, 0]]], ['Halves', 1, [[2, 1], [2, 2]]], ['Hidden', 0, [[1, 2]]]])
  assert.throws(() => readModel(zipSync({ 'a.usda': strToU8('#usda 1.0') }, { level: 0 })), /only binary USD layers/)
})

test('Skeletons and animations of a USDZ file match SceneKit', () => {
  const model = readModel(new Uint8Array(bend))
  const rows = modelOutline(model).split('\n').map((line) => line.split('\t'))
  // Also printed by SceneKit: the bones are nodes, and the clip is as long as its keys.
  assert.deepEqual(rows.filter(([kind]) => kind === 'node').map((row) => row[1]), ['Arm', 'Bar', 'Rig', 'Base', 'Tip'])
  assert.deepEqual(rows.find(([kind]) => kind === 'skin'), ['skin', '2', '3', '4', '5'])
  assert.deepEqual(rows.find(([kind]) => kind === 'clip'), ['clip', '3', '/Arm/Rig/Move', '2', 'Base', 'Tip'])

  // Angles that SCNNode.presentation has at each tenth of a second.
  const clip = { ...model.clips[0] }, flat = { ...clip, tracks: clip.tracks.map((track, i) => (i === 1 ? [[0, [0, 0, 0, 1, 0, 0, 0, 1]]] : track)) }
  const rest = new Float32Array(48)
  for (const row of [0, 24]) rest.fill(1, row + 13, row + 16)
  const player = (id, sequence, place, settings = {}) => {
    const s = { rate: 1, offset: 0, delay: 0, duration: 2, repeat: -1, reverses: 0, fadeIn: 0, fadeOut: 0, removed: 0, fade: -1, factor: 1, ...settings }
    return [id, 9, sequence, place, ...Object.values(s), 1, 2].join(' ')
  }
  const play = (times, ...players) => {
    const animation = animator(), until = animation.update(players.join('|'), 0, [{ clip }, { clip: flat }])
    return [until, times.map((time) => {
      const records = rest.slice()
      animation.pose(records, rest, time)
      return Math.round((records[24 + 12] * 180) / Math.PI)
    })]
  }
  assert.deepEqual(play([0, 0.2, 1, 1.6, 2.2], player(1, 1, 1)), [Infinity, [0, 18, 90, 90, 18]])
  assert.deepEqual(play([0.8, 1.2, 1.8, 2.2], player(1, 1, 1, { duration: 1, repeat: 1, reverses: 1 })), [2, [90, 90, 36, 0]])
  assert.deepEqual(play([0, 0.4, 0.6, 2], player(1, 1, 1, { offset: 0.5, delay: 0.4 })), [Infinity, [45, 45, 63, 9]])
  const held = player(1, 1, 1, { rate: 0, offset: 1 })
  assert.deepEqual(play([0, 0.2, 0.4], held, player(2, 1, 2, { duration: 0.5, fadeIn: 1 }))[1], [90, 72, 54])
  assert.deepEqual(play([0.05, 0.1, 0.2, 0.3], held, player(2, 1, 2, { rate: 2, duration: 0.5, repeat: 1, fadeOut: 0.4, removed: 1 }))[1], [0, 23, 68, 90])
  assert.deepEqual(play([0, 0.5, 1.1], held, player(2, 1, 2, { duration: 0.5, fade: 1 }))[1], [0, 45, 90])

  // A clock survives updates from Swift, and starts again with play().
  const animation = animator(), records = rest.slice()
  animation.update(player(1, 1, 1), 0, [{ clip }])
  animation.update(player(1, 1, 1), 0.3, [{ clip }])
  animation.pose(records, rest, 0.2)
  assert.equal(Math.round((records[36] * 180) / Math.PI), 45)
  animation.update(player(1, 2, 1), 0.2, [{ clip }])
  animation.pose(records, rest, 0)
  assert.equal(Math.abs(Math.round(records[36])), 0)
})

test('Model files survive import, export and the folder of an agent', async (t) => {
  const payload = zipSync({ 'App.swift': strToU8(app.source), 'art.scnassets/Shapes.usdz': shapes })
  const files = await importProject([new File([payload], 'Test.zip')])
  assert.equal(files.find((file) => file.name === 'art.scnassets/Shapes.usdz')?.source, source)
  const entries = unzipSync(xcodeArchive([app, { name: 'Shapes.usdz', source }], await readFile('web/project.pbxproj', 'utf8')))
  assert.deepEqual(Buffer.from(entries['Pocket/Shapes.usdz']), shapes)
  assert.match(Buffer.from(entries['Pocket/Pocket.xcodeproj/project.pbxproj']).toString(), /path = "Shapes\.usdz"/)
  assert.equal(browserInputs([{ name: 'Shapes.usdz', source }])[0].source, undefined)
  assert.throws(() => validate([app, { name: 'Shapes.usdz', source: 'AAAA' }]), /Expected a USDZ model/)

  const home = await mkdtemp(join(tmpdir(), 'pocket-model-'))
  const previous = process.env.POCKET_AGENT_HOME
  process.env.POCKET_AGENT_HOME = home
  t.after(() => {
    if (previous === undefined) delete process.env.POCKET_AGENT_HOME
    else process.env.POCKET_AGENT_HOME = previous
    return rm(home, { recursive: true, force: true })
  })
  const project = await openProject('20270101-1234abcd')
  await project.save([app])
  await writeFile(join(project.dir, 'Shapes.usdz'), shapes)
  assert.deepEqual(await project.collect(), { write: [{ name: 'Shapes.usdz', source }], remove: [] })
  await project.save([app])
  await project.save([app, { name: 'Shapes.usdz', source }])
  assert.deepEqual(await readFile(join(project.dir, 'Shapes.usdz')), shapes)
})

test('SCNScene(named:) shows the textures and materials of a model file', { timeout: 120000 }, async (t) => {
  const { page, origin, ready, see } = await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await page.locator('#openFiles').setInputFiles(['tests/fixtures/Model.swift', 'tests/fixtures/Shapes.usdz'])
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
  await page.click('#run')
  await ready()
  await see('Shapes Panel Pair Halves Turned Hidden Placed Looks second camera sun')
  const sample = () => page.evaluate(() => {
    const el = document.querySelector('[data-view=scene3D]')
    if (!el?.gpu) return
    const canvas = el.querySelector('canvas'), gl = canvas.getContext('webgl2')
    el.gpu.snapshot()
    // Fractions of the scene's width and height, from the top left.
    return [[0.28, 0.43], [0.38, 0.43], [0.28, 0.57], [0.38, 0.57], [0.63, 0.43], [0.74, 0.43], [0.5, 0.9], [0.5, 0.79], [0.5, 0.69]].map(([x, y]) => {
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.round(canvas.width * x), Math.round(canvas.height * (1 - y)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return [...pixel.subarray(0, 3)].map((v) => (v > 128 ? 1 : 0)).join('')
    }).join(' ')
  })
  // Red, green, blue and yellow picture, cyan and magenta halves, background,
  // then the magenta and cyan halves of the copy.
  const expected = '100 010 001 110 011 101 000 101 011'
  for (let i = 0; i < 50 && (await sample()) !== expected; i++) await page.waitForTimeout(100)
  assert.equal(await sample(), expected)
})

test('Model files play their skeletal animations', { timeout: 120000 }, async (t) => {
  const { page, origin, ready, see } = await playground(t)
  await page.goto(origin)
  await see('750 ml')
  await page.locator('#openFiles').setInputFiles(['Skeleton.swift', 'Bend.usdz', 'Left.usdz'].map((name) => 'tests/fixtures/' + name))
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Press Run')
  await page.click('#run')
  await ready()
  await see('/Arm/Rig/Move 2 0 Base Tip own')
  // For each bar: left of the joint, above it, right of it.
  const sample = () => page.evaluate(() => {
    const el = document.querySelector('[data-view=scene3D]')
    if (!el?.gpu) return
    const canvas = el.querySelector('canvas'), gl = canvas.getContext('webgl2')
    el.gpu.snapshot()
    return [-4.5, -1.5, 1.5, 4.5].map((bar) => [[-0.8, 0], [0, 0.8], [0.8, 0]].map(([x, y]) => {
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.round(canvas.width * (0.5 + (bar + x) / 12)), Math.round(canvas.height * (0.5 + y / 6)), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return pixel[0] > 128 ? 1 : 0
    }).join('')).join(' ')
  })
  const until = async (expected) => {
    let seen
    for (let i = 0; i < 80 && (seen = await sample()) !== expected; i++) await page.waitForTimeout(50)
    assert.equal(seen, expected)
  }
  await until('100 010 001 001')
  await until('010 010 001 001')
  await until('100 010 001 001')
})
