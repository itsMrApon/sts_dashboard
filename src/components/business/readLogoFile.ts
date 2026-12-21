import { LOGO_MAX_CHARS, LOGO_PX, LOGO_SVG_MAX_BYTES } from '@/lib/business/logo'

export const LOGO_ACCEPT = 'image/svg+xml,image/png,image/jpeg,image/webp'

function asDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read that file.'))
    reader.readAsDataURL(file)
  })
}

/**
 * A picked logo as a data: URL ready to save. SVG is kept as it is (up to 40 KB); a PNG, JPG or
 * WebP is shrunk to 256px on its long side, keeping transparency. Throws a message to show.
 */
export async function readLogoFile(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    if (file.size > LOGO_SVG_MAX_BYTES) throw new Error('That SVG is over 40 KB. Export a simpler one.')
    const url = await asDataUrl(file)
    // Some browsers write the type with a charset; keep the one form the server accepts.
    return url.replace(/^data:image\/svg\+xml;[^,]*base64,/, 'data:image/svg+xml;base64,')
  }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Upload an SVG, PNG, JPG or WebP logo.')
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Could not open that image.')
  })
  try {
    const scale = Math.min(1, LOGO_PX / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    // WebP keeps transparency and is small; a browser that cannot write it returns PNG.
    let url = canvas.toDataURL('image/webp', 0.9)
    if (url.length > LOGO_MAX_CHARS) url = canvas.toDataURL('image/webp', 0.7)
    if (url.length > LOGO_MAX_CHARS) throw new Error('That image is too detailed. Try a simpler logo.')
    return url
  } finally {
    bitmap.close()
  }
}
