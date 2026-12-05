#!/usr/bin/env bash
# Add the crew add-on to your normal DSH (the "web" profile, port 3080).
# Safe to run twice. Restart DSH afterwards. To undo: ./add-to-web.sh --remove
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
profile="${DSH_HOME:-$HOME/.dsh}/profiles/web"
cp "$profile/package.json" "$profile/package.json.bak-crew"
node - "$profile/package.json" "$here" "${1:-}" <<'JS'
const fs = require('fs'); const [file, here, flag] = process.argv.slice(2)
const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
const bundles = pkg.dsh.profile.bundles.filter(name => name !== 'dsh-crew')
pkg.dependencies ??= {}
if (flag === '--remove') delete pkg.dependencies['dsh-crew']
else { pkg.dependencies['dsh-crew'] = `link:${here}`; bundles.push('dsh-crew') }
pkg.dsh.profile.bundles = bundles
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
JS
mkdir -p "$profile/node_modules"
rm -f "$profile/node_modules/dsh-crew"
if [ "${1:-}" = "--remove" ]; then echo "Removed. Restart DSH."; else ln -s "$here" "$profile/node_modules/dsh-crew"; echo "Added. Restart DSH, then look for Crew in the sidebar."; fi
