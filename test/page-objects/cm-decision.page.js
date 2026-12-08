import { browser, expect } from '@wdio/globals'
import { Page } from 'page-objects/page'

// Today's UK calendar date as yyyy-MM-dd: never before a request submitted today.
export function ukToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(
    new Date()
  )
}

// "Make determination for this application" — the final, irreversible decision
// on a re-accreditation or add-ORS work item.
class CmDecisionPage extends Page {
  get approvedRadio() {
    return $('[data-testid="decision-approved"]')
  }

  get refusedRadio() {
    return $('[data-testid="decision-refused"]')
  }

  get noteInput() {
    return $('[data-testid="log-decision-note"]')
  }

  get submitButton() {
    return $('[data-testid="log-decision-submit"]')
  }

  // RA-495 AC6: an add-ORS approval names its effective date, as does a
  // re-accreditation one (RA-854, its valid from date).
  get effectiveDateGroup() {
    return $('[data-testid="log-decision-effective-date-group"]')
  }

  // effectiveDate (yyyy-MM-dd) is entered when the page asks for one. When not
  // given, a pre-filled date is kept and a blank one gets today's UK date.
  async approve({ note, effectiveDate } = {}) {
    await this.decide(this.approvedRadio, {
      note,
      effectiveDate,
      fillBlankDate: true
    })
  }

  // RA-495: refusing, as an add-ORS application can be.
  async refuse({ note } = {}) {
    await this.decide(this.refusedRadio, { note })
  }

  async decide(radio, { note, effectiveDate, fillBlankDate } = {}) {
    await radio.waitForExist({ timeout: 30000 })
    await browser.execute((el) => el.click(), await radio)
    // The determination cannot be changed afterwards, so the radio is checked
    // rather than assumed before the form is submitted.
    await expect(radio).toBeSelected()

    if (await this.effectiveDateGroup.isExisting()) {
      const blank = !(await $('#effective-date-day').getValue())
      const date = effectiveDate ?? (fillBlankDate && blank && ukToday())
      if (date) {
        await this.setEffectiveDate(date)
      }
    }
    if (note) {
      await this.noteInput.setValue(note)
    }
    await this.clickReliably(this.submitButton)
  }

  async setEffectiveDate(isoDate) {
    const [year, month, day] = isoDate.split('-').map(Number)
    await $('#effective-date-day').setValue(String(day))
    await $('#effective-date-month').setValue(String(month))
    await $('#effective-date-year').setValue(String(year))
  }
}

export default new CmDecisionPage()
