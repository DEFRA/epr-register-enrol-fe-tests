import { browser, expect, $ } from '@wdio/globals'

import { reexFrontendUrl } from '../../config.js'
import { registerEnrolFrontendUrl } from '../../helpers/integration-organisation/index.js'

// RA-460 — A Defra ID user is signed out of Defra ID first, which returns
// them to /auth/logout with their session already gone. A request there with
// no session hands off to the Re-Ex frontend's logout, and the user finishes
// on its "You have signed out" page (/logged-out). This drives that return
// leg.
//
// An integration spec because it needs the deployed Re-Ex frontend: the
// compose stack has none to hand off to. A signed-in stub user's sign-out is
// covered by test/specs/ra-460-sign-out.e2e.js.
describe('RA-460 sign-out - integration', () => {
  it('hands a sign-out with no session to the Re-Ex "You have signed out" page', async () => {
    await browser.url(`${registerEnrolFrontendUrl()}/auth/logout`)

    // This environment's Re-Ex frontend, not just any /logged-out: the address
    // comes from the per-environment Re-Ex base URL setting (RA-460 AC4).
    await expect(browser).toHaveUrl(
      expect.stringContaining(`${reexFrontendUrl}/logged-out`)
    )
    await expect($('h1')).toHaveText('You have signed out')
  })
})
