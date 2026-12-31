#!/bin/bash
# Usage: browsers.sh "<Playwright browsers>" ["<apt packages>"]
set -euo pipefail
export BROWSERS=$1 PACKAGES=${2:-}

install_packages() {
  sudo --preserve-env=BROWSERS,PACKAGES env "PATH=$PATH" \
    timeout --kill-after=10 "$1" bash -euc '
      packages/find-layer/node_modules/.bin/playwright install-deps $BROWSERS
      if [ -n "$PACKAGES" ]; then
        apt-get install -y --no-install-recommends $PACKAGES
      fi
    '
}

if ! install_packages 120; then
  echo "::warning::apt took over 2 minutes or failed. Trying again without its first mirror."
  sudo sed -i 1d /etc/apt/apt-mirrors.txt
  sudo timeout 60 bash -c 'until dpkg --configure -a; do sleep 2; done'
  install_packages 300
fi

pnpm --filter=find-layer exec playwright install $BROWSERS
