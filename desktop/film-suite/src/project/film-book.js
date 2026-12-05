// Migrated declarations: original text and comments preserved.
import { $filmBooks } from "../shared/api/state.js";
import { storageGet, storageSet } from "../shared/api/storage.js";
import { FILM_ADD_KEY, filmBook } from "./film-add/film-add-key.js";

// Read once per load (never set during a render); $filmBooks only signals changes.
let filmBooksCache = null
function filmBooks() {
  if (!filmBooksCache) {
    const saved = storageGet(FILM_ADD_KEY, {})
    filmBooksCache = saved && typeof saved === 'object' ? saved : {}
  }
  return filmBooksCache
}
function filmBookWrite(projectId, change) {
  const next = { ...filmBooks(), [projectId]: change(filmBook(projectId)) }
  filmBooksCache = next
  $filmBooks.set(next)
  storageSet(FILM_ADD_KEY, next)
}

export { filmBookWrite, filmBooks, filmBooksCache };
