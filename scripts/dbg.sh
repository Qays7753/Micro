#!/bin/bash
# usage: scripts/dbg.sh 'form1||form2'
cd "$(dirname "$0")/.."
DEBUG_FORMS="$1" corepack pnpm exec vitest run src/domain/ask/understanding/zzdebug.test.ts 2>&1 | cut -c1-240 | grep -v "^$" | grep -v "RUN\|zzdebug\|× debug\|FAIL\|AssertionError\|expected\|❯\|Test Files\|Tests \|Start at\|Duration\|^ *$" | sed 's/^ *//'
