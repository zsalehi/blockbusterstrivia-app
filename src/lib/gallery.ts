// Photos and video for the gallery page, and the products in the homepage merch section.
// To add a photo: put the file in public/gallery/, then add an entry below.
// width/height are the image's real pixel size, so the page doesn't jump while photos load.
import { STORE_URL } from "./links"

export const INSTAGRAM_URL = "https://www.instagram.com/BlockBustersTC"
export const INSTAGRAM_HANDLE = "@BlockBustersTC"

export type Photo = { src: string; alt: string; caption?: string; width: number; height: number }

// A YouTube video shown at the top of the gallery. Only the video id is stored here: the video stays on YouTube.
// The player loads from youtube-nocookie.com, and only after the visitor presses play.
// availableFrom hides it until that moment (the page re-checks hourly, so no deploy is needed when it goes live).
export type FeatureVideo = { youtubeId: string; title: string; availableFrom?: string }
export const FEATURE_VIDEO: FeatureVideo | null = {
  youtubeId: "qx6EqII2Si4",
  title: "BlockBusters 2026 Recap",
  availableFrom: "2026-12-23T00:00:00-05:00", // midnight, Toronto time
}

// The feature video, or null while there is none or it isn't time to show it yet.
export function liveFeatureVideo(now: Date = new Date()): FeatureVideo | null {
  if (!FEATURE_VIDEO) return null
  if (FEATURE_VIDEO.availableFrom && now < new Date(FEATURE_VIDEO.availableFrom)) return null
  return FEATURE_VIDEO
}

// Newest first. 2026 photos are from the BlockBusters Instagram (March 2026 posts).
export const GALLERY_PHOTOS: Photo[] = [
  { src: "/gallery/2026-team-hoodies.jpg", alt: "A group of men in navy BlockBusters hoodies posing in front of the BlockBusters backdrop", width: 1080, height: 894 },
  { src: "/gallery/2026-ladies-team.jpg", alt: "A group of women in navy BlockBusters hoodies posing in front of the BlockBusters banner", width: 1080, height: 803 },
  { src: "/gallery/2026-game-action.jpg", alt: "Players at the buzzer table during a game", width: 1080, height: 721 },
  { src: "/gallery/2026-poster-signing.jpg", alt: "People signing a large BlockBusters poster with markers", width: 1080, height: 1350 },
  { src: "/gallery/2026-crowd.jpg", alt: "A packed hall watching a BlockBusters game", width: 1080, height: 722 },
  { src: "/gallery/2026-team-huddle.jpg", alt: "A team in matching maroon hoodies huddled together before a game", width: 1080, height: 720 },
  { src: "/gallery/2026-ladies-table.jpg", alt: "A ladies team at the table, focused on the next question", width: 1080, height: 721 },
  { src: "/gallery/2026-laughing.jpg", alt: "Players laughing together between rounds", width: 1080, height: 720 },
  { src: "/gallery/2026-spirit-wear.jpg", alt: "A team in coordinated outfits showing their team spirit", width: 1080, height: 720 },
  { src: "/gallery/2026-boys-table.jpg", alt: "A boys team at the buzzer table", width: 1080, height: 720 },
  { src: "/gallery/2026-handshake.jpg", alt: "Two players shaking hands after a game", width: 1080, height: 721 },
  { src: "/gallery/2026-team-playing.jpg", alt: "A team answering a question at the table", width: 1080, height: 721 },
]

// Products shown in the homepage merch section, each linking to its page in the Square store.
export type MerchProduct = { name: string; src: string; href: string }
export const MERCH_PRODUCTS: MerchProduct[] = [
  { name: "Embroidered hoodie", src: "/merch/embroidered-hoodie.jpg", href: `${STORE_URL}/product/blockbusters-embroidered-unisex-hoodie/AF652ICHYTNLPCA4TBKQLGZD` },
  { name: "Classic tee", src: "/merch/classic-tee.jpg", href: `${STORE_URL}/product/blockbusters-unisex-classic-tee/ESZZ2N7CSVMT7IP63EYSUT24` },
  { name: "Glossy mug", src: "/merch/mug.jpg", href: `${STORE_URL}/product/blockbusters-white-glossy-mug/E5VZG2FHRNUZZ6SFGK74UV3P` },
  { name: "Sticker sheet", src: "/merch/sticker-sheet.jpg", href: `${STORE_URL}/product/blockbusters-sticker-sheet/57GCLZNEDR2445RXHKMCEZLC` },
]
