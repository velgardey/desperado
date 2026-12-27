import { createApi, isApiRequest } from './server.js'

async function attachApi(server) {
  const api = await createApi(process.env.BLITZ_DB === ':memory:' ? { dbPath: ':memory:' } : {})
  server.httpServer?.once('close', api.close)
  server.middlewares.use((req, res, next) => {
    if (isApiRequest(req)) return api(req, res)
    next()
  })
}

export default {
  plugins: [
    {
      name: 'blitzbreak-api',
      configureServer: attachApi,
      configurePreviewServer: attachApi,
    },
  ],
}
