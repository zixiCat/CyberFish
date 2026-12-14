const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { prepareWorkspace } = require('../desktop/workspace.cjs');

const bash = process.platform === 'win32'
  ? path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe')
  : 'bash';

const run = (cwd, home, input, ...args) => {
  const result = spawnSync(bash, ['--noprofile', '--norc', '-s', '--', ...args], {
    cwd, input, encoding: 'utf8', timeout: 10000,
    env: { HOME: home, HISTFILE: '/dev/null', SystemRoot: process.env.SystemRoot },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const mockClipboard = `
  PATH=/usr/bin:/bin
  clip() { cat; }
  source "$1"
`;

// Simulate the AutoDL setup and capture the exact bytes delivered to source.
const remote = (command) => `
  set -eu
  PATH=/nonexistent
  expected=$1
  turbo=no
  source() {
    if [[ $1 == /etc/network_turbo ]]; then
      turbo=yes
      return
    fi
    [[ $turbo == "$expected" ]]
    local data
    IFS= read -r -d '' data < "$1" || :
    printf '%s' "$data"
    builtin source <(printf '%s' "$data")
  }
  ${command}
  declare -F rh find_dir find_file >/dev/null
  alias jl hl ls cp c. c.. c... n dps >/dev/null
  [[ $HISTCONTROL == ignoreboth && $HISTIGNORE == *:dps:exit ]]
`;

const packagedFixture = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'remote bashrc '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  fs.mkdirSync(home);
  const defaults = path.join(root, 'defaults');
  fs.mkdirSync(path.join(defaults, 'prompts'), { recursive: true });
  fs.writeFileSync(path.join(defaults, '.env.example'), '');
  const resource = require('../package.json').build.extraResources.find(({ from }) => from === 'commands');
  fs.cpSync(path.join(__dirname, '..', resource.from), path.join(root, resource.to), { recursive: true });
  const workspace = prepareWorkspace({ isPackaged: true, resourcesPath: root, userDataPath: root });
  return { workspace, home };
};

test('both packaged commands copy a single offline Bash command that loads the literal profile', (t) => {
  const { workspace, home } = packagedFixture(t);
  const profile = fs.readFileSync(path.join(__dirname, '../commands/shared/remote.bashrc'), 'utf8');

  for (const [entry, turbo] of [
    ['./commands/xgd/autodl-command2run-remote-bashrc.bash', 'yes'],
    ['./commands/zixiCat/copy-command2run-remote-bashrc.bash', 'no'],
  ]) {
    const command = run(workspace, home, mockClipboard, entry);
    assert.match(command, /^[^\r\n]+\n$/);
    assert.doesNotMatch(command, /gist\.githubusercontent|curl|wget/);
    assert.equal(run(home, home, remote(command), turbo), profile);
    assert.deepEqual(fs.readdirSync(home), []);
  }
});

test('a missing or empty profile fails before calling clip', (t) => {
  const { workspace, home } = packagedFixture(t);
  const profile = path.join(workspace, 'commands/shared/remote.bashrc');
  const check = `
    PATH=/usr/bin:/bin
    clip() { echo called; }
    ! source ./commands/zixiCat/copy-command2run-remote-bashrc.bash
  `;
  fs.unlinkSync(profile);
  assert.equal(run(workspace, home, check), '');
  fs.writeFileSync(profile, '');
  assert.equal(run(workspace, home, check), '');
});
