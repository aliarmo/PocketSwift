import { once } from 'node:events'

// Only the no-options local startup can move. Bind the actual HTTP server,
// avoiding a race between checking a free port and starting the compiler.
export async function listen(server, env, first = 4173) {
  const host = env.HOST || '127.0.0.1'
  const automatic = host === '127.0.0.1' && !env.PORT && !env.ORIGIN
  let port = Number(env.PORT || first)
  for (let attempt = 0; ; attempt++) {
    try {
      server.listen(port, host)
      await once(server, 'listening')
      port = server.address().port
      return { port, host, origin: env.ORIGIN || 'http://127.0.0.1:' + port, moved: attempt > 0 }
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error
      if (!automatic || attempt >= 9 || port >= 65535)
        throw Error(
          'PocketSwift could not start. ' +
            host +
            ':' +
            port +
            ' is already in use. Choose another PORT' +
            (env.ORIGIN ? ' and matching ORIGIN.' : '.'),
        )
      port++
    }
  }
}
