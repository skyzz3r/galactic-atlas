/** Unpacks one picture away from the page: turning a large one over takes a tenth of a second there. */
onmessage = async ({ data }: MessageEvent<Blob>) => {
  const b = await createImageBitmap(data, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => null)
  postMessage(b, { transfer: b ? [b] : [] })
}
