import { createApi, isApiRequest } from './server.js'

function attachApi(server) {
  const api = createApi()
  server.httpServer?.once('close', api.close)
  server.middlewares.use((req, res, next) => {
    if (isApiRequest(req)) return api(req, res)
    next()
  })
}

export default {
  plugins: [{
    name: 'blitzbreak-api',
    configureServer: attachApi,
    configurePreviewServer: attachApi,
  }],
}
