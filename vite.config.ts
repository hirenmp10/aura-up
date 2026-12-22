import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { checkPublished } from './scripts/media-lib.mjs'

function localOCR(): Plugin {
  const assets = new Map([
    ['ocr/worker.js','tesseract.js/dist/worker.min.js'],
    ['ocr/core.wasm.js','tesseract.js-core/tesseract-core-lstm.wasm.js'],
    ['ocr/eng.traineddata.gz','@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ])
  const read = (path:string) => readFileSync(new URL('./node_modules/'+path, import.meta.url))
  return {
    name:'local-ocr',
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        const path=assets.get(req.url?.slice(1) ?? '')
        if(!path) return next()
        res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'application/octet-stream')
        res.end(read(path))
      })
    },
    generateBundle(){
      for(const [fileName,path] of assets)this.emitFile({type:'asset',fileName,source:read(path)})
    },
  }
}

function exerciseMedia(): Plugin {
  return {
    name: 'exercise-media',
    apply: 'build',
    buildStart() {
      const problems = checkPublished(fileURLToPath(new URL('./public/media/exercises/', import.meta.url)))
      if (problems.length) this.error(problems.join('\n'))
    },
  }
}

/** Writes sw.js with the list of files that make up this build. */
function serviceWorker(): Plugin {
  const statics = ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png']
  return {
    name: 'fitnessapp-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      // The camera files are large and cached on first use; .woff copies are only for very old browsers.
      const built = Object.keys(bundle).filter((f) => !/vision_wasm|\.woff$|\.map$/.test(f)).map((f) => `/${f}`)
      const shell = [...new Set(['/index.html', ...built, ...statics])].sort()
      const template = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
      const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
      const version = createHash('sha256').update(shell.join() + template + html).digest('hex').slice(0, 12)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: template.replace("'__VERSION__'", `'${version}'`).replace('const SHELL = __SHELL__', `const SHELL = ${JSON.stringify(shell)}`) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), exerciseMedia(), localOCR(), serviceWorker()],
  server: {
    port: 5173,
    // Vite replaces its default deny list when this option is supplied.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/.media-candidates/**'] },
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change far less often than app code, so they are cached separately.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'motion', test: /node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/ },
          ],
        },
      },
    },
  },
})
