import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFile, readdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const ocrSampleImage: Plugin = {
	name: 'nomi-ocr-sample-image',
	configureServer(server) {
		server.middlewares.use('/__ocr_sample.jpg', async (_request, response, next) => {
			try {
				const image = await readFile(resolve(import.meta.dirname, '..', 'images.jpg'))
				response.statusCode = 200
				response.setHeader('Content-Type', 'image/jpeg')
				response.setHeader('Cache-Control', 'no-store')
				response.end(image)
			} catch {
				next()
			}
		})
	},
}

const paddleOcrWasm: Plugin = {
	name: 'nomi-paddleocr-wasm',
	async generateBundle() {
		const paddleEntry = fileURLToPath(import.meta.resolve('@paddleocr/paddleocr-js'))
		const paddleOrtDist = resolve(dirname(paddleEntry), '..', '..', '..', 'onnxruntime-web', 'dist')
		for (const name of await readdir(paddleOrtDist)) {
			if (!/^ort-wasm-simd-threaded\.(?:wasm|mjs)$/.test(name)) continue
			this.emitFile({ type: 'asset', fileName: `__paddle_ort/${name}`, source: await readFile(resolve(paddleOrtDist, name)) })
		}
	},
	configureServer(server) {
		const paddleEntry = fileURLToPath(import.meta.resolve('@paddleocr/paddleocr-js'))
		const paddleOrtDist = resolve(dirname(paddleEntry), '..', '..', '..', 'onnxruntime-web', 'dist')
		server.middlewares.use('/__paddle_ort/', async (request, response, next) => {
			try {
				const name = request.url?.split('?')[0].replace(/^\/+/, '') ?? ''
				if (!name || name.includes('/') || name.includes('..')) return next()
				const wasm = await readFile(resolve(paddleOrtDist, name))
				response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
				response.end(wasm)
			} catch {
				next()
			}
		})
	},
}

export default defineConfig({
	plugins: [react(), tailwindcss(), ocrSampleImage, paddleOcrWasm],
	clearScreen: false,
	build: { sourcemap: false },
	server: {
		port: 5173,
		strictPort: true,
		proxy: {
			'/api': {
				target: 'http://127.0.0.1:8000',
				changeOrigin: true,
			},
		},
	},
})
