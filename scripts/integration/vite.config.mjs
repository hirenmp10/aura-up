import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mergeConfig, normalizePath } from 'vite'
import app from '../../vite.config.ts'

// Stage 7 needs the database to be the only source for this exercise. Filter
// the module in the disposable build without writing to the generated index.
const indexPath = fileURLToPath(new URL('../../src/data/mediaIndex.json', import.meta.url))
export default mergeConfig(app, {
  plugins: [{
    name: 'stage-7-database-squat',
    enforce: 'pre',
    load(id) {
      if (id !== normalizePath(indexPath)) return
      const index = JSON.parse(readFileSync(indexPath, 'utf8'))
      delete index['bw-squat']
      return JSON.stringify(index)
    },
  }],
})
