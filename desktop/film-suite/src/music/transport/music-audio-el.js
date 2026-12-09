// The timeline's one <audio> element, for a voice that follows its clock (Effects plays its render in time with the
// transport while this element is muted). Set by the timeline while it is mounted; null otherwise.
const musicAudio = { current: null }

export { musicAudio }
