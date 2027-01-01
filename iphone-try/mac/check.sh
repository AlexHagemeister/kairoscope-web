#!/bin/sh
# Builds the Mac tool with the app's own drawing code, runs its checks, and writes pictures: mac/check.sh <folder>
set -e
cd "$(dirname "$0")/.."
out="$1"
mkdir -p "$out"
"${BUN:-$HOME/.bun/bin/bun}" core/build.mjs "$out/core.js"
swiftc -O -swift-version 5 KairoscopeTry/Line/*.swift mac/*.swift -o "$out/check"
# The hardened runtime takes the JIT away, as an iPhone does.
codesign --force --sign - --options runtime "$out/check"
"$out/check" "$out/core.js" KairoscopeTry/Fonts "$out"
