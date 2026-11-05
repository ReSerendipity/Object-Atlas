#!/usr/bin/env node
// Wire the committed .githooks/ into the current clone: set core.hooksPath
// only when it is not configured yet, so a fresh clone gets the pre-push
// gate via `npm install` (prepare) while an existing local wiring (e.g. a
// shim in local/hooks) is left untouched. Run from the repository root.
import { execFileSync } from 'node:child_process';

const hooksPath = () => {
  try {
    return execFileSync('git', ['config', 'core.hooksPath'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};

const current = hooksPath();
if (current) {
  console.log(`setup-hooks: core.hooksPath 已配置（${current}），保持不变`);
} else {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'inherit' });
  console.log('setup-hooks: core.hooksPath -> .githooks（committed pre-push 门禁生效）');
}
