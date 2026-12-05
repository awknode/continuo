// Compatibility presentation is catalog DATA owned by the backend, not model
// names or identity-based decisions in the renderer. Old image specs carry
// only a preset, so labels/defaults remain available before a backend restart.
import legacyImageCatalog from "../../../../backend/film-suite/dashboard/image_builder/legacy-presentation.v1.json";
const IMAGE_PRESENTATION = legacyImageCatalog
const IMAGE_MODEL_FALLBACK = { family: legacyImageCatalog.family, ...legacyImageCatalog.presets }
const imageProfileLabel = profile => `${legacyImageCatalog.family.label} ${(legacyImageCatalog.presets[profile] || legacyImageCatalog.presets.turbo).label}`
export { IMAGE_PRESENTATION, IMAGE_MODEL_FALLBACK, imageProfileLabel };
