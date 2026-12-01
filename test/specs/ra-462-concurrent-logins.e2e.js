import { browser, expect, $ } from '@wdio/globals'

import LoginPage from 'page-objects/login.page'
import { skipUnlessStubSignIn } from '../helpers/stub-sign-in.js'

/**
 * RA-462 — Concurrent logins are allowed; a second sign-in for the same
 * identity does NOT end the first session, it notifies both sessions.
 *
 * What this journey spec verifies:
 *  - the session that just signed in sees a "you are signed in elsewhere"
 *    notice
 *  - the session that was already active is NOT signed out — it stays
 *    authenticated and its content still renders
 *  - the notice can be dismissed
 *
 * The exact alert-vs-info variant, the "a newer sign-in was detected" wording
 * and dismissal persistence are covered by concurrent-login.test.js in
 * epr-register-enrol-frontend. They are not re-asserted here: the journey
 * grid runs many parallel browsers as the SAME stub user, so the per-identity
 * registry that drives the alert variant is churned continuously by other
 * specs and cannot be pinned from a single spec.
 *
 * Single Chrome instance, so "two browsers" is two cookie jars in one run:
 * capture jar A, reloadSession() for a clean jar B, then restore A.
 */

const NOTICE = '[data-testid="session-notice"]'
const HOME = '/'

// RA-537: the OJ frontend no longer has a regulator side, so both jars sign
// in through the operator stub. The concurrent-login notice is
// identity-scoped and role-agnostic (stub/controller.js calls
// markLoginAndNotifyPrevious for any user), so the operator is a like-for-like
// stand-in for the regulator this spec used to sign in as.
//
// deleteCookies() only clears the cookies of the page the browser is on, so
// open this app first: a sign-out that ended on the Re-Ex frontend would
// otherwise leave this app's cookies in place.
async function stubLoginAsOperator() {
  await LoginPage.openOperatorLogin()
  await browser.deleteCookies()
  await LoginPage.openOperatorLogin()
  await LoginPage.loginAsOperator()
}

// Restores jar A as host-only cookies. Set with the domain getCookies()
// reports, they become domain cookies alongside the host-only ones the app
// sets, the browser sends two `session` cookies, and the app no longer sees
// the signed-in user.
async function restoreCookies(jar) {
  await browser.deleteCookies()
  await browser.setCookies(
    // eslint-disable-next-line no-unused-vars
    jar.map(({ domain, ...cookie }) => cookie)
  )
}

// The just-signed-in session only gets its notice if the registry still holds
// the first session's login when it signs in. Parallel workers sign in and
// out as the same stub user, and a logout drops the registry entry when it
// was the latest, so one can land between our two sign-ins and wipe it. Sign
// in again on a fresh session when that happens: the previous attempt is now
// the registry entry. A notice that never shows still fails the tests.
const MAX_SECOND_SIGN_INS = 3

async function signInAgainUntilNotified() {
  for (let attempt = 1; attempt <= MAX_SECOND_SIGN_INS; attempt++) {
    await stubLoginAsOperator()
    if (await $(NOTICE).isExisting()) {
      return
    }
  }
}

describe('RA-462 concurrent-login notification', () => {
  let jarA

  before(async function () {
    await skipUnlessStubSignIn(this)
  })

  beforeEach(async () => {
    await stubLoginAsOperator()
    jarA = await browser.getCookies()

    await browser.reloadSession()
    await signInAgainUntilNotified()
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  it('shows a session-notice on the session that just signed in', async () => {
    await expect($(NOTICE)).toBeDisplayed()
  })

  it('does not sign out the session that was already active', async () => {
    await restoreCookies(jarA)
    await browser.url(HOME)

    // The first session is still valid — not bounced to the login page, and
    // its authenticated chrome (the sign-out link) still renders.
    await expect(browser).not.toHaveUrl(expect.stringContaining('/auth/'))
    await expect(LoginPage.signOutLink).toBeDisplayed()
  })

  it('dismissing the notice removes it', async () => {
    // Runs on the just-signed-in session, whose notice is a stable
    // session-flag render (not the churn-prone registry read).
    await expect($(NOTICE)).toBeDisplayed()
    await $('[data-testid="session-notice-dismiss"]').click()
    await expect($(NOTICE)).not.toBeDisplayed()
  })
})
