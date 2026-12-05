// Linked sound follows its picture: twin of split_linked / sync_sound in
// backend/film-suite/dashboard/timeline/ops_audio.py. A take's own sound on A1-A3 carries
// `link: {clip, offset_frames}`; after every verb it keeps the picture clip's start, length,
// source in, source rate and source; a split picture splits it; a deleted picture removes it.

import { fail } from './timeline-schema.js'
import { audioTracks, clone, moving, newId, sortOverlay } from './timeline-lookup.js'

const linkedTo = (item, id) => item.link !== undefined && item.link !== null && item.link.clip === id

// A picture cut in two: each sound linked to it is cut too (the right part links the right picture).
export function splitLinked(state, timeline, leftId, rightId, reserved) {
  for (const track of audioTracks(timeline)) {
    for (const item of [...track.items]) {
      if (!linkedTo(item, leftId)) continue
      const right = clone(item)
      right.id = newId(state, 'a', reserved)
      reserved.add(right.id)
      right.link.clip = rightId
      right.fade_in_frames = 0; item.fade_out_frames = 0
      track.items.splice(track.items.indexOf(item) + 1, 0, right)
    }
  }
}

export function syncSound(timeline, clips, edges) {
  for (const track of audioTracks(timeline)) {
    const kept = []
    for (const item of track.items) {
      const link = item.link
      if (link !== undefined && link !== null) {
        const picture = clips.get(link.clip)
        if (picture === undefined) continue // the picture is gone: its own sound goes with it
        if (!moving(picture) || !picture.media_info.has_audio) item.link = null
        else {
          if (item.source.ref !== picture.source.ref) { item.media_info = { frames: picture.media_info.frames, sample_rate: null, channels: null }; delete item.volume_keys } // keys sit in the old sound's frames
          else item.media_info.frames = picture.media_info.frames
          item.source = { kind: picture.source.kind, ref: picture.source.ref }
          item.source_rate = clone(picture.source_rate)
          item.source_in_frame = picture.source_in_frame
          item.duration_frames = picture.duration_frames
          item.record_start_frame = edges.get(picture.id)[0] + link.offset_frames
          if (item.record_start_frame < 0) fail('out_of_range', `${item.id} would start before frame 0`)
        }
      }
      // A trim, roll or split may leave fades longer than the clip: they shrink with it.
      item.fade_in_frames = Math.min(item.fade_in_frames, item.duration_frames)
      item.fade_out_frames = Math.min(item.fade_out_frames, item.duration_frames - item.fade_in_frames)
      kept.push(item)
    }
    track.items = kept
    sortOverlay(track)
  }
}
