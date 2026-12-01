/** Ảnh chụp điện thoại thường 3–6 MB: thu nhỏ cạnh dài về 1600 px và nén JPEG cho vừa giới hạn 3 MB. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvasToJpeg(canvas)
}

export const canvasToJpeg = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Không đọc được ảnh này. Hãy chọn ảnh khác.'))), 'image/jpeg', 0.85),
  )

/** Đổi đuôi tên file sang .jpg sau khi nén. */
export const jpgName = (name: string) => name.replace(/\.[^.]+$/, '') + '.jpg'
