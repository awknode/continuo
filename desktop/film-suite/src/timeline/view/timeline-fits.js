// The three fits of a picture, in one place (lane w46-d): the cut's Fit (Cut tab, Cut sheet) and a clip's own Fit
// (Clip tab, Frame) use these words; ops/timeline-schema.js FITS holds the ids.
export const FITS = [
  { id: 'fit', label: 'Fit', title: 'Scale the whole picture into the frame (bars)' },
  { id: 'fill', label: 'Fill', title: 'Fill the frame, crop the edges' },
  { id: 'stretch', label: 'Stretch', title: 'Stretch to all four corners' },
]
