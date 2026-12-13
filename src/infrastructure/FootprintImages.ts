import { invoke } from '@tauri-apps/api/core'

const MAX_INPUT = 12 * 1024 * 1024
export async function compressImage(file: Blob, side = 1600): Promise<Blob> {
  if (
    file.size > MAX_INPUT ||
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)
  )
    throw new Error('请选择 12 MiB 以内的 PNG、JPEG、WebP 或 GIF 图片')
  const source = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = source
    await image.decode()
    if (image.naturalWidth * image.naturalHeight > 60_000_000) throw new Error('图片尺寸过大')
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法处理图片')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('无法转换图片'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(source)
  }
}
export async function saveImage(root: string, file: Blob) {
  const thumbnail = await compressImage(file, 360)
  const save = async (blob: Blob) =>
    invoke<string>('save_footprint_image', new Uint8Array(await blob.arrayBuffer()), {
      headers: { 'x-diary-root': new URLSearchParams({ root }).toString() },
    })
  const [large, small] = await Promise.all([save(file), save(thumbnail)])
  return large + ':' + small
}
export function imageBlob(data: ArrayBuffer): Blob {
  const bytes = new Uint8Array(data)
  const type =
    bytes[0] === 0x89
      ? 'image/png'
      : bytes[0] === 0xff
        ? 'image/jpeg'
        : bytes[0] === 0x47
          ? 'image/gif'
          : 'image/webp'
  return new Blob([data], { type })
}
export async function readImage(root: string, reference: string, full = false) {
  const [large, small] = reference.split(':')
  const bytes = await invoke<ArrayBuffer>('read_footprint_image', {
    root,
    id: full ? large : (small ?? large),
  })
  return URL.createObjectURL(imageBlob(bytes))
}
