const A4 = { width: 842, height: 595 } // landscape, in points
const MARGIN = 36

/** One A4 page with a JPEG on it, as large as fits. Its text is part of the picture, so names in any script work. */
export function toPdf(jpeg: Blob, width: number, height: number): Blob {
  const scale = Math.min((A4.width - 2 * MARGIN) / width, (A4.height - 2 * MARGIN) / height)
  const [w, h] = [width * scale, height * scale]
  const place = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((A4.width - w) / 2).toFixed(2)} ${(A4.height - MARGIN - h).toFixed(2)} cm /Chart Do Q`
  const objects: BlobPart[][] = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /XObject << /Chart 5 0 R >> >> /Contents 4 0 R >>`],
    [`<< /Length ${place.length} >>\nstream\n${place}\nendstream`],
    [
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,
      jpeg,
      '\nendstream',
    ],
  ]
  // The table at the end says at which byte each object starts.
  let file = new Blob(['%PDF-1.4\n'])
  const starts: number[] = []
  objects.forEach((content, i) => {
    starts.push(file.size)
    file = new Blob([file, `${i + 1} 0 obj\n`, ...content, '\nendobj\n'])
  })
  const entries = starts.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')
  const count = objects.length + 1
  return new Blob(
    [file, `xref\n0 ${count}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${file.size}\n%%EOF\n`],
    { type: 'application/pdf' },
  )
}
