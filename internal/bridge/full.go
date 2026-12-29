//go:build !bbxlean

package bridge

import "github.com/koltyakov/browser-bridge/internal/tokenizer"

const leanBuild = false
const mcpCommandUsage = "mcp serve | mcp http-status"

func countTextTokens(text string) int { return tokenizer.Count(text) }
