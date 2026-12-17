import { browser } from '@wdio/globals'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import ReexRegistrationPage from 'page-objects/reex-registration.page'

import { operatorAccreditationUrl } from './accreditation-links.js'
import { seededOrganisation } from './seeded-organisation.js'
import { waitForUrl } from '../wait-for-url.js'

// The hand-off from the Re-Ex frontend into epr-register-enrol-frontend, as
// the seeded operator.
//
// A Re-Ex session does not carry over: the register-enrol frontend has its
// own, and on test its login is a stub chooser whose "Sign in with Defra ID"
// goes through a Defra ID stub of its own (epr-register-enrol-defra-id-stub),
// where hooks.js registered the seeded operator. Once signed in there the
// frontend returns to the page the hand-off asked for; a browser that already
// has a register-enrol session goes straight to it.

const isStubChooser = (url) =>
  url.includes('epr-register-enrol-frontend') &&
  url.includes('/auth/stub/login')
const isDefraIdStub = (url) => url.includes('epr-register-enrol-defra-id-stub')
const isAccreditationLanding = (url) =>
  url.includes('epr-register-enrol-frontend') &&
  url.includes('/operator-accreditation/')

async function signInThroughStub(email, target) {
  let url = await waitForUrl(
    (current) =>
      isStubChooser(current) ||
      isDefraIdStub(current) ||
      isAccreditationLanding(current),
    'The accreditation hand-off reached neither the register-enrol sign-in nor its landing page'
  )

  if (isStubChooser(url)) {
    const defraIdLink = $('[data-testid="defra-id-login"]')
    await defraIdLink.waitForDisplayed()
    await defraIdLink.click()
    url = await waitForUrl(
      isDefraIdStub,
      'Sign in with Defra ID did not reach the register-enrol Defra ID stub'
    )
  }

  if (isDefraIdStub(url)) {
    const emailInput = $('#email')
    await emailInput.waitForDisplayed()
    await emailInput.setValue(email)
    await $('button[type="submit"]').click()
    url = await waitForUrl(
      (current) =>
        current.includes('epr-register-enrol-frontend') &&
        !current.includes('/auth/'),
      `Signing in to the register-enrol Defra ID stub as ${email} did not return to the frontend`
    )
  }

  // The frontend returns to the page asked for, but not every version did; go
  // there if it landed somewhere else.
  if (!isAccreditationLanding(url)) {
    await browser.url(target)
  }
}

/**
 * The seeded registration whose Re-Ex page the browser is on, found by the
 * registration number in its URL (/registrations/{number}/...).
 *
 * @param {import('./seeded-organisation.js').SeededOrganisation} organisation
 */
async function currentSeededRegistration(organisation) {
  const url = await browser.getUrl()
  const number = url.match(/\/registrations\/([^/?#]+)/)?.[1]
  const registration = organisation.registrations.find(
    (candidate) => candidate.registrationNumber === number
  )
  if (!registration) {
    throw new Error(
      `${url} is not one of organisation ${organisation.orgId}'s registrations`
    )
  }
  return registration
}

/**
 * From a Re-Ex registration page, hands off to its accreditation landing page
 * for `year` on epr-register-enrol-frontend, signing in there as the operator
 * if it asks. Leaves the browser on the landing page.
 *
 * Before Re-Ex's switch-over this follows the "apply for <year>
 * accreditation" link. After it (see ReexRegistrationPage) it opens the
 * landing page by Re-Ex's ids from the seeded organisation; or, with
 * `existing`, by organisation and registration number from the manage link,
 * as the manage page does, which is a 404 when the register-enrol backend
 * holds no registration with that number (or the by-number URL is
 * disabled).
 *
 * @param {string} year
 * @param {string} [email] the operator to sign in as, when not the seeded one
 * @param {object} [options]
 * @param {import('./seeded-organisation.js').SeededOrganisation} [options.organisation]
 *   the organisation the registration belongs to, when not the seeded one
 * @param {import('./seeded-organisation.js').SeededRegistration} [options.registration]
 *   the registration, when not found from the page's URL
 * @param {boolean} [options.existing] reopen an existing application by number
 */
export async function handOffToRegisterEnrol(
  year,
  email = seededOrganisation().email,
  { organisation = seededOrganisation(), registration, existing = false } = {}
) {
  await browser.waitUntil(
    () => ReexRegistrationPage.hasAccreditationHandOff(year),
    {
      timeout: 30000,
      timeoutMsg: `The Re-Ex registration page offers no ${year} accreditation hand-off`
    }
  )

  if (await ReexRegistrationPage.hasApplyForAccreditationLink(year)) {
    const target =
      await ReexRegistrationPage.applyForAccreditationLink(year).getAttribute(
        'href'
      )
    await ReexRegistrationPage.applyForAccreditation(year)
    await signInThroughStub(email, target)
  } else {
    const target = existing
      ? await ReexRegistrationPage.landingUrlByNumber(year)
      : operatorAccreditationUrl(
          organisation,
          registration ?? (await currentSeededRegistration(organisation)),
          { year, baseUrl: await ReexRegistrationPage.manageLinkOrigin() }
        )
    await openRegisterEnrolPage(target, email)
  }

  await OperatorAccreditationPage.pageHeading.waitForDisplayed({
    timeout: 30000
  })
}

/**
 * Opens a page of epr-register-enrol-frontend directly, e.g. an
 * /operator-accreditation/ link or a /manage/ page, signing in through its
 * Defra ID stub as `email` if it asks. Leaves the browser on that page.
 *
 * @param {string} target the page's full URL
 * @param {string} email the operator to sign in as
 */
export async function openRegisterEnrolPage(target, email) {
  const { pathname } = new URL(target)
  const isTarget = (url) =>
    url.includes('epr-register-enrol-frontend') &&
    new URL(url).pathname === pathname

  await browser.url(target)
  let url = await waitForUrl(
    (current) =>
      isStubChooser(current) || isDefraIdStub(current) || isTarget(current),
    `Opening ${target} reached neither the register-enrol sign-in nor the page`
  )
  if (isStubChooser(url) || isDefraIdStub(url)) {
    await signInThroughStub(email, target)
    url = await browser.getUrl()
  }
  if (!isTarget(url)) {
    await browser.url(target)
  }
}
