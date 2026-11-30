#!/bin/sh
# Reads changed file names on stdin and prints the two flags the CI and release
# workflows run on:
#   code  anything but docs/**, Markdown and .claude/skills/**; docs/openapi.json
#         counts, because a Go test checks it against the routes
#   e2e   any file the Playwright rig depends on, Markdown excluded (CB#16, CB#167)
set -eu

awk '
	!/^docs\/|\.md$|^\.claude\/skills\// || /^docs\/openapi\.json$/ { code = 1 }
	!/\.md$/ && /^(web\/|\.claude\/e2e\/|docker-compose\.yml$|Dockerfile$|Makefile$|\.env\.example$|\.github\/workflows\/ci\.yml$|\.github\/compose-ci\.yml$)/ { e2e = 1 }
	END {
		print "code=" (code ? "true" : "false")
		print "e2e=" (e2e ? "true" : "false")
	}'
