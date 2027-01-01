#!/bin/sh
# Builds the Mac tool with the app's own files, runs its checks, and writes pictures: mac/check.sh <folder>
set -e
cd "$(dirname "$0")/.."
out="$1"
mkdir -p "$out"
"${BUN:-$HOME/.bun/bin/bun}" core/build.mjs "$out/core.js"
"${BUN:-$HOME/.bun/bin/bun}" build mac/light.ts --format=iife --outfile="$out/light-check.js" >/dev/null
swiftc -O -target arm64-apple-macos15.2 -swift-version 5 Kairoscope/Line/*.swift Kairoscope/Keeping/*.swift Kairoscope/Account/*.swift mac/*.swift -o "$out/check"
# The hardened runtime takes the JIT away, as an iPhone does.
codesign --force --sign - --options runtime "$out/check"
"$out/check" "$out/core.js" Kairoscope/Fonts "$out"
