// Migrated declarations: original text and comments preserved.
import { atom } from "@hermes/plugin-sdk";


/** Active job count, published for the statusbar item. */
const $activeJobs = atom(0)

// Shoot context store. Declared here beside the other atom() stores (and above
// the provider/identity declarations) so the static slice checks that eval the
// identity block never capture an atom() call outside their scope. The literal
// 'no-project' equals SHOOT_CONTEXT_NO_PROJECT, defined further below.
const $shootContext = atom({ kind: 'no-project', project: null })
// Lease id of the one mounted ShootPane that owns the Shoot workspace.
const $shootOwner = atom(null)
// Job ids the project holds as kept pictures, published by the Film Suite
// Image module after every read/keep so the filmstrip star never lags the
// Keep toggle (the strip's own list refreshes on a slower interval).
const $keptImageJobs = atom({})
// Film Suite Media screen -> Image module: "Use these settings" of a run the
// Media screen shows. The Image module applies it with the same restore
// handler as its own result view, then clears it.
const $imageRestoreRequest = atom(null)
// Filmstrip -> Image module (WP10 A6): { item, n } opens that picture on the canvas.
const $imageOpenRequest = atom(null)
// Bumped after a keep made outside the Image hook (Media screen) so every
// mounted Image surface re-reads its kept pictures.
const $imageContextsStale = atom(0)
// Bumped when the Image module finishes a picture (a run or a Vary cell) so
// the media feed (filmstrip + Media screen) re-reads without waiting a poll.
const $mediaFeedStale = atom(0)
// "Use as opening frame" (Image stage, kept rail, Media detail, lightbox) ->
// Shoot: { path, jobId, label, n }. The page switches to Shoot; the one
// mounted Shoot workbench applies it (mode Opening frame + that file) and
// clears it. The prompt is never written.
const $shootOpeningFrameRequest = atom(null)
// True while the selected Shoot model takes reference pictures: a picture
// handed over from Media goes to References instead of the opening frame.
const $shootTakesReferences = atom(false)
// { roots, addedAt, removed, assets, loading, error } from the Shoot workbench.
const $shootMediaFolders = atom(null)
// Bumped when something outside the page (the status-bar project chip) needs
// the Shoot workbench: the page switches to Shoot so it mounts and takes over.
const $filmSuiteShootRequest = atom(0)
// One name per take (standard C21): the Shoot view numbers its takes ("Take 3")
// and publishes id -> label here, so Jobs, Media, the filmstrip and the large
// view print the same words for the same job.
const $shootTakeLabels = atom({})
// w35-ui GEM-222: the take on the Video stage as Hermes reads it ({ take_id, barely_moves, motion_activity } or null).
const $shootStageTake = atom(null)
const $filmBooks = atom(null)
const $filmFlow = atom({})
const $keptRevisions = atom({ scope: '', byJob: {} })

// The length of ONE video, read when it is selected (POST /media/probe; the
// bounded listing never probes). Once per file per session; a failure stays
// quiet (the length is simply not shown).
const $mediaProbes = atom({})
// P3S-4: Script "+ Frame" -> Image -> "Use in Shoot": the shot the frame was made for
// ({ shot_id, label: 'Script · Scene 1 · Shot 1.1', prompt }). Video takes it with the opening frame
// while Image still makes that shot's frame; set by the Script, read by the Shoot workbench.
const $shotFrameHandOff = atom(null)

export { $shotFrameHandOff, $activeJobs, $filmBooks, $filmFlow, $filmSuiteShootRequest, $imageContextsStale, $imageOpenRequest, $imageRestoreRequest, $keptImageJobs, $keptRevisions, $mediaFeedStale, $mediaProbes, $shootContext, $shootMediaFolders, $shootOpeningFrameRequest, $shootOwner, $shootStageTake, $shootTakeLabels, $shootTakesReferences };
