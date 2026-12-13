'use client'

import { useState } from 'react'
import { Play } from 'lucide-react'
import type { FeatureVideo } from '@/lib/gallery'

// Shows YouTube's thumbnail with a play button; the real player (and YouTube's scripts) only load once
// someone presses play. Faster page loads, and no YouTube cookies for people who never watch.
export function FeatureVideoPlayer({ video }: { video: FeatureVideo }) {
  const [playing, setPlaying] = useState(false)
  return (
    <div className="relative aspect-video overflow-hidden rounded-xl border bg-black">
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&rel=0`}
          title={video.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="absolute inset-0 size-full"
        />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} className="group absolute inset-0 size-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- remote YouTube thumbnail */}
          <img src={`https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`} alt="" className="absolute inset-0 size-full object-cover opacity-80 transition-opacity group-hover:opacity-100" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform group-hover:scale-110">
              <Play className="size-7 translate-x-0.5" fill="currentColor" />
            </span>
          </span>
          <span className="sr-only">Play video: {video.title}</span>
        </button>
      )}
    </div>
  )
}
