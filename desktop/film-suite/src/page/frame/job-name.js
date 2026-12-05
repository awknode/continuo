// Lane p7-jobs (PRJ-016): one job, one name. The bar's running job (the status pill) and the running Media tile name a
// job the way its Jobs row does (lane p6-name, GEM-068): the result file name, cut in the middle (the start shrinks, the
// take/date/extension end stays whole), the prompt as its tooltip. A job without a result name (old jobs) keeps its label.
import { jsx, jsxs } from "react/jsx-runtime";

const JOB_NAME_TAIL = 24

function JobName({ job, label, testid }) {
  const name = job && job.resultName
  if (!name) return label
  const cut = Math.max(0, name.length - JOB_NAME_TAIL)
  return jsxs('span', { className: 'fw-jobname', 'data-testid': testid, 'data-name': name, title: `${name} · ${label}`, children: [
    jsx('span', { className: 'fw-jobname-a', children: name.slice(0, cut) }, 'a'),
    // Where even the end is wider than the space (a small Media tile) it is cut from the left, so its last
    // characters (take, date, extension) stay visible: an rtl box around an ltr isolate.
    jsx('span', { className: 'fw-jobname-b', dir: 'rtl', children: jsx('bdi', { dir: 'ltr', children: name.slice(cut) }) }, 'b')
  ] })
}

const jobTooltip = (job, label) => (job && job.resultName ? `${job.resultName} · ${label}` : label)

// The start gives way first (shrink 1000 against 1; a factor sum below 1 would only shrink by that fraction).
const JOB_NAME_CSS = `
.fw-jobname{display:inline-flex;min-width:0;max-width:100%;overflow:hidden;white-space:nowrap}
.fw-jobname-a{flex:0 1000 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fw-jobname-b{flex:0 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
`

export { JOB_NAME_CSS, JobName, jobTooltip };
