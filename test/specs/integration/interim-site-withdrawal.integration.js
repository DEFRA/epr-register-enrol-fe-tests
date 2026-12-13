import { expect } from '@wdio/globals'

import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import {
  addNewSiteWithInterimSites,
  seededRegistrations,
  startFirstApplicableAccreditation,
  withdrawRestoreAndReplaceInterimSites
} from '../../helpers/integration-organisation/seeded-accreditation-journey.js'
import { completeOutstandingTasks } from '../../helpers/reex-reaccreditation.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'

// RA-603 and RA-781: withdrawing an interim site from an application, putting
// it back, and adding another in place of one left withdrawn, on the select
// overseas sites page.
//
// On its own, rather than in accreditation-workflow's exporter application, so
// that a failure here does not stop the accreditation workflow: it starts an
// exporter application of its own on the run's organisation and leaves it
// unsubmitted. Never paper (accreditation-workflow's) or steel
// (in-year-changes').

// Exporter materials to try, in order.
const EXPORTER_MATERIALS = ['aluminium', 'plastic', 'glass']
const RESERVED_MATERIALS = ['paper', 'steel']

const SITE = {
  name: 'Klang Aluminium Reprocessing Sdn Bhd',
  location: {
    addressLine1: '3 Jalan Pelabuhan Utara',
    townOrCity: 'Port Klang',
    country: 'Malaysia',
    coordinates: '3.0016, 101.3928'
  },
  contact: {
    name: 'Siti Aminah',
    email: 'siti.aminah@example.com',
    phone: '+60 3 3165 4321'
  }
}

const INTERIM_SITE = {
  country: 'Malaysia',
  name: 'Klang Interim Storage Yard',
  location: {
    addressLine1: '14 Lorong Kastam',
    townOrCity: 'Port Klang',
    stateOrRegion: 'Selangor',
    postcode: '42000'
  },
  contact: {
    name: 'Faizal Hassan',
    email: 'faizal.hassan@example.com',
    phone: '+60 3 3168 7654'
  }
}

// Two: one to withdraw and restore, one to withdraw and replace.
const INTERIM_SITE_COUNT = 2

describe('Interim site withdrawal on an exporter application - test environment', function () {
  let organisation

  before(function () {
    // Only test is seeded.
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    organisation = requireSeededOrganisation()
  })

  it('should withdraw and restore an interim site, and replace a withdrawn one', async () => {
    const registrations = seededRegistrations(
      'exporter',
      EXPORTER_MATERIALS,
      organisation
    ).filter(({ material }) => !RESERVED_MATERIALS.includes(material))

    const { registration, applicationId } = await reportStep(
      'Operator: start an exporter application',
      () => startFirstApplicableAccreditation(registrations, { organisation })
    )
    reportDetails('Exporter application started', {
      applicationId,
      material: registration.glassRecyclingProcess ?? registration.material,
      registrationNumber: registration.registrationNumber
    })

    // The overseas sites task only opens once the others are done.
    await reportStep('Operator: complete the tasks before overseas sites', () =>
      completeOutstandingTasks({ isExporter: false })
    )

    const { interimSites } = await reportStep(
      `Operator: add overseas site ${SITE.name} with ${INTERIM_SITE_COUNT} interim sites`,
      () =>
        addNewSiteWithInterimSites(applicationId, {
          site: SITE,
          interimSite: INTERIM_SITE,
          interimSiteCount: INTERIM_SITE_COUNT
        })
    )
    expect(interimSites).toHaveLength(INTERIM_SITE_COUNT)

    const statuses = await reportStep(
      'Operator: withdraw and restore an interim site, withdraw another and add one in its place',
      () =>
        withdrawRestoreAndReplaceInterimSites(applicationId, {
          interimSites,
          interimSite: INTERIM_SITE
        })
    )
    expect(statuses.restored.name).toBe(`${INTERIM_SITE.name} 1`)
    expect(statuses.withdrawn.name).toBe(`${INTERIM_SITE.name} 2`)
    expect(statuses.replacement.name).toBe(`${INTERIM_SITE.name} 3`)
    reportDetails('Interim site statuses', statuses)
  })
})
