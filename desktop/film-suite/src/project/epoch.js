// Migrated declarations: original text and comments preserved.



let contextEpoch = 0
const nextContextEpoch = () => {
  contextEpoch += 1
  return contextEpoch
}

export { contextEpoch, nextContextEpoch };
