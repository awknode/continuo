// Entry item 2 (maintainer review): opening a picture never changes the workspace when the
// current one can show it. Edit shows any opened picture on its stage, so Edit stays Edit;
// Generate and Compare keep switching to the result as before.
export const keepEditOnOpen = (current, next) => (current === 'edit' && next === 'result' ? 'edit' : next)
