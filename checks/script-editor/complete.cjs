'use strict'
// Item 2: autocomplete (grey rest, Tab/Enter accept, Esc closes, most frequent first),
// the guessed partner, and (CONT'D)/(MORE): automatic, and only on what the editor set.

module.exports = async ({ check, want, openPage, fountain, assert }) => {
  if (!want('Complete')) return
  const { page, errors } = await openPage({})
  const keys = async list => { for (const k of list) { if (k.startsWith('#')) await page.keyboard.type(k.slice(1)); else await page.keyboard.press(k) } }
  const ghost = () => page.evaluate(() => { const g = document.querySelector('.sp-ghost'); return g ? g.textContent : null })
  const atEnd = async () => { await page.keyboard.press('Control+End') }
  const SCRIPT = [
    'INT. KITCHEN - NIGHT\n\nMara waits.\n\nMARA\nWhere were you?\n\nJONAH\nOut.\n\nMARA\nAgain?\n\nMARGOT\nEnough.',
    'EXT. HARBOUR - DAWN\n\nGulls.\n\nMARA\nCold.',
    'INT. KITCHEN - DAY\n\nLight.'
  ]

  await check('Complete: a typed prefix shows the rest grey after the caret, most frequent first (MARA 3 > MARGOT 1)', async () => {
    await page.evaluate(s => window.mountEditor({ scenes: s }), SCRIPT)
    await atEnd()
    await keys(['Enter', 'Tab', '#ma'])
    assert.equal(await ghost(), 'RA')
    await keys(['#rg'])
    assert.equal(await ghost(), 'OT')
  })
  await check('Complete: Tab accepts the proposal; Enter accepts and goes on to Dialogue', async () => {
    await keys(['Tab'])
    assert.equal(await ghost(), null)
    await keys(['Enter', '#Fine.', 'Enter', '#jo'])
    assert.equal(await ghost(), 'NAH')
    await keys(['Enter', '#Right.'])
    const text = await fountain(page)
    assert.ok(text.endsWith('Light.\n\nMARGOT\nFine.\n\nJONAH\nRight.'), text)
  })
  await check('Complete: Esc closes the proposal and it stays closed until the text changes', async () => {
    await keys(['Enter', '#ma'])
    assert.equal(await ghost(), 'RA')
    await keys(['Escape'])
    assert.equal(await ghost(), null)
    await keys(['Enter'])
    assert.equal(await page.evaluate(() => window.editor.elementAt()), 'dialogue', 'Enter after Esc: no proposal taken, the cue goes on to dialogue')
    const text = await fountain(page)
    assert.ok(text.endsWith('JONAH\nRight.\n\nMA'), text)
  })
  await check('Complete: places and times from the headings (Tab inside a heading: place, then time)', async () => {
    await page.evaluate(s => window.mountEditor({ scenes: s }), SCRIPT)
    await atEnd()
    await keys(['Enter', 'Alt+6', '#cut to:', 'Enter', '#int. k'])
    assert.equal(await ghost(), 'ITCHEN')
    await keys(['Tab'])
    assert.equal(await ghost(), null)
    await keys(['Tab', '#n'])
    assert.equal(await ghost(), 'IGHT')
    await keys(['Tab'])
    const text = await fountain(page)
    assert.ok(text.endsWith('CUT TO:\n\nINT. KITCHEN - NIGHT'), text)
  })
  await check('Complete: Enter after Dialogue proposes the partner grey; Tab takes it, Enter on it makes Action', async () => {
    await page.evaluate(() => window.mountEditor({ scenes: ['INT. ROOM - DAY\n\nMARA\nHi.\n\nJONAH\nHey.'] }))
    await atEnd()
    await keys(['Enter'])
    assert.equal(await ghost(), 'MARA')
    await keys(['Tab', 'Enter', '#How are you?', 'Enter'])
    assert.equal(await ghost(), 'JONAH')
    await keys(['Enter', '#They sit.'])
    assert.equal(await fountain(page), 'INT. ROOM - DAY\n\nMARA\nHi.\n\nJONAH\nHey.\n\nMARA\nHow are you?\n\nThey sit.')
  })
  await check('Complete: extra names (Media reference names) are offered after the script\'s own', async () => {
    await page.evaluate(() => window.mountEditor({ scenes: ['INT. ROOM - DAY\n\nMARA\nHi.'], extraNames: ['HARBOUR MASTER', 'MARA'] }))
    await atEnd()
    await keys(['Enter', 'Enter', 'Tab', '#ha'])
    assert.equal(await ghost(), 'RBOUR MASTER')
  })

  // (CONT'D) after Action ---------------------------------------------------------------
  // p5b-scr (SCR-017, charter decision 4): the automatic (CONT'D) is the page engine's
  // (pages.js autoContd = pages.py): drawn after the cue, printed in the PDF, never in the text.
  const autoCues = () => page.evaluate(() => [...document.querySelectorAll('.cm-line')].filter(l => l.querySelector('.sp-auto-contd')).map(l => l.textContent))
  await check("Complete: same speaker after Action in the same scene gets (CONT'D) automatically", async () => {
    await page.evaluate(() => window.mountEditor({ scenes: ['INT. ROOM - DAY\n\nMARA\nHi.'] }))
    await atEnd()
    await keys(['Enter', 'Enter', '#She sits.', 'Tab', '#mara', 'Enter', '#Better.'])
    assert.equal(await fountain(page), "INT. ROOM - DAY\n\nMARA\nHi.\n\nShe sits.\n\nMARA\nBetter.")
    assert.deepEqual(await autoCues(), ["MARA (CONT'D)"])
  })
  await check("Complete: the editor removes only its own (CONT'D) (the Action between is deleted -> it goes)", async () => {
    // Lines: 1 heading, 2 MARA, 3 Hi., 4 She sits., 5 MARA (CONT'D), 6 Better.
    await page.evaluate(() => { const v = window.editor.view; v.dispatch({ selection: { anchor: v.state.doc.line(3).to, head: v.state.doc.line(4).to } }) })
    // p5b-scr: lines 1 heading, 2 MARA, 3 Hi., 4 She sits., 5 MARA (auto), 6 Better.
    await keys(['Backspace'])
    await page.keyboard.press('Control+End')
    assert.equal(await fountain(page), 'INT. ROOM - DAY\n\nMARA\nHi.\n\nMARA\nBetter.')
    assert.deepEqual(await autoCues(), [])
  })
  await check("Complete: a (CONT'D) the writer typed stays as typed; the automatic one is never doubled or written into the text", async () => {
    // p5b-scr: replaces "one the writer deleted is never re-added" (the automatic one is no longer text to delete).
    await page.evaluate(() => window.mountEditor({ scenes: ["INT. ROOM - DAY\n\nMARA (CONT'D)\nHi."] }))
    await atEnd()
    await keys(['Enter', 'Enter', '#Pause.', 'Tab', '#mara (cont\'d)', 'Enter', '#Two.'])
    assert.equal(await fountain(page), "INT. ROOM - DAY\n\nMARA (CONT'D)\nHi.\n\nPause.\n\nMARA (CONT'D)\nTwo.")
    assert.deepEqual(await autoCues(), [])
    // The typed one goes: the engine's own (CONT'D) shows instead, still outside the text.
    await page.evaluate(() => { const v = window.editor.view; const line = v.state.doc.line(5); v.dispatch({ selection: { anchor: line.to } }) })
    for (let i = 0; i < 9; i++) await page.keyboard.press('Backspace')
    await page.keyboard.press('Control+End')
    await keys(['#!'])
    assert.equal(await fountain(page), "INT. ROOM - DAY\n\nMARA (CONT'D)\nHi.\n\nPause.\n\nMARA\nTwo.!")
    assert.deepEqual(await autoCues(), ["MARA (CONT'D)"])
  })
  await check("Complete: a new scene resets it: same speaker after a heading gets no (CONT'D)", async () => {
    await page.evaluate(() => window.mountEditor({ scenes: ['INT. ROOM - DAY\n\nMARA\nHi.'] }))
    await atEnd()
    await keys(['Enter', 'Enter', '#ext. yard', 'Tab', '#day', 'Enter', '#Rain.', 'Tab', '#mara', 'Enter', '#Wet.'])
    assert.equal(await page.evaluate(() => window.editor.fountain().map(s => s.text).join('|')), 'INT. ROOM - DAY\n\nMARA\nHi.|EXT. YARD - DAY\n\nRain.\n\nMARA\nWet.')
  })

  // (MORE)/(CONT'D) at a page break -----------------------------------------------------
  await check("Complete: a speech split by the page break shows (MORE) and NAME (CONT'D), and they never enter the text", async () => {
    // A speech of 30 printed lines (one per line break) after 30 lines of Action: split.
    const long = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the speech.`).join(String.fromCharCode(10))
    const action = Array.from({ length: 30 }, (_, i) => `Beat ${i}.`).join('\n')
    await page.evaluate(([a, l]) => window.mountEditor({ scenes: [`INT. ROOM - DAY\n\n${a}\n\nMARA\n${l}`] }), [action, long])
    const shown = await page.evaluate(() => [...document.querySelectorAll('.sp-break')].map(b => ({ page: b.dataset.page, more: b.querySelector('.sp-more')?.textContent || null, contd: b.querySelector('.sp-contd')?.textContent || null })))
    assert.deepEqual(shown, [{ page: '2', more: '(MORE)', contd: "MARA (CONT'D)" }])
    const pages = await page.evaluate(() => window.editor.pages())
    assert.equal(pages.pages, 2)
    assert.equal(pages.breaks[0].more, 'MARA')
    const text = await fountain(page)
    assert.ok(!text.includes('(MORE)') && !text.includes("CONT'D"), 'layout only')
  })
  await check('Complete: no page errors', async () => assert.deepEqual(errors, []))
  await page.close()
}
