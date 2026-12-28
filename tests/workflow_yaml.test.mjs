import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';

const workflowDir = new URL('../.github/workflows/', import.meta.url);
const files = fs.readdirSync(workflowDir).filter(name => /\.ya?ml$/i.test(name));
assert.ok(files.length > 0, 'At least one GitHub Actions workflow must exist');

const workflows = new Map();
for (const name of files) {
  const source = fs.readFileSync(new URL(name, workflowDir), 'utf8');
  const document = YAML.parseDocument(source, { uniqueKeys: true });
  assert.equal(document.errors.length, 0, name + ' must be valid YAML: ' + document.errors.map(error => error.message).join('; '));
  workflows.set(name, document.toJS());
}

const quality = workflows.get('quality.yml');
const reviewGate = workflows.get('review-gate.yml');
assert.ok(reviewGate, 'A tool-review gate workflow must exist');
assert.deepEqual(reviewGate.on.pull_request.types, ['opened', 'synchronize', 'reopened']);
assert.ok(Object.hasOwn(reviewGate.on || {}, 'workflow_dispatch'), 'The review gate must support the bot publication workflow');
assert.deepEqual(reviewGate.on.pull_request_review.types, ['submitted', 'edited', 'dismissed']);
const reviewGateScript = reviewGate.jobs?.['review-gate']?.steps?.find(step => step.uses === 'actions/github-script@f28e40c7f34bde8b3046d885e986cb6290c5673b')?.with?.script || '';
assert.match(reviewGateScript, /Relecture automatisée du diff complet effectuée\./);
assert.match(reviewGateScript, /review\.commit_id\s*===\s*pr\.head\.sha/);
assert.match(reviewGateScript, /github-actions\\[bot\\]/, 'Only the GitHub Actions bot may use the restricted data-only PR path');
assert.match(reviewGateScript, /blue-gac\\/gac-catalog\\.json/);
assert.match(reviewGateScript, /context.eventName === "workflow_dispatch"/);
assert.match(reviewGateScript, /allowedSnapshotFiles/);
const deploy = workflows.get('deploy-pages-after-quality.yml');
assert.ok(quality, 'Quality workflow must exist');
assert.ok(deploy, 'Quality-gated Pages workflow must exist');
assert.equal(quality.name, 'Quality checks');
assert.ok(deploy.on?.workflow_run, 'Pages deployment must wait for a workflow_run');
assert.ok(Object.hasOwn(deploy.on || {}, 'workflow_dispatch'), 'Pages deployment must support verified manual dispatch');
assert.ok(Object.hasOwn(quality.on || {}, 'workflow_dispatch'), 'Quality checks must support the protected bot PR flow');
assert.deepEqual(deploy.on.workflow_run.workflows, [quality.name]);
assert.deepEqual(deploy.on.workflow_run.branches, ['main']);
assert.deepEqual(deploy.on.workflow_run.types, ['completed']);

