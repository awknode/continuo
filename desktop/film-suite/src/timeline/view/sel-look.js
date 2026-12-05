// Wave 12 optics (section 9, maintainer decision): the ONE selection look of Video, Cut and Deliver =
// Hermes SegmentedControl / Tabs active (bg-background + shadow-sm), never the accent. The tokens
// --fw-sel-bg / --fw-sel-shadow belong to lane o-shared (workstation.js); the fallbacks are the resolved
// Hermes values (apps/desktop/src/styles.css --shadow-sm, components/ui/segmented-control.tsx).
const SEL_BG = 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'
const SEL_SHADOW = 'var(--fw-sel-shadow,0 0 0 0.0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 0.125rem 0.5rem color-mix(in srgb,#000 4%,transparent))'
// Active = background + shadow, text primary, weight and border unchanged.
const SEL = `background:${SEL_BG};box-shadow:${SEL_SHADOW};border-color:transparent;color:var(--ui-text-primary)`
// Hermes TextTab (components/ui/text-tab.tsx): active text primary + underline in currentColor at 25 %.
// w12-look2 (owner decision 2): Hermes TextTab = text primary + a 2 px underline in currentColor at 40 % (the shared
// --fw-tab-line), drawn as an inset box-shadow so it sits on the tab's bottom edge like .fw-tab.
const TEXT_TAB_ON = 'color:var(--ui-text-primary);text-decoration:none;box-shadow:inset 0 -2px 0 var(--fw-tab-line,color-mix(in srgb,currentColor 40%,transparent))'
export { SEL, SEL_BG, SEL_SHADOW, TEXT_TAB_ON }
