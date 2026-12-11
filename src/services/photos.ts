/**
 * Progress photos stay in this browser's IndexedDB, separated by owner. They are never
 * synced, uploaded, exported with other data or sent to any AI service, and nothing analyses them.
 */
export interface Photo { id: string; owner: string; date: string; blob: Blob }

export interface PhotoBackend {
  all: () => Promise<Photo[]>
  put: (p: Photo) => Promise<void>
  remove: (id: string) => Promise<void>
}

const MAX_BYTES = 10 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fitnessapp-photos', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('photos', mode)
    const request = work(tx.objectStore('photos'))
    tx.oncomplete = () => { db.close(); resolve(request.result as T) }
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

const browser: PhotoBackend = {
  all: () => run<Photo[]>('readonly', (s) => s.getAll()),
  put: (p) => run('readwrite', (s) => s.put(p)),
  remove: (id) => run('readwrite', (s) => s.delete(id)),
}

/** Redraws the picture, which drops location and camera details stored inside the file. */
export async function stripMetadata(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.85))
}

export function photoStore(backend: PhotoBackend = browser, prepare = stripMetadata) {
  const list = async (owner: string) => (await backend.all()).filter((p) => p.owner === owner).sort((a, b) => b.date.localeCompare(a.date))
  return {
    list,
    async add(owner: string, file: Blob, date: string, consent: boolean) {
      if (!consent) throw new Error('Allow photo storage first.')
      if (!TYPES.includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.')
      if (file.size > MAX_BYTES) throw new Error('That photo is over 10 MB.')
      const blob = await prepare(file).catch(() => { throw new Error('That file couldn’t be read as a photo.') })
      await backend.put({ id: `${owner}:${date}:${Date.now().toString(36)}`, owner, date, blob })
    },
    async remove(owner: string, id: string) {
      if ((await list(owner)).some((p) => p.id === id)) await backend.remove(id)
    },
    async removeAll(owner: string) {
      for (const p of await list(owner)) await backend.remove(p.id)
    },
  }
}

export const photos = photoStore()

/** For account removal, where a browser without IndexedDB must not block the rest. */
export const forgetPhotos = (owner: string) => (typeof indexedDB === 'undefined' ? Promise.resolve() : photos.removeAll(owner).catch(() => {}))
