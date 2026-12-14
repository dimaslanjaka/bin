export interface KeyData {
  name: string;
  key: string;
}

export interface BinaryCollectionsConfig {
  /** Base directory for temporary files */
  tempDir?: string;

  /** GitHub token for API access */
  githubToken?: string;

  /** Resolutions normalization mappings for node-package-packer */
  normalizeResolutions?: Array<{ pkg: string; to: string }>;

  /** Opencode API keys */
  opencode?: {
    keys: KeyData[];
  };

  /** NVIDIA API keys */
  nvidia?: {
    keys: KeyData[];
  };

  /** package packer options */
  packer?: {
    /** Filter tarball entries during cleanup. Return false to exclude an entry. */
    onFilter?: (entryPath: string) => boolean | Promise<boolean>;
    /** Callback invoked after tarball cleanup finishes. */
    onFinish?: (tarballPath: string) => any | Promise<any>;
  };

  /** Test CI configuration consumed by generate-test-ci-step-cli. */
  testCi?: {
    /** Test runner options */
    runner?: {
      /**
       * Shell command template for running a single test file.
       * Tokens: {{file}}, {{filename}}, {{pathPattern}}.
       * When set, takes precedence over bin/args.
       */
      template?: string;
      /** Runner executable; defaults to jest auto-detected from package.json type. */
      bin?: string;
      /** Extra args appended before the --testPathPatterns value. */
      args?: string[];
      /** Skip git-untracked test files (default true). */
      skipUntracked?: boolean;
    };
    /** Custom workflow steps to inject into the test CI workflow. */
    steps?: {
      /** Steps to insert before the dynamically generated test steps (after "Pack project"). */
      before?: Array<{
        name: string;
        uses?: string;
        run?: string;
        shell?: string;
        env?: Record<string, string>;
        if?: string;
        'continue-on-error'?: boolean;
        with?: Record<string, string>;
        id?: string;
      }>;
      /** Steps to insert after the dynamically generated test steps (before "Clean GitHub Actions Cache"). */
      after?: Array<{
        name: string;
        uses?: string;
        run?: string;
        shell?: string;
        env?: Record<string, string>;
        if?: string;
        'continue-on-error'?: boolean;
        with?: Record<string, string>;
        id?: string;
      }>;
    };
  };
}
