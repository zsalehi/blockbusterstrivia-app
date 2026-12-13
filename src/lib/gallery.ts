// Photos for the gallery page and the homepage merch section.
// To add a photo: put the file in public/gallery/ (or public/merch/), then add an entry below.
// width/height are the image's real pixel size, so the page doesn't jump while photos load.
export const INSTAGRAM_URL = "https://www.instagram.com/BlockBustersTC"
export const INSTAGRAM_HANDLE = "@BlockBustersTC"

export type Photo = { src: string; alt: string; caption?: string; width: number; height: number }

// Newest first.
export const GALLERY_PHOTOS: Photo[] = []

// Shown beside the merch section on the homepage. Leave null to show the brand panel instead.
export const MERCH_PHOTO: Photo | null = null
