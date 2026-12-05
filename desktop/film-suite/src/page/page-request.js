// One page request (lane w6-link item 2): page code asks the frame for a page with this atom instead of
// clicking the frame bar. { page, payload, n }: page is a frame page id (script, image, shoot, music,
// timeline, deliver) or 'media' (the library; payload.id selects that item). The frame applies it with its
// ONE page handler (the same as the bar, the keys and the agent's open_page) and clears it.
import { atom } from "@hermes/plugin-sdk";

const $pageRequest = atom(null)
let seq = 0

/** Ask the frame for a page; payload is page-specific ({ id } for media). */
function requestPage(page, payload = null) {
  seq += 1
  $pageRequest.set({ page: String(page || ''), payload: payload && typeof payload === 'object' ? payload : null, n: seq })
  return true
}

export { $pageRequest, requestPage };
