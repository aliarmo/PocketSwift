// Plays the skeletal animations of model files. Swift describes the players,
// this keeps their clocks and writes the pose of each bone into the records
// that the transform engine reads. Times count in seconds of the animation.

function between(track, time, size, joint) {
  let low = 0, high = track.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (track[middle][0] <= time) low = middle
    else high = middle - 1
  }
  const [a, b] = [track[low], track[Math.min(low + 1, track.length - 1)]]
  const t = b[0] > a[0] ? Math.max(0, Math.min(1, (time - a[0]) / (b[0] - a[0]))) : 0
  return mix(a[1].slice(joint * size, joint * size + size), b[1].slice(joint * size, joint * size + size), t)
}
// Four numbers are a rotation, which takes the shorter way.
function mix(a, b, t) {
  const turn = a.length === 4
  const sign = turn && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  if (!turn) return Array.from(a, (v, i) => v + (b[i] - v) * t)
  const angle = Math.acos(Math.min(1, sign * (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))
  const s = Math.sin(angle), flat = s < 1e-4
  const u = flat ? 1 - t : Math.sin((1 - t) * angle) / s, v = (flat ? t : Math.sin(t * angle) / s) * sign
  return Array.from(a, (value, i) => value * u + b[i] * v)
}
// Nodes turn by Rz * Ry * Rx.
function quaternion(x, y, z) {
  const [a, b, c, d, e, f] = [x, y, z].flatMap((angle) => [Math.cos(angle / 2), Math.sin(angle / 2)])
  return [b * c * e - a * d * f, a * d * e + b * c * f, a * c * f - b * d * e, a * c * e + b * d * f]
}
function angles([x, y, z, w]) {
  const sine = Math.max(-1, Math.min(1, 2 * (w * y - x * z)))
  if (Math.abs(sine) > 0.999999) return [Math.atan2(2 * (w * x - y * z), 1 - 2 * (x * x + z * z)), Math.asin(sine), 0]
  return [Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)), Math.asin(sine), Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))]
}

// Where a player is in its clip, and how much of it shows.
function moment(player, time) {
  const { clip, offset, delay, duration, repeat, reverses, fadeIn, fadeOut, removed, fade, factor } = player
  const passed = Math.max(0, time.played - delay)
  const cycle = duration * (reverses ? 2 : 1), total = cycle > 0 ? cycle * repeat : Infinity
  const done = passed >= total
  let weight = factor
  if (done && removed) weight = 0
  if (fadeIn > 0) weight *= Math.min(1, Math.min(passed, cycle) / fadeIn)
  if (fadeOut > 0 && removed) weight *= Math.max(0, Math.min(1, (total - passed) / fadeOut))
  if (fade >= 0) weight *= fade > 0 ? Math.max(0, 1 - time.fading / fade) : 0
  let at = done ? cycle : cycle > 0 ? (passed + offset) % cycle : 0
  if (reverses && at > duration) at = 2 * duration - at
  return { weight, at: duration > 0 ? (at / duration) * clip.duration : 0 }
}

export function animator() {
  let players = [], clocks = new Map()
  const advance = (player, elapsed) => ({
    played: player.clock.played + elapsed * player.rate,
    fading: player.clock.fading + (player.fade >= 0 ? elapsed : 0),
  })
  return {
    // Returns for how long something will still move.
    update(text, elapsed, resources) {
      for (const player of players) Object.assign(player.clock, advance(player, elapsed))
      const kept = new Map()
      let until = 0
      players = (text ? text.split('|') : []).map((line) => {
        const [id, node, sequence, place, rate, offset, delay, duration, repeat, reverses, fadeIn, fadeOut, removed, fade, factor, ...rows] = line.split(' ').map(Number)
        const clip = resources[place - 1]?.clip
        if (!clip || rows.length !== clip.joints.length || rows.some((row) => !(row >= 0))) throw Error('Invalid SceneKit animation')
        const key = id + ' ' + node, old = clocks.get(key)
        const clock = old?.sequence === sequence ? old : { sequence, played: 0, fading: 0 }
        if (fade < 0) clock.fading = 0
        kept.set(key, clock)
        const player = { clip, rows, clock, rate, offset, delay, duration, repeat: repeat < 0 ? Infinity : repeat || 1, reverses, fadeIn, fadeOut, removed, fade, factor }
        const total = duration * (reverses ? 2 : 1) * player.repeat
        const left = rate > 0 && duration > 0 ? Math.max(0, (delay + total - clock.played) / rate) : 0
        until = Math.max(until, fade >= 0 ? Math.max(0, fade - clock.fading) : left)
        return player
      })
      clocks = kept
      return until
    },
    // `records` holds 24 numbers per node, `rest` the same as Swift sent them.
    pose(records, rest, elapsed) {
      const bones = new Map()
      for (const player of players) {
        const { weight, at } = moment(player, advance(player, elapsed))
        player.rows.forEach((row, joint) => {
          if (!row) return
          const from = (row - 1) * 24
          if (!bones.has(row)) {
            const v = rest.subarray(from, from + 16)
            bones.set(row, [v.slice(7, 10), quaternion(v[10], v[11], v[12]), v.slice(13, 16)])
          }
          if (weight <= 0) return
          const pose = bones.get(row)
          player.clip.tracks.forEach((track, i) => {
            if (!track.length) return
            const value = between(track, at, i === 1 ? 4 : 3, joint)
            pose[i] = weight >= 1 ? value : mix(pose[i], value, weight)
          })
        })
      }
      for (const [row, [position, turn, scale]] of bones)
        records.set([...position, ...angles(turn), ...scale, 0, 0, 0, 0], (row - 1) * 24 + 7)
    },
  }
}
