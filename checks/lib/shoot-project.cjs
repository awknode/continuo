'use strict'
// Shoot fake/harness hook (lane w10-fixa, append-only): open a project for Shoot through the REAL project path
// (/projects/open answered by the section's fakeRest, the page start screen's "Open folder…"), so the workspace
// mounts in project context and its shoot-state saves reach PUT /projects/state. Setting $shootContext alone
// leaves the mounted workbench in No Project (the workspace follows the project decision).
// No waits for time: each step waits for its own condition.
module.exports = async function openShootProject(page, SH, { project, shoot, directory }) {
  await page.evaluate(([p, s, dir]) => {
    // about:blank has an opaque origin: browser-shaped session storage so the real chooser can persist the project id.
    const session = new Map()
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: {
      getItem: key => session.has(key) ? session.get(key) : null,
      setItem: (key, value) => session.set(key, String(value)),
      removeItem: key => session.delete(key)
    } })
    const before = window.fakeRest
    window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: s }) : before(url, opts)
    window.hermesDesktop.selectPaths = async () => [dir]
  }, [project, shoot, directory])
  const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
  // A context switch is refused while a shoot save is pending (400 ms debounce): ask until the start screen is there.
  for (let i = 0; i < 20 && !(await chooser.count()); i++) {
    await page.evaluate(() => window.__changeShootContext('open-project'))
    await chooser.first().waitFor({ state: 'visible', timeout: 500 }).catch(() => {})
  }
  await chooser.click({ timeout: 3000 })
  await page.waitForFunction(id => { const c = window.__shootContext.get(); return Boolean(c && c.project && c.project.project_id === id) }, project.project_id, { timeout: 8000 })
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
}
