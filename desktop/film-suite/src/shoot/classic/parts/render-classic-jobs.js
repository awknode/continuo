// Stage F3a: renderClassicJobs; preserve call position and hook order.
import { generationDestinationLabel } from "../../../catalog/targets/derive-provider-target.js";
import { isActive } from "../../../shared/api/jobs/normalize-status.js";
import { GroupLabel } from "../../../shared/ui/primitives/slider.js";
import { MAX_AUTO_POLL_MS, MODES } from "../../../shared/util/constants.js";
import { JobCard, PendingRow, QueuedCard } from "../../cards/pending-row.js";
import { Button, EmptyState, GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

export function renderClassicJobs(ctx) {
return jsxs('div', {
        className: cn('flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3', ctx.tab !== 'jobs' && 'hidden'),
        children: [
          jsx(GroupLabel, {
            label: 'Jobs',
            action: jsx(Button, {
              type: 'button',
              variant: 'text',
              size: 'micro',
              disabled: ctx.backfilling || !ctx.jobs.length,
              onClick: ctx.backfillRecipes,
              children: ctx.backfilling ? 'Backfilling…' : 'Backfill recipes'
            })
          }),

          ctx.heldQueue.length
            ? jsxs('div', {
                className: cn('flex flex-col gap-1', (ctx.outgoing || ctx.pending.length) && 'mt-2'),
                children: [
                  jsx(GroupLabel, {
                    label: `Held for review · ${ctx.heldQueue.length}`,
                    action: jsx(Button, {
                      type: 'button',
                      variant: 'text',
                      size: 'micro',
                      onClick: () => ctx.discardHeld(),
                      children: 'Discard held'
                    })
                  }),
                  jsx('p', {
                    className: 'text-[0.6875rem] leading-snug text-(--ui-text-quaternary)',
                    children:
                      'Submissions from before this console upgrade are held so they cannot auto-drain. Review each and resume or discard it.'
                  }),
                  jsx('div', {
                    className: 'flex flex-col',
                    children: ctx.heldQueue.map((entry, index) => {
                      // The hold ends once every pre-upgrade item has been
                      // explicitly reviewed (resumed or discarded), so new
                      // submissions can drain normally again.
                      const dropHeld = ctx.discardHeld
                      return jsxs('div', {
                        className: 'flex flex-col',
                        children: [
                          jsx(
                            QueuedCard,
                            {
                              entry,
                              first: index === 0,
                              held: true,
                              waitMs: 0,
                              onDrop: dropHeld
                            },
                            entry.key
                          ),
                          jsxs('div', {
                            className: 'flex items-center gap-1 px-2 pb-1',
                            children: [
                              jsx(Button, {
                                type: 'button',
                                variant: 'ghost',
                                size: 'micro',
                                onClick: () => ctx.resumeHeld(entry.key),
                                children: 'Resume'
                              }),
                              jsx(Button, {
                                type: 'button',
                                variant: 'text',
                                size: 'micro',
                                onClick: () => dropHeld(entry.key),
                                children: 'Discard'
                              })
                            ]
                          })
                        ]
                      })
                    })
                  })
                ]
              })
            : null,

          ctx.outgoing
            ? jsx(PendingRow, {
                entry: ctx.outgoing,
                glyph: jsx(GlyphSpinner, {
                  ariaLabel: 'Submitting',
                  className: 'text-[0.6875rem] text-(--ui-accent)'
                }),
                badge: 'Submitting',
                badgeVariant: 'default',
                meta: [MODES[ctx.outgoing.mode] ? MODES[ctx.outgoing.mode].label : '', `Uploading to ${generationDestinationLabel(ctx.outgoing)}`]
                  .filter(Boolean)
                  .join(' · ')
              })
            : null,

          ctx.pending.length
            ? jsxs('div', {
                className: cn('flex flex-col gap-1', ctx.outgoing && 'mt-2'),
                children: [
                  jsx(GroupLabel, {
                    label: `Waiting · ${ctx.pending.length}`, // p13-vid GEM-058
                    action: jsx(Button, {
                      type: 'button',
                      variant: 'text',
                      size: 'micro',
                      onClick: () => ctx.setPending([]),
                      children: 'Clear queue'
                    })
                  }),
                  jsx('p', {
                    className: 'text-[0.6875rem] leading-snug text-(--ui-text-quaternary)',
                    children: ctx.heldByRun
                      ? `${ctx.selectedTarget?.display_label || ctx.selectedTarget?.label || 'The model'} renders one clip at a time. These go out in order, on their own.`
                      : `${ctx.selectedTarget?.display_label || ctx.selectedTarget?.label || 'The model'} accepts one submission per minute. These go out in order, on their own.`
                  }),
                  jsx('div', {
                    className: 'flex flex-col',
                    children: ctx.pending.map((entry, index) =>
                      jsx(
                        QueuedCard,
                        {
                          entry,
                          first: index === 0,
                          held: ctx.heldByRun,
                          waitMs: ctx.nextSlotMs,
                          onDrop: key => ctx.setPending(current => current.filter(item => item.key !== key))
                        },
                        entry.key
                      )
                    )
                  })
                ]
              })
            : null,

          // No heading and no Refresh: every running job polls itself, so a
          // manual button only ever repeated work the pane had already done.
          // It survives on the single card whose auto-polling has expired.
          ctx.activeJobs.length
            ? jsx('div', {
                className: cn('flex flex-col', (ctx.pending.length || ctx.outgoing) && 'mt-1'),
                children: ctx.activeJobs.map(job =>
                  jsx(
                    JobCard,
                    {
                      job,
                      now: ctx.now,
                      onEdit: ctx.editInCreate,
                      onCheck: ctx.pollJob,
                      onCancel: ctx.cancelJob,
                      busy: ctx.pollingIds.includes(job.id),
                      cancelling: ctx.cancellingIds.includes(job.id),
                      stale: ctx.now - (job.startedAt || ctx.now) > MAX_AUTO_POLL_MS
                    },
                    job.id
                  )
                )
              })
            : null,

          !ctx.jobs.length && !ctx.pending.length && !ctx.outgoing
            ? jsx(EmptyState, {
                className: 'min-h-32',
                title: 'Nothing running', // p13-vid GEM-058
                description: 'Submit a prompt and the job lands here. Running jobs survive a reload.'
              })
            : null,

          ctx.doneJobs.length
            ? jsxs('div', {
                className: cn(
                  'flex flex-col gap-1',
                  ctx.activeJobs.length && 'mt-2 border-t border-(--fw-line) pt-3'
                ),
                children: [
                  jsx(GroupLabel, {
                    label: 'Finished',
                    action: jsx(Button, {
                      type: 'button',
                      variant: 'text',
                      size: 'micro',
                      onClick: () => ctx.setJobs(current => current.filter(isActive)),
                      children: 'Clear'
                    })
                  }),
                  jsx('div', {
                    className: 'flex flex-col',
                    children: ctx.doneJobs.map(job => jsx(JobCard, { job, now: ctx.now, onEdit: ctx.editInCreate }, job.id))
                  })
                ]
              })
            : null
        ]
      });
}
