// Migrated declarations: original text and comments preserved.
import { $activeJobs } from "../../shared/api/state.js";
import { GlyphSpinner, cn, useValue } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


/** Statusbar: nothing while idle (an idle word means nothing), a live count only while Shoot work runs.
 *  Type and colour are the Hermes status bar's own (0.6875rem, --ui-text-secondary while live). */
function FilmSuiteStatusItem() {
  const active = useValue($activeJobs)
  if (!active) return null

  return jsxs('span', {
    className: cn('flex h-full items-center gap-1 px-1.5 text-[0.6875rem] text-(--ui-text-secondary)'),
    children: [
      jsx(GlyphSpinner, { ariaLabel: 'Video running', className: 'text-[0.6875rem]' }),
      `Video · ${active}`
    ]
  })
}

export { FilmSuiteStatusItem };
