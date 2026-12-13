import type { Metadata } from 'next'
import Image from 'next/image'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { GALLERY_PHOTOS, liveFeatureVideo, INSTAGRAM_HANDLE, INSTAGRAM_URL } from '@/lib/gallery'
import { FeatureVideoPlayer } from './feature-video'
import { externalProps } from '@/lib/links'

export const metadata: Metadata = {
  title: 'Gallery',
  description: 'Photos from BlockBusters Trivia competitions in the Toronto community.',
}

// Rebuilt at most hourly, so a scheduled feature video appears on time without a deploy.
export const revalidate = 3600

export default function GalleryPage() {
  const video = liveFeatureVideo()
  return (
    <>
      <PageHeader eyebrow="Gallery" title="Moments from the board" lead="Teams, finals and everything in between. For more, follow us on Instagram." />
      <div className="mx-auto max-w-6xl space-y-10 px-4 py-12">
        {video && (
          <section aria-labelledby="video-heading" className="mx-auto max-w-4xl space-y-3">
            <h2 id="video-heading" className="font-brand text-2xl">{video.title}</h2>
            <FeatureVideoPlayer video={video} />
          </section>
        )}
        {GALLERY_PHOTOS.length ? (
          // CSS columns give a masonry layout, so portrait and landscape photos sit together without cropping.
          <ul className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {GALLERY_PHOTOS.map((p, i) => (
              <li key={p.src} className="mb-4 break-inside-avoid">
                <figure className="overflow-hidden rounded-xl border bg-card">
                  <Image
                    src={p.src}
                    alt={p.alt}
                    width={p.width}
                    height={p.height}
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    priority={i < 3}
                    className="h-auto w-full"
                  />
                  {p.caption && <figcaption className="px-4 py-3 text-sm text-muted-foreground">{p.caption}</figcaption>}
                </figure>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">Photos are on their way. In the meantime, see our latest on Instagram.</p>
        )}
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center">
          <h2 className="font-brand text-2xl">Follow along on Instagram</h2>
          <p className="text-muted-foreground">Game-day highlights, results and announcements at {INSTAGRAM_HANDLE}.</p>
          <Button asChild size="lg"><a href={INSTAGRAM_URL} {...externalProps}>Follow {INSTAGRAM_HANDLE}</a></Button>
        </div>
      </div>
    </>
  )
}
