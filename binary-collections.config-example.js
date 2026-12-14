// rename to binary-collections.config.js and update paths in imports

import path from 'node:path';
import dotenv from 'dotenv';

// load .env
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: true });

export default {
  // Example configuration for binary-collections
  // You can customize these settings as needed

  // Base directory for temporary files (optional)
  tempDir: path.join(process.cwd(), 'tmp'),

  // GitHub token for API access (can also be set via environment variables)
  githubToken: process.env.GITHUB_TOKEN || 'your-github-token-here',

  // Resolutions normalization mappings for node-package-packer
  // Replaces pinned commit hashes in package.json resolutions with branch/tag names before pack
  normalizeResolutions: [
    { pkg: 'cross-spawn', to: 'private' },
    { pkg: 'binary-collections', to: 'master' },
    { pkg: 'git-command-helper', to: 'pre-release' },
    { pkg: 'sbg-utility', to: 'sbg-utility' }
  ],

  // Opencode API keys (replace with your actual keys)
  opencode: {
    keys: [
      {
        name: '<unique-identifier>',
        key: 'sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
      }
      // Add more keys as needed
    ]
  },

  // NVIDIA API keys (replace with your actual keys)
  nvidia: {
    keys: [
      {
        name: '<unique-identifier>',
        key: 'nvapi-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
      }
      // Add more keys as needed
    ]
  },

  // Package packer options for node-package-packer
  // Controls post-pack tarball cleanup behavior
  packer: {
    // Filter entries from the packed tarball. Return false to exclude.
    // Runs after built-in workspace artifact stripping.
    onFilter: (entryPath) => {
      // Example: exclude node_modules from the tarball
      if (entryPath.includes('node_modules')) return false;
      return true;
    },
    // Callback invoked after tarball cleanup finishes
    // Fires regardless of whether entries were removed.
    // Supports sync, async, or Node-style (err, result) callbacks.
    onFinish: (tarballPath) => {
      console.log(`Tarball cleaned: ${tarballPath}`);
    }
  },

  // Test CI configuration for generate-test-ci-step-cli.
  // Controls how each discovered test file is executed and allows custom steps injection.
  testCi: {
    runner: {
      // Shell command template for running a single test file.
      // Supported tokens:
      //   {{file}}        relative test file path, e.g. test/foo.test.js
      //   {{filename}}    basename only, e.g. foo.test.js
      //   {{pathPattern}} pathPattern used by the built-in Jest fallback
      // When set, takes precedence over bin/args below.
      // template: 'npx vitest run {{pathPattern}}',
      // Runner executable. Defaults to jest auto-detected from package.json type.
      // bin: 'npx vitest',
      // Extra args appended before the --testPathPatterns value (ignored when template is set).
      // args: ['--runInBand', '--forceExit', '--testTimeout=120000'],
      // Skip git-untracked test files (default true, matches current behavior).
      // skipUntracked: true
    },
    steps: {
      // Steps to insert before the dynamically generated test steps (after "Pack project").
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

  // Other configuration options can go here
};
