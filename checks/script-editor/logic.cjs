'use strict'
// Logic half of checks/script-editor.cjs (Node, no browser): the pagination twin and the
// Fountain bridge, against the same shared fixtures the Python twin answers.
const fs = require('fs'), path = require('path')

module.exports = async ({ check, want, loadLogic, ROOT, assert }) => {
  if (!want('Pages') && !want('Fountain')) return
  const { pages, fountain } = loadLogic()
  const cases = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/pages/cases.json'), 'utf8'))
  // The backend classifier knows no Shot and no lone cue: both are Action there.
  const backendElements = text => {
    const out = fountain.read(text).map(({ forced, ...e }) => (e.type === 'shot' ? { ...e, type: 'action' } : e))
    return out.map(e => (e.type === 'character' && !out[out.indexOf(e) + 1]?.type?.match(/^(dialogue|parenthetical)$/) && !e.dual ? { ...e, type: 'action' } : e))
  }

  if (want('Pages')) {
    await check(`Pages: wrap answers the ${cases.wrap.length} shared wrap cases exactly`, () => {
      for (const c of cases.wrap) assert.deepEqual(pages.wrap(c.text, c.cpl), c.lines, JSON.stringify(c.text))
    })
    for (const c of cases.cases) {
      await check(`Pages: ${c.name} (same answer as pages.py)`, () => {
        const scenes = c.scenes.map(s => ({ id: s.id, elements: backendElements(s.fountain) }))
        assert.deepEqual(pages.paginate(scenes, pages.metrics(c.metrics || {})), c.expect)
      })
    }
    await check('Pages: US Letter, Courier 12, 54 lines, industry columns (60/40/35/25/20 characters)', () => {
      assert.equal(pages.LINES_PER_PAGE, 54)
      assert.deepEqual([pages.CPL.action, pages.CPL.heading, pages.CPL.character, pages.CPL.dialogue, pages.CPL.parenthetical, pages.CPL.transition], [60, 60, 40, 35, 25, 20])
    })
  }

  if (want('Fountain')) {
    const gold = path.join(ROOT, 'tests/backend/fixtures/script/opendraft-golden')
    await check('Fountain: every scene of the OpenDraft goldens writes back to Fountain that reads to the same elements', () => {
      let scenes = 0
      for (const file of fs.readdirSync(gold).filter(f => f.endsWith('.fountain'))) {
        const text = fs.readFileSync(path.join(gold, file), 'utf8').replace(/\r\n?/g, '\n')
        for (const scene of fountain.readPasted(text)) {
          const again = fountain.read(fountain.write(scene))
          assert.deepEqual(again.map(({ forced, ...e }) => e), scene.map(({ forced, ...e }) => e), file)
          scenes++
        }
      }
      assert.ok(scenes >= 20, `scenes=${scenes}`)
    })
    await check('Fountain: write is canonical (one blank line between blocks, none inside a speech, forcing only where needed)', () => {
      const text = fountain.write([
        { type: 'heading', text: 'int. kitchen - night' }, { type: 'action', text: 'Mara waits.' },
        { type: 'character', text: 'mara' }, { type: 'parenthetical', text: 'quietly' }, { type: 'dialogue', text: 'Where were you?' },
        { type: 'action', text: 'THE DOOR SLAMS.' }, { type: 'transition', text: 'smash cut to:' }, { type: 'shot', text: 'close on the door' },
        { type: 'character', text: 'mara', dual: true }, { type: 'dialogue', text: 'Now.', dual: true },
        { type: 'character', text: 'jonah', dual: true }, { type: 'dialogue', text: 'Now!', dual: true }
      ])
      assert.equal(text, "int. kitchen - night\n\nMara waits.\n\nMARA\n(quietly)\nWhere were you?\n\n!THE DOOR SLAMS.\n\nSMASH CUT TO:\n\nCLOSE ON THE DOOR\n\nMARA\nNow.\n\nJONAH ^\nNow!")
      assert.deepEqual(fountain.read(text).map(e => e.type), ['heading', 'action', 'character', 'parenthetical', 'dialogue', 'action', 'transition', 'shot', 'character', 'dialogue', 'character', 'dialogue'])
    })
  }
}
