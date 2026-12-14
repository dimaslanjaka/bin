# Generate Test CI Step

Scans the repository for test files using glob patterns and generates GitHub Actions YAML files from JS fixtures:

- `.github/workflows/test.yml` — workflow with individual test steps for each detected file
- `.github/actions/setup-environments/action.yml` — composite action from the JS fixture

Untracked (non-git) test files are automatically skipped unless `testRunner.skipUntracked` is set to `false`.

## Usage

```bash
generate-test-ci [options]
```

### Aliases

This command is available under the following binary name:

- `generate-test-ci` (default)

### Options

| Flag | Type | Description |
| :--- | :--- | :--- |
| `-p`, `--pattern` | `string[]` | Test file glob pattern(s) to search for (can be repeated; defaults: `test/**/*.test.{js,cjs,mjs,ts}`, `test/**/*.spec.{js,cjs,mjs,ts}`, `tests/**/*.test.{js,cjs,mjs,ts}`, `tests/**/*.spec.{js,cjs,mjs,ts}`) |
| `--ignore`, `--ex` | `string[]` | Glob pattern(s) to exclude from results (can be repeated) |
| `-o`, `--output` | `string` | Output YAML file path (default: `.github/workflows/test.yml`) |
| `-h`, `--help` | `boolean` | Show help message |

## Custom Test Command & Workflow Steps

You can customize how test files are executed in CI and inject custom GitHub Actions steps by configuring `testCi` in your `binary-collections.config.js`. Add a `testCi` block like this:

```js
export default {
  testCi: {
    runner: {
      // Shell command template for running a single test file.
      // Supported tokens:
      //   {{file}}        relative test file path, e.g. test/foo.test.js
      //   {{filename}}    basename only, e.g. foo.test.js
      //   {{pathPattern}} pathPattern (filename for test/ dir, else relative path)
      template: 'npx vitest run {{pathPattern}}',

      // Runner executable (ignored when template is set).
      // Defaults to jest auto-detected from package.json type.
      bin: 'npx vitest',

      // Extra args appended before --testPathPatterns (ignored when template is set).
      args: ['--runInBand', '--forceExit', '--testTimeout=120000'],

      // Skip git-untracked test files (default true).
      skipUntracked: true
    },
    steps: {
      // Steps to insert before the dynamically generated test steps (after "Pack project").
      // Useful for: installing additional dependencies, setting up databases, running migrations, etc.
      before: [
        {
          name: '🗄️ Setup Test Database',
          run: 'docker-compose -f docker-compose.test.yml up -d',
          shell: 'bash',
          env: {
            POSTGRES_PASSWORD: '${{ secrets.POSTGRES_PASSWORD }}'
          }
        },
        {
          name: '📦 Install Additional Dependencies',
          run: 'npm ci --include=dev',
          shell: 'bash'
        }
      ],
      // Steps to insert after the dynamically generated test steps (before "Clean GitHub Actions Cache").
      // Useful for: uploading artifacts, running post-test scripts, generating reports, etc.
      after: [
        {
          name: '📊 Upload Coverage Reports',
          uses: 'actions/upload-artifact@v4',
          with: {
            name: 'coverage-report',
            path: 'coverage/**/*',
            'retention-days': 7
          }
        },
        {
          name: '🔔 Notify on Failure',
          if: 'failure()',
          run: 'echo "Tests failed! Sending notification..."',
          shell: 'bash',
          env: {
            SLACK_WEBHOOK: '${{ secrets.SLACK_WEBHOOK }}'
          }
        }
      ]
    }
  }
};
```

When omitted, `testCi.runner` defaults to the built-in Jest fallback: ESM packages run with `node --experimental-vm-modules`, CJS with plain `node`, both forwarding `--testPathPatterns`.

### Examples

**Vitest per-file steps:**
```js
testCi: {
  runner: {
    template: 'npx vitest run {{pathPattern}}'
  }
}
```

**Custom template with Jest and `{{file}}`:**
```js
testCi: {
  runner: {
    template: 'yarn test --runInBand --testTimeout=120000 --detectOpenHandles --bail=1 --testPathPatterns="{{file}}"'
  }
}
```

**Custom runner binary with extra args:**
```js
testCi: {
  runner: {
    bin: 'mocha',
    args: ['--require', 'ts-node/register']
  }
}
```

**Disable untracked-file filtering:**
```js
testCi: {
  runner: {
    skipUntracked: false
  }
}
```

## Custom Workflow Steps Details

You can inject custom GitHub Actions steps into the generated test workflow at two specific locations using `testCi.steps.before` and `testCi.steps.after`:

Each step object accepts standard GitHub Actions step properties:
- `name` (required): Step name
- `uses`: Action to run (e.g., `actions/upload-artifact@v4`)
- `run`: Shell command to execute
- `shell`: Shell to use (e.g., `bash`, `pwsh`)
- `env`: Environment variables as key-value pairs
- `if`: Conditional expression (e.g., `failure()`, `success()`)
- `continue-on-error`: Whether to continue if step fails
- `with`: Input parameters for actions (when using `uses`)
- `id`: Unique step identifier for referencing outputs

### Location Details

| Location | Description | Injected After Step |
| :--- | :--- | :--- |
| `testCi.steps.before` | Before generated test steps | "📦 Pack project" |
| `testCi.steps.after` | After generated test steps | Last test step, before "🧹 Clean GitHub Actions Cache" |

## Examples

Generate the default workflow YAML:

```bash
generate-test-ci
```

Search only `.test.js` files:

```bash
generate-test-ci -p "test/**/*.test.js" --ignore "**/fixtures/**"
```

Write to a custom output path:

```bash
generate-test-ci -o .github/workflows/ci.yml -p "src/**/*.test.ts" --ignore "**/node_modules/**"
```

### How it works

1. **Load config**: Reads `binary-collections.config.js` for `testCi` configuration.
2. **Collect**: All files matching the given glob patterns are collected using the `glob` library.
3. **Filter**: Files not tracked by git are skipped unless `testCi.runner.skipUntracked` is `false`.
4. **Command**: Builds the test command per file using `testCi.runner.template` (with token substitution), `testCi.runner.bin`/`testCi.runner.args`, or the built-in Jest fallback.
5. **Generate workflow**: A GitHub Actions workflow YAML is produced with per-file test steps and custom `before`/`after` steps.
6. **Write workflow**: The workflow YAML is written to the specified output path (default `.github/workflows/test.yml`).
7. **Generate action**: The composite action fixture (`ci-yaml-fixtures/setup-environments-data.cjs`) is serialized to `.github/actions/setup-environments/action.yml`, keeping the reusable action in sync with its JS source.

## Source

See [`src/github-workflows/generate-test-ci-step-cli.mjs`](../src/github-workflows/generate-test-ci-step-cli.mjs).
