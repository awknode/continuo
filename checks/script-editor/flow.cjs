'use strict'
// Item 1: element flow + typing (SCHREIB-QOL Muss 1, 2, 7, 8 and the §3 table with our
// decision for Dialogue + Enter). Key sequences -> the resulting scene Fountain, exact.

module.exports = async ({ check, want, openPage, fountain, assert }) => {
  if (!want('Flow')) return
  const { page, errors } = await openPage({})
  const fresh = async () => { await page.evaluate(() => window.mountEditor({})) }
  const keys = async list => { for (const k of list) { if (k.startsWith('#')) await page.keyboard.type(k.slice(1)); else await page.keyboard.press(k) } }
  const el = () => page.evaluate(() => window.editor.elementAt())
  const hint = () => page.evaluate(() => { const h = document.querySelector('.sp-hint'); return h ? h.textContent : null })
  const run = async (label, list, expect, after) => {
    await check(`Flow: ${label}`, async () => {
      await fresh()
      await keys(list)
      assert.equal(await fountain(page), expect)
      if (after) await after()
    })
  }

  await run('int. becomes a Scene Heading in upper case; Tab: place -> time; Enter -> Action -> Action',
    ['#int. kitchen', 'Tab', '#night', 'Enter', '#Mara waits.', 'Enter', '#She sits.'],
    'INT. KITCHEN - NIGHT\n\nMara waits.\n\nShe sits.')
  await run('ext./i/e. headings and Tab after a bare prefix ("int" + Tab -> "INT. ")',
    ['#int', 'Tab', '#harbour', 'Tab', '#dawn', 'Enter', '#Gulls.'],
    'INT. HARBOUR - DAWN\n\nGulls.')
  await run('i/e. is a heading too', ['#i/e. car', 'Tab', '#day'], 'I/E. CAR - DAY')
  await run('Action Tab -> Character (upper case) Enter -> Dialogue Enter -> Character',
    ['#ext. roof - night', 'Enter', '#Wind.', 'Tab', '#mara', 'Enter', '#Where were you?', 'Enter', '#jonah', 'Enter', '#Out.'],
    'EXT. ROOF - NIGHT\n\nWind.\n\nMARA\nWhere were you?\n\nJONAH\nOut.')
  await run('Character Tab -> Parenthetical "()" with the caret inside, Enter -> Dialogue',
    ['#int. hall - day', 'Enter', '#Steps.', 'Tab', '#mara', 'Tab', '#quietly', 'Enter', '#Hello.'],
    'INT. HALL - DAY\n\nSteps.\n\nMARA\n(quietly)\nHello.')
  await run('A cue typed in full on a new Action line, then Tab -> Parenthetical under it (P3S-3, never a second cue)',
    ['#int. hall - day', 'Enter', '#Steps.', 'Enter', '#MARA', 'Tab', '#softly', 'Enter', '#Hello.'],
    'INT. HALL - DAY\n\nSteps.\n\nMARA\n(softly)\nHello.')
  await run('Dialogue Tab -> Parenthetical, Tab -> Dialogue',
    ['#int. hall - day', 'Enter', '#Steps.', 'Tab', '#mara', 'Enter', '#Hello.', 'Tab', '#beat', 'Tab', '#Again.'],
    'INT. HALL - DAY\n\nSteps.\n\nMARA\nHello.\n(beat)\nAgain.')
  await run('Enter after Dialogue -> Character; Enter on the empty cue -> Action (our §3 decision)',
    ['#int. hall - day', 'Enter', '#Steps.', 'Tab', '#mara', 'Enter', '#Hello.', 'Enter', 'Enter', '#She leaves.'],
    'INT. HALL - DAY\n\nSteps.\n\nMARA\nHello.\n\nShe leaves.')
  await run('Transition Enter -> Scene Heading (a new scene)',
    ['#int. hall - day', 'Enter', '#Steps.', 'Enter', 'Alt+6', '#cut to:', 'Enter', '#ext. street', 'Tab', '#night'],
    'INT. HALL - DAY\n\nSteps.\n\nCUT TO:\n\nEXT. STREET - NIGHT')
  await run('Shift+Enter: a line break inside the same Action',
    ['#int. hall - day', 'Enter', '#One.', 'Shift+Enter', '#Two.'],
    'INT. HALL - DAY\n\nOne.\nTwo.')
  await run('Tab on an empty Action -> Character, Tab on an empty Character -> Action',
    ['#int. hall - day', 'Enter', 'Tab', 'Tab', '#Quiet.'],
    'INT. HALL - DAY\n\nQuiet.')
  await run('Alt+1..7 set Scene Heading, Action, Character, Parenthetical, Dialogue, Transition, Shot',
    ['#int. hall - day', 'Enter', '#close on the door', 'Alt+7', 'Enter', '#mara', 'Alt+3', 'Enter', '#Hi.', 'Alt+5'],
    'INT. HALL - DAY\n\nCLOSE ON THE DOOR\n\nMARA\nHi.', async () => {
      await page.keyboard.press('Alt+2')
      assert.equal(await el(), 'action')
      await page.keyboard.press('Alt+4')
      assert.equal(await el(), 'parenthetical')
      assert.equal(await fountain(page), 'INT. HALL - DAY\n\nCLOSE ON THE DOOR\n\nMARA\n(Hi.)')
    })
  await check('Flow: Ctrl+digit is never ours (Hermes owns it): Ctrl+3 leaves the element as it is', async () => {
    await fresh()
    await keys(['#int. hall - day', 'Enter', '#Steps.'])
    const handled = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: '3', code: 'Digit3', ctrlKey: true, bubbles: true, cancelable: true })
      window.editor.view.contentDOM.dispatchEvent(e)
      return e.defaultPrevented
    })
    assert.equal(handled, false)
    assert.equal(await el(), 'action')
  })
  await check('Flow: the faint hint at the paragraph end names what Tab and Enter do next', async () => {
    await fresh()
    await keys(['#int. hall'])
    assert.equal(await hint(), '⇥ Time · ↵ Action')
    await keys(['Tab', '#day', 'Enter', '#Steps.'])
    assert.equal(await hint(), '⇥ Character · ↵ Action')
    await keys(['Tab', '#mara'])
    assert.equal(await hint(), '⇥ Parenthetical · ↵ Dialogue')
    await keys(['Enter', '#Hi.'])
    assert.equal(await hint(), '⇥ Parenthetical · ↵ Character')
    const faint = await page.evaluate(() => { const h = document.querySelector('.sp-hint'); const cs = getComputedStyle(h); return { color: cs.color, size: cs.fontSize } })
    assert.match(faint.color, /rgba\(233, 231, 228, 0\.54/, 'hint uses --ui-text-tertiary')
    assert.equal(faint.size, '11px')
    await keys(['Home'])
    assert.equal(await hint(), null, 'no hint inside a paragraph')
  })
  await check('Flow: no page errors', async () => assert.deepEqual(errors, []))
  await page.close()
}
