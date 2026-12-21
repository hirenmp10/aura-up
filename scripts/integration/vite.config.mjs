import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mergeConfig, normalizePath } from 'vite'
import app from '../../vite.config.ts'

// Stage 7 needs the database to be the only source for this exercise. Filter
// the module in the disposable build without writing to the generated index.
const indexPath = fileURLToPath(new URL('../../src/data/mediaIndex.json', import.meta.url))

// Vite's module id and this file's path can name the same file differently:
// Windows short 8.3 names (C:\Users\RUNNER~1\...), drive-letter case, symlinks.
// Compare fully resolved paths, ignoring case on Windows.
const canonical = (path) => {
  let resolved = path
  try { resolved = realpathSync.native(path) } catch { /* not a real file: compare as given */ }
  const normal = normalizePath(resolved)
  return process.platform === 'win32' ? normal.toLowerCase() : normal
}
const target = canonical(indexPath)

export default mergeConfig(app, {
  plugins: [{
    name: 'stage-7-database-squat',
    enforce: 'pre',
    load(id) {
      const file = id.split('?')[0]
      if (!file.endsWith('mediaIndex.json') || canonical(file) !== target) return
      const index = JSON.parse(readFileSync(indexPath, 'utf8'))
      delete index['bw-squat']
      return JSON.stringify(index)
    },
  }],
})