const deployJob = deploy.jobs?.deploy;
const profileCoverageStep = deployJob.steps.findIndex(step => step.run?.includes('build-optimizer-profile-coverage.mjs'));
const gameDataStep = deployJob.steps.findIndex(step => step.run?.includes('build-crinolo-gamedata.mjs'));
const writableStep = deployJob.steps.findIndex(step => step.run?.includes('chown -R'));
const stampStep = deployJob.steps.findIndex(step => step.run?.includes('stamp-build-assets.mjs'));
const artifactStep = deployJob.steps.findIndex(step => step.uses === 'actions/upload-pages-artifact@56afc609e74202658d3ffba0e8f6dda462b719fa');
assert.ok(profileCoverageStep > gameDataStep && profileCoverageStep < writableStep, 'Coverage manifest must be built from Crinolo data before site permissions are changed');
assert.ok(writableStep > profileCoverageStep && writableStep < stampStep, 'Generated Pages files must be made writable before asset stamping');
assert.ok(stampStep > writableStep && stampStep < artifactStep, 'All local asset URLs must be stamped before Pages artifact upload');
const coverageJob = quality.jobs?.['optimizer-profile-coverage'];
assert.ok(coverageJob, 'The real profile coverage manifest must be validated in CI');
assert.ok(coverageJob.steps.some(step => step.run?.includes('build-optimizer-profile-coverage.mjs')));
assert.ok(Object.values(quality.jobs || {}).some(job => job.steps?.some(step => step.run?.includes('tests/search_index.test.mjs'))), 'Incremental Codex search regression tests must run in CI');
const browserSmoke = quality.jobs?.['browser-smoke'];
assert.ok(browserSmoke?.steps?.some(step => step.run?.includes('tests/visual_snapshots.mjs')), 'Desktop/mobile visual snapshots must run in CI');
assert.ok(browserSmoke?.steps?.some(step => step.uses === 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02'), 'Visual snapshots must be retained as a CI artifact');

assert.ok(deployJob, 'A deploy job must exist');
assert.match(deployJob.if, /conclusion\s*==\s*'success'/);
assert.match(deployJob.if, /event\s*==\s*'push'/);
assert.match(deployJob.if, /head_branch\s*==\s*'main'/);
assert.match(deployJob.if, /head_repository\.full_name\s*==\s*github\.repository/);
assert.match(deployJob.if, /workflow_dispatch/, 'Manual deploys must be restricted to the verified main commit');
assert.ok(deployJob.steps.some(step => step.uses === 'actions/jekyll-build-pages@44a6e6beabd48582f863aeeb6cb2151cc1716697'));
assert.ok(deployJob.steps.some(step => step.uses === 'actions/upload-pages-artifact@56afc609e74202658d3ffba0e8f6dda462b719fa'));
const waitArtifactStep = deployJob.steps.findIndex(step => step.name === 'Wait for Pages artifact metadata');
const deployStep = deployJob.steps.findIndex(step => step.uses === 'actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e');
assert.ok(waitArtifactStep > artifactStep && waitArtifactStep < deployStep, 'Pages deployment must wait until the uploaded artifact is visible through the Actions API');
assert.match(deployJob.steps[waitArtifactStep].run, /actions\/runs\/\$GITHUB_RUN_ID\/artifacts/);
assert.ok(deploy.permissions?.actions === 'read', 'Pages deploy must be allowed to inspect Actions artifact metadata');
assert.ok(deployJob.steps.some(step => step.uses === 'actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e'));

const optimizerNightly = workflows.get('optimizer-nightly.yml');
assert.ok(optimizerNightly, 'A scheduled optimizer E2E workflow must exist');
assert.ok(optimizerNightly.on?.schedule?.some(item => item.cron === '17 3 * * *'));
assert.deepEqual(optimizerNightly.on?.push?.branches, ['test/nightly-e2e-g12-1200']);
assert.ok(Object.hasOwn(optimizerNightly.on || {}, 'workflow_dispatch'), 'The nightly optimizer E2E must also be manually runnable');
const nightlyStep = optimizerNightly.jobs?.['optimizer-nightly']?.steps?.find(step => step.run?.includes('tests/mod_engine_pyodide.test.mjs'));
assert.ok(nightlyStep, 'The nightly workflow must run the shared Pyodide integration test');
assert.equal(nightlyStep.env?.HOLOCRON_NIGHTLY_E2E, '1');
assert.equal(optimizerNightly.jobs?.['optimizer-nightly']?.['timeout-minutes'], 30);


assert.equal(quality.permissions?.contents, 'read', 'Quality checks must have read-only repository permissions');
assert.equal(optimizerNightly.permissions?.contents, 'read', 'Optimizer benchmark must have read-only repository permissions');
for (const name of ['refresh-gac-catalog.yml', 'refresh-gac-official.yml', 'refresh-gac-defense-catalog.yml']) {
  const workflow = workflows.get(name);
  assert.equal(workflow.permissions?.contents, 'read', name + ' must default to read-only repository permissions');
  const jobs = Object.values(workflow.jobs || {});
  assert.equal(jobs.length, 2, name + ' must separate collection and publication jobs');
  const collection = jobs.find(job => job.permissions?.contents === 'read');
  const publication = jobs.find(job => job.permissions?.contents === 'write');
  assert.ok(collection, name + ' collection job must be read-only');
  assert.ok(publication, name + ' publication job must have the only write permission');
  assert.equal(collection.if, "github.ref == 'refs/heads/main'", name + ' collection must refuse non-main refs');
  assert.equal(publication.if, "github.ref == 'refs/heads/main'", name + ' publication must refuse non-main refs');
  assert.ok(publication.needs, name + ' publication must wait for collection');
  assert.equal(publication.permissions?.['pull-requests'], 'write', name + ' publication must open a PR instead of pushing main');
  assert.equal(publication.permissions?.actions, 'write', name + ' publication must dispatch protected checks');
  assert.ok(publication.steps.some(step => step.run?.includes('publish_gac_snapshot.py')), name + ' publication must use the shared validated PR publisher');
  assert.ok(collection.steps.some(step => step.uses?.startsWith('actions/upload-artifact@')), name + ' collection must upload generated data');
  assert.ok(publication.steps.some(step => step.uses?.startsWith('actions/download-artifact@')), name + ' publication must download generated data');
  const collectionCheckout = collection.steps.find(step => step.uses?.startsWith('actions/checkout@'));
  assert.equal(collectionCheckout?.with?.['persist-credentials'], false, name + ' collection checkout must not persist a token');
}
for (const name of files) {
  const source = fs.readFileSync(new URL(name, workflowDir), 'utf8');
  assert.doesNotMatch(source, /uses:\s*[^\s@]+@v\d+\b/, name + ' must pin external actions to immutable commit SHAs');
}

console.log('GitHub Actions workflow YAML and quality-gated Pages deployment: OK');
