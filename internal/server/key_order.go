package server

import (
	"cmp"
	"strconv"
	"strings"
)

// compareIssueKeys orders Jira keys naturally: the project by byte, then the
// issue number by value, so ABC-9 sorts before ABC-10. A key with no numeric
// tail sorts after every key that has one; two such keys, or two keys that tie
// (ABC-01, ABC-1), compare by byte. A plain byte fallback for a mixed pair
// would not be transitive. web/src/instance-order.ts is its twin; both tests
// share one case table, and the Week merge depends on the two agreeing.
//
// ponytail: numeric tails past 2^53 (TS) or the int range (Go) compare differently in the two twins; real Jira issue numbers never get near that. Parse as big integers if one ever does.
func compareIssueKeys(a, b string) int {
	projectA, numberA, okA := splitIssueKey(a)
	projectB, numberB, okB := splitIssueKey(b)
	if okA != okB {
		if okA {
			return -1
		}
		return 1
	}
	if okA {
		if c := strings.Compare(projectA, projectB); c != 0 {
			return c
		}
		if c := cmp.Compare(numberA, numberB); c != 0 {
			return c
		}
	}
	return strings.Compare(a, b)
}

// splitIssueKey splits a key on its last "-" into the project and a
// digits-only number; ok is false when there is no such tail.
func splitIssueKey(key string) (project string, number int, ok bool) {
	dash := strings.LastIndexByte(key, '-')
	if dash < 0 {
		return "", 0, false
	}
	tail := key[dash+1:]
	if tail == "" || strings.TrimLeft(tail, "0123456789") != "" {
		return "", 0, false
	}
	n, err := strconv.Atoi(tail)
	if err != nil {
		return "", 0, false
	}
	return key[:dash], n, true
}

// compareRowKeys orders by the instance's display position, then compareIssueKeys.
func compareRowKeys(positions map[int64]int, a, b rowKey) int {
	if c := cmp.Compare(positions[a.instanceID], positions[b.instanceID]); c != 0 {
		return c
	}
	return compareIssueKeys(a.issueKey, b.issueKey)
}
