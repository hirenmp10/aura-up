import { parseReport } from './report'
async function scan(canvas: HTMLCanvasElement) {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: '/ocr/worker.js',
    corePath: '/ocr/core.wasm.js',
    langPath: '/ocr',
    workerBlobURL: false,
    cacheMethod: 'none',
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    return (await worker.recognize(canvas)).data.text
  } finally {
    await worker.terminate()
  }
}
export async function readFile(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error('Use a file under 10 MB.')
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  if (file.type === 'application/pdf') {
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
    pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
    const task = pdf.getDocument({
      data: await file.arrayBuffer(),
      isEvalSupported: false,
      enableXfa: false,
      maxImageSize: 16000000,
      useWasm: false,
      disableFontFace: true,
    })
    try {
      const doc = await task.promise
      if (doc.numPages > 5) throw Error('Use up to five pages.')
      let text = '',
        ocr = false
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        const layer = await page.getTextContent()
        let body = '',
          y: number | undefined
        for (const item of layer.items)
          if ('str' in item) {
            if (y !== undefined && Math.abs(item.transform[5] - y) > 3) body += '\n'
            y = item.transform[5]
            body += item.str + (item.hasEOL ? '\n' : ' ')
          }
        const known = parseReport(body, 'PDF')
        if (
          !known.originals.length ||
          (await page.getOperatorList()).fnArray.some(
            (op) => op === pdf.OPS.paintImageXObject || op === pdf.OPS.paintInlineImageXObject,
          )
        ) {
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: Math.min(3, 2000 / Math.max(base.width, base.height)) })
          canvas.width = viewport.width
          canvas.height = viewport.height
          await page.render({ canvas, viewport }).promise
          const extra = await scan(canvas)
          body +=
            '\n' +
            extra
              .split('\n')
              .filter((line) => !body.includes(line.trim()))
              .join('\n')
          ocr = true
        }
        text += body + '\n'
        page.cleanup()
      }
      return parseReport(text, ocr ? 'OCR' : 'PDF')
    } finally {
      await task.destroy()
    }
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw Error('Unsupported file')
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(2, 2000 / Math.max(image.width, image.height))
    canvas.width = image.width * scale
    canvas.height = image.height * scale
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return parseReport(await scan(canvas), 'OCR')
  } finally {
    image.close()
  }
}
