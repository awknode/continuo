// The Image canvas's Compare (two-up / wipe) and Survey (N-up): one entry for
// the module. Both live in the module's `compare` state, so the results grid,
// canvas pan and Full view step aside for either.
import { cmpItemOf } from "./compare-items.js";
import { useImageCompare } from "./use-image-compare.js";
import { SURVEY_MAX, SURVEY_MIN, useImageSurvey } from "./use-image-survey.js";

export function useCompareSurface(ctx) {
  const cmp = useImageCompare(ctx)
  const survey = useImageSurvey(ctx)
  const startSurveyIds = ids => {
    const list = ids.map(id => cmpItemOf(ctx, id)).filter(Boolean)
    if (list.length >= SURVEY_MIN && list.length <= SURVEY_MAX) survey.start(list)
  }
  return {
    view: cmp.view || survey.view,
    bar: cmp.bar,
    key: event => cmp.key(event) || survey.key(event),
    compareOpen: cmp.open,
    surveyOpen: survey.open,
    surveyCount: survey.open ? ctx.compare.items.length : 0,
    startSurveyIds,
    closeSurvey: survey.close,
    bridge: { compare: cmp.bridge, survey: survey.bridge }
  }
}

export { SURVEY_MAX, SURVEY_MIN };
