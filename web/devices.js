// A system picker passes only explicitly chosen photos to the app Worker.
// Never post photos or coordinates to the dev server.
const stopTracks = (stream) => stream?.getTracks().forEach((track) => track.stop())
function button(title, run) {
  const el = document.createElement('button')
  el.textContent = title
  el.onclick = run
  return el
}

export function deviceSession(send) {
  const pictures = new Map()
  const cleanup = new Map()
  let counter = 0,
    pixels = 0
  function clear(el) {
    cleanup.get(el)?.()
    cleanup.delete(el)
  }
  const encoded = new Map()
  let compressed = 0
  function store(id, picture) {
    const w = picture.videoWidth || picture.width
    const h = picture.videoHeight || picture.height
    const ratio = Math.min(1, 1600 / Math.max(w, h))
    const frame = document.createElement('canvas')
    frame.width = Math.max(1, Math.round(w * ratio))
    frame.height = Math.max(1, Math.round(h * ratio))
    frame.getContext('2d').drawImage(picture, 0, 0, frame.width, frame.height)
    pictures.set(id, frame)
    pixels += frame.width * frame.height
    while (pixels > 16 * 1024 * 1024 || pictures.size > 32) {
      const [key, image] = pictures.entries().next().value
      pixels -= image.width * image.height
      pictures.delete(key)
    }
    return frame
  }
  function draw(el, key, mode, source) {
    if (el.photoToken !== key) return
    const frame = document.createElement('canvas')
    frame.width = source.width
    frame.height = source.height
    frame.getContext('2d').drawImage(source, 0, 0)
    frame.style.objectFit = mode
    frame.setAttribute('role', 'img')
    frame.setAttribute('aria-label', 'Selected photo')
    el.replaceChildren(frame)
  }
  function choose(el, mode) {
    const id = el.nodeID
    const select = mode === 'select'
    let stream,
      ended = false
    const feedback = document.createElement('span')
    const finish = (picture, file) => {
      if (ended || !el.isConnected) return
      if (!picture) return send({ id, phase: 9, x: 0 })
      const w = picture.videoWidth || picture.width
      const h = picture.videoHeight || picture.height
      const token=++counter
      const frame=store(token,picture)
      stopTracks(stream)
      const reply=file=>{
        if(!ended&&el.isConnected)send({id,phase:9,x:token,sx:w,sy:h,file})
      }
      if(file)reply(file)
      else frame.toBlob(reply,'image/jpeg',0.95)
    }
    if (mode === 'camera') {
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.hidden = true
      const take = button('Take photo', () => finish(video))
      take.disabled = true
      video.onloadeddata = () => {
        take.disabled = false
      }
      const start = button('Start camera', async () => {
        start.disabled = true
        try {
          if (!navigator.mediaDevices?.getUserMedia)
            throw Error('Camera unavailable. Use a secure browser context.')
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          })
          if (ended || !el.isConnected) return stopTracks(stream)
          video.srcObject = stream
          await video.play()
          video.hidden = false
          start.hidden = true
          take.hidden = false
        } catch (e) {
          stopTracks(stream)
          feedback.textContent = e.message
          start.disabled = false
        }
      })
      take.hidden = true
      el.replaceChildren(
        video,
        start,
        take,
        feedback,
        button('Cancel', () => finish()),
      )
    } else {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.hidden = true
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return
        try {
          if (file.size > 32 * 1024 * 1024) throw Error('Choose an image below 32 MiB.')
          const image = await createImageBitmap(file)
          finish(image, file)
          image.close()
        } catch (e) {
          feedback.textContent = e.message
        } finally {
          input.value = ''
        }
      }
      input.oncancel = () => finish()
      if (select) {
        el.setAttribute('role', 'button')
        el.tabIndex = 0
        el.onclick = (e) => {
          if (e.target !== input) input.click()
        }
        el.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            input.click()
          }
        }
        el.append(input, feedback)
      } else
        el.replaceChildren(
          input,
          button('Choose image', () => input.click()),
          feedback,
          button('Cancel', () => finish()),
        )
    }
    cleanup.set(el, () => {
      ended = true
      stopTracks(stream)
    })
  }

  function location(el, request) {
    const [, accuracy] = request.split(' ')
    const id = el.nodeID
    let ended = false
    const reply = (phase, coords) => {
      if (!ended && el.isConnected)
        send({ id, phase, x: coords?.latitude, y: coords?.longitude, sx: coords?.accuracy })
    }
    const allow = button('Use location', () => {
      if (!navigator.geolocation) return reply(11)
      allow.disabled = true
      navigator.geolocation.getCurrentPosition(
        (result) => reply(9, result.coords),
        (error) => reply(error.code === 1 ? 10 : 11),
        { enableHighAccuracy: Number(accuracy) < 100, timeout: 12000, maximumAge: 0 },
      )
    })
    el.replaceChildren(
      'Share your location with this preview?',
      allow,
      button('Don’t allow', () => reply(10)),
    )
    el.setAttribute('role', 'dialog')
    cleanup.set(el, () => {
      ended = true
    })
  }
  return {
    load(batch) {
      for (const { id, bytes } of batch) {
        encoded.set(id, { blob: new Blob([bytes]) })
        compressed += bytes.length
      }
      while (compressed > 64 * 1024 ** 2 || encoded.size > 32) {
        const [old, item] = encoded.entries().next().value
        compressed -= item.blob.size
        encoded.delete(old)
      }
    },
    update(el, kind, value) {
      clear(el)
      if (kind === 'photoPicker') choose(el, value)
      if (kind === 'locationRequest') location(el, value)
      if (kind === 'photo') {
        const [key, mode] = value.split(' ')
        const id = Number(key)
        el.photoToken = id
        const picture = pictures.get(id)
        if (picture) return draw(el, id, mode, picture)
        const item = encoded.get(id)
        if (!item) return el.replaceChildren('Image unavailable')
        el.replaceChildren()
        item.decoding ??= createImageBitmap(item.blob).then((image) => {
          try {
            return store(id, image)
          } finally {
            image.close()
            item.decoding = null
          }
        })
        item.decoding.then(
          (image) => draw(el, id, mode, image),
          () => {
            if (el.photoToken === id) el.textContent = 'Image unavailable'
          },
        )
      }
    },
    clear,
    stop() {
      for (const dispose of cleanup.values()) dispose()
      cleanup.clear()
      pictures.clear()
      encoded.clear()
    },
  }
}
