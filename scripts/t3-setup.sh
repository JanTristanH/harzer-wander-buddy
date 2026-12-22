#!/usr/bin/env bash
set -eu
set -o pipefail

root=$(git rev-parse --show-toplevel)
main=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")

dependencies_current() {
  node - "$1" <<'NODE' || return 1
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const root = process.argv[2];
try {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const wanted = read('package-lock.json').packages;
  const installed = read('node_modules/.package-lock.json').packages;
  const manifest = read('package.json');
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (!isDeepStrictEqual(manifest[section] || {}, wanted['']?.[section] || {})) process.exit(1);
  }
  for (const [name, entry] of Object.entries(wanted)) {
    if (!name) continue;
    const actual = installed[name];
    if (!actual && entry.optional) continue;
    if (!actual || actual.version !== entry.version ||
        (entry.integrity && actual.integrity !== entry.integrity) ||
        (entry.link && actual.resolved !== entry.resolved) ||
        !fs.existsSync(path.join(root, name))) process.exit(1);
  }
  for (const name of Object.keys(installed)) {
    if (name && !Object.hasOwn(wanted, name)) process.exit(1);
  }
} catch {
  process.exit(1);
}
NODE
  local dependency_patch
  for dependency_patch in "$1"/patches/*.patch; do
    [ -f "$dependency_patch" ] || continue
    (cd "$1" && patch -f --dry-run -R -F0 -p1 -i "$dependency_patch" >/dev/null 2>&1) ||
      return 1
  done
}

# Release bumps change only the package's own version, not its dependencies.
same_manifests() {
  node - "$1" "$2" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const read = (root) => ['package.json', 'package-lock.json'].map((file) => {
  const content = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  delete content.version;
  if (content.packages?.['']) delete content.packages[''].version;
  return content;
});
try {
  process.exit(isDeepStrictEqual(read(process.argv[2]), read(process.argv[3])) ? 0 : 1);
} catch {
  process.exit(1);
}
NODE
}

same_inputs() {
  same_manifests "$1" "$2" &&
  { { [ ! -e "$1/.npmrc" ] && [ ! -e "$2/.npmrc" ]; } ||
    cmp -s "$1/.npmrc" "$2/.npmrc"; } &&
  { { [ ! -d "$1/patches" ] && [ ! -d "$2/patches" ]; } ||
    diff -qr "$1/patches" "$2/patches" >/dev/null 2>&1; }
}

install_dependencies() (
  cd "$1"
  # sqlite3's node-gyp still needs distutils when compiling on macOS.
  if [ "$(uname -s)" = Darwin ] && [ -z "${NODE_GYP_FORCE_PYTHON:-}" ] &&
      /usr/bin/python3 -c 'import distutils' >/dev/null 2>&1; then
    export NODE_GYP_FORCE_PYTHON=/usr/bin/python3
  fi
  headers="$HOME/Library/Caches/node-gyp/$(node -p process.versions.node)"
  if [ "$(uname -s)" = Darwin ] && [ -z "${npm_config_nodedir:-}" ] &&
      [ -f "$headers/include/node/uv.h" ]; then
    export npm_config_nodedir="$headers"
  fi
  npm ci --no-audit --no-fund
)

refresh_main_dependencies() (
  unit=$1
  if dependencies_current "$unit"; then return 0; fi
  lock="$unit/node_modules.t3-install-lock"
  mkdir "$lock" || {
    printf 'A dependency installation is already in progress at %s.\n' "$unit" >&2
    return 1
  }
  stage=
  promoted=false
  cleanup_main_install() {
    trap '' INT TERM HUP
    if [ -n "$stage" ]; then
      if [ "$promoted" = false ] && [ -d "$stage/previous" ]; then
        if [ -e "$unit/node_modules" ] || [ -L "$unit/node_modules" ] ||
            ! mv "$stage/previous" "$unit/node_modules"; then
          printf 'Previous dependencies are available at %s/previous.\n' "$stage" >&2
          rmdir "$lock" 2>/dev/null || [ ! -d "$lock" ]
          return 1
        fi
      fi
      rm -rf "$stage"
    fi
    rmdir "$lock" 2>/dev/null || [ ! -d "$lock" ]
  }
  trap cleanup_main_install EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP
  if dependencies_current "$unit"; then return 0; fi

  stage=$(mktemp -d "$unit/.t3-install.XXXXXX")
  cp "$unit/package.json" "$unit/package-lock.json" "$stage/"
  if [ -f "$unit/.npmrc" ]; then cp "$unit/.npmrc" "$stage/"; fi
  if [ -d "$unit/patches" ]; then cp -R "$unit/patches" "$stage/"; fi
  install_dependencies "$stage"
  dependencies_current "$stage"
  if ! same_inputs "$unit" "$stage"; then
    printf 'Dependency files changed during installation in %s.\n' "$unit" >&2
    return 1
  fi

  if [ -d "$unit/node_modules" ]; then mv "$unit/node_modules" "$stage/previous"; fi
  node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$stage/node_modules" "$unit/node_modules"
  promoted=true
)

# Copy-on-write: the clone is independent but shares unchanged disk blocks.
clone_dependencies() (
  source=$1
  unit=$2
  stage=$(mktemp -d "$unit/.t3-install.XXXXXX") || exit 1
  trap 'rm -rf "$stage"' EXIT
  cp "$unit/package.json" "$unit/package-lock.json" "$stage/" || exit 1
  if [ -d "$unit/patches" ]; then cp -R "$unit/patches" "$stage/" || exit 1; fi
  mkdir "$stage/node_modules" || exit 1
  if [ "$(uname -s)" = Darwin ]; then
    cp -cRp "$source/node_modules/." "$stage/node_modules" || exit 1
  else
    cp -a --reflink=auto "$source/node_modules/." "$stage/node_modules" || exit 1
  fi
  # The main checkout may have been reinstalled while it was being cloned.
  dependencies_current "$stage" || exit 1
  node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$stage/node_modules" "$unit/node_modules"
)

prepare_dependencies() {
  local unit="$root/$1" shared="$main/$1" modules target
  modules="$unit/node_modules"
  target="$shared/node_modules"
  if [ "$root" = "$main" ]; then
    if [ -L "$modules" ]; then
      printf 'Keeping the existing dependency link at %s.\n' "$modules"
    elif [ -e "$modules" ] && [ ! -d "$modules" ]; then
      printf 'Cannot install over the existing entry at %s.\n' "$modules" >&2
      return 1
    else
      refresh_main_dependencies "$unit"
    fi
    return
  fi
  if [ -L "$modules" ] && [ "$(readlink "$modules")" = "$target" ]; then
    unlink "$modules"
  fi
  if [ -d "$modules" ]; then
    printf 'Keeping existing dependencies for %s.\n' "$1"
    return
  fi
  if [ -e "$modules" ] || [ -L "$modules" ]; then
    printf 'Cannot install over the existing entry at %s.\n' "$modules" >&2
    return 1
  fi
  if same_inputs "$unit" "$shared" && dependencies_current "$shared" &&
      clone_dependencies "$shared" "$unit"; then
    printf 'Cloned %s from the main checkout.\n' "$1"
  else
    printf 'Installing separate dependencies for %s.\n' "$1"
    install_dependencies "$unit"
  fi
}

prepare_dependencies app
prepare_dependencies backend/hwb
