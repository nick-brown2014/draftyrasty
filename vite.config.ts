import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import type { Handler } from './server/http.js'

const endpoints = new Set(['/api/admin', '/api/archive', '/api/posts', '/api/proposals'])

export default defineConfig({
  plugins: [{
    name: 'local-league-api',
    configureServer(server) {
      if (existsSync('.env.local')) process.loadEnvFile('.env.local')
      server.middlewares.use(async (request, response, next) => {
        const { pathname } = new URL(request.url ?? '', 'http://localhost')
        if (!endpoints.has(pathname)) return next()
        try {
          const { default: handler } = await server.ssrLoadModule(`${pathname}.ts`) as { default: Handler }
          await handler(request, response)
        } catch (error) {
          next(error)
        }
      })
    },
  }],
})
