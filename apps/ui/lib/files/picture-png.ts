// A browser puts no other image format than PNG on the clipboard. Read through an <img>, which takes
// everything the chat shows, vectors included; an animation gives its first frame.
export async function pictureAsPng(src: string): Promise<Blob> {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas to draw the picture on')
    context.drawImage(image, 0, 0)
    // Not `toBlob`: Chrome encodes it when the page is idle, which took 6 s on a page that animates.
    const encoded = canvas.toDataURL('image/png')
    // What a canvas past the browser's size limit answers.
    if (encoded === 'data:,') throw new Error('The picture could not be drawn as a PNG')
    return (await fetch(encoded)).blob()
}
