import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from '../tests/playground.js'

test(
  '2,000 keyed rows keep identity during rotates, neighbor swaps and reversals',
  { timeout: 180000 },
  async (t) => {
    const { page, origin, ready, see } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await page.fill('#source', SOURCE)
    await page.click('#run')
    await ready()
    for (const operation of ['Rotate', 'Swap', 'Reverse']) {
      const results = await page.evaluate(async (operation) => {
        const screen = document.getElementById('screen')
        const parent = screen.querySelector('[data-view=scroll] [data-view=v]')
        const action = Array.from(screen.querySelectorAll('button')).find(
          (b) => b.textContent === operation,
        )
        const expected = Array.from(parent.children)
        const times = [],
          moves = []
        for (let i = 0; i < 35; i++) {
          if (operation === 'Rotate') expected.unshift(expected.pop())
          if (operation === 'Swap') [expected[0], expected[1]] = [expected[1], expected[0]]
          if (operation === 'Reverse') expected.reverse()
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(Error('No list edit')), 6000)
            let start
            const observer = new MutationObserver((records) => {
              const ms = performance.now() - start
              clearTimeout(timeout)
              observer.disconnect()
              if (i >= 5) {
                times.push(ms)
                moves.push(records.reduce((n, r) => n + r.addedNodes.length, 0))
              }
              resolve()
            })
            observer.observe(parent, { childList: true })
            start = performance.now()
            action.click()
          })
          if (!expected.every((row, j) => parent.children[j] === row))
            throw Error('Wrong order after ' + operation)
        }
        times.sort((a, b) => a - b)
        return {
          rows: expected.length,
          operation,
          moves: Math.max(...moves),
          p50: times[14],
          p95: times[28],
        }
      }, operation)
      console.log(JSON.stringify(results))
      assert.equal(results.rows, 2000)
      assert.equal(results.moves, operation === 'Reverse' ? 1999 : 1)
    }
  },
)

const SOURCE = String.raw`import SwiftUI
@main struct Bench: App { var body: some Scene { WindowGroup { Board() } } }
struct Board: View {
    @State var order = Array(0..<2000)
    var body: some View {
        VStack {
            Button("Rotate") { order.insert(order.removeLast(), at: 0) }
            Button("Swap") { order.swapAt(0,1) }
            Button("Reverse") { order.reverse() }
            ScrollView {
                VStack {
                    ForEach(order, id: \.self) { number in
                        Text("Row \(number)")
                    }
                }
            }
        }
    }
}`
