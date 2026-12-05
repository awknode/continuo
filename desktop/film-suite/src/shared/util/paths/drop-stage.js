// Leaf for a picture dropped from outside Hermes (no imports beyond the path helpers): which dropped files are
// pictures, and the stager shoot/keyframes/dropped-picture.js registers when it loads. The catalog slots use this
// leaf so they do not import the import/stage chain (that import made a module cycle: catalog words read undefined).
import { droppedFiles } from "./is-url.js";

const PICTURE_TYPE = /^image\/(png|jpeg|webp|tiff)$/
const PICTURE_NAME = /\.(png|jpe?g|webp|tiff?)$/i

/** The dropped files that are pictures Continuo can import. */
const droppedPictures = event => droppedFiles(event).filter(file => PICTURE_TYPE.test(file.type || '') || PICTURE_NAME.test(file.name || ''))

let stager = null
const setDropStager = fn => { stager = typeof fn === 'function' ? fn : null }

/** Import and stage dropped pictures through the registered stager; { paths, labels, error }. */
function stageDropped(files, ownerScope) {
  if (!stager) return Promise.resolve({ paths: [], labels: {}, error: 'Not available in this version' })
  return stager(files, ownerScope)
}

export { droppedPictures, setDropStager, stageDropped };
