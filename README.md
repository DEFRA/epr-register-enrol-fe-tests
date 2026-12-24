epr-register-enrol-fe-tests

The template to create a service that runs WDIO tests against an environment.

- [Local](#local)
  - [Requirements](#requirements)
    - [Node.js](#nodejs)
  - [Setup](#setup)
  - [Running local tests](#running-local-tests)
  - [Debugging local tests](#debugging-local-tests)
- [Production](#production)
  - [Debugging tests](#debugging-tests)
- [Licence](#licence)
  - [About the licence](#about-the-licence)

## Local Development

### Requirements

#### Node.js

Please install [Node.js](http://nodejs.org/) `>= v20` and [npm](https://nodejs.org/) `>= v9`. You will find it
easier to use the Node Version Manager [nvm](https://github.com/creationix/nvm)

To use the correct version of Node.js for this application, via nvm:

```bash
nvm use
```

### Setup

Install application dependencies:

```bash
npm install
```

### Running local tests

Start application you are testing on the url specified in `baseUrl` [wdio.local.conf.js](wdio.local.conf.js)

```bash
npm run test:local
```

### Debugging local tests

```bash
npm run test:local:debug
```

### Running the integration tests against test from your laptop

The integration tests (`test/specs/integration`) and the accreditation API
tests (`test/api`) can run from your machine against the CDP **test**
environment. A run seeds a fresh Re/Ex organisation with every material on
test, signs in as its Defra ID user, works one reprocessor and one exporter
application through to a grant in case management, then calls the
accreditation API for the same organisation. Which integration specs run is
listed in
[integration-specs.js](test/helpers/integration-organisation/integration-specs.js).

#### Prerequisites

- **The Defra VPN.** Everything the run calls is on `*.cdp-int.defra.cloud`.
  Without the VPN a first run only shows timeouts
  ([wdio.integration.conf.js](wdio.integration.conf.js)).
- **Google Chrome**, installed locally. wdio downloads a chromedriver to
  match it.
- **Node.js** as in [package.json](package.json) (`engines`, `>= 22.13.1`),
  and `npm install` run (see [Setup](#setup)).
- **A CDP developer API key** and the secrets below, from your team.

#### 1. Configure `.env`

Copy [.env.example](.env.example) to `.env` (git-ignored) and fill in:

| Variable                                                  | Needed for | Notes                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ENVIRONMENT`                                             | everything | `test`                                                                                                                                                                                                                                                 |
| `X_API_KEY`                                               | everything | Your [CDP developer API key](https://github.com/DEFRA/cdp-documentation/blob/main/how-to/developer-api-key.md). From outside CDP the backends answer 403 without it. Keys expire: a 403 on seeding or the API tests usually means a new one is needed. |
| `ENTRA_CLIENT_SECRET`, `ENTRA_USERNAME`, `ENTRA_PASSWORD` | seeding    | The regulator (EA) Entra identity the seeding calls run as. Case management on test signs in through its stub login, so needs nothing here.                                                                                                            |
| `EMAIL_ADDRESS`                                           | seeding    | The organisation's contact email. Notify on test only sends to `REEXServiceTeam@defra.gov.uk`; any other address fails seeding with a 500.                                                                                                             |
| `ACCREDITATION_API_CLIENT_SECRET`                         | API tests  | The `epr-ReEx-Client` secret. Without it the API tests skip.                                                                                                                                                                                           |

Optional:

| Variable                 | Effect                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `SEEDED_ORGANISATION_ID` | Reuse an organisation an earlier run seeded (its Re/Ex id, not the org number) instead of seeding one. A reused organisation is never deleted. |
| `DEFRA_ID_EMAIL`         | The Defra ID email the organisation is linked to (default: a new `example.com` address).                                                       |
| `ACCREDITATION_YEAR`     | The year applied for (default `2027`).                                                                                                         |
| `HEADED=true`            | Show the browser (or use `npm run test:integration:headed`).                                                                                   |

The site URLs (Re/Ex, register-enrol, case management and the backends) are
worked out from `ENVIRONMENT`, so nothing else needs setting.

**Never put `KEEP_SEEDED_ORGANISATIONS` in `.env`.** Set it on the command
line only, as in the stage-by-stage example below. Clean-up runs with it unset
(`env -u KEEP_SEEDED_ORGANISATIONS node --env-file-if-exists=.env …`), but
`--env-file-if-exists` loads it straight back from `.env`.
`delete-seeded-organisations.js` then refuses to delete ("set here too"), the
organisation is kept and the run fails.

#### 2. Seed the organisation, run everything and clean up

One command does the whole thing:

```bash
npm run test:integration:api
```

It:

1. **Seeds an organisation** on test: a new Re/Ex organisation with every
   material, approved and linked to a new Defra ID user. It is recorded in
   `.integration/created-organisations.jsonl`, and its details (org number,
   ids, registration numbers, Defra ID email) are written to
   `.integration/seeded-organisation.json`.
2. **Runs the frontend integration tests** as that organisation's operator,
   applying for, querying and granting a reprocessor and an exporter
   accreditation in case management.
3. **Runs the accreditation API tests** against the same organisation and
   the accreditations step 2 granted.
4. **Deletes the organisation**, whether the tests passed or failed.
5. **Regenerates the Allure report** with both test runs.

It exits non-zero if any step failed.

To run the stages yourself instead, e.g. to keep the organisation and rerun
one stage:

```bash
# 1 and 2: seed the organisation and run the frontend integration tests,
# keeping the organisation afterwards. (npm run test:integration first
# clears allure-results/ and allure-report/.)
KEEP_SEEDED_ORGANISATIONS=true npm run test:integration

# 3: the accreditation API tests, against the organisation in
# .integration/seeded-organisation.json (or the one named by
# SEEDED_ORGANISATION_ID).
npm run test:api:integration

# 4: delete every organisation listed in .integration/created-organisations.jsonl.
node --env-file-if-exists=.env test/api/delete-seeded-organisations.js

# 5: rebuild the Allure report from both runs.
npx allure generate allure-results --clean -o allure-report
```

Without `KEEP_SEEDED_ORGANISATIONS=true`, `npm run test:integration` deletes
the organisation as soon as the frontend tests finish, leaving none for the
API tests.

#### 3. Reports

```bash
npx allure open allure-report
```

The Allure report holds the frontend and API tests, with screenshots and each
API request. The API tests also write JUnit XML and every request and response
to `reports/accreditation-api/`.

#### 4. Cleaning up organisations

Every organisation a run seeds is recorded in
`.integration/created-organisations.jsonl` (git-ignored). A run deletes its
own at the end unless run with `KEEP_SEEDED_ORGANISATIONS=true` on the
command line, and one that fails to delete stays listed and is retried by the
next run. To delete what is listed (with `KEEP_SEEDED_ORGANISATIONS` unset in
your shell and absent from `.env`):

```bash
node --env-file-if-exists=.env test/api/delete-seeded-organisations.js
```

This deletes **every** organisation in the file, so first remove the lines of
any you want to keep. `npm run test:integration:api` runs the same deletion
as its last step.

#### Troubleshooting

- **403 from seeding or the API tests:** `X_API_KEY` is missing or has expired.
- **Seeding fails with a 500 on apply:** `EMAIL_ADDRESS` is not an address
  Notify on test sends to.
- **"offers no 2027 accreditation hand-off":** the Re/Ex registration page
  showed neither link. From Re/Ex's `REG_ACCRED_MANAGE_LINK_SHOW_FROM` date
  (2026-01-01 on test) it shows "Manage registration and accreditation" in
  place of "apply for <year> accreditation". The tests handle both, but only
  for an approved registration.
- **A query step sees "Duly made" instead of "Queried":** case management
  had not yet passed the query on to the register-enrol backend. Rerun.

### Running the monorepo tests (`@monorepo`)

`test/specs/monorepo` holds full journeys that run only from your machine
against the
[epr-register-enrol](https://github.com/DEFRA/epr-register-enrol) monorepo's
local stack, which runs the real case management services. They are never
run in CI, and no other config picks them up.

- `case-management-workflow`: the operator submits a reprocessor and an
  exporter application; the regulator (case
  management, `http://localhost:5001`) duly makes each, changes its payment
  date and determination deadline, and queries it; the operator answers both
  queries, adding an overseas site with an interim site to the exporter, and
  resubmits; the regulator sees each response, approves both and confirms
  contact, so both are Granted, which the operator then sees.
- `add-ors-to-case-management` (RA-739): the operator adds two registered
  overseas reprocessing sites to org 50019's accreditation and submits the
  request; case management raises one application per site, each with its
  own `IYC-ORS-…` reference and the shared `SUB-…` reference, listed as
  "Add registered ORS to accreditation" with "(2 requests)" under the
  "In-year change" application type; the operator's change request shows
  each site's own reference. The monorepo's operator backend has
  `CaseWorking__UseStub` off for this.
- `add-ors-case-management-decision` (RA-495): the operator requests
  org 50019's Lyon site; the regulator duly makes it (the request reads
  DULY MADE and the site stays locked), refuses it and confirms contact, so
  the case closes, the request reads REFUSED and the site can be requested
  again; the operator requests it again; the regulator duly makes and
  approves it with a valid from date, corrects that date with a reason
  (RA-800) and confirms contact, so the request reads GRANTED, valid from the
  corrected date, and Lyon is Approved in the overseas sites table.
- `add-ors-bes-evidence-checks` (RA-495): an add-ORS request's BES upload
  for org 50019's Delhi site is checked against the files the site already
  holds on the accreditation. An upload over the 10-file cap is refused, and
  so is one that shares a name with a file already held (including a
  sampling plan file, which the backend refuses after the CDP upload).
  Submit checks both rules again, and the requests page shows the upload
  message, linking to the refused site.
- `update-accredited-ors` (RA-682): the operator changes the details of two
  of org 50025's accredited ORSs (one with its interim sites changed, removed
  and added) and adds a registered one in the same request, so only the add is
  charged; the submitted ORSs are then pending, and case management raises an
  add-ORS work item and two ORS update work items, the updates under their own
  request id. An interim-only change to a third ORS is free, so it goes
  straight to the confirmation with no payment page.
- `review-ors-update` (RA-782, RA-767): the operator changes the name of
  org 50025's ORS A and one of its interim sites, adds registered C in the
  same request and submits; case management lists A's "Update approved
  ORS" and C's "Add registered ORS to accreditation" under one `SUB-…`
  reference with "(2 requests)"; the regulator opens A's update (the changed
  name is marked against the current version, the interim site change shows,
  and Related change applications lists both), assigns it to themselves, duly
  makes it with no payment date, approves it with no valid from date and
  confirms contact, so the request reads GRANTED and A carries its new details.
  Then the operator changes B's town, and the regulator duly makes and refuses
  it, so the request reads REFUSED and B is unchanged and can be changed
  again.

  It needs the RA-782 service changes (operator frontend and backend, case
  management): merge this repo's RA-782 PR after theirs, as CI's journey
  tests run the services' `:latest` images.

- `withdraw-accredited-ors` (RA-676): the operator withdraws org 50025's accredited
  ORSs from the accreditation. Each free approved ORS has a red Withdraw link,
  and A's confirmation page sums up the ORS and its interim sites; withdrawing
  A (and B, then taking B out again) puts it in the request as "Accreditation:
  ORS withdraw" with nothing to pay; submitting goes straight to the
  confirmation, case management raises one free ORS withdrawal work item, and
  A still reads Approved until the regulator decides. Last, B is put in the
  state a granted withdrawal leaves it in and added again through the normal
  journey, with its old answers filled in and editable, and charged for. The
  decision itself is covered by mgmt-tests' ra-676 spec.

1. Start the monorepo's stack from its root: `docker compose up --build -d`.
   It binds the same ports as this repo's own stack (3000, 8080), so stop
   that first (`docker compose stop` here).
2. Run the tests:

   ```bash
   npm run test:monorepo          # headless
   npm run test:monorepo:headed   # watch it run
   ```

Each spec first deletes its organisations' data from the monorepo's MongoDB,
so every run starts afresh: `case-management-workflow` deletes the
applications and case management work items of 50016 (the reprocessor) and
50015 (the exporter), so both start from NOT STARTED; `add-ors-to-case-management`
deletes 50019's change requests and the work items and submissions they
raised (add-ORS and ORS update alike), and
`add-ors-case-management-decision` does the same and puts Lyon back to
registered only. `add-ors-bes-evidence-checks` deletes 50019's change
requests, clears Delhi's BES evidence on the accreditation and removes the
sampling plan files it adds (`e2e-plan-…`), then gives Delhi and the sampling
plan the files each check needs. `update-accredited-ors` deletes 50025's
change requests and the work items and submissions they raised; it approves
nothing, so 50025's seeded ORSs never change. `withdraw-accredited-ors` does
the same, and approves nothing either; it changes only B, in its last test,
which its `after` hook puts back from a snapshot of B kept on disk (in the
system temp folder), so a run killed before then is put right by the next
run of any 50025 spec. `review-ors-update` does the
same, and puts 50025's A and B back as its `before` hook found them: it
snapshots them from the accreditation application and restores that
snapshot. The snapshot is kept on disk (in the system temp folder) until the
`after` hook has restored it, so a run killed before then is put right by
the next run of either 50025 spec. With dual-write on (as on the monorepo
stack), the reset also rolls the domain model's versions of A, B and the
Accreditation back to before the first grant, and reports anything
unexpected there as a mismatch. What a run leaves is kept, to look at, until the next run, except
`add-ors-case-management-decision`, `add-ors-bes-evidence-checks` and
`review-ors-update`, which reset their organisation afterwards too: a
granted Lyon would otherwise stop the other 50019 specs adding it, the files
given to Delhi would trip their uploads, and a granted A would no longer
have the names the 50025 specs expect. All the 50019 specs share that
organisation, as does the mgmt-tests suite's ra-495-add-ors-operator-journey
spec, which resets 50019 the same way; the three 50025 specs share that one,
as do the mgmt-tests suite's ra-782-update-ors-operator-journey and
ra-676-withdraw-ors-operator-journey specs, which reset 50025 too. Never run any two specs that share an organisation
at once.
`MONOREPO_BASE_URL`, `MONOREPO_CASE_MANAGEMENT_URL` and
`MONOREPO_MONGO_CONTAINER` override the operator frontend
(`http://localhost:3000`), the case management frontend
(`http://localhost:5001`) and the MongoDB container, if yours differ.

## Production

### Running the tests

Tests are run from the CDP-Portal under the Test Suites section. Before any changes can be run, a new docker image must be built, this will happen automatically when a pull request is merged into the `main` branch.
You can check the progress of the build under the actions section of this repository. Builds typically take around 1-2 minutes.

The results of the test run are made available in the portal.

## Requirements of CDP Environment Tests

1. Your service builds as a docker container using the `.github/workflows/publish.yml`
   The workflow tags the docker images allowing the CDP Portal to identify how the container should be run on the platform.
   It also ensures its published to the correct docker repository.

2. The Dockerfile's entrypoint script should return exit code of 0 if the test suite passes or 1/>0 if it fails

3. Test reports should be published to S3 using the script in `./bin/publish-tests.sh`

## Running on GitHub

Alternatively you can run the test suite as a GitHub workflow.
Test runs on GitHub are not able to connect to the CDP Test environments. Instead, they run the tests agains a version of the services running in docker.
A docker compose `compose.yml` is included as a starting point, which includes the databases (mongodb, redis) and infrastructure (localstack) pre-setup.

Steps:

1. Edit the compose.yml to include your services.
2. Modify the scripts in docker/scripts to pre-populate the database, if required and create any localstack resources.
3. Test the setup locally with `docker compose up`, `npm run test:github`, then `npm run test:github:lanes` and `npm run test:github:serial`, as CI does. The lanes run the `test/serial-specs` that only share a seeded org with a parallel spec, side by side (`wdio.github.lanes.conf.js`); the serial run takes the rest of `test/serial-specs` one at a time. All three load the test runner's environment from `docker/config/journey-tests.env`. `E2E_SESSIONS` (default 4) sets how many browser sessions run at once, for both wdio and the selenium container: set it before `docker compose up` too.
   To run the suite in this repo's Docker image instead (on Windows `npx wdio` can't run on the host), follow the epr-register-enrol monorepo README's "Running the frontend E2E journey tests locally". It covers the runner's environment, the Docker host and compose project the `@docker-only` specs' MongoDB helpers need, the serial run, and starting the stack without host ports.
4. Set up the workflow trigger in `.github/workflows/journey-tests`.

By default, the provided workflow will run when triggered manually from GitHub or when triggered by another workflow.

If you want to use the repository exclusively for running docker composed based test suites consider displaying the publish.yml workflow.

## BrowserStack

Two wdio configuration files are provided to help run the tests using BrowserStack in both a GitHub workflow (`wdio.github.browserstack.conf.js`) and from the CDP Portal (`wdio.browserstack.conf.js`).
They can be run from npm using the `npm run test:browserstack` (for running via portal) and `npm run test:github:browserstack` (from GitHib runner).
See the CDP Documentation for more details.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government licence v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.

_Re-triggering CI to check for run-to-run flakiness in the E2E journey suite (RA-293 investigation)._
